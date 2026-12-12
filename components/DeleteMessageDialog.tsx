"use client";

import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Props = {
	/** The other member of the 1:1 chat. */
	partnerName: string;
	onCancel: () => void;
	/** `forBoth` false = hide it for the caller only ("delete for me"). */
	onConfirm: (forBoth: boolean) => void;
	/** Extra classes for the overlay / card (e.g. the secret chat's look). */
	overlayClassName?: string;
	cardClassName?: string;
};

/**
 * Telegram's "Delete message?" confirm for 1:1 chats: "Also delete for
 * <partner>" (on by default) removes it for both; off hides it from the
 * caller's own view only. Escape cancels. Shares the pin dialog's look.
 */
export function DeleteMessageDialog({
	partnerName,
	onCancel,
	onConfirm,
	overlayClassName = "",
	cardClassName = "",
}: Props) {
	const [forBoth, setForBoth] = useState(true);
	const cancelRef = useRef<HTMLButtonElement>(null);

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
				aria-labelledby="delete-message-title"
				aria-describedby="delete-message-desc"
			>
				<div className="pin-dialog-icon is-danger" aria-hidden="true">
					<Trash2 size={22} strokeWidth={2.2} />
				</div>
				<h2 id="delete-message-title" className="pin-dialog-title">
					Delete message?
				</h2>
				<p id="delete-message-desc" className="pin-dialog-desc">
					This can't be undone.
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
							Also delete for {partnerName}
						</span>
						<span className="pin-dialog-option-sub">
							{forBoth
								? `${partnerName} won't see it either`
								: "Only removed for you"}
						</span>
					</span>
					<span className="pin-dialog-switch" aria-hidden="true">
						<span className="pin-dialog-knob" />
					</span>
				</button>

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
						className="pin-dialog-confirm is-danger"
						onClick={() => onConfirm(forBoth)}
					>
						<Trash2 size={15} strokeWidth={2.4} aria-hidden="true" />
						Delete
					</button>
				</div>
			</div>
		</div>
	);
}
