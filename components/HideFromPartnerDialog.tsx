"use client";

import { EyeOff } from "lucide-react";
import { useEffect, useRef } from "react";

type Props = {
	/** The other member of the secret chat. */
	partnerName: string;
	onCancel: () => void;
	onConfirm: () => void;
	/** Extra classes for the overlay / card (e.g. the secret chat's look). */
	overlayClassName?: string;
	cardClassName?: string;
};

/**
 * "Hide from <partner>?" confirm for the author's own secret message. Says
 * plainly what hiding can't do: a message the partner already saw stays
 * seen. Escape cancels. Shares the pin dialog's look.
 */
export function HideFromPartnerDialog({
	partnerName,
	onCancel,
	onConfirm,
	overlayClassName = "",
	cardClassName = "",
}: Props) {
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
				aria-labelledby="hide-partner-title"
				aria-describedby="hide-partner-desc"
			>
				<div className="pin-dialog-icon" aria-hidden="true">
					<EyeOff size={22} strokeWidth={2.2} />
				</div>
				<h2 id="hide-partner-title" className="pin-dialog-title">
					Hide from {partnerName}?
				</h2>
				<p id="hide-partner-desc" className="pin-dialog-desc">
					{partnerName} won't see this message until you show it again. If{" "}
					{partnerName} already saw it, hiding can't undo that.
				</p>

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
						onClick={onConfirm}
					>
						<EyeOff size={15} strokeWidth={2.4} aria-hidden="true" />
						Hide
					</button>
				</div>
			</div>
		</div>
	);
}
