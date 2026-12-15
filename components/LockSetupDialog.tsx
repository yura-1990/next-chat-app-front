"use client";

import { ArrowLeft, Lock, Minus, Plus } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
	describeLockError,
	describeLockOutcome,
	ForgotAccountStep,
	GENERIC_LOCK_ERROR,
	LockBadge,
	lockoutMessage,
	useLockoutSeconds,
} from "@/components/LockPinSteps";
import { MaskedPasscodeField } from "@/components/MaskedPasscodeField";
import {
	ApiError,
	disableLock,
	resetLockWithPassword,
	setLockIdleMinutes,
	setupLock,
} from "@/lib/chat/lock";
import {
	canSubmitPasscode,
	clampIdleMinutes,
	describeInvalidPasscode,
	IDLE_MINUTES_MAX,
	IDLE_MINUTES_MIN,
	validatePasscodePair,
} from "@/lib/chat/lockUi";

type Props = {
	token: string;
	lockEnabled: boolean;
	/** Current auto-lock time, idle minutes. */
	idleMinutes: number;
	onChanged: (lockEnabled: boolean) => void;
	onForceLogout: () => void;
	onClose: () => void;
};

/**
 * Which screen the dialog shows:
 * - `set`:      Passcode + Repeat passcode on one screen → POST setup
 *               (lock off), or → POST reset-with-password (after Forgot)
 * - `autolock`: right after turning the lock on — the auto-lock timer
 * - `on`:       App Lock switch (on) + auto-lock row
 * - `off`:      switch flipped off — current passcode → POST disable
 * - `forgot`:   username + password, then `set` in reset mode
 */
type View = "set" | "autolock" | "on" | "off" | "forgot";

export function LockSetupDialog({
	token,
	lockEnabled,
	idleMinutes,
	onChanged,
	onForceLogout,
	onClose,
}: Props) {
	const [view, setView] = useState<View>(lockEnabled ? "on" : "set");
	// Account credentials from the Forgot step, sent with the new passcode.
	const [credentials, setCredentials] = useState<{
		username: string;
		password: string;
	} | null>(null);
	// The off → set transition after a disable shows this note.
	const [justTurnedOff, setJustTurnedOff] = useState(false);
	// Why the reset sent the user back to the username + password step.
	const [forgotNotice, setForgotNotice] = useState<{
		message: string | null;
		lockedUntil: number | null;
	} | null>(null);

	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") onClose();
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	let body: ReactNode;
	if (view === "set") {
		body = (
			<SetPasscodeScreen
				key={credentials ? "reset" : "setup"}
				mode={credentials ? "reset" : "setup"}
				note={justTurnedOff ? "App Lock is off." : null}
				onSubmit={async (passcode) => {
					if (credentials) {
						const outcome = await resetLockWithPassword(
							token,
							credentials.username,
							credentials.password,
							passcode,
						);
						if (!outcome.ok) {
							if (outcome.reason === "force_logout") {
								onForceLogout();
								return { done: true };
							}
							// Wrong username/password or lockout: back to that step.
							setForgotNotice(
								outcome.reason === "locked_out"
									? {
											message: null,
											lockedUntil: Date.now() + outcome.retryAfterMs,
										}
									: {
											message: describeLockOutcome(
												outcome,
												"username or password",
											),
											lockedUntil: null,
										},
							);
							setView("forgot");
							return { done: true };
						}
						setCredentials(null);
						onChanged(true);
						setView("on");
						return { done: true };
					}
					const outcome = await setupLock(token, passcode);
					if (!outcome.ok) {
						if (outcome.reason === "force_logout") {
							onForceLogout();
							return { done: true };
						}
						return { error: describeLockOutcome(outcome) };
					}
					onChanged(true);
					setView("autolock");
					return { done: true };
				}}
				onForceLogout={onForceLogout}
				onBack={
					credentials
						? () => {
								setCredentials(null);
								setView("on");
							}
						: undefined
				}
				onCancel={onClose}
			/>
		);
	} else if (view === "autolock") {
		body = (
			<div className="lock-step" key="autolock">
				<LockBadge />
				<h2 className="pin-dialog-title">App Lock is on</h2>
				<p className="pin-dialog-desc">
					Choose when Connect locks itself while you're away.
				</p>
				<AutoLockRow
					token={token}
					idleMinutes={idleMinutes}
					onSaved={() => onChanged(true)}
					onForceLogout={onForceLogout}
				/>
				<div className="pin-dialog-actions lock-single-action">
					<button
						type="button"
						className="pin-dialog-confirm"
						onClick={onClose}
					>
						Done
					</button>
				</div>
			</div>
		);
	} else if (view === "on") {
		body = (
			<div className="lock-step" key="on">
				<LockBadge />
				<h2 className="pin-dialog-title">App Lock</h2>
				<div className="lock-info-actions">
					<button
						type="button"
						role="switch"
						aria-checked={true}
						className="pin-dialog-option is-on"
						onClick={() => setView("off")}
					>
						<span className="pin-dialog-option-text">
							<span className="pin-dialog-option-title">App Lock</span>
							<span className="pin-dialog-option-sub">
								A passcode is needed to open Connect
							</span>
						</span>
						<span className="pin-dialog-switch" aria-hidden="true">
							<span className="pin-dialog-knob" />
						</span>
					</button>
					<AutoLockRow
						token={token}
						idleMinutes={idleMinutes}
						onSaved={() => onChanged(true)}
						onForceLogout={onForceLogout}
					/>
				</div>
				<div className="pin-dialog-actions lock-single-action">
					<button type="button" className="pin-dialog-cancel" onClick={onClose}>
						Close
					</button>
				</div>
			</div>
		);
	} else if (view === "off") {
		body = (
			<TurnOffScreen
				token={token}
				onBack={() => setView("on")}
				onForgot={() => setView("forgot")}
				onForceLogout={onForceLogout}
				onDone={() => {
					onChanged(false);
					setJustTurnedOff(true);
					setView("set");
				}}
			/>
		);
	} else {
		body = (
			<ForgotScreen
				key={
					forgotNotice
						? `notice-${forgotNotice.lockedUntil ?? forgotNotice.message}`
						: "fresh"
				}
				initial={credentials}
				notice={forgotNotice}
				onBack={() => {
					setCredentials(null);
					setForgotNotice(null);
					setView("on");
				}}
				onContinue={(creds) => {
					setForgotNotice(null);
					setCredentials(creds);
					setView("set");
				}}
			/>
		);
	}

	return (
		<div className="modal-overlay pin-dialog-overlay">
			<div
				className="modal-card pin-dialog lock-dialog"
				role="dialog"
				aria-modal="true"
				aria-label="App Lock"
			>
				{body}
			</div>
		</div>
	);
}

