"use client";

import { useEffect, useRef, useState } from "react";
import type { LockOutcome } from "@/lib/chat/lock";

type Props = {
	attemptsRemaining: number | null;
	lockedUntil: number | null;
	onSubmit: (passcode: string) => Promise<LockOutcome>;
	onForgotPasscode: () => void;
	onLogout: () => void;
};

const LOCK_DIGIT_SLOTS = [0, 1, 2, 3] as const;

const TAMPER_WARNING =
	"Stop — pasting code here or modifying this page won't unlock anything, it only runs in your own browser.";

export function LockScreen({
	attemptsRemaining,
	lockedUntil,
	onSubmit,
	onForgotPasscode,
	onLogout,
}: Props) {
	const [passcode, setPasscode] = useState("");
	const [shake, setShake] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [now, setNow] = useState(() => Date.now());
	const rootRef = useRef<HTMLDivElement | null>(null);
	const inputRef = useRef<HTMLInputElement | null>(null);
	const [tamperWarning, setTamperWarning] = useState(false);

	const lockedOut = lockedUntil !== null && lockedUntil > now;

	// Refocus whenever the input becomes interactive again — covers the
	// initial mount, right after a submit resolves, and the moment a
	// lockout countdown ends. A `disabled` input instead of this would
	// drop focus to `<body>` on every submit and never get it back.
	useEffect(() => {
		if (!lockedOut && !submitting) {
			inputRef.current?.focus();
		}
	}, [lockedOut, submitting]);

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
		setSubmitError(null);
		try {
			const outcome = await onSubmit(nextPasscode);
			if (outcome.ok) {
				setPasscode("");
			} else if (outcome.reason === "wrong_passcode") {
				setPasscode("");
				setShake(true);
				setTimeout(() => setShake(false), 400);
			} else {
				setPasscode("");
			}
		} catch {
			setPasscode("");
			setSubmitError("Couldn't verify — try again.");
		} finally {
			setSubmitting(false);
		}
	}

	function onChange(value: string) {
		if (lockedOut || submitting) return;
		const digits = value.replace(/\D/g, "").slice(0, 4);
		setPasscode(digits);
		if (digits.length === 4) {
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
				<label
					htmlFor="lock-passcode-input"
					aria-label="Passcode"
					className={`lock-digits${shake ? " lock-digits-shake" : ""}`}
				>
					{LOCK_DIGIT_SLOTS.map((slot) => (
						<div
							key={slot}
							className={`lock-digit${slot < passcode.length ? " lock-digit-filled" : ""}`}
						/>
					))}
				</label>
				<input
					ref={inputRef}
					id="lock-passcode-input"
					className="lock-hidden-input"
					inputMode="numeric"
					maxLength={4}
					value={passcode}
					readOnly={lockedOut || submitting}
					onChange={(event) => onChange(event.target.value)}
				/>
				{lockedOut ? (
					<p className="lock-status">
						Locked out — try again in {retrySeconds}s
					</p>
				) : attemptsRemaining !== null ? (
					<p className="lock-status">{attemptsRemaining} attempts left</p>
				) : null}
				{submitError ? <p className="lock-status">{submitError}</p> : null}
				{tamperWarning ? (
					<p className="lock-tamper-toast">{TAMPER_WARNING}</p>
				) : null}
				<div className="lock-actions">
					<button
						type="button"
						className="lock-forgot"
						onClick={onForgotPasscode}
					>
						Forgot passcode?
					</button>
					<button type="button" className="lock-forgot" onClick={onLogout}>
						Log out
					</button>
				</div>
			</div>
		</main>
	);
}
