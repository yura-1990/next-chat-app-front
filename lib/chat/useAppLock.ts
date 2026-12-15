"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, lockSession, sendLockHeartbeat } from "@/lib/chat/lock";
import { LOCKED_STATUS } from "@/lib/chat/lockSignal";
import { heartbeatDue, isIdle, parseActivityStamp } from "@/lib/chat/lockUi";

/** Default auto-lock when /me doesn't say otherwise: 1 minute. */
export const DEFAULT_IDLE_MINUTES = 1;
export const HEARTBEAT_MS = 30_000;
/** How often a tab checks whether every tab has gone idle. */
const IDLE_CHECK_MS = 5_000;
/** Activity is recorded at most this often (mousemove/scroll fire a lot). */
const ACTIVITY_THROTTLE_MS = 1_000;
/** The lock request may not hold anything up for longer than this. */
const LOCK_REQUEST_TIMEOUT_MS = 5_000;
/**
 * Newest user activity across every tab of this browser. Tabs share one
 * device session (one token, one `sid`), so one tab idling must not lock
 * another the user is working in — the lock waits for all of them.
 */
export const ACTIVITY_KEY = "chat-lock-activity";

// What counts as "the user is here". `scroll` doesn't bubble, so it's
// caught in the capture phase — that covers the message list and every
// other scroller without wiring each one.
const ACTIVITY_EVENTS = [
	"pointerdown",
	"keydown",
	"wheel",
	"touchstart",
	"scroll",
	"mousemove",
] as const;

function readSharedActivity(): number {
	try {
		return parseActivityStamp(localStorage.getItem(ACTIVITY_KEY));
	} catch {
		return 0;
	}
}

function writeSharedActivity(at: number) {
	try {
		localStorage.setItem(ACTIVITY_KEY, String(at));
	} catch {
		// Storage blocked: this tab still tracks its own activity.
	}
}

/**
 * Records user activity in this tab (throttled) into the shared stamp and
 * returns a reader for the newest activity of any tab, plus the remover.
 */
function trackActivity(): { lastActivity: () => number; stop: () => void } {
	let local = Date.now();
	writeSharedActivity(local);
	const handler = () => {
		const now = Date.now();
		if (now - local < ACTIVITY_THROTTLE_MS) return;
		local = now;
		writeSharedActivity(now);
	};
	const options = { capture: true, passive: true } as const;
	for (const type of ACTIVITY_EVENTS) {
		window.addEventListener(type, handler, options);
	}
	return {
		lastActivity: () => Math.max(local, readSharedActivity()),
		stop: () => {
			for (const type of ACTIVITY_EVENTS) {
				window.removeEventListener(type, handler, options);
			}
		},
	};
}

/**
 * App Lock v2 on the chat page. The lock itself lives on the server (per
 * device session) and on the `/lock` route; this hook only decides *when*
 * to lock and keeps an active session unlocked:
 * - with the lock on, once every tab has been idle for the chosen
 *   auto-lock time (`idleMinutes`, 1–300; pointer, key, wheel, touch,
 *   scroll, mouse move all count) → lock;
 * - every HEARTBEAT_MS, while some tab was active within that window,
 *   `POST /security/lock/heartbeat` — the server's own window is only
 *   90 s, so it locks the session by itself once beats stop. Beats go out
 *   with the lock off too, so turning it on later doesn't find the
 *   session already expired.
 * Locking calls `onLock()` at once (the page leaves for `/lock`, unmounting
 * every chat) and fires `POST /security/lock/lock` alongside, capped at
 * 5 s; /lock locks the session again on arrival anyway.
 */
export function useAppLock(opts: {
	token: string | null;
	lockEnabled: boolean | null;
	/** Auto-lock after this many idle minutes. */
	idleMinutes?: number;
	onLock: () => void;
	onSignedOut: () => void;
}) {
	const { token, lockEnabled, onLock, onSignedOut } = opts;
	const idleMs = (opts.idleMinutes ?? DEFAULT_IDLE_MINUTES) * 60_000;
	// Set the moment a lock starts — the secret vault and dialogs clear on
	// it right away.
	const [locking, setLocking] = useState(false);
	const lockingRef = useRef(false);
	const onLockRef = useRef(onLock);
	const onSignedOutRef = useRef(onSignedOut);
	useEffect(() => {
		onLockRef.current = onLock;
		onSignedOutRef.current = onSignedOut;
	}, [onLock, onSignedOut]);

	const lockNow = useCallback(() => {
		if (lockingRef.current) return;
		lockingRef.current = true;
		setLocking(true);
		if (token) {
			void lockSession(
				token,
				AbortSignal.timeout(LOCK_REQUEST_TIMEOUT_MS),
			).catch(() => {
				// Best effort; /lock re-locks on arrival and the server
				// locks an idle session on its own.
			});
		}
		onLockRef.current();
	}, [token]);

	useEffect(() => {
		if (!token) return;
		const activity = trackActivity();

		const beat = setInterval(() => {
			if (!heartbeatDue(Date.now(), activity.lastActivity(), idleMs)) return;
			sendLockHeartbeat(token).catch((err: unknown) => {
				if (!(err instanceof ApiError)) return;
				// 423: the server already considers this session locked.
				if (err.status === LOCKED_STATUS) lockNow();
				else if (err.status === 401) onSignedOutRef.current();
			});
		}, HEARTBEAT_MS);

		// Idle check (lock on only). Also run right when the tab comes
		// back, since background timers are throttled.
		const checkIdle = () => {
			if (!lockEnabled) return;
			if (isIdle(Date.now(), activity.lastActivity(), idleMs)) {
				lockNow();
			}
		};
		const idle = setInterval(checkIdle, IDLE_CHECK_MS);
		const onVisibilityChange = () => {
			if (document.visibilityState === "visible") checkIdle();
		};
		document.addEventListener("visibilitychange", onVisibilityChange);

		return () => {
			clearInterval(beat);
			clearInterval(idle);
			document.removeEventListener("visibilitychange", onVisibilityChange);
			activity.stop();
		};
	}, [token, lockEnabled, idleMs, lockNow]);

	return { locking, lockNow };
}
