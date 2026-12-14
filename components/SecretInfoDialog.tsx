"use client";

import { ChevronRight, Lock, Settings, ShieldCheck } from "lucide-react";
import { useEffect, useRef } from "react";

export const SECRET_INFO_COPY =
	"Create a Secret Chat password to start end-to-end encrypted chats.";

type Props = {
	/** Body text. Defaults to the "set a password first" info copy. */
	message?: string;
	/** When set, shows the "Open settings" button. */
	onOpenSettings?: () => void;
	onClose: () => void;
};

/**
 * The small Secret Chat notice card, built like the Pin/Delete dialogs: the
 * "set a password first" info (with an "Open settings" button and the
 * Settings › Secret Chat path) and the one-line notices the chat menu needs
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
	const setup = Boolean(onOpenSettings);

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
		<div className="modal-overlay pin-dialog-overlay">
			<div
				className="modal-card pin-dialog secret-info-dialog"
				role="dialog"
				aria-modal="true"
				aria-labelledby="secret-info-title"
				aria-describedby="secret-info-desc"
			>
				<div className="pin-dialog-icon secret-info-icon" aria-hidden="true">
					{setup ? (
						<Lock size={22} strokeWidth={2.2} />
					) : (
						<ShieldCheck size={22} strokeWidth={2.2} />
					)}
				</div>
				<h2 id="secret-info-title" className="pin-dialog-title">
					{setup ? "Set up Secret Chat" : "Secret chat"}
				</h2>
				<p id="secret-info-desc" className="pin-dialog-desc">
					{message}
				</p>

				{setup && (
					<div className="secret-info-path">
						<span className="secret-info-path-step">
							<Settings size={13} aria-hidden="true" />
							Settings
						</span>
						<ChevronRight size={13} aria-hidden="true" />
						<span className="secret-info-path-step is-target">
							<Lock size={13} aria-hidden="true" />
							Secret Chat
						</span>
					</div>
				)}

				<div
					className={`pin-dialog-actions${setup ? "" : " secret-info-single"}`}
				>
					{setup ? (
						<>
							<button
								type="button"
								className="pin-dialog-cancel"
								onClick={onClose}
							>
								Not now
							</button>
							<button
								ref={primaryRef}
								type="button"
								className="pin-dialog-confirm secret-info-confirm"
								onClick={() => {
									onClose();
									onOpenSettings?.();
								}}
							>
								<Settings size={15} strokeWidth={2.4} aria-hidden="true" />
								Open settings
							</button>
						</>
					) : (
						<button
							ref={primaryRef}
							type="button"
							className="pin-dialog-confirm secret-info-confirm"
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