type SetResult = { done: true } | { error: string; done?: undefined };

/**
 * Passcode + Repeat passcode, both visible at once, `* * * _` fields with
 * one eye toggle for both. Enter in the first moves to the second; Enter
 * in the second (or the button) submits.
 */
function SetPasscodeScreen({
	mode,
	note,
	onSubmit,
	onForceLogout,
	onBack,
	onCancel,
}: {
	mode: "setup" | "reset";
	note: string | null;
	onSubmit: (passcode: string) => Promise<SetResult>;
	onForceLogout: () => void;
	onBack?: () => void;
	onCancel: () => void;
}) {
	const [first, setFirst] = useState("");
	const [repeat, setRepeat] = useState("");
	const [reveal, setReveal] = useState(false);
	const [firstError, setFirstError] = useState<string | null>(null);
	const [repeatError, setRepeatError] = useState<string | null>(null);
	const [firstKey, setFirstKey] = useState(0);
	const [repeatKey, setRepeatKey] = useState(0);
	const [busy, setBusy] = useState(false);
	const firstRef = useRef<HTMLInputElement>(null);
	const repeatRef = useRef<HTMLInputElement>(null);

	function flagFirst(message: string) {
		setFirstError(message);
		setFirstKey((key) => key + 1);
		firstRef.current?.focus();
	}

	async function submit() {
		if (busy) return;
		const problem = validatePasscodePair(first, repeat);
		if (problem && "first" in problem) {
			flagFirst(problem.first);
			return;
		}
		if (problem) {
			setRepeatError(problem.repeat);
			setRepeatKey((key) => key + 1);
			setRepeat("");
			repeatRef.current?.focus();
			return;
		}
		setBusy(true);
		try {
			const result = await onSubmit(first);
			if (!result.done) flagFirst(result.error);
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				onForceLogout();
				return;
			}
			// 400: the server refused the passcode's shape (not counted).
			flagFirst(describeLockError(err));
		} finally {
			setBusy(false);
		}
	}

	return (
		<form
			className="lock-step lock-set-form"
			onSubmit={(event) => {
				event.preventDefault();
				void submit();
			}}
		>
			{onBack ? (
				<button
					type="button"
					className="icon-button lock-dialog-back"
					onClick={onBack}
					aria-label="Back"
				>
					<ArrowLeft size={18} />
				</button>
			) : null}
			<LockBadge />
			<h2 className="pin-dialog-title">
				{mode === "reset" ? "New passcode" : "Set passcode"}
			</h2>
			<p className="pin-dialog-desc">
				{note ? `${note} ` : ""}
				{mode === "reset"
					? "Choose a new passcode, 4–32 characters."
					: "Lock Connect with a passcode of 4–32 characters."}
			</p>
			<label className="lock-field-label" htmlFor="lock-set-first">
				Passcode
			</label>
			<MaskedPasscodeField
				id="lock-set-first"
				inputRef={firstRef}
				label="Passcode"
				value={first}
				onChange={(value) => {
					setFirst(value);
					setFirstError(null);
				}}
				onEnter={() => {
					if (!canSubmitPasscode(first)) {
						flagFirst(describeInvalidPasscode());
						return;
					}
					repeatRef.current?.focus();
				}}
				reveal={reveal}
				onToggleReveal={() => setReveal((value) => !value)}
				message={firstError}
				errorKey={firstKey}
				disabled={busy}
				autoFocus
			/>
			<label className="lock-field-label" htmlFor="lock-set-repeat">
				Repeat passcode
			</label>
			<MaskedPasscodeField
				id="lock-set-repeat"
				inputRef={repeatRef}
				label="Repeat passcode"
				value={repeat}
				onChange={(value) => {
					setRepeat(value);
					setRepeatError(null);
				}}
				onEnter={() => void submit()}
				reveal={reveal}
				onToggleReveal={() => setReveal((value) => !value)}
				message={repeatError}
				errorKey={repeatKey}
				disabled={busy}
			/>
			<div className="pin-dialog-actions">
				<button
					type="button"
					className="pin-dialog-cancel"
					onClick={onBack ?? onCancel}
				>
					{onBack ? "Back" : "Cancel"}
				</button>
				<button type="submit" className="pin-dialog-confirm" disabled={busy}>
					<Lock size={15} strokeWidth={2.4} aria-hidden="true" />
					{busy ? "Saving…" : mode === "reset" ? "Save" : "Turn on"}
				</button>
			</div>
		</form>
	);
}

