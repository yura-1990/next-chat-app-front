"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type LockOutcome, verifyLock } from "@/lib/chat/lock";

export const IDLE_LOCK_MS = 60_000;

export function useAppLock(opts: {
	token: string | null;
	// `null` means "not known yet" (the first `/me` hasn't resolved) —
	// treated as locked, same as `true`, so a fresh load never flashes
	// the app open before the real value is in.
	lockEnabled: boolean | null;
	onForceLogout: () => void;
}) {
	const { token, lockEnabled, onForceLogout } = opts;
	const [locked, setLocked] = useState(lockEnabled ?? true);
	const [attemptsRemaining, setAttemptsRemaining] = useState<number | null>(
		null,
	);
	const [lockedUntil, setLockedUntil] = useState<number | null>(null);
	const hiddenAtRef = useRef<number | null>(null);
	const resolvedOnceRef = useRef(false);

	useEffect(() => {
		if (lockEnabled === null) return;
		if (!resolvedOnceRef.current) {
			// First time the server's real value is known — adopt it
			// outright (covers both "it was true all along" and "it was
			// actually false", unlocking the fail-closed default).
			resolvedOnceRef.current = true;
			setLocked(lockEnabled);
			return;
		}
		if (!lockEnabled) {
			setLocked(false);
			return;
		}
		// Already resolved once, and lockEnabled just flipped true (the
		// user turned the lock on this session) — don't yank them straight
		// into the lock screen they just set a passcode in.
	}, [lockEnabled]);

	useEffect(() => {
		if (!lockEnabled) return;
		let timer: ReturnType<typeof setTimeout> | null = null;
		const resetTimer = () => {
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => {
				setLocked(true);
			}, IDLE_LOCK_MS);
		};
		resetTimer();
		window.addEventListener("pointerdown", resetTimer);
		window.addEventListener("keydown", resetTimer);
		return () => {
			if (timer) clearTimeout(timer);
			window.removeEventListener("pointerdown", resetTimer);
			window.removeEventListener("keydown", resetTimer);
		};
	}, [lockEnabled]);

	useEffect(() => {
		if (!lockEnabled) return;
		const onVisibilityChange = () => {
			if (document.visibilityState === "hidden") {
				hiddenAtRef.current = Date.now();
				return;
			}
			const hiddenAt = hiddenAtRef.current;
			hiddenAtRef.current = null;
			if (hiddenAt !== null && Date.now() - hiddenAt > IDLE_LOCK_MS) {
				setLocked(true);
			}
		};
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () =>
			document.removeEventListener("visibilitychange", onVisibilityChange);
	}, [lockEnabled]);

	const verify = useCallback(
		async (passcode: string): Promise<LockOutcome> => {
			try {
				const outcome = await verifyLock(token ?? "", passcode);
				if (outcome.ok) {
					setLocked(false);
					setAttemptsRemaining(null);
					setLockedUntil(null);
				} else if (outcome.reason === "wrong_passcode") {
					setAttemptsRemaining(outcome.attemptsRemaining);
				} else if (outcome.reason === "force_logout") {
					onForceLogout();
				} else {
					setLockedUntil(Date.now() + outcome.retryAfterMs);
				}
				return outcome;
			} catch (err) {
				if (err instanceof ApiError && err.status === 400) {
					// The lock was turned off server-side (another tab or
					// device) while this one was still showing the lock
					// screen — nothing left to verify against, so let the
					// user back in rather than leave them stuck here.
					setLocked(false);
					return { ok: true };
				}
				throw err;
			}
		},
		[token, onForceLogout],
	);

	return { locked, attemptsRemaining, lockedUntil, verify };
}
