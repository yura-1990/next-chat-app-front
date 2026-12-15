"use client";

import { type ClipboardEvent, useEffect, useId, useRef, useState } from "react";
import {
	activePinIndex,
	nextPinState,
	PIN_LENGTH,
	pinFromPaste,
	pinProgressLabel,
} from "@/lib/chat/lockUi";

type Props = {
	/** Called once all four digits are in. */
	onComplete: (pin: string) => void;
	/**
	 * Bump this (any new truthy value, e.g. an error counter) to shake the
	 * boxes, flash them red and clear them — "wrong PIN" / "PINs don't
	 * match". A truthy value at mount shakes too (a step that was sent
	 * back to after a mismatch).
	 */
	error?: number | boolean;
	/** Paints the filled boxes green — "accepted", just before moving on. */
	success?: boolean;
	disabled?: boolean;
	autoFocus?: boolean;
	/** Accessible name of the field, e.g. "Enter your PIN". */
	label: string;
	id?: string;
	className?: string;
};

const SLOTS = Array.from({ length: PIN_LENGTH }, (_, index) => index);
const SHAKE_MS = 420;

/**
 * Four PIN boxes `[ ][ ][ ][ ]` backed by one visually hidden numeric
 * input: digits only, the highlight advances as digits come in, Backspace
 * steps back, a pasted PIN fills every box, entered digits show as dots,
 * and `onComplete` fires at the fourth digit. Reset it by changing its
 * `key` (or by bumping `error`).
 */
export function PinInput({
	onComplete,
	error,
	success = false,
	disabled = false,
	autoFocus = true,
	label,
	id,
	className = "",
}: Props) {
	const [pin, setPin] = useState("");
	const [shaking, setShaking] = useState(false);
	const [focused, setFocused] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);
	const progressId = useId();

	useEffect(() => {
		if (!error) return;
		setPin("");
		setShaking(true);
		const timer = setTimeout(() => setShaking(false), SHAKE_MS);
		return () => clearTimeout(timer);
	}, [error]);

	// Keep the caret in the field whenever it becomes usable again (mount,
	// after a submit resolves, the end of a lockout).
	useEffect(() => {
		if (autoFocus && !disabled) inputRef.current?.focus();
	}, [autoFocus, disabled]);

	function onChange(raw: string) {
		if (disabled) return;
		// No maxLength on the field: it would cut a value before the
		// non-digits are dropped. Capping happens here instead.
		const next = nextPinState(pin, raw);
		setPin(next.pin);
		if (next.complete) onComplete(next.pin);
	}

	function onPaste(event: ClipboardEvent<HTMLInputElement>) {
		event.preventDefault();
		if (disabled) return;
		// A paste replaces the whole PIN rather than inserting at the caret.
		const next = pinFromPaste(event.clipboardData.getData("text"));
		setPin(next.pin);
		if (next.complete) onComplete(next.pin);
	}

	const active = activePinIndex(pin);

	return (
		<div
			className={`pin-input${shaking ? " is-error" : ""}${success ? " is-success" : ""} ${className}`}
		>
			<input
				ref={inputRef}
				id={id}
				className="pin-input-field"
				type="text"
				inputMode="numeric"
				autoComplete="off"
				autoCorrect="off"
				autoCapitalize="off"
				spellCheck={false}
				pattern="[0-9]*"
				aria-label={label}
				aria-describedby={progressId}
				value={pin}
				readOnly={disabled}
				onChange={(event) => onChange(event.target.value)}
				onPaste={onPaste}
				onFocus={() => setFocused(true)}
				onBlur={() => setFocused(false)}
			/>
			<span id={progressId} className="pin-input-sr" aria-live="polite">
				{pinProgressLabel(pin)}
			</span>
			{/* The boxes are a picture of the field, which lies transparent on
			    top of them — a tap anywhere on the boxes lands in it. */}
			<div className="pin-input-boxes" aria-hidden="true">
				{SLOTS.map((slot) => (
					<span
						key={slot}
						className={`pin-input-box${slot < pin.length ? " is-filled" : ""}${
							focused && !disabled && slot === active ? " is-active" : ""
						}`}
					>
						{slot < pin.length ? (
							<span className="pin-input-dot" />
						) : focused && !disabled && slot === active ? (
							<span className="pin-input-caret" />
						) : null}
					</span>
				))}
			</div>
		</div>
	);
}
