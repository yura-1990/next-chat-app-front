"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type LockOutcome, verifyLock } from "@/lib/chat/lock";

export const IDLE_LOCK_MS = 60_000;

export function useAppLock(opts: {
	token: string | null;
	lockEnabled: boolean;
	onForceLogout: () => void;
}) {
	const { token, lockEnabled, onForceLogout } = opts;
	const [locked, setLocked] = useState(lockEnabled);
	const [attemptsRemaining, setAttemptsRemaining] = useState<number | null>(
		null,
	);
	const [lockedUntil, setLockedUntil] = useState<number | null>(null);
	const hiddenAtRef = useRef<number | null>(null);

	useEffect(() => {
		setLocked(lockEnabled);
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
		},
		[token, onForceLogout],
	);

	return { locked, attemptsRemaining, lockedUntil, verify };
}
