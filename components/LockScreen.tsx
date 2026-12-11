"use client";

import { useEffect, useRef, useState } from "react";
import type { LockOutcome } from "@/lib/chat/lock";

type Props = {
	attemptsRemaining: number | null;
	lockedUntil: number | null;
	onSubmit: (passcode: string) => Promise<LockOutcome>;
	onForgotPasscode: () => void;
};

const LOCK_DIGIT_SLOTS = [0, 1, 2, 3] as const;

const TAMPER_WARNING =
	"Stop — pasting code here or modifying this page won't unlock anything, it only runs in your own browser.";

export function LockScreen({
	attemptsRemaining,
	lockedUntil,
	onSubmit,
	onForgotPasscode,
}: Props) {
	const [passcode, setPasscode] = useState("");
	const [shake, setShake] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [now, setNow] = useState(() => Date.now());
	const rootRef = useRef<HTMLDivElement | null>(null);
	const inputRef = useRef<HTMLInputElement | null>(null);
	const [tamperWarning, setTamperWarning] = useState(false);

	useEffect(() => {
		inputRef.current?.focus();
	}, []);

	const lockedOut = lockedUntil !== null && lockedUntil > now;

	useEffect(() => {
		if (!lockedOut) return;
		const interval = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(interval);
	}, [lockedOut]);

	useEffect(() => {
		console.log(
			"%c%s",
			"color:#c4453c;font-size:14px;font-weight:bold;",
			TAMPER_WARNING,
		);
	}, []);

	useEffect(() => {
		const root = rootRef.current;
		if (!root) return;
		const observer = new MutationObserver((mutations) => {
			if (mutations.some((m) => m.removedNodes.length > 0)) {
				setTamperWarning(true);
			}
		});
		observer.observe(root, { childList: true });
		return () => observer.disconnect();
	}, []);

	async function submit(nextPasscode: string) {
		setSubmitting(true);
		try {
			const outcome = await onSubmit(nextPasscode);
			if (outcome.ok) {
				setPasscode("");
			} else if (outcome.reason === "wrong_passcode") {
				setPasscode("");
				setShake(true);
				setTimeout(() => setShake(false), 400);
			}
		} finally {
			setSubmitting(false);
		}
	}

	function onChange(value: string) {
		const digits = value.replace(/\D/g, "").slice(0, 4);
		setPasscode(digits);
		if (digits.length === 4 && !submitting) {
			void submit(digits);
		}
	}

	const retrySeconds = lockedOut
		? Math.max(0, Math.ceil(((lockedUntil ?? 0) - now) / 1000))
		: 0;

	return (
		<main className="lock-screen" ref={rootRef}>
			<div className="lock-card">
				<h1 className="lock-heading">Locked</h1>
				<p className="lock-subheading">Enter your passcode to continue</p>
				<div className={`lock-digits${shake ? " lock-digits-shake" : ""}`}>
					{LOCK_DIGIT_SLOTS.map((slot) => (
						<div
							key={slot}
							className={`lock-digit${slot < passcode.length ? " lock-digit-filled" : ""}`}
						/>
					))}
				</div>
				<input
					ref={inputRef}
					className="lock-hidden-input"
					inputMode="numeric"
					maxLength={4}
					value={passcode}
					disabled={lockedOut || submitting}
					onChange={(event) => onChange(event.target.value)}
				/>
				{lockedOut ? (
					<p className="lock-status">
						Locked out — try again in {retrySeconds}s
					</p>
				) : attemptsRemaining !== null ? (
					<p className="lock-status">{attemptsRemaining} attempts left</p>
				) : null}
				{tamperWarning ? (
					<p className="lock-tamper-toast">{TAMPER_WARNING}</p>
				) : null}
				<button
					type="button"
					className="lock-forgot"
					onClick={onForgotPasscode}
				>
					Forgot passcode?
				</button>
			</div>
		</main>
	);
}
