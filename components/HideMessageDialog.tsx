"use client";

import { Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Props = {
	/** "hide" from the message menu; "show" from a collapsed row we had also hidden from the partner. */
	mode: "hide" | "show";
	/** The other member of the secret chat. */
	partnerName: string;
	onCancel: () => void;
	/** `forBoth` false = only for the caller. */
	onConfirm: (forBoth: boolean) => void;
	/** Extra classes for the overlay / card (e.g. the secret chat's look). */
	overlayClassName?: string;
	cardClassName?: string;
};

/**
 * "Hide message?" / "Show message?" confirm for secret chats, built like
 * the Delete and Pin dialogs: "Also hide/show for <partner>" (on by
 * default) applies it to the partner too; off keeps it to the caller's own
 * view. Escape cancels.
 */
export function HideMessageDialog({
	mode,
	partnerName,
	onCancel,
	onConfirm,
	overlayClassName = "",
	cardClassName = "",
}: Props) {
	const [forBoth, setForBoth] = useState(true);
	const cancelRef = useRef<HTMLButtonElement>(null);
	const hide = mode === "hide";
	const Icon = hide ? EyeOff : Eye;

	useEffect(() => {
		cancelRef.current?.focus();
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") onCancel();
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [onCancel]);

	return (
		<div className={`modal-overlay pin-dialog-overlay ${overlayClassName}`}>
			<div
				className={`modal-card pin-dialog ${cardClassName}`}
				role="alertdialog"
				aria-modal="true"
				aria-labelledby="visibility-message-title"
				aria-describedby="visibility-message-desc"
			>
				<div className="pin-dialog-icon" aria-hidden="true">
					<Icon size={22} strokeWidth={2.2} />
				</div>
				<h2 id="visibility-message-title" className="pin-dialog-title">
					{hide ? "Hide message?" : "Show message?"}
				</h2>
				<p id="visibility-message-desc" className="pin-dialog-desc">
					{hide
						? "You can show it again anytime."
						: "It becomes visible again."}
				</p>

				<button
					type="button"
					role="switch"
					aria-checked={forBoth}
					className={`pin-dialog-option${forBoth ? " is-on" : ""}`}
					onClick={() => setForBoth((value) => !value)}
				>
					<span className="pin-dialog-avatar" aria-hidden="true">
						{partnerName.slice(0, 2).toUpperCase()}
					</span>
					<span className="pin-dialog-option-text">
						<span className="pin-dialog-option-title">
							{hide ? "Also hide for" : "Also show for"} {partnerName}
						</span>
						<span className="pin-dialog-option-sub">
							{hide
								? forBoth
									? `${partnerName} won't see it either`
									: "Only hidden for you"
								: forBoth
									? `${partnerName} will see it again`
									: "Only shown for you"}
						</span>
					</span>
					<span className="pin-dialog-switch" aria-hidden="true">
						<span className="pin-dialog-knob" />
					</span>
				</button>
				{hide && forBoth && (
					<p className="pin-dialog-desc hide-dialog-warning">
						If {partnerName} already saw it, they may have a copy.
					</p>
				)}

				<div className="pin-dialog-actions">
					<button
						type="button"
						ref={cancelRef}
						className="pin-dialog-cancel"
						onClick={onCancel}
					>
						Cancel
					</button>
					<button
						type="button"
						className="pin-dialog-confirm"
						onClick={() => onConfirm(forBoth)}
					>
						<Icon size={15} strokeWidth={2.4} aria-hidden="true" />
						{hide ? "Hide" : "Show"}
					</button>
				</div>
			</div>
		</div>
	);
}
