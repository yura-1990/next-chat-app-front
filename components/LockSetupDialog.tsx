"use client";

import { ArrowLeft, ChevronDown, Lock, Minus, Plus, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
	describeLockError,
	describeLockOutcome,
	ForgotAccountStep,
	type ForgotNotice,
	forgotNoticeFor,
	GENERIC_LOCK_ERROR,
	LockBadge,
	type LockCredentials,
	lockoutMessage,
	useLockoutSeconds,
} from "@/components/LockPinSteps";
import { MaskedPasscodeField } from "@/components/MaskedPasscodeField";
import {
	ApiError,
	disableLock,
	resetLockWithPassword,
	setLockIdleSeconds,
	setupLock,
	verifyLock,
} from "@/lib/chat/lock";
import {
	canSubmitPasscode,
	describeInvalidPasscode,
	formatIdle,
	fromSeconds,
	IDLE_RANGE_MESSAGE,
	IDLE_UNITS,
	type IdleUnit,
	isIdleChanged,
	toSeconds,
	validateIdle,
	validatePasscodePair,
} from "@/lib/chat/lockUi";

type Props = {
	token: string;
	lockEnabled: boolean;
	/** Current auto-lock time, idle seconds. */
	idleSeconds: number;
	onChanged: (lockEnabled: boolean) => void;
	onForceLogout: () => void;
	onClose: () => void;
};

/**
 * Which screen the dialog shows:
 * - `off`:      App Lock switch (off) — flipping it on goes to `set`
 * - `set`:      Passcode + Repeat passcode on one screen → POST setup, or
 *               (after Forgot) → POST reset-with-password
 * - `autolock`: right after turning the lock on — the auto-lock timer
 * - `on`:       App Lock switch (on) + auto-lock row
 * - `disable`:  switch flipped off — current passcode → POST disable
 * - `forgot`:   username + password, checked first, then `set` (reset)
 */
type View = "off" | "set" | "autolock" | "on" | "disable" | "forgot";

