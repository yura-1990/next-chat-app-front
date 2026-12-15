"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, lockSession, sendLockHeartbeat } from "@/lib/chat/lock";
import { LOCKED_STATUS } from "@/lib/chat/lockSignal";

export const IDLE_LOCK_MS = 60_000;
export const HEARTBEAT_MS = 30_000;
/** Activity is reported at most this often (mousemove/scroll fire a lot). */
const ACTIVITY_THROTTLE_MS = 1_000;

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

/** Calls `onActivity` (throttled) on any user activity; returns the remover. */
function watchActivity(onActivity: () => void): () => void {
	let last = 0;
	const handler = () => {
		const now = Date.now();
		if (now - last < ACTIVITY_THROTTLE_MS) return;
		last = now;
		onActivity();
	};
	const options = { capture: true, passive: true } as const;
	for (const type of ACTIVITY_EVENTS) {
		window.addEventListener(type, handler, options);
	}
	return () => {
		for (const type of ACTIVITY_EVENTS) {
			window.removeEventListener(type, handler, options);
		}
	};
}

/**
 * App Lock v2 on the chat page. The lock itself lives on the server (per
 * device session) and on the `/lock` route; this hook only decides *when*
 * to lock and keeps an active session unlocked:
 * - idle for IDLE_LOCK_MS, or the tab hidden longer than that → lock;
 * - every HEARTBEAT_MS, if the user did anything (pointer, key, wheel,
 *   touch, scroll, mouse move) since the
 *   last beat, `POST /security/lock/heartbeat` — the server locks the
 *   session by itself once beats stop.
 * Locking = `POST /security/lock/lock`, then `onLock()` (the page leaves
 * for `/lock`, unmounting every chat). Heartbeats go out with the lock off
 * too, so turning it on later doesn't find the session already expired.
 * A 401 from either call means the device session is gone: `onSignedOut`.
 */
export function useAppLock(opts: {
	token: string | null;
	lockEnabled: boolean | null;
	onLock: () => void;
	onSignedOut: () => void;
}) {
	const { token, lockEnabled, onLock, onSignedOut } = opts;
	// Set the moment a lock starts, before the request resolves — the
	// secret vault and dialogs clear on it right away.
	const [locking, setLocking] = useState(false);
	const lockingRef = useRef(false);
	const onLockRef = useRef(onLock);
	const onSignedOutRef = useRef(onSignedOut);
	useEffect(() => {
		onLockRef.current = onLock;
		onSignedOutRef.current = onSignedOut;
	}, [onLock, onSignedOut]);

	const lockNow = useCallback(async () => {
		if (lockingRef.current) return;
		lockingRef.current = true;
		setLocking(true);
		try {
			if (token) await lockSession(token);
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				onSignedOutRef.current();
				return;
			}
			// Otherwise best effort: /lock locks the session again on
			// arrival, and the server locks an idle session on its own.
		}
		onLockRef.current();
	}, [token]);

	// Heartbeat: only after user activity since the previous beat.
	useEffect(() => {
		if (!token) return;
		// The first beat after load counts as active — the page was just
		// opened, and with the lock off nothing else keeps the session warm.
		let active = true;
		const stopWatching = watchActivity(() => {
			active = true;
		});
		const beat = setInterval(() => {
			if (!active) return;
			active = false;
			sendLockHeartbeat(token).catch((err: unknown) => {
				if (!(err instanceof ApiError)) return;
				// 423: the server already considers this session locked.
				if (err.status === LOCKED_STATUS) void lockNow();
				else if (err.status === 401) onSignedOutRef.current();
			});
		}, HEARTBEAT_MS);
		return () => {
			clearInterval(beat);
			stopWatching();
		};
	}, [token, lockNow]);

	// Idle timer + hidden-tab timer (only with the lock on).
	useEffect(() => {
		if (!lockEnabled || !token) return;
		let idleTimer: ReturnType<typeof setTimeout> | null = null;
		let hiddenAt: number | null = null;
		const resetIdle = () => {
			if (idleTimer) clearTimeout(idleTimer);
			idleTimer = setTimeout(() => void lockNow(), IDLE_LOCK_MS);
		};
		const onVisibilityChange = () => {
			if (document.visibilityState === "hidden") {
				hiddenAt = Date.now();
				return;
			}
			const since = hiddenAt;
			hiddenAt = null;
			if (since !== null && Date.now() - since > IDLE_LOCK_MS) {
				void lockNow();
			}
		};
		resetIdle();
		const stopWatching = watchActivity(resetIdle);
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			if (idleTimer) clearTimeout(idleTimer);
			stopWatching();
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, [lockEnabled, token, lockNow]);

	return { locking, lockNow };
}
