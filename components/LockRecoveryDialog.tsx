"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { confirmLockRecovery, requestLockRecovery } from "@/lib/chat/lock";

type Props = { onDone: () => void; onClose: () => void };

export function LockRecoveryDialog({ onDone, onClose }: Props) {
	const [step, setStep] = useState<"request" | "confirm">("request");
	const [email, setEmail] = useState("");
	const [requestBusy, setRequestBusy] = useState(false);
	const [requestSent, setRequestSent] = useState(false);

	const [token, setToken] = useState("");
	const [newPasscode, setNewPasscode] = useState("");
	const [confirmPasscode, setConfirmPasscode] = useState("");
	const [confirmError, setConfirmError] = useState<string | null>(null);
	const [confirmBusy, setConfirmBusy] = useState(false);

	async function submitRequest() {
		setRequestBusy(true);
		try {
			await requestLockRecovery(email.trim());
		} catch {
			// Deliberately ignored — the message below never changes whether
			// this call succeeded, failed, or the email doesn't exist.
		} finally {
			setRequestBusy(false);
			setRequestSent(true);
			setStep("confirm");
		}
	}

	async function submitConfirm() {
		if (newPasscode.length !== 4 || newPasscode !== confirmPasscode) {
			setConfirmError("Enter the same 4 digits twice.");
			return;
		}
		setConfirmBusy(true);
		setConfirmError(null);
		try {
			await confirmLockRecovery(token.trim(), newPasscode);
			onDone();
		} catch {
			setConfirmError("Invalid or expired code.");
		} finally {
			setConfirmBusy(false);
		}
	}

	return (
		<div className="modal-overlay">
			<div className="modal-card">
				<div className="forward-card-header">
					<h2>Forgot passcode?</h2>
					<button
						type="button"
						className="icon-button"
						onClick={onClose}
						aria-label="Close"
					>
						<X size={18} />
					</button>
				</div>

				{step === "request" ? (
					<section className="account-dialog-section">
						<div className="auth-field">
							<label htmlFor="lock-recovery-request-email">
								Recovery email
							</label>
							<input
								id="lock-recovery-request-email"
								type="email"
								value={email}
								onChange={(e) => setEmail(e.target.value)}
								disabled={requestBusy}
							/>
						</div>
						{requestSent ? (
							<p>If that email is registered, check it for a code.</p>
						) : null}
						<div className="modal-actions">
							<button
								type="button"
								className="modal-submit"
								onClick={() => void submitRequest()}
								disabled={requestBusy || !email.trim()}
							>
								{requestBusy ? "Sending…" : "Send code"}
							</button>
						</div>
					</section>
				) : (
					<section className="account-dialog-section">
						<p>If that email is registered, check it for a code.</p>
						<div className="auth-field">
							<label htmlFor="lock-recovery-token">Code</label>
							<input
								id="lock-recovery-token"
								value={token}
								onChange={(e) => setToken(e.target.value)}
								disabled={confirmBusy}
							/>
						</div>
						<div className="auth-field">
							<label htmlFor="lock-recovery-new-passcode">New passcode</label>
							<input
								id="lock-recovery-new-passcode"
								inputMode="numeric"
								maxLength={4}
								value={newPasscode}
								onChange={(e) =>
									setNewPasscode(e.target.value.replace(/\D/g, "").slice(0, 4))
								}
								disabled={confirmBusy}
							/>
						</div>
						<div className="auth-field">
							<label htmlFor="lock-recovery-confirm-passcode">
								Confirm new passcode
							</label>
							<input
								id="lock-recovery-confirm-passcode"
								inputMode="numeric"
								maxLength={4}
								value={confirmPasscode}
								onChange={(e) =>
									setConfirmPasscode(
										e.target.value.replace(/\D/g, "").slice(0, 4),
									)
								}
								disabled={confirmBusy}
							/>
						</div>
						{confirmError ? (
							<p className="modal-error">{confirmError}</p>
						) : null}
						<div className="modal-actions">
							<button
								type="button"
								className="modal-submit"
								onClick={() => void submitConfirm()}
								disabled={confirmBusy}
							>
								{confirmBusy ? "Saving…" : "Set new passcode"}
							</button>
						</div>
					</section>
				)}
			</div>
		</div>
	);
}
