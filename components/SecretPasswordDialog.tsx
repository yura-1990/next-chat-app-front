"use client";

import { Lock, X } from "lucide-react";
import {
	type FormEvent,
	type KeyboardEvent as ReactKeyboardEvent,
	useEffect,
	useRef,
	useState,
} from "react";
import { SecretApiError } from "@/lib/secret/api";
import { WrongPasswordError } from "@/lib/secret/crypto";
import { MIN_SECRET_PASSWORD_CHARS } from "@/lib/secret/useSecretChat";

export type SecretPasswordMode = "unlock" | "setup" | "change" | "forgot";

type Props = {
	mode: SecretPasswordMode;
	unlock: (password: string) => Promise<boolean>;
	setup: (secretPassword: string, accountPassword: string) => Promise<void>;
	changePassword: (
		oldSecret: string,
		newSecret: string,
		accountPassword: string,
	) => Promise<void>;
	forgotReset: (accountPassword: string, newSecret: string) => Promise<void>;
	/** Called after a successful unlock / setup / change / reset. */
	onDone: () => void;
	onClose: () => void;
};

const WRONG_PASSWORD = "Wrong password";
const WRONG_ACCOUNT_PASSWORD = "Wrong account password";
const MISMATCH = "Passwords don't match";
const TOO_SHORT = `At least ${MIN_SECRET_PASSWORD_CHARS} characters`;
const GENERIC_ERROR = "Something went wrong — try again.";

const TITLES: Record<SecretPasswordMode, string> = {
	unlock: "Unlock Secret Chat",
	setup: "Set Secret Chat password",
	change: "Change Secret Chat password",
	forgot: "Reset Secret Chat password",
};

const INTROS: Record<SecretPasswordMode, string> = {
	unlock: "Enter your Secret Chat password to read and send secret messages.",
	setup:
		"This password unlocks all your secret chats. It's separate from your account password and App Lock.",
	change: "Your secret chats stay readable with the new password.",
	forgot:
		"Confirm your account password, then choose a new Secret Chat password. Your secret chats stay readable.",
};

const SUBMIT_LABELS: Record<SecretPasswordMode, [idle: string, busy: string]> =
	{
		unlock: ["Unlock", "Unlocking…"],
		setup: ["Set password", "Saving…"],
		change: ["Change password", "Saving…"],
		forgot: ["Reset password", "Saving…"],
	};

const FOCUSABLE =
	'button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])';

/** Same rule as the vault: NFC code points, not UTF-16 units. */
function tooShort(password: string): boolean {
	return [...password.normalize("NFC")].length < MIN_SECRET_PASSWORD_CHARS;
}

