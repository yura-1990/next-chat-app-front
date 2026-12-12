"use client";

import { ChevronRight, KeyRound, Lock, X } from "lucide-react";
import { memo, useEffect, useRef } from "react";
import type { SecretPasswordMode } from "@/components/SecretPasswordDialog";
import { avatarForUsername, colorForUsername } from "@/lib/chat/presentation";
import type { SecretChatItem, SecretStatus } from "@/lib/secret/useSecretChat";

type Props = {
	status: SecretStatus;
	chats: SecretChatItem[];
	/** Opens the password dialog (owned by the page) in this mode. */
	onRequestPassword: (mode: SecretPasswordMode) => void;
	onLock: () => void;
	onOpenChat: (chatId: string) => void;
	onClose: () => void;
};

let timeFormat: Intl.DateTimeFormat | null = null;
let dateFormat: Intl.DateTimeFormat | null = null;

/** "14:05" today, "12 Dec" otherwise — like the main chat list. */
function formatListTime(ms: number | null): string {
	if (ms === null) return "";
	const date = new Date(ms);
	if (date.toDateString() === new Date().toDateString()) {
		timeFormat ??= new Intl.DateTimeFormat(undefined, {
			hour: "2-digit",
			minute: "2-digit",
		});
		return timeFormat.format(date);
	}
	dateFormat ??= new Intl.DateTimeFormat(undefined, {
		day: "numeric",
		month: "short",
	});
	return dateFormat.format(date);
}

const SecretChatRow = memo(function SecretChatRow({
	chat,
	onOpen,
}: {
	chat: SecretChatItem;
	onOpen: (chatId: string) => void;
}) {
	return (
		<li>
			<button
				type="button"
				className="conversation secret-list-row"
				onClick={() => onOpen(chat.chatId)}
			>
				<span
					className={`avatar avatar-${colorForUsername(chat.partnerUsername)}`}
				>
					{chat.partnerAvatarUrl ? (
						// biome-ignore lint/performance/noImgElement: server-optimized, cache-friendly avatar URL — next/image's optimizer has no use here
						<img src={chat.partnerAvatarUrl} alt="" />
					) : (
						avatarForUsername(chat.partnerUsername)
					)}
					<i className="secret-avatar-lock" aria-hidden="true">
						<Lock size={9} />
					</i>
				</span>
				<span className="conversation-copy">
					<span className="conversation-name">{chat.partnerUsername}</span>
					<span className="conversation-preview secret-snippet">
						{chat.lastSnippet ?? "No messages yet"}
					</span>
				</span>
				<span className="conversation-meta">
					<span className="conversation-time">
						{formatListTime(chat.lastAtMs)}
					</span>
					{chat.unreadCount > 0 && (
						<span className="unread-count">
							{chat.unreadCount > 99 ? "99+" : chat.unreadCount}
						</span>
					)}
				</span>
			</button>
		</li>
	);
});

/** Settings → Secret Chat: on/off toggle, the secret chat list, passwords. */
export function SecretChatPanel({
	status,
	chats,
	onRequestPassword,
	onLock,
	onOpenChat,
	onClose,
}: Props) {
	const toggleRef = useRef<HTMLButtonElement>(null);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;
	const unlocked = status === "unlocked";
	const canToggle = status === "locked" || status === "unlocked";

	useEffect(() => {
		toggleRef.current?.focus();
	}, []);

	// Bubble phase: a password dialog on top handles Escape in the capture
	// phase and stops it, so this only fires when the panel is topmost.
	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") onCloseRef.current();
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	return (
		<div className="modal-overlay secret-overlay">
			<div
				className="modal-card secret-dialog secret-panel-card"
				role="dialog"
				aria-modal="true"
				aria-labelledby="secret-panel-title"
			>
				<div className="forward-card-header">
					<h2 id="secret-panel-title" className="secret-dialog-title">
						<span className="secret-dialog-icon">
							<Lock size={15} />
						</span>
						Secret Chat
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

				<div className="secret-toggle-row">
					<span className="settings-field-text">
						<strong className="secret-toggle-label">Secret Chat</strong>
						<small className="secret-toggle-hint">
							{status === "loading"
								? "Loading…"
								: status === "no_keys"
									? "Set a password to start secret chats"
									: unlocked
										? "Unlocked in this tab"
										: "Locked"}
						</small>
					</span>
					<button
						ref={toggleRef}
						type="button"
						role="switch"
						aria-checked={unlocked}
						aria-label="Secret Chat"
						className={`secret-switch ${unlocked ? "secret-switch-on" : ""}`}
						disabled={!canToggle}
						onClick={() => {
							if (unlocked) onLock();
							else onRequestPassword("unlock");
						}}
					>
						<span className="secret-switch-knob" />
					</button>
				</div>

				{unlocked ? (
					chats.length > 0 ? (
						<ul className="secret-list">
							{chats.map((chat) => (
								<SecretChatRow
									key={chat.chatId}
									chat={chat}
									onOpen={onOpenChat}
								/>
							))}
						</ul>
					) : (
						<p className="secret-panel-empty">
							No secret chats yet. Start one from a chat's "..." menu.
						</p>
					)
				) : status === "locked" ? (
					<p className="secret-panel-empty">
						Turn Secret Chat on to see your secret chats.
					</p>
				) : null}

				<div className="secret-panel-actions">
					{status === "no_keys" ? (
						<button
							type="button"
							className="settings-field settings-field-button"
							onClick={() => onRequestPassword("setup")}
						>
							<span className="settings-field-label">
								<span className="settings-field-icon">
									<KeyRound size={15} />
								</span>
								<span className="settings-field-text">
									<strong>Set password</strong>
								</span>
							</span>
							<ChevronRight size={16} className="settings-field-chevron" />
						</button>
					) : status === "loading" ? null : (
						<>
							<button
								type="button"
								className="settings-field settings-field-button"
								onClick={() => onRequestPassword("change")}
							>
								<span className="settings-field-label">
									<span className="settings-field-icon">
										<KeyRound size={15} />
									</span>
									<span className="settings-field-text">
										<strong>Change password</strong>
									</span>
								</span>
								<ChevronRight size={16} className="settings-field-chevron" />
							</button>
							<button
								type="button"
								className="settings-field settings-field-button"
								onClick={() => onRequestPassword("forgot")}
							>
								<span className="settings-field-label">
									<span className="settings-field-icon">
										<Lock size={15} />
									</span>
									<span className="settings-field-text">
										<strong>Forgot Secret Chat password</strong>
									</span>
								</span>
								<ChevronRight size={16} className="settings-field-chevron" />
							</button>
						</>
					)}
				</div>
			</div>
		</div>
	);
}