/** Switch flipped off: current passcode → POST disable. */
function TurnOffScreen({
	token,
	onBack,
	onForgot,
	onForceLogout,
	onDone,
}: {
	token: string;
	onBack: () => void;
	onForgot: () => void;
	onForceLogout: () => void;
	onDone: () => void;
}) {
	const [value, setValue] = useState("");
	const [reveal, setReveal] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [errorKey, setErrorKey] = useState(0);
	const [busy, setBusy] = useState(false);
	const [lockedUntil, setLockedUntil] = useState<number | null>(null);
	const lockout = useLockoutSeconds(lockedUntil);
	const inputRef = useRef<HTMLInputElement>(null);

	function fail(message: string | null) {
		setError(message);
		setErrorKey((key) => key + 1);
		setValue("");
	}

	// Back in the field once a lockout ends.
	useEffect(() => {
		if (lockout === 0 && lockedUntil !== null) inputRef.current?.focus();
	}, [lockout, lockedUntil]);

	async function submit() {
		if (busy || lockout > 0) return;
		if (!canSubmitPasscode(value)) {
			fail(describeInvalidPasscode());
			return;
		}
		setBusy(true);
		try {
			const outcome = await disableLock(token, value);
			if (outcome.ok) {
				onDone();
				return;
			}
			if (outcome.reason === "force_logout") {
				onForceLogout();
				return;
			}
			if (outcome.reason === "locked_out") {
				setLockedUntil(Date.now() + outcome.retryAfterMs);
				fail(null);
				return;
			}
			fail(describeLockOutcome(outcome));
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				onForceLogout();
				return;
			}
			fail(describeLockError(err));
		} finally {
			setBusy(false);
		}
	}

	return (
		<form
			className="lock-step lock-set-form"
			onSubmit={(event) => {
				event.preventDefault();
				void submit();
			}}
		>
			<button
				type="button"
				className="icon-button lock-dialog-back"
				onClick={onBack}
				aria-label="Back"
			>
				<ArrowLeft size={18} />
			</button>
			<LockBadge />
			<h2 className="pin-dialog-title">Enter passcode</h2>
			<p className="pin-dialog-desc">
				Enter your passcode to turn App Lock off.
			</p>
			<MaskedPasscodeField
				inputRef={inputRef}
				label="Passcode"
				value={value}
				onChange={(next) => {
					setValue(next);
					setError(null);
				}}
				onEnter={() => void submit()}
				reveal={reveal}
				onToggleReveal={() => setReveal((on) => !on)}
				message={lockout > 0 ? lockoutMessage(lockout) : error}
				errorKey={errorKey}
				disabled={busy || lockout > 0}
				autoFocus
			/>
			<button
				type="button"
				className="lock-link lock-forgot-link"
				onClick={onForgot}
			>
				Forgot passcode?
			</button>
			<div className="pin-dialog-actions">
				<button type="button" className="pin-dialog-cancel" onClick={onBack}>
					Cancel
				</button>
				<button
					type="submit"
					className="pin-dialog-confirm is-danger"
					disabled={busy || lockout > 0}
				>
					{busy ? "Turning off…" : "Turn off"}
				</button>
			</div>
		</form>
	);
}

