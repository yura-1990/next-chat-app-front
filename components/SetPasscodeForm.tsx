"use client";

import { ArrowLeft, Lock } from "lucide-react";
import { useRef, useState } from "react";
import { describeLockError, LockBadge } from "@/components/LockPinSteps";
import { MaskedPasscodeField } from "@/components/MaskedPasscodeField";
import { ApiError } from "@/lib/chat/lock";
import {
	canSubmitPasscode,
	describeInvalidPasscode,
	validatePasscodePair,
} from "@/lib/chat/lockUi";

export type SetPasscodeResult =
	| { done: true }
	| { error: string; done?: undefined };

/**
 * Passcode + Repeat passcode, both visible at once, `* * * _` fields with
 * one eye toggle for both. Enter in the first moves to the second; Enter
 * in the second (or the button) submits.
 */
export function SetPasscodeForm({
	mode,
	onSubmit,
	onForceLogout,
	onCancel,
}: {
	mode: "setup" | "reset";
	onSubmit: (passcode: string) => Promise<SetPasscodeResult>;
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
