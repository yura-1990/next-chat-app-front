"use client";

import {
	ArrowLeft,
	KeyRound,
	Lock,
	LockOpen,
	Minus,
	Plus,
	ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
	describeLockOutcome,
	ForgotPinFlow,
	GENERIC_LOCK_ERROR,
	LockBadge,
	PIN_SUCCESS_MS,
	PinStep,
	pause,
} from "@/components/LockPinSteps";
import {
	ApiError,
	disableLock,
	type LockOutcome,
	setLockIdleMinutes,
	setupLock,
	verifyLock,
} from "@/lib/chat/lock";
import {
	clampIdleMinutes,
	IDLE_MINUTES_MAX,
	IDLE_MINUTES_MIN,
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
 * Where the dialog is. `info` is the landing screen; the rest are the
 * steps of one flow:
 * - setup:  new → repeat
 * - change: current (checked with /verify right away) → new → confirm
 * - off:    current (checked with /verify) → turned off
 * - forgot: handled by ForgotPinFlow (account → new → confirm)
 */
type Flow = "setup" | "change" | "off" | "forgot";
type Step = "info" | "current" | "new" | "confirm";

export function LockSetupDialog({
	token,
	lockEnabled,
	idleMinutes,
	onChanged,
	onForceLogout,
	onClose,
}: Props) {
	const [flow, setFlow] = useState<Flow | null>(null);
	const [step, setStep] = useState<Step>("info");
	const [currentPin, setCurrentPin] = useState("");
	const [newPin, setNewPin] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [errorKey, setErrorKey] = useState(0);
	const [busy, setBusy] = useState(false);
	const [success, setSuccess] = useState(false);
	const [lockedUntil, setLockedUntil] = useState<number | null>(null);

	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") onClose();
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	function go(nextStep: Step) {
		setError(null);
		setErrorKey(0);
		setSuccess(false);
		setStep(nextStep);
	}

	/** Boxes flash green, then the flow moves on. */
	async function accept(then: () => void) {
		setSuccess(true);
		await pause(PIN_SUCCESS_MS);
		then();
	}

	function start(nextFlow: Flow) {
		setFlow(nextFlow);
		setCurrentPin("");
		setNewPin("");
		go(nextFlow === "setup" ? "new" : "current");
	}

	function backToInfo() {
		setFlow(null);
		setCurrentPin("");
		setNewPin("");
		go("info");
	}

	function fail(message: string, backTo: Step) {
		setError(message);
		setErrorKey((key) => key + 1);
		setStep(backTo);
	}

	// A failed current-passcode check from this dialog counts against the same
	// attempt limit as the lock page; `force_logout` signs out here too.
	function handleFailure(outcome: Exclude<LockOutcome, { ok: true }>) {
		if (outcome.reason === "force_logout") {
			onForceLogout();
			return;
		}
		setCurrentPin("");
		setNewPin("");
		const backTo = flow === "setup" ? "new" : "current";
		if (outcome.reason === "locked_out") {
			// Countdown in the step; the boxes stay disabled until it ends.
			setLockedUntil(Date.now() + outcome.retryAfterMs);
			setError(null);
			setErrorKey((key) => key + 1);
			setStep(backTo);
			return;
		}
		fail(describeLockOutcome(outcome), backTo);
	}

	async function run(action: () => Promise<void>, onErrorStep: Step) {
		setBusy(true);
		setError(null);
		try {
			await action();
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				// The device session is gone server-side — sign in again.
				onForceLogout();
				return;
			}
			// (A 423 — locked meanwhile — already sent the page to /lock.)
			fail(
				err instanceof ApiError && err.message
					? err.message
					: GENERIC_LOCK_ERROR,
				onErrorStep,
			);
		} finally {
			setBusy(false);
		}
	}

	// The current passcode is checked first (POST /verify), so a wrong one
	// is caught here — not after the user has typed a new one twice.
	function onCurrent(pin: string) {
		void run(async () => {
			const checked = await verifyLock(token, pin);
			if (!checked.ok) {
				handleFailure(checked);
				return;
			}
			if (flow === "off") {
				const outcome = await disableLock(token, pin);
				if (!outcome.ok) {
					handleFailure(outcome);
					return;
				}
				await accept(() => {
					onChanged(false);
					onClose();
				});
				return;
			}
			setCurrentPin(pin);
			await accept(() => go("new"));
		}, "current");
	}

	function onConfirm(pin: string) {
		if (pin !== newPin) {
			setNewPin("");
			fail("Passcodes don't match — enter the new passcode again.", "new");
			return;
		}
		void run(
			async () => {
				const outcome = await setupLock(
					token,
					newPin,
					flow === "change" ? currentPin : undefined,
				);
				if (!outcome.ok) {
					handleFailure(outcome);
					return;
				}
				await accept(() => {
					onChanged(true);
					onClose();
				});
			},
			flow === "change" ? "current" : "new",
		);
	}

	function renderInfo() {
		return (
			<div className="lock-step" key="info">
				<LockBadge />
				<h2 className="pin-dialog-title">App Lock</h2>
				<p className="pin-dialog-desc">
					{lockEnabled
						? "App Lock is on."
						: "Lock Connect with a passcode of 4–32 characters."}
				</p>
				{!lockEnabled ? (
					<ul className="lock-info-list">
						<li>
							<ShieldCheck
								size={16}
								className="lock-info-icon"
								aria-hidden="true"
							/>
							<span>
								Locks after a minute of inactivity (you can change that), or
								right away from the lock button in the header.
							</span>
						</li>
						<li>
							<LockOpen
								size={16}
								className="lock-info-icon"
								aria-hidden="true"
							/>
							<span>
								While locked, the server blocks your chats on this device until
								the passcode is entered.
							</span>
						</li>
						<li>
							<KeyRound
								size={16}
								className="lock-info-icon"
								aria-hidden="true"
							/>
							<span>
								Forgot it? Sign in with your account password to set a new one.
							</span>
						</li>
					</ul>
				) : (
					<div className="lock-info-actions">
						<AutoLockRow
							token={token}
							idleMinutes={idleMinutes}
							onSaved={() => onChanged(true)}
							onForceLogout={onForceLogout}
						/>
						<button
							type="button"
							className="pin-dialog-option"
							onClick={() => start("change")}
						>
							<span className="pin-dialog-option-text">
								<span className="pin-dialog-option-title">Change passcode</span>
								<span className="pin-dialog-option-sub">
									Current passcode, then a new one
								</span>
							</span>
						</button>
						<button
							type="button"
							className="pin-dialog-option"
							onClick={() => start("off")}
						>
							<span className="pin-dialog-option-text">
								<span className="pin-dialog-option-title">Turn off</span>
								<span className="pin-dialog-option-sub">
									Needs your current passcode
								</span>
							</span>
						</button>
						<button
							type="button"
							className="pin-dialog-option"
							onClick={() => {
								setFlow("forgot");
								go("info");
							}}
						>
							<span className="pin-dialog-option-text">
								<span className="pin-dialog-option-title">
									Forgot passcode?
								</span>
								<span className="pin-dialog-option-sub">
									Reset it with your username and password
								</span>
							</span>
						</button>
					</div>
				)}
				<div
					className={`pin-dialog-actions${lockEnabled ? " lock-single-action" : ""}`}
				>
					<button type="button" className="pin-dialog-cancel" onClick={onClose}>
						{lockEnabled ? "Close" : "Cancel"}
					</button>
					{!lockEnabled ? (
						<button
							type="button"
							className="pin-dialog-confirm"
							onClick={() => start("setup")}
						>
							<Lock size={15} strokeWidth={2.4} aria-hidden="true" />
							Set passcode
						</button>
					) : null}
				</div>
			</div>
		);
	}

	function renderStep() {
		if (step === "current") {
			return (
				<PinStep
					key="current"
					title="Current passcode"
					desc={
						flow === "off"
							? "Enter your current passcode to turn App Lock off"
							: "Enter your current passcode"
					}
					error={error}
					errorKey={errorKey}
					success={success}
					busy={busy}
					lockedUntil={lockedUntil}
					submitLabel={flow === "off" ? "Turn off" : "Continue"}
					onSubmit={onCurrent}
				/>
			);
		}
		if (step === "new") {
			return (
				<PinStep
					key="new"
					title="New passcode"
					desc="Enter a new passcode"
					error={error}
					errorKey={errorKey}
					success={success}
					busy={busy}
					lockedUntil={lockedUntil}
					onSubmit={(pin) => {
						setNewPin(pin);
						void accept(() => go("confirm"));
					}}
				/>
			);
		}
		return (
			<PinStep
				key="confirm"
				title="Repeat passcode"
				desc="Enter the new passcode again"
				error={error}
				errorKey={errorKey}
				success={success}
				busy={busy}
				lockedUntil={lockedUntil}
				submitLabel="Save"
				onSubmit={onConfirm}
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
				{flow === "forgot" ? (
					<ForgotPinFlow
						token={token}
						onDone={() => {
							onChanged(true);
							onClose();
						}}
						onForceLogout={onForceLogout}
						onCancel={backToInfo}
					/>
				) : flow === null ? (
					renderInfo()
				) : (
					<>
						<button
							type="button"
							className="icon-button lock-dialog-back"
							onClick={backToInfo}
							aria-label="Back"
						>
							<ArrowLeft size={18} />
						</button>
						{renderStep()}
					</>
				)}
			</div>
		</div>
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
