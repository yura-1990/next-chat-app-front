"use client";

import { KeyRound, Lock } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { PinInput } from "@/components/PinInput";
import {
	ApiError,
	checkLockCredentials,
	type LockOutcome,
	resetLockWithPassword,
} from "@/lib/chat/lock";
import {
	describeInvalidPasscode,
	isLockNotEnabledError,
	secondsLeft,
} from "@/lib/chat/lockUi";

export const GENERIC_LOCK_ERROR = "Something went wrong — try again.";

/** How long the boxes stay green before the flow moves on. */
export const PIN_SUCCESS_MS = 280;

export function pause(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Copy for a thrown lock-request error. A 400 is the server refusing the
 * passcode's shape (never counted as an attempt) — or, from /verify and
 * /disable, "lock not enabled", whose own text is clearer.
 */
export function describeLockError(err: unknown): string {
	if (err instanceof ApiError && err.status === 400) {
		return isLockNotEnabledError(err.message)
			? "App Lock is already off."
			: describeInvalidPasscode();
	}
	return GENERIC_LOCK_ERROR;
}

/** Copy for a failed passcode / password check. */
export function describeLockOutcome(
	outcome: Exclude<LockOutcome, { ok: true }>,
	what = "passcode",
): string {
	if (outcome.reason === "wrong_passcode") {
		const left = outcome.attemptsRemaining;
		return `Wrong ${what} — ${left} ${left === 1 ? "attempt" : "attempts"} left.`;
	}
	if (outcome.reason === "locked_out") {
		return `Too many attempts — try again in ${Math.ceil(outcome.retryAfterMs / 1000)}s.`;
	}
	return "Too many attempts — please sign in again.";
}

/**
 * Seconds left of a lockout ending at `until` (epoch ms), ticking every
 * second; 0 when there is none or it has ended.
 */
export function useLockoutSeconds(until: number | null): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (until === null) return;
		setNow(Date.now());
		const timer = setInterval(() => {
			const current = Date.now();
			setNow(current);
			if (current >= until) clearInterval(timer);
		}, 1000);
		return () => clearInterval(timer);
	}, [until]);
	return until === null ? 0 : secondsLeft(until, now);
}

export function lockoutMessage(seconds: number): string {
	return `Too many attempts — try again in ${seconds}s.`;
}

/** Round accent badge on top of every lock screen/step. */
export function LockBadge({ icon }: { icon?: ReactNode }) {
	return (
		<div className="pin-dialog-icon lock-badge" aria-hidden="true">
			{icon ?? <Lock size={22} strokeWidth={2.2} />}
		</div>
	);
}

/**
 * One "enter a passcode" step: badge, title, one-line hint, the boxes
 * and an error line. Give each step its own `key` so it remounts — that
 * resets the boxes and plays the step's slide-in.
 */
export function PinStep({
	title,
	desc,
	error,
	errorKey,
	success = false,
	busy,
	lockedUntil = null,
	submitLabel = "Continue",
	onSubmit,
}: {
	title: string;
	desc: string;
	error: string | null;
	/** Bumped on every failure, so the boxes shake and clear. */
	errorKey: number;
	success?: boolean;
	busy: boolean;
	/** While a lockout runs: countdown instead of the error, boxes disabled. */
	lockedUntil?: number | null;
	submitLabel?: string;
	onSubmit: (passcode: string) => void;
}) {
	const lockout = useLockoutSeconds(lockedUntil);
	return (
		<div className="lock-step">
			<LockBadge />
			<h2 className="pin-dialog-title">{title}</h2>
			<p className="pin-dialog-desc">{desc}</p>
			<PinInput
				label={title}
				error={errorKey}
				success={success}
				disabled={busy || success || lockout > 0}
				submitLabel={submitLabel}
				onSubmit={onSubmit}
				message={lockout > 0 ? lockoutMessage(lockout) : (error ?? "")}
			/>
		</div>
	);
}

export type LockCredentials = { username: string; password: string };

/** Why a later step sent the user back to the username + password step. */
export type ForgotNotice = {
	message: string | null;
	lockedUntil: number | null;
};

/** Turns a failed reset / credential check into the account-step notice. */
export function forgotNoticeFor(
	outcome: Exclude<LockOutcome, { ok: true }>,
): ForgotNotice {
	return outcome.reason === "locked_out"
		? { message: null, lockedUntil: Date.now() + outcome.retryAfterMs }
		: {
				message: describeLockOutcome(outcome, "username or password"),
				lockedUntil: null,
			};
}

type ForgotStep = "account" | "new" | "confirm";

/**
 * Forgot passcode on /lock: username + password are checked first
 * (reset-with-password without a new passcode), then New → Repeat in the
 * boxes, then the real reset. Credentials live only in this component's
 * state and go away with it.
 */
