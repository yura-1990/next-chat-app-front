"use client";

import { ArrowLeft, KeyRound, Lock, LockOpen, ShieldCheck } from "lucide-react";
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
	setupLock,
} from "@/lib/chat/lock";

type Props = {
	token: string;
	lockEnabled: boolean;
	onChanged: (lockEnabled: boolean) => void;
	onForceLogout: () => void;
	onClose: () => void;
};

/**
 * Where the dialog is. `info` is the landing screen; the rest are the
 * steps of one flow:
 * - setup:  new → confirm
 * - change: current → new → confirm
 * - off:    current
 * - forgot: handled by ForgotPinFlow (account → new → confirm)
 */
type Flow = "setup" | "change" | "off" | "forgot";
type Step = "info" | "current" | "new" | "confirm";

export function LockSetupDialog({
	token,
	lockEnabled,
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

	// A failed current-PIN check from this dialog counts against the same
	// attempt limit as the lock page; `force_logout` signs out here too.
	function handleFailure(outcome: Exclude<LockOutcome, { ok: true }>) {
		if (outcome.reason === "force_logout") {
			onForceLogout();
			return;
		}
		setCurrentPin("");
		setNewPin("");
		fail(describeLockOutcome(outcome), flow === "setup" ? "new" : "current");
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

	function onCurrent(pin: string) {
		if (flow === "off") {
			void run(async () => {
				const outcome = await disableLock(token, pin);
				if (outcome.ok) {
					await accept(() => {
						onChanged(false);
						onClose();
					});
				} else {
					handleFailure(outcome);
				}
			}, "current");
			return;
		}
		setCurrentPin(pin);
		go("new");
	}

	function onConfirm(pin: string) {
		if (pin !== newPin) {
			setNewPin("");
			fail("PINs don't match — enter the new PIN again.", "new");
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
						? "App Lock is on. Connect locks after a minute of inactivity."
						: "Lock Connect with a 4-digit PIN."}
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
								Locks after a minute of inactivity, or right away from the lock
								button in the header.
							</span>
						</li>
						<li>
							<LockOpen
								size={16}
								className="lock-info-icon"
								aria-hidden="true"
							/>
							<span>
								While locked, this device can't load your chats until the PIN is
								entered.
							</span>
						</li>
						<li>
							<KeyRound
								size={16}
								className="lock-info-icon"
								aria-hidden="true"
							/>
							<span>
								Forgot it? Reset it with your account username and password.
							</span>
						</li>
					</ul>
				) : (
					<div className="lock-info-actions">
						<button
							type="button"
							className="pin-dialog-option"
							onClick={() => start("change")}
						>
							<span className="pin-dialog-option-text">
								<span className="pin-dialog-option-title">Change PIN</span>
								<span className="pin-dialog-option-sub">
									Current PIN, then a new one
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
									Needs your current PIN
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
								<span className="pin-dialog-option-title">Forgot PIN?</span>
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
							Set PIN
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
					title="Current PIN"
					desc={
						flow === "off"
							? "Enter your current PIN to turn App Lock off"
							: "Enter your current PIN"
					}
					error={error}
					errorKey={errorKey}
					success={success}
					busy={busy}
					onComplete={onCurrent}
				/>
			);
		}
		if (step === "new") {
			return (
				<PinStep
					key="new"
					title="New PIN"
					desc="Enter a new PIN"
					error={error}
					errorKey={errorKey}
					success={success}
					busy={busy}
					onComplete={(pin) => {
						setNewPin(pin);
						void accept(() => go("confirm"));
					}}
				/>
			);
		}
		return (
			<PinStep
				key="confirm"
				title="Confirm PIN"
				desc="Repeat the PIN"
				error={error}
				errorKey={errorKey}
				success={success}
				busy={busy}
				onComplete={onConfirm}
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
