"use client";

import { X } from "lucide-react";
import { useState } from "react";
import {
	ApiError,
	disableLock,
	type LockOutcome,
	setRecoveryEmail,
	setupLock,
} from "@/lib/chat/lock";

type Props = {
	token: string;
	lockEnabled: boolean;
	email: string | null;
	onChanged: (lockEnabled: boolean) => void;
	onForceLogout: () => void;
	onClose: () => void;
};

const GENERIC_ERROR = "Something went wrong — try again.";

function describeOutcome(outcome: LockOutcome): string {
	if (outcome.ok) return "";
	if (outcome.reason === "wrong_passcode") {
		return `Wrong passcode — ${outcome.attemptsRemaining} attempts left.`;
	}
	if (outcome.reason === "locked_out") {
		return `Too many attempts — try again in ${Math.ceil(outcome.retryAfterMs / 1000)}s.`;
	}
	return "Too many attempts — please sign in again.";
}

function onlyDigits(value: string): string {
	return value.replace(/\D/g, "").slice(0, 4);
}

export function LockSetupDialog({
	token,
	lockEnabled,
	email,
	onChanged,
	onForceLogout,
	onClose,
}: Props) {
	// First-time setup fields.
	const [newPasscode, setNewPasscode] = useState("");
	const [confirmPasscode, setConfirmPasscode] = useState("");
	const [setupError, setSetupError] = useState<string | null>(null);
	const [setupBusy, setSetupBusy] = useState(false);

	// Change-passcode fields (only shown once already enabled).
	const [currentForChange, setCurrentForChange] = useState("");
	const [changeNew, setChangeNew] = useState("");
	const [changeConfirm, setChangeConfirm] = useState("");
	const [changeError, setChangeError] = useState<string | null>(null);
	const [changeBusy, setChangeBusy] = useState(false);

	// Turn-off fields.
	const [currentForOff, setCurrentForOff] = useState("");
	const [offError, setOffError] = useState<string | null>(null);
	const [offBusy, setOffBusy] = useState(false);

	// Recovery email field.
	const [emailInput, setEmailInput] = useState(email ?? "");
	const [currentForEmail, setCurrentForEmail] = useState("");
	const [emailError, setEmailError] = useState<string | null>(null);
	const [emailSaved, setEmailSaved] = useState(false);
	const [emailBusy, setEmailBusy] = useState(false);

	// A `force_logout` outcome means the shared attempt counter just hit
	// its limit from a current-passcode check in one of these forms — the
	// same consequence `/verify` on the main lock screen has, so this
	// dialog forces the same sign-out rather than quietly leaving the
	// session open.
	function handleOutcome(outcome: Exclude<LockOutcome, { ok: true }>): boolean {
		if (outcome.reason === "force_logout") {
			onForceLogout();
			return true;
		}
		return false;
	}

	async function submitFirstTimeSetup() {
		if (newPasscode.length !== 4 || newPasscode !== confirmPasscode) {
			setSetupError("Enter the same 4 digits twice.");
			return;
		}
		setSetupBusy(true);
		setSetupError(null);
		try {
			const outcome = await setupLock(token, newPasscode);
			if (outcome.ok) {
				onChanged(true);
				onClose();
			} else {
				setSetupError("Enter the same 4 digits twice.");
				setNewPasscode("");
				setConfirmPasscode("");
			}
		} catch (err) {
			setSetupError(err instanceof ApiError ? err.message : GENERIC_ERROR);
		} finally {
			setSetupBusy(false);
		}
	}

	async function submitChangePasscode() {
		if (changeNew.length !== 4 || changeNew !== changeConfirm) {
			setChangeError("Enter the same new 4 digits twice.");
			return;
		}
		setChangeBusy(true);
		setChangeError(null);
		try {
			const outcome = await setupLock(token, changeNew, currentForChange);
			if (outcome.ok) {
				onChanged(true);
				onClose();
			} else if (!handleOutcome(outcome)) {
				setChangeError(describeOutcome(outcome));
			}
		} catch (err) {
			setChangeError(err instanceof ApiError ? err.message : GENERIC_ERROR);
		} finally {
			setChangeBusy(false);
		}
	}

	async function submitTurnOff() {
		setOffBusy(true);
		setOffError(null);
		try {
			const outcome = await disableLock(token, currentForOff);
			if (outcome.ok) {
				onChanged(false);
				onClose();
			} else if (!handleOutcome(outcome)) {
				setOffError(describeOutcome(outcome));
			}
		} catch (err) {
			setOffError(err instanceof ApiError ? err.message : GENERIC_ERROR);
		} finally {
			setOffBusy(false);
		}
	}

	async function submitEmail() {
		setEmailBusy(true);
		setEmailError(null);
		try {
			const outcome = await setRecoveryEmail(
				token,
				emailInput.trim(),
				currentForEmail,
			);
			if (outcome.ok) {
				setCurrentForEmail("");
				setEmailSaved(true);
				setTimeout(() => setEmailSaved(false), 1500);
			} else if (!handleOutcome(outcome)) {
				setEmailError(describeOutcome(outcome));
			}
		} catch (err) {
			setEmailError(
				err instanceof ApiError ? err.message : "Could not save that email.",
			);
		} finally {
			setEmailBusy(false);
		}
	}

	return (
		<div className="modal-overlay">
			<div className="modal-card">
				<div className="forward-card-header">
					<h2>App Lock</h2>
					<button
						type="button"
						className="icon-button"
						onClick={onClose}
						aria-label="Close"
					>
						<X size={18} />
					</button>
				</div>

				{!lockEnabled ? (
					<section className="account-dialog-section">
						<p>Set a 4-digit passcode to lock this app when it's idle.</p>
						<div className="auth-field">
							<label htmlFor="lock-setup-new">New passcode</label>
							<input
								id="lock-setup-new"
								inputMode="numeric"
								maxLength={4}
								value={newPasscode}
								onChange={(e) => setNewPasscode(onlyDigits(e.target.value))}
								disabled={setupBusy}
							/>
						</div>
						<div className="auth-field">
							<label htmlFor="lock-setup-confirm">Confirm passcode</label>
							<input
								id="lock-setup-confirm"
								inputMode="numeric"
								maxLength={4}
								value={confirmPasscode}
								onChange={(e) => setConfirmPasscode(onlyDigits(e.target.value))}
								disabled={setupBusy}
							/>
						</div>
						{setupError ? <p className="modal-error">{setupError}</p> : null}
						<div className="modal-actions">
							<button
								type="button"
								className="modal-submit"
								onClick={() => void submitFirstTimeSetup()}
								disabled={setupBusy}
							>
								{setupBusy ? "Saving…" : "Turn on App Lock"}
							</button>
						</div>
					</section>
				) : (
					<>
						<section className="account-dialog-section">
							<p>App Lock: On</p>
							<div className="auth-field">
								<label htmlFor="lock-change-current">Current passcode</label>
								<input
									id="lock-change-current"
									inputMode="numeric"
									maxLength={4}
									value={currentForChange}
									onChange={(e) =>
										setCurrentForChange(onlyDigits(e.target.value))
									}
									disabled={changeBusy}
								/>
							</div>
							<div className="auth-field">
								<label htmlFor="lock-change-new">New passcode</label>
								<input
									id="lock-change-new"
									inputMode="numeric"
									maxLength={4}
									value={changeNew}
									onChange={(e) => setChangeNew(onlyDigits(e.target.value))}
									disabled={changeBusy}
								/>
							</div>
							<div className="auth-field">
								<label htmlFor="lock-change-confirm">
									Confirm new passcode
								</label>
								<input
									id="lock-change-confirm"
									inputMode="numeric"
									maxLength={4}
									value={changeConfirm}
									onChange={(e) => setChangeConfirm(onlyDigits(e.target.value))}
									disabled={changeBusy}
								/>
							</div>
							{changeError ? (
								<p className="modal-error">{changeError}</p>
							) : null}
							<div className="modal-actions">
								<button
									type="button"
									className="modal-submit"
									onClick={() => void submitChangePasscode()}
									disabled={changeBusy}
								>
									{changeBusy ? "Saving…" : "Change passcode"}
								</button>
							</div>
						</section>

						<section className="account-dialog-section">
							<div className="auth-field">
								<label htmlFor="lock-off-current">
									Current passcode (to turn off)
								</label>
								<input
									id="lock-off-current"
									inputMode="numeric"
									maxLength={4}
									value={currentForOff}
									onChange={(e) => setCurrentForOff(onlyDigits(e.target.value))}
									disabled={offBusy}
								/>
							</div>
							{offError ? <p className="modal-error">{offError}</p> : null}
							<div className="modal-actions">
								<button
									type="button"
									className="modal-submit"
									onClick={() => void submitTurnOff()}
									disabled={offBusy}
								>
									{offBusy ? "Saving…" : "Turn off App Lock"}
								</button>
							</div>
						</section>

						<section className="account-dialog-section">
							<div className="auth-field">
								<label htmlFor="lock-recovery-email">Recovery email</label>
								<input
									id="lock-recovery-email"
									type="email"
									value={emailInput}
									onChange={(e) => setEmailInput(e.target.value)}
									disabled={emailBusy}
								/>
							</div>
							<div className="auth-field">
								<label htmlFor="lock-email-current">Current passcode</label>
								<input
									id="lock-email-current"
									inputMode="numeric"
									maxLength={4}
									value={currentForEmail}
									onChange={(e) =>
										setCurrentForEmail(onlyDigits(e.target.value))
									}
									disabled={emailBusy}
								/>
							</div>
							{emailError ? <p className="modal-error">{emailError}</p> : null}
							<div className="modal-actions">
								<button
									type="button"
									className="modal-submit"
									onClick={() => void submitEmail()}
									disabled={emailBusy}
								>
									{emailBusy ? "Saving…" : emailSaved ? "Saved" : "Save email"}
								</button>
							</div>
						</section>
					</>
				)}
			</div>
		</div>
	);
}
