"use client";

import {
	type ClipboardEvent,
	type CSSProperties,
	type KeyboardEvent,
	type ReactNode,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import {
	canSubmitPasscode,
	PASSCODE_MAX,
	PASSCODE_MIN,
	passcodeBoxSize,
	passcodeLength,
	passcodeProgressLabel,
	sanitizePasscode,
} from "@/lib/chat/lockUi";

type Props = {
	/** Enter or the button, once at least PASSCODE_MIN characters are in. */
	onSubmit: (passcode: string) => void;
	/** Button text, e.g. "Continue" / "Unlock". */
	submitLabel?: string;
	/**
	 * Bump this (any new truthy value, e.g. an error counter) to shake the
	 * boxes, flash them red and clear them — "wrong passcode" / "passcodes
	 * don't match". A truthy value at mount shakes too (a step that was
	 * sent back to after a mismatch).
	 */
	error?: number | boolean;
	/** Paints the boxes green — "accepted", just before moving on. */
	success?: boolean;
	disabled?: boolean;
	autoFocus?: boolean;
	/** Error / status line shown between the hint and the button. */
	message?: ReactNode;
	/** Accessible name of the field, e.g. "Passcode". */
	label: string;
	id?: string;
	className?: string;
};

const SHAKE_MS = 420;

/**
 * Passcode boxes that grow as you type: one masked box per character
 * (any character, up to 32), then one empty box with the caret —
 * `[•][•][•][•][•][_]`. Backed by one transparent text field over the
 * boxes (full keyboard, paste replaces the whole value). No auto-submit:
 * Enter or the button submits once there are at least 4 characters.
 * Reset it by changing its `key` (or by bumping `error`).
 */
export function PinInput({
	onSubmit,
	submitLabel = "Continue",
	error,
	success = false,
	disabled = false,
	autoFocus = true,
	message,
	label,
	id,
	className = "",
}: Props) {
	const [value, setValue] = useState("");
	const [shaking, setShaking] = useState(false);
	const [focused, setFocused] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);
	const hintId = useId();

	useEffect(() => {
		if (!error) return;
		setValue("");
		setShaking(true);
		const timer = setTimeout(() => setShaking(false), SHAKE_MS);
		return () => clearTimeout(timer);
	}, [error]);

	// Keep the caret in the field whenever it becomes usable again (mount,
	// after a submit resolves, the end of a lockout).
	useEffect(() => {
		if (autoFocus && !disabled) inputRef.current?.focus();
	}, [autoFocus, disabled]);

	const count = passcodeLength(value);
	const full = count >= PASSCODE_MAX;
	const ready = canSubmitPasscode(value) && !disabled;

	function submit() {
		if (ready) onSubmit(value);
	}

	function onPaste(event: ClipboardEvent<HTMLInputElement>) {
		event.preventDefault();
		if (disabled) return;
		// A paste replaces the whole passcode rather than inserting at the
		// caret (trimmed to the 32-character limit).
		setValue(sanitizePasscode(event.clipboardData.getData("text")));
	}

	function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		if (event.key === "Enter") {
			event.preventDefault();
			submit();
		}
	}

	const boxes = count + (full ? 0 : 1);
	const size = passcodeBoxSize(boxes);
	const caretShown = focused && !disabled && !full;

	return (
		<div
			className={`pin-input${shaking ? " is-error" : ""}${success ? " is-success" : ""} ${className}`}
			style={{ "--pin-box": `${size}px` } as CSSProperties}
		>
			<div className="pin-input-row">
				<input
					ref={inputRef}
					id={id}
					className="pin-input-field"
					type="text"
					autoComplete="off"
					autoCorrect="off"
					autoCapitalize="off"
					spellCheck={false}
					enterKeyHint="go"
					aria-label={label}
					aria-describedby={hintId}
					value={value}
					readOnly={disabled}
					onChange={(event) => {
						if (!disabled) setValue(sanitizePasscode(event.target.value));
					}}
					onPaste={onPaste}
					onKeyDown={onKeyDown}
					onFocus={() => setFocused(true)}
					onBlur={() => setFocused(false)}
				/>
				{/* A picture of the field, which lies transparent on top —
				    a tap anywhere on the boxes lands in it. */}
				<div className="pin-input-boxes" aria-hidden="true">
					{Array.from({ length: boxes }, (_, index) => {
						const filled = index < count;
						return (
							<span
								// Boxes only ever grow/shrink at the end, so the index
								// is a stable identity.
								// biome-ignore lint/suspicious/noArrayIndexKey: positional boxes
								key={index}
								className={`pin-input-box${filled ? " is-filled" : ""}${
									!filled && caretShown ? " is-active" : ""
								}`}
							>
								{filled ? (
									<span className="pin-input-dot" />
								) : caretShown ? (
									<span className="pin-input-caret" />
								) : null}
							</span>
						);
					})}
				</div>
			</div>
			<p id={hintId} className="pin-input-hint">
				<span>
					{PASSCODE_MIN}–{PASSCODE_MAX} characters
				</span>
				<span className="pin-input-sr" aria-live="polite">
					{passcodeProgressLabel(value)}
				</span>
			</p>
			{message !== undefined ? (
				<p className="lock-step-error" role="alert">
					{message}
				</p>
			) : null}
			<button
				type="button"
				className="pin-dialog-confirm pin-input-submit"
				disabled={!ready}
				onClick={submit}
			>
				{submitLabel}
			</button>
		</div>
	);
}
