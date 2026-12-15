"use client";

import { Eye, EyeOff } from "lucide-react";
import {
	type ClipboardEvent,
	type Ref,
	useEffect,
	useId,
	useState,
} from "react";
import { maskedCells, sanitizePasscode } from "@/lib/chat/lockUi";

type Props = {
	value: string;
	onChange: (value: string) => void;
	/** Enter pressed in the field. */
	onEnter?: () => void;
	/** Show the real characters instead of `*`. */
	reveal?: boolean;
	/** Renders the eye button; called when it's pressed. */
	onToggleReveal?: () => void;
	/** Accessible name, e.g. "Passcode". */
	label: string;
	/** Inline message under the field (error or hint). */
	message?: string | null;
	/** Bump (any new truthy value) to shake the field and paint it red. */
	errorKey?: number;
	disabled?: boolean;
	autoFocus?: boolean;
	id?: string;
	inputRef?: Ref<HTMLInputElement>;
};

const SHAKE_MS = 420;

/**
 * A passcode field drawn as spaced asterisks with a blinking underscore
 * caret — `* * * * _` (caret only while focused). A transparent real
 * input lies on top for typing, paste and the mobile keyboard; the eye
 * button flips to the real characters. Any characters, 4–32 — the same
 * sanitising as the /lock boxes (control characters dropped, clamp to 32).
 */
export function MaskedPasscodeField({
	value,
	onChange,
	onEnter,
	reveal = false,
	onToggleReveal,
	label,
	message,
	errorKey = 0,
	disabled = false,
	autoFocus = false,
	id,
	inputRef,
}: Props) {
	const [focused, setFocused] = useState(false);
	const [shaking, setShaking] = useState(false);
	const ownId = useId();
	const fieldId = id ?? ownId;
	const messageId = `${fieldId}-message`;

	useEffect(() => {
		if (!errorKey) return;
		setShaking(true);
		const timer = setTimeout(() => setShaking(false), SHAKE_MS);
		return () => clearTimeout(timer);
	}, [errorKey]);

	function onPaste(event: ClipboardEvent<HTMLInputElement>) {
		event.preventDefault();
		if (disabled) return;
		// A paste replaces the whole value rather than inserting at the caret.
		onChange(sanitizePasscode(event.clipboardData.getData("text")));
	}

	const cells = maskedCells(value, reveal);
	const invalid = Boolean(message);

	return (
		<div className="masked-field-wrap">
			<div
				className={`masked-field${focused ? " is-focused" : ""}${
					shaking ? " is-shaking" : ""
				}${invalid ? " is-invalid" : ""}${disabled ? " is-disabled" : ""}`}
			>
				<div className="masked-field-display" aria-hidden="true">
					{cells.length === 0 && !focused ? (
						<span className="masked-field-placeholder">{label}</span>
					) : null}
					{cells.map((cell, index) => (
						<span
							// Cells only change at the end; position is the identity.
							// biome-ignore lint/suspicious/noArrayIndexKey: positional cells
							key={index}
							className={`masked-field-cell${reveal ? " is-revealed" : ""}`}
						>
							{cell === " " ? " " : cell}
						</span>
					))}
					{focused && !disabled ? (
						<span className="masked-field-caret">_</span>
					) : null}
				</div>
				<input
					ref={inputRef}
					id={fieldId}
					className="masked-field-input"
					type="text"
					autoComplete="off"
					autoCorrect="off"
					autoCapitalize="off"
					spellCheck={false}
					aria-label={label}
					aria-describedby={message ? messageId : undefined}
					aria-invalid={invalid || undefined}
					value={value}
					readOnly={disabled}
					// biome-ignore lint/a11y/noAutofocus: first field of a step the user just opened
					autoFocus={autoFocus}
					onChange={(event) => {
						if (!disabled) onChange(sanitizePasscode(event.target.value));
					}}
					onPaste={onPaste}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							onEnter?.();
						}
					}}
					onFocus={() => setFocused(true)}
					onBlur={() => setFocused(false)}
				/>
				{onToggleReveal ? (
					<button
						type="button"
						className="masked-field-eye"
						onClick={onToggleReveal}
						// Don't steal focus from the field being typed in.
						onPointerDown={(event) => event.preventDefault()}
						aria-label={reveal ? "Hide passcode" : "Show passcode"}
						aria-pressed={reveal}
					>
						{reveal ? <EyeOff size={17} /> : <Eye size={17} />}
					</button>
				) : null}
			</div>
			<p
				id={messageId}
				className={`masked-field-message${invalid ? " is-error" : ""}`}
				role={invalid ? "alert" : undefined}
			>
				{message ?? ""}
			</p>
		</div>
	);
}