export function LockSetupDialog({
	token,
	lockEnabled,
	idleSeconds,
	onChanged,
	onForceLogout,
	onClose,
}: Props) {
	const [view, setView] = useState<View>(lockEnabled ? "on" : "off");
	// Checked account credentials from the Forgot step, sent with the new
	// passcode. Component state only: dropped on cancel and on unmount.
	const [credentials, setCredentials] = useState<LockCredentials | null>(null);
	// Why the final reset sent the user back to the account step.
	const [forgotNotice, setForgotNotice] = useState<ForgotNotice | null>(null);
	const [forgotRun, setForgotRun] = useState(0);

	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") onClose();
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	function backToOn() {
		setCredentials(null);
		setForgotNotice(null);
		setView("on");
	}

	let body: ReactNode;
	if (view === "off" || view === "on") {
		const on = view === "on";
		body = (
			<div className="lock-step" key={view}>
				<LockBadge />
				<h2 className="pin-dialog-title">App Lock</h2>
				<p className="pin-dialog-desc">
					{on
						? "A passcode is needed to open Connect."
						: "Lock Connect with a passcode."}
				</p>
				<div className="lock-info-actions">
					<button
						type="button"
						role="switch"
						aria-checked={on}
						className={`pin-dialog-option${on ? " is-on" : ""}`}
						onClick={() => setView(on ? "disable" : "set")}
					>
						<span className="pin-dialog-option-text">
							<span className="pin-dialog-option-title">App Lock</span>
							<span className="pin-dialog-option-sub">{on ? "On" : "Off"}</span>
						</span>
						<span className="pin-dialog-switch" aria-hidden="true">
							<span className="pin-dialog-knob" />
						</span>
					</button>
					{on ? (
						<AutoLockRow
							token={token}
							idleSeconds={idleSeconds}
							requirePasscode
							onSaved={() => onChanged(true)}
							onForceLogout={onForceLogout}
							onForgot={() => {
								setForgotNotice(null);
								setView("forgot");
							}}
						/>
					) : null}
				</div>
			</div>
		);
	} else if (view === "set") {
		body = (
			<SetPasscodeScreen
				key={credentials ? "reset" : "setup"}
				mode={credentials ? "reset" : "setup"}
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
							// Credentials no longer accepted / lockout: back there.
							setCredentials(null);
							setForgotNotice(forgotNoticeFor(outcome));
							setForgotRun((run) => run + 1);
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
				// Back flips the switch back: off for setup, on after Forgot.
				onCancel={credentials ? backToOn : () => setView("off")}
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
					idleSeconds={idleSeconds}
					// The passcode was just set: no need to ask for it again.
					requirePasscode={false}
					onSaved={() => onChanged(true)}
					onForceLogout={onForceLogout}
				/>
				<div className="pin-dialog-actions lock-single-action">
					<button
						type="button"
						className="pin-dialog-confirm"
						onClick={() => setView("on")}
					>
						Done
					</button>
				</div>
			</div>
		);
	} else if (view === "disable") {
		body = (
			<TurnOffScreen
				token={token}
				onBack={() => setView("on")}
				onForgot={() => {
					setForgotNotice(null);
					setView("forgot");
				}}
				onForceLogout={onForceLogout}
				onDone={() => {
					onChanged(false);
					setView("off");
				}}
			/>
		);
	} else {
		body = (
			<ForgotAccountStep
				key={`forgot-${forgotRun}`}
				token={token}
				notice={forgotNotice}
				onCancel={backToOn}
				onForceLogout={onForceLogout}
				onVerified={(verified) => {
					setForgotNotice(null);
					setCredentials(verified);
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
				<button
					type="button"
					className="icon-button lock-dialog-close"
					onClick={onClose}
					aria-label="Close"
				>
					<X size={18} />
				</button>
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
	onSubmit,
	onForceLogout,
	onCancel,
}: {
	mode: "setup" | "reset";
	onSubmit: (passcode: string) => Promise<SetResult>;
	onForceLogout: () => void;
	/** Leaves without saving (flips the switch back). */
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
			<button
				type="button"
				className="icon-button lock-dialog-back"
				onClick={onCancel}
				aria-label="Back"
			>
				<ArrowLeft size={18} />
			</button>
			<LockBadge />
			<h2 className="pin-dialog-title">
				{mode === "reset" ? "New passcode" : "Set passcode"}
			</h2>
			<p className="pin-dialog-desc">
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
				<button type="button" className="pin-dialog-cancel" onClick={onCancel}>
					Back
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
					Back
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

/**
 * "Auto-lock after [− n +] [unit ▾]" — any whole number of seconds /
 * minutes / hours / days / weeks between 10 seconds and 30 days, saved as
 * seconds (`PATCH /security/lock/settings`).
 *
 * With `requirePasscode` (the lock is on) a change has to be confirmed:
 * as soon as the value differs from the saved one, a passcode field and
 * Save slide in; Save checks the passcode with `/verify` first (attempts
 * left, lockout countdown, forced sign-out) and only then saves. Going
 * back to the saved value hides it again. A 423 (locked meanwhile) already
 * sends the page to /lock via lockSignal.
 */
function AutoLockRow({
	token,
	idleSeconds,
	requirePasscode,
	onSaved,
	onForceLogout,
	onForgot,
}: {
	token: string;
	idleSeconds: number;
	requirePasscode: boolean;
	onSaved: () => void;
	onForceLogout: () => void;
	/** "Forgot passcode?" under the confirm field. */
	onForgot?: () => void;
}) {
	const initial = fromSeconds(idleSeconds);
	const [draft, setDraft] = useState(String(initial.value));
	const [unit, setUnit] = useState<IdleUnit>(initial.unit);
	const [saved, setSaved] = useState(idleSeconds);
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState<string | null>(null);
	const [passcode, setPasscode] = useState("");
	const [reveal, setReveal] = useState(false);
	const [passError, setPassError] = useState<string | null>(null);
	const [passErrorKey, setPassErrorKey] = useState(0);
	const [lockedUntil, setLockedUntil] = useState<number | null>(null);
	const lockout = useLockoutSeconds(lockedUntil);

	const parsed = draft.trim() === "" ? Number.NaN : Number(draft);
	const problem = validateIdle(parsed, unit);
	const total = problem ? null : toSeconds(parsed, unit);
	const changed = isIdleChanged(parsed, unit, saved);
	const confirming = requirePasscode && changed;

	function edited() {
		setMessage(null);
	}

	function step(delta: number) {
		const base = Number.isInteger(parsed) ? parsed : initial.value;
		setDraft(String(Math.max(1, base + delta)));
		edited();
	}

	function failPasscode(text: string | null) {
		setPassError(text);
		setPassErrorKey((key) => key + 1);
		setPasscode("");
	}

	async function save() {
		if (total === null || busy || !changed) return;
		if (requirePasscode && (lockout > 0 || !canSubmitPasscode(passcode))) {
			if (lockout === 0) failPasscode(describeInvalidPasscode());
			return;
		}
		setBusy(true);
		setMessage(null);
		try {
			if (requirePasscode) {
				const checked = await verifyLock(token, passcode);
				if (!checked.ok) {
					if (checked.reason === "force_logout") {
						onForceLogout();
						return;
					}
					if (checked.reason === "locked_out") {
						setLockedUntil(Date.now() + checked.retryAfterMs);
						failPasscode(null);
						return;
					}
					failPasscode(describeLockOutcome(checked));
					return;
				}
			}
			await setLockIdleSeconds(token, total);
			setSaved(total);
			setPasscode("");
			setPassError(null);
			setReveal(false);
			setMessage(`Saved — locks after ${formatIdle(total)}`);
			onSaved();
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				onForceLogout();
				return;
			}
			if (err instanceof ApiError && err.status === 400 && !requirePasscode) {
				setMessage(IDLE_RANGE_MESSAGE);
			} else if (err instanceof ApiError && err.status === 400) {
				// Either the passcode's shape (from /verify) or the range.
				failPasscode(describeLockError(err));
			} else {
				setMessage(GENERIC_LOCK_ERROR);
			}
		} finally {
			setBusy(false);
		}
	}

	const saveButton = (
		<button
			type="button"
			className={
				confirming
					? "pin-dialog-confirm lock-autolock-confirm-save"
					: "lock-autolock-save"
			}
			onClick={() => void save()}
			disabled={busy || total === null || !changed || lockout > 0}
		>
			{busy ? "Saving…" : "Save"}
		</button>
	);

	return (
		<div className="lock-autolock">
			<div className="lock-autolock-head">
				<label className="lock-autolock-label" htmlFor="lock-autolock-value">
					Auto-lock after
				</label>
				<span className="lock-autolock-current">{formatIdle(saved)}</span>
			</div>
			<div className="lock-autolock-controls">
				<button
					type="button"
					className="lock-autolock-step"
					onClick={() => step(-1)}
					disabled={busy || (Number.isInteger(parsed) && parsed <= 1)}
					aria-label="Less"
				>
					<Minus size={14} />
				</button>
				<input
					id="lock-autolock-value"
					className="lock-autolock-input"
					type="number"
					inputMode="numeric"
					min={1}
					step={1}
					value={draft}
					aria-invalid={problem ? true : undefined}
					aria-describedby="lock-autolock-message"
					onChange={(event) => {
						setDraft(event.target.value);
						edited();
					}}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !requirePasscode) void save();
					}}
				/>
				<button
					type="button"
					className="lock-autolock-step"
					onClick={() => step(1)}
					disabled={busy}
					aria-label="More"
				>
					<Plus size={14} />
				</button>
				<span className="lock-autolock-select-wrap">
					<select
						className="lock-autolock-select"
						aria-label="Unit"
						value={unit}
						onChange={(event) => {
							setUnit(event.target.value as IdleUnit);
							edited();
						}}
					>
						{IDLE_UNITS.map((option) => (
							<option key={option.unit} value={option.unit}>
								{option.label}
							</option>
						))}
					</select>
					<ChevronDown
						size={14}
						className="lock-autolock-chevron"
						aria-hidden="true"
					/>
				</span>
				{requirePasscode ? null : saveButton}
			</div>
			<p
				id="lock-autolock-message"
				className={`lock-autolock-message${problem ? " is-error" : ""}`}
				role="status"
			>
				{problem ?? message ?? ""}
			</p>
			{confirming ? (
				<div className="lock-autolock-confirm">
					<label className="lock-field-label" htmlFor="lock-autolock-passcode">
						Enter passcode to save
					</label>
					<MaskedPasscodeField
						id="lock-autolock-passcode"
						label="Passcode"
						value={passcode}
						onChange={(value) => {
							setPasscode(value);
							setPassError(null);
						}}
						onEnter={() => void save()}
						reveal={reveal}
						onToggleReveal={() => setReveal((on) => !on)}
						message={lockout > 0 ? lockoutMessage(lockout) : passError}
						errorKey={passErrorKey}
						disabled={busy || lockout > 0}
					/>
					{onForgot ? (
						<button
							type="button"
							className="lock-link lock-forgot-link"
							onClick={onForgot}
						>
							Forgot passcode?
						</button>
					) : null}
					{saveButton}
				</div>
			) : null}
		</div>
	);
}
