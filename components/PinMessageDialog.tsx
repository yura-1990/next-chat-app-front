"use client";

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
		<div className={`modal-overlay ${overlayClassName}`}>
			<div
				className={`modal-card ${cardClassName}`}
				role="dialog"
				aria-modal="true"
				aria-labelledby="pin-message-title"
			>
				<h2 id="pin-message-title">Pin message?</h2>
				<label className="pin-dialog-check">
					<input
						type="checkbox"
						checked={forBoth}
						onChange={(e) => setForBoth(e.target.checked)}
					/>
					<span>Also pin for {partnerName}</span>
				</label>
				<div className="modal-actions">
					<button type="button" className="modal-cancel" onClick={onCancel}>
						Cancel
					</button>
					<button
						type="button"
						ref={pinRef}
						className="modal-submit"
						onClick={() => onConfirm(forBoth)}
					>
						Pin
					</button>
				</div>
			</div>
		</div>
	);
}