export function ForgotPinFlow({
	token,
	onDone,
	onForceLogout,
	onCancel,
	cancelLabel = "Back",
}: {
	token: string;
	onDone: () => void;
	onForceLogout: () => void;
	onCancel: () => void;
	cancelLabel?: string;
}) {
	const [step, setStep] = useState<ForgotStep>("account");
	const [credentials, setCredentials] = useState<LockCredentials | null>(null);
	const [notice, setNotice] = useState<ForgotNotice | null>(null);
	const [noticeRun, setNoticeRun] = useState(0);
	const [newPin, setNewPin] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [errorKey, setErrorKey] = useState(0);
	const [busy, setBusy] = useState(false);
	const [success, setSuccess] = useState(false);

	function fail(message: string) {
		setError(message);
		setErrorKey((key) => key + 1);
	}

	function go(next: ForgotStep) {
		setError(null);
		setErrorKey(0);
		setSuccess(false);
		setStep(next);
	}

	function backToAccount(next: ForgotNotice | null) {
		setCredentials(null);
		setNewPin("");
		setNotice(next);
		setNoticeRun((run) => run + 1);
		go("account");
	}

	async function acceptNew(pin: string) {
		setNewPin(pin);
		setSuccess(true);
		await pause(PIN_SUCCESS_MS);
		go("confirm");
	}

	async function submit(confirmPin: string) {
		if (!credentials) return;
		if (confirmPin !== newPin) {
			setNewPin("");
			setStep("new");
			fail("Passcodes don't match — enter the new passcode again.");
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const outcome = await resetLockWithPassword(
				token,
				credentials.username,
				credentials.password,
				newPin,
			);
			if (outcome.ok) {
				setSuccess(true);
				await pause(PIN_SUCCESS_MS);
				onDone();
				return;
			}
			if (outcome.reason === "force_logout") {
				onForceLogout();
				return;
			}
			backToAccount(forgotNoticeFor(outcome));
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				// The device session is gone server-side — sign in again.
				onForceLogout();
				return;
			}
			setNewPin("");
			// 400: the new passcode was refused — ask for it again.
			setStep("new");
			fail(describeLockError(err));
		} finally {
			setBusy(false);
		}
	}

	if (step === "account" || !credentials) {
		return (
			<ForgotAccountStep
				key={`account-${noticeRun}`}
				token={token}
				notice={notice}
				cancelLabel={cancelLabel}
				onCancel={onCancel}
				onForceLogout={onForceLogout}
				onVerified={(verified) => {
					setCredentials(verified);
					setNotice(null);
					go("new");
				}}
			/>
		);
	}

	return (
		<>
			{step === "new" ? (
				<PinStep
					key="new"
					title="New passcode"
					desc="Enter a new passcode"
					error={error}
					errorKey={errorKey}
					success={success}
					busy={busy}
					onSubmit={(pin) => void acceptNew(pin)}
				/>
			) : (
				<PinStep
					key="confirm"
					title="Repeat passcode"
					desc="Enter the new passcode again"
					error={error}
					errorKey={errorKey}
					success={success}
					busy={busy}
					submitLabel="Save"
					onSubmit={(pin) => void submit(pin)}
				/>
			)}
			<div className="pin-dialog-actions lock-single-action">
				<button
					type="button"
					className="pin-dialog-cancel"
					onClick={() => backToAccount(null)}
				>
					Back
				</button>
			</div>
		</>
	);
}

/**
 * Forgot passcode, first step: the account's username + password stand
 * in for the old passcode and are checked right here (reset-with-password
 * without a new passcode — changes nothing). Wrong credentials show
 * attempts left; a lockout shows a countdown and disables Continue.
 * `onVerified` hands the checked credentials to the next step.
 */
export function ForgotAccountStep({
	token,
	notice = null,
	cancelLabel = "Back",
	onCancel,
	onForceLogout,
	onVerified,
}: {
	token: string;
	/** Set when a later step failed and sent the user back here. */
	notice?: ForgotNotice | null;
	cancelLabel?: string;
	onCancel: () => void;
	onForceLogout: () => void;
	onVerified: (credentials: LockCredentials) => void;
}) {
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(notice?.message ?? null);
	const [lockedUntil, setLockedUntil] = useState<number | null>(
		notice?.lockedUntil ?? null,
	);
	const [busy, setBusy] = useState(false);
	const lockout = useLockoutSeconds(lockedUntil);
	const locked = lockout > 0;

	async function verify() {
		if (busy || locked) return;
		const name = username.trim();
		if (!name || !password) {
			setError("Enter your username and password.");
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const outcome = await checkLockCredentials(token, name, password);
			if (outcome.ok) {
				onVerified({ username: name, password });
				return;
			}
			if (outcome.reason === "force_logout") {
				onForceLogout();
				return;
			}
			const next = forgotNoticeFor(outcome);
			setPassword("");
			setError(next.message);
			setLockedUntil(next.lockedUntil);
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				onForceLogout();
				return;
			}
			setError(describeLockError(err));
		} finally {
			setBusy(false);
		}
	}

	return (
		<form
			className="lock-step lock-forgot-form"
			onSubmit={(event) => {
				event.preventDefault();
				void verify();
			}}
		>
			<LockBadge icon={<KeyRound size={22} strokeWidth={2.2} />} />
			<h2 className="pin-dialog-title">Forgot passcode?</h2>
			<p className="pin-dialog-desc">
				Sign in with your account to set a new passcode.
			</p>
			<div className="auth-field">
				<label htmlFor="lock-forgot-username">Username</label>
				<input
					id="lock-forgot-username"
					autoComplete="username"
					value={username}
					disabled={busy}
					onChange={(event) => setUsername(event.target.value)}
					// biome-ignore lint/a11y/noAutofocus: first field of a step the user just opened
					autoFocus
				/>
			</div>
			<div className="auth-field">
				<label htmlFor="lock-forgot-password">Password</label>
				<input
					id="lock-forgot-password"
					type="password"
					autoComplete="current-password"
					value={password}
					disabled={busy}
					onChange={(event) => setPassword(event.target.value)}
				/>
			</div>
			<p className="lock-step-error" role="alert">
				{locked ? lockoutMessage(lockout) : (error ?? "")}
			</p>
			<div className="pin-dialog-actions">
				<button type="button" className="pin-dialog-cancel" onClick={onCancel}>
					{cancelLabel}
				</button>
				<button
					type="submit"
					className="pin-dialog-confirm"
					disabled={busy || locked}
				>
					{busy ? "Checking…" : "Continue"}
				</button>
			</div>
		</form>
	);
}