/** One password dialog for every Secret Chat flow. */
export function SecretPasswordDialog({
	mode: initialMode,
	unlock,
	setup,
	changePassword,
	forgotReset,
	onDone,
	onClose,
}: Props) {
	const [mode, setMode] = useState(initialMode);
	const [current, setCurrent] = useState("");
	const [next, setNext] = useState("");
	const [confirm, setConfirm] = useState("");
	const [account, setAccount] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [shake, setShake] = useState(false);
	const firstFieldRef = useRef<HTMLInputElement>(null);
	const cardRef = useRef<HTMLFormElement>(null);
	const busyRef = useRef(false);
	busyRef.current = busy;
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	// Give focus back to whatever opened the dialog once it closes (if that
	// control is still on the page). Declared before the focus effect below
	// so it captures the trigger before focus moves into the dialog.
	useEffect(() => {
		const trigger =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		return () => {
			if (trigger?.isConnected) trigger.focus();
		};
	}, []);

	// Focus the first field on open and whenever the mode switches.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-run on mode change is the point
	useEffect(() => {
		firstFieldRef.current?.focus();
	}, [mode]);

	// Keep Tab / Shift+Tab inside the dialog while it's open.
	function trapTab(event: ReactKeyboardEvent<HTMLFormElement>) {
		if (event.key !== "Tab") return;
		const card = cardRef.current;
		if (!card) return;
		const items = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE));
		if (items.length === 0) {
			event.preventDefault();
			return;
		}
		const first = items[0];
		const last = items[items.length - 1];
		const active = document.activeElement;
		if (event.shiftKey && (active === first || !card.contains(active))) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && (active === last || !card.contains(active))) {
			event.preventDefault();
			first.focus();
		}
	}

	// Capture phase + stopPropagation: Escape closes only this dialog, not
	// a panel or menu underneath that also listens on `window`.
	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key !== "Escape") return;
			event.stopPropagation();
			if (!busyRef.current) onCloseRef.current();
		}
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, []);

	function fail(message: string) {
		setError(message);
		setShake(true);
	}

	function switchToForgot() {
		setMode("forgot");
		setCurrent("");
		setNext("");
		setConfirm("");
		setAccount("");
		setError(null);
	}

	/** Client-side checks for the new password pair; null when fine. */
	function validateNew(): string | null {
		if (tooShort(next)) return TOO_SHORT;
		if (next !== confirm) return MISMATCH;
		return null;
	}

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (busy) return;
		if (mode !== "unlock") {
			const invalid = validateNew();
			if (invalid) {
				fail(invalid);
				return;
			}
		}
		setBusy(true);
		setError(null);
		try {
			if (mode === "unlock") {
				if (!(await unlock(current))) {
					setCurrent("");
					fail(WRONG_PASSWORD);
					return;
				}
			} else if (mode === "setup") {
				await setup(next, account);
			} else if (mode === "change") {
				await changePassword(current, next, account);
			} else {
				await forgotReset(account, next);
			}
			onDone();
			onClose();
		} catch (err) {
			if (err instanceof WrongPasswordError) {
				// change: the old Secret Chat password didn't unwrap the key.
				// forgot: the account password didn't unwrap the recovery copy.
				fail(mode === "change" ? WRONG_PASSWORD : WRONG_ACCOUNT_PASSWORD);
			} else if (err instanceof SecretApiError && err.status === 401) {
				fail(WRONG_ACCOUNT_PASSWORD);
			} else {
				fail(GENERIC_ERROR);
			}
		} finally {
			setBusy(false);
		}
	}

	const [idleLabel, busyLabel] = SUBMIT_LABELS[mode];
	const canSubmit =
		mode === "unlock"
			? current.length > 0
			: next.length > 0 &&
				confirm.length > 0 &&
				(mode === "setup" || mode === "forgot" ? account.length > 0 : true) &&
				(mode === "change" ? current.length > 0 && account.length > 0 : true);

	// Fields in display order; the first one gets the focus ref.
	const fields: {
		id: string;
		label: string;
		value: string;
		set: (v: string) => void;
		autoComplete: string;
	}[] = [];
	if (mode === "unlock" || mode === "change") {
		fields.push({
			id: "secret-current",
			label:
				mode === "unlock"
					? "Secret Chat password"
					: "Current Secret Chat password",
			value: current,
			set: setCurrent,
			autoComplete: "current-password",
		});
	}
	if (mode === "forgot") {
		fields.push({
			id: "secret-account",
			label: "Account password",
			value: account,
			set: setAccount,
			autoComplete: "current-password",
		});
	}
	if (mode !== "unlock") {
		fields.push(
			{
				id: "secret-new",
				label: "New Secret Chat password",
				value: next,
				set: setNext,
				autoComplete: "new-password",
			},
			{
				id: "secret-confirm",
				label: "Repeat new password",
				value: confirm,
				set: setConfirm,
				autoComplete: "new-password",
			},
		);
	}
	if (mode === "setup" || mode === "change") {
		fields.push({
			id: "secret-account",
			label: "Account password",
			value: account,
			set: setAccount,
			autoComplete: "current-password",
		});
	}

	return (
		<div className="modal-overlay secret-overlay">
			<form
				ref={cardRef}
				className={`modal-card secret-dialog ${shake ? "secret-dialog-shake" : ""}`}
				onSubmit={(event) => void submit(event)}
				onKeyDown={trapTab}
				onAnimationEnd={(event) => {
					if (event.animationName === "lock-shake") setShake(false);
				}}
				role="dialog"
				aria-modal="true"
				aria-labelledby="secret-dialog-title"
				noValidate
			>
				<div className="forward-card-header">
					<h2 id="secret-dialog-title" className="secret-dialog-title">
						<span className="secret-dialog-icon">
							<Lock size={15} />
						</span>
						{TITLES[mode]}
					</h2>
					<button
						type="button"
						className="icon-button"
						onClick={onClose}
						disabled={busy}
						aria-label="Close"
					>
						<X size={18} />
					</button>
				</div>
				<p className="modal-copy">{INTROS[mode]}</p>
				{fields.map((field, index) => (
					<div className="auth-field" key={`${mode}-${field.id}`}>
						<label htmlFor={field.id}>{field.label}</label>
						<input
							ref={index === 0 ? firstFieldRef : undefined}
							id={field.id}
							type="password"
							autoComplete={field.autoComplete}
							value={field.value}
							onChange={(e) => {
								field.set(e.target.value);
								if (error) setError(null);
							}}
							disabled={busy}
						/>
					</div>
				))}
				{error ? (
					<p className="modal-error" role="alert">
						{error}
					</p>
				) : null}
				{mode === "unlock" ? (
					<button
						type="button"
						className="lock-forgot secret-forgot-link"
						onClick={switchToForgot}
						disabled={busy}
					>
						Forgot Secret Chat password?
					</button>
				) : null}
				<div className="modal-actions">
					<button
						type="button"
						className="modal-cancel"
						onClick={onClose}
						disabled={busy}
					>
						Cancel
					</button>
					<button
						type="submit"
						className="modal-submit"
						disabled={busy || !canSubmit}
					>
						{busy ? busyLabel : idleLabel}
					</button>
				</div>
			</form>
		</div>
	);
}