/** Forgot passcode, step 1: username + password (checked with the reset). */
function ForgotScreen({
	initial,
	notice,
	onBack,
	onContinue,
}: {
	initial: { username: string; password: string } | null;
	notice: { message: string | null; lockedUntil: number | null } | null;
	onBack: () => void;
	onContinue: (credentials: { username: string; password: string }) => void;
}) {
	const [username, setUsername] = useState(initial?.username ?? "");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(notice?.message ?? null);
	const lockout = useLockoutSeconds(notice?.lockedUntil ?? null);
	return (
		<ForgotAccountStep
			username={username}
			password={password}
			onUsername={setUsername}
			onPassword={setPassword}
			message={lockout > 0 ? lockoutMessage(lockout) : error}
			locked={lockout > 0}
			onCancel={onBack}
			onContinue={() => {
				if (!username.trim() || !password) {
					setError("Enter your username and password.");
					return;
				}
				onContinue({ username: username.trim(), password });
			}}
		/>
	);
}

/**
 * "Auto-lock after N min" with − / + steppers and Save
 * (`PATCH /security/lock/settings`). A 423 (locked meanwhile) already sends
 * the page to /lock via lockSignal.
 */
function AutoLockRow({
	token,
	idleMinutes,
	onSaved,
	onForceLogout,
}: {
	token: string;
	idleMinutes: number;
	onSaved: () => void;
	onForceLogout: () => void;
}) {
	const [draft, setDraft] = useState(String(idleMinutes));
	const [saved, setSaved] = useState(idleMinutes);
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState<string | null>(null);

	const parsed = Number(draft);
	const valid =
		draft.trim() !== "" &&
		Number.isInteger(parsed) &&
		parsed >= IDLE_MINUTES_MIN &&
		parsed <= IDLE_MINUTES_MAX;

	function step(delta: number) {
		const base = Number.isFinite(parsed) ? parsed : saved;
		setDraft(String(clampIdleMinutes(base + delta)));
		setMessage(null);
	}

	async function save() {
		if (!valid) return;
		setBusy(true);
		setMessage(null);
		try {
			await setLockIdleMinutes(token, parsed);
			setSaved(parsed);
			setMessage("Saved");
			onSaved();
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				onForceLogout();
				return;
			}
			setMessage(
				err instanceof ApiError && err.status === 400
					? `Choose ${IDLE_MINUTES_MIN}–${IDLE_MINUTES_MAX} minutes.`
					: GENERIC_LOCK_ERROR,
			);
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="lock-autolock">
			<label className="lock-autolock-label" htmlFor="lock-autolock-minutes">
				Auto-lock after
			</label>
			<div className="lock-autolock-controls">
				<button
					type="button"
					className="lock-autolock-step"
					onClick={() => step(-1)}
					disabled={busy || (valid && parsed <= IDLE_MINUTES_MIN)}
					aria-label="One minute less"
				>
					<Minus size={14} />
				</button>
				<input
					id="lock-autolock-minutes"
					className="lock-autolock-input"
					type="number"
					inputMode="numeric"
					min={IDLE_MINUTES_MIN}
					max={IDLE_MINUTES_MAX}
					step={1}
					value={draft}
					onChange={(event) => {
						setDraft(event.target.value);
						setMessage(null);
					}}
					onKeyDown={(event) => {
						if (event.key === "Enter") void save();
					}}
				/>
				<span className="lock-autolock-unit">min</span>
				<button
					type="button"
					className="lock-autolock-step"
					onClick={() => step(1)}
					disabled={busy || (valid && parsed >= IDLE_MINUTES_MAX)}
					aria-label="One minute more"
				>
					<Plus size={14} />
				</button>
				<button
					type="button"
					className="lock-autolock-save"
					onClick={() => void save()}
					disabled={busy || !valid || parsed === saved}
				>
					{busy ? "Saving…" : "Save"}
				</button>
			</div>
			<p className="lock-autolock-message" role="status">
				{!valid
					? `${IDLE_MINUTES_MIN}–${IDLE_MINUTES_MAX} minutes`
					: (message ?? "")}
			</p>
		</div>
	);
}
