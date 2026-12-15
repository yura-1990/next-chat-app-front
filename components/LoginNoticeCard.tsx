"use client";

import { Check, Eye, EyeOff, Lock, LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { GENERIC_LOCK_ERROR, LockBadge } from "@/components/LockPinSteps";
import {
	ApiError,
	confirmLoginSession,
	terminateLoginSession,
} from "@/lib/chat/lock";
import {
	type LoginNotice,
	type LoginNoticeStatus,
	terminateErrorFor,
} from "@/lib/chat/loginNotice";

type Props = {
	notice: LoginNotice;
	text: string;
	time: string;
	token: string;
	/** Signed-out path (401, force_logout, or this device terminated). */
	onSignedOut: (notice?: string) => void;
};

const SIGN_IN_AGAIN = "Please sign in again.";

/**
 * A login notice in the Notifications chat: "New sign-in on …" with
 * "It's me" / "Terminate" while pending, a muted status line otherwise.
 * 423 from either call is broadcast by lib/chat/lock (→ /lock).
 */
export function LoginNoticeCard({
	notice,
	text,
	time,
	token,
	onSignedOut,
}: Props) {
	// Local result of an action; the next fetch brings the same status.
	const [override, setOverride] = useState<LoginNoticeStatus | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [terminateOpen, setTerminateOpen] = useState(false);
	const status = override ?? notice.status;

	async function confirm() {
		setBusy(true);
		setError(null);
		try {
			await confirmLoginSession(token, notice.sid);
			setOverride("confirmed");
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				onSignedOut();
				return;
			}
			if (!(err instanceof ApiError && err.status === 423)) {
				setError(GENERIC_LOCK_ERROR);
			}
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className={`login-notice is-${status}`}>
			<div className="login-notice-head">
				<span className="login-notice-icon" aria-hidden="true">
					<Lock size={16} />
				</span>
				<span className="login-notice-title">
					{notice.current ? "This device" : "New sign-in"}
				</span>
				<span className="login-notice-time">{time}</span>
			</div>
			<p className="login-notice-text">{text}</p>
			{status === "pending" ? (
				<>
					<div className="login-notice-actions">
						<button
							type="button"
							className="login-notice-confirm"
							disabled={busy}
							onClick={() => void confirm()}
						>
							It's me
						</button>
						<button
							type="button"
							className="login-notice-terminate"
							disabled={busy}
							onClick={() => setTerminateOpen(true)}
						>
							Terminate
						</button>
					</div>
					{error ? (
						<p className="login-notice-error" role="alert">
							{error}
						</p>
					) : null}
				</>
			) : (
				<p className="login-notice-status">
					{status === "confirmed" ? (
						<>
							<Check size={13} aria-hidden="true" /> Confirmed
						</>
					) : (
						<>
							<LogOut size={13} aria-hidden="true" /> Session terminated
						</>
					)}
				</p>
			)}
			{terminateOpen ? (
				<TerminateDialog
					token={token}
					sid={notice.sid}
					current={notice.current}
					onClose={() => setTerminateOpen(false)}
					onTerminated={() => {
						setTerminateOpen(false);
						setOverride("terminated");
						// Terminating this device signs it out here too.
						if (notice.current) onSignedOut("This session was terminated.");
					}}
					onSignedOut={onSignedOut}
				/>
			) : null}
		</div>
	);
}

function TerminateDialog({
	token,
	sid,
	current,
	onClose,
	onTerminated,
	onSignedOut,
}: {
	token: string;
	sid: string;
	current: boolean;
	onClose: () => void;
	onTerminated: () => void;
	onSignedOut: (notice?: string) => void;
}) {
	const [password, setPassword] = useState("");
	const [reveal, setReveal] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") onClose();
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	async function submit() {
		if (!password || busy) return;
		setBusy(true);
		setError(null);
		try {
			const outcome = await terminateLoginSession(token, sid, password);
			if (outcome.ok) {
				onTerminated();
				return;
			}
			if (outcome.reason === "force_logout") {
				onSignedOut(SIGN_IN_AGAIN);
				return;
			}
			setPassword("");
			setError(terminateErrorFor(outcome));
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				onSignedOut();
				return;
			}
			if (!(err instanceof ApiError && err.status === 423)) {
				setError(GENERIC_LOCK_ERROR);
			}
		} finally {
			setBusy(false);
		}
	}

	// Portaled: the message list may clip or transform fixed children.
	return createPortal(
		<div className="modal-overlay pin-dialog-overlay">
			<form
				className="modal-card pin-dialog lock-dialog lock-step"
				role="dialog"
				aria-modal="true"
				aria-labelledby="terminate-title"
				onSubmit={(event) => {
					event.preventDefault();
					void submit();
				}}
			>
				<LockBadge icon={<LogOut size={22} strokeWidth={2.2} />} />
				<h2 id="terminate-title" className="pin-dialog-title">
					Terminate this session?
				</h2>
				<p className="pin-dialog-desc">
					{current
						? "This is the device you're using now — terminating it signs you out here."
						: "That device will be signed out. Enter your account password to confirm."}
				</p>
				<div className="auth-field terminate-password">
					<label htmlFor="terminate-password">Account password</label>
					<div className="terminate-password-row">
						<input
							id="terminate-password"
							className="terminate-password-input"
							type={reveal ? "text" : "password"}
							autoComplete="current-password"
							value={password}
							disabled={busy}
							onChange={(event) => setPassword(event.target.value)}
							// biome-ignore lint/a11y/noAutofocus: the only field of a dialog the user just opened
							autoFocus
						/>
						<button
							type="button"
							className="masked-field-eye"
							onClick={() => setReveal((value) => !value)}
							onPointerDown={(event) => event.preventDefault()}
							aria-label={reveal ? "Hide password" : "Show password"}
							aria-pressed={reveal}
						>
							{reveal ? <EyeOff size={17} /> : <Eye size={17} />}
						</button>
					</div>
				</div>
				<p className="lock-step-error" role="alert">
					{error ?? ""}
				</p>
				<div className="pin-dialog-actions">
					<button type="button" className="pin-dialog-cancel" onClick={onClose}>
						Back
					</button>
					<button
						type="submit"
						className="pin-dialog-confirm is-danger"
						disabled={busy || !password}
					>
						{busy ? "Terminating…" : "Terminate"}
					</button>
				</div>
			</form>
		</div>,
		document.body,
	);
}
