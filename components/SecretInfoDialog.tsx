"use client";

import { Lock, X } from "lucide-react";
import { useEffect, useRef } from "react";

export const SECRET_INFO_COPY =
	"To use secret chats, set a Secret Chat password in Settings → Secret Chat";

type Props = {
	/** Body text. Defaults to the "set a password first" info copy. */
	message?: string;
	/** When set, shows the "Open settings" button. */
	onOpenSettings?: () => void;
	onClose: () => void;
};

/**
 * The small Secret Chat notice card: the "set a password first" info (with
 * an "Open settings" button) and the one-line notices the chat menu needs
 * (partner not ready, blocked) — the app has no toast system.
 */
export function SecretInfoDialog({
	message = SECRET_INFO_COPY,
	onOpenSettings,
	onClose,
}: Props) {
	const primaryRef = useRef<HTMLButtonElement>(null);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	useEffect(() => {
		primaryRef.current?.focus();
	}, []);

	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key !== "Escape") return;
			event.stopPropagation();
			onCloseRef.current();
		}
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, []);

	return (
		<div className="modal-overlay secret-overlay">
			<div
				className="modal-card secret-dialog"
				role="dialog"
				aria-modal="true"
				aria-labelledby="secret-info-title"
			>
				<div className="forward-card-header">
					<h2 id="secret-info-title" className="secret-dialog-title">
						<span className="secret-dialog-icon">
							<Lock size={15} />
						</span>
						Secret chat
					</h2>
					<button
						type="button"
						className="icon-button"
						onClick={onClose}
						aria-label="Close"
					>
						<X size={18} />
					</button>
				</div>
				<p className="modal-copy secret-info-copy">{message}</p>
				<div className="modal-actions">
					{onOpenSettings ? (
						<>
							<button type="button" className="modal-cancel" onClick={onClose}>
								Not now
							</button>
							<button
								ref={primaryRef}
								type="button"
								className="modal-submit"
								onClick={() => {
									onClose();
									onOpenSettings();
								}}
							>
								Open settings
							</button>
						</>
					) : (
						<button
							ref={primaryRef}
							type="button"
							className="modal-submit"
							onClick={onClose}
						>
							OK
						</button>
					)}
				</div>
			</div>
		</div>
	);
}
