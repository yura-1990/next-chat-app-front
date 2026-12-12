"use client";

import { Pin } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Props = {
	/** The other member of the direct chat. */
	partnerName: string;
	onCancel: () => void;
	/** `forBoth` false = a personal pin only the caller sees. */
	onConfirm: (forBoth: boolean) => void;
	/** Extra classes for the overlay / card (e.g. the secret chat's look). */
	overlayClassName?: string;
	cardClassName?: string;
};

/**
 * Telegram's "Pin message?" confirm for direct chats: "Also pin for
 * <partner>" (on by default) makes it a shared pin; off pins it for the
 * caller only. Escape cancels.
 */
export function PinMessageDialog({
	partnerName,
	onCancel,
	onConfirm,
	overlayClassName = "",
	cardClassName = "",
}: Props) {
	const [forBoth, setForBoth] = useState(true);
	const pinRef = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		pinRef.current?.focus();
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
				role="dialog"
				aria-modal="true"
				aria-labelledby="pin-message-title"
				aria-describedby="pin-message-desc"
			>
				<div className="pin-dialog-icon" aria-hidden="true">
					<Pin size={22} strokeWidth={2.2} />
				</div>
				<h2 id="pin-message-title" className="pin-dialog-title">
					Pin message?
				</h2>
				<p id="pin-message-desc" className="pin-dialog-desc">
					It will stay at the top of this chat.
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
							Also pin for {partnerName}
						</span>
						<span className="pin-dialog-option-sub">
							{forBoth
								? `${partnerName} will see it pinned too`
								: "Only you will see this pin"}
						</span>
					</span>
					<span className="pin-dialog-switch" aria-hidden="true">
						<span className="pin-dialog-knob" />
					</span>
				</button>

				<div className="pin-dialog-actions">
					<button
						type="button"
						className="pin-dialog-cancel"
						onClick={onCancel}
					>
						Cancel
					</button>
					<button
						type="button"
						ref={pinRef}
						className="pin-dialog-confirm"
						onClick={() => onConfirm(forBoth)}
					>
						<Pin size={15} strokeWidth={2.4} aria-hidden="true" />
						Pin
					</button>
				</div>
			</div>
		</div>
	);
}
