"use client";

import {
	ArrowLeft,
	CheckCheck,
	Lock,
	MoreHorizontal,
	Send,
	ShieldCheck,
	Trash2,
} from "lucide-react";
import {
	type FormEvent,
	memo,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { avatarForUsername, colorForUsername } from "@/lib/chat/presentation";
import type {
	SecretChatItem,
	SecretMessage,
	SecretStatus,
} from "@/lib/secret/useSecretChat";

type Props = {
	chatId: string;
	/** The chat's list entry; undefined once it's deleted (either side). */
	chat: SecretChatItem | undefined;
	status: SecretStatus;
	messages: SecretMessage[];
	loadMessages: (chatId: string) => Promise<void>;
	send: (chatId: string, text: string) => Promise<void>;
	deleteChat: (chatId: string) => Promise<void>;
	onRequestUnlock: () => void;
	onBack: () => void;
};

/** Distance from the bottom (px) that still counts as "at the bottom". */
const STICK_TO_BOTTOM_PX = 120;

/**
 * Plain text only: React escapes it and nothing parses links or formatting,
 * so a secret message can never trigger a fetch (no link previews).
 */
const SecretMessageRow = memo(function SecretMessageRow({
	message,
}: {
	message: SecretMessage;
}) {
	return (
		<div
			className={`message-row secret-message-row ${message.fromMe ? "message-row-mine" : ""}`}
		>
			<div
				className={`message-bubble secret-bubble ${message.fromMe ? "bubble-mine" : ""}`}
			>
				{message.text === null ? (
					<p className="secret-undecryptable">Unable to decrypt</p>
				) : (
					<p>{message.text}</p>
				)}
				<span className="message-meta">
					{message.time}
					{message.fromMe && <CheckCheck size={14} />}
				</span>
			</div>
		</div>
	);
});

/** Replaces the main chat area while a secret chat is open. */
export function SecretChatScreen({
	chatId,
	chat,
	status,
	messages,
	loadMessages,
	send,
	deleteChat,
	onRequestUnlock,
	onBack,
}: Props) {
	const [draft, setDraft] = useState("");
	const [sending, setSending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [loadError, setLoadError] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const scrollRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const stickRef = useRef(true);
	const seenChatRef = useRef(false);
	const cancelDeleteRef = useRef<HTMLButtonElement>(null);
	const unlocked = status === "unlocked";
	const name = chat?.partnerUsername ?? "";

	// Decrypt + show history on open (and again after an unlock). The vault
	// marks the chat read once the page is in.
	useEffect(() => {
		if (!unlocked) return;
		setLoadError(false);
		stickRef.current = true;
		loadMessages(chatId).catch(() => setLoadError(true));
	}, [chatId, unlocked, loadMessages]);

	// Deleted (by us or by the partner) while open: leave the screen. Only
	// once the chat has been seen in the list, so a list refresh that
	// failed right after creating the chat doesn't bounce the user out.
	useEffect(() => {
		if (chat) seenChatRef.current = true;
		else if (unlocked && seenChatRef.current) onBack();
	}, [unlocked, chat, onBack]);

	// Focus the safe choice in the destructive confirm.
	useEffect(() => {
		if (confirmDelete) cancelDeleteRef.current?.focus();
	}, [confirmDelete]);

	// Grow the composer with its text, up to the CSS max-height.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-measure on every draft change
	useLayoutEffect(() => {
		const el = inputRef.current;
		if (!el) return;
		el.style.height = "auto";
		el.style.height = `${el.scrollHeight}px`;
	}, [draft]);

	useEffect(() => {
		if (unlocked) inputRef.current?.focus();
	}, [unlocked]);

	// Escape closes the menu / confirm, innermost first.
	useEffect(() => {
		if (!menuOpen && !confirmDelete) return;
		function onKeyDown(event: KeyboardEvent) {
			if (event.key !== "Escape") return;
			setMenuOpen(false);
			setConfirmDelete(false);
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [menuOpen, confirmDelete]);

	// Keep the newest message in view while the user is at the bottom.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the list grows
	useLayoutEffect(() => {
		const el = scrollRef.current;
		if (el && stickRef.current) el.scrollTop = el.scrollHeight;
	}, [messages.length]);

	function handleScroll() {
		const el = scrollRef.current;
		if (!el) return;
		stickRef.current =
			el.scrollHeight - el.scrollTop - el.clientHeight < STICK_TO_BOTTOM_PX;
	}

	async function submit(event?: FormEvent) {
		event?.preventDefault();
		const text = draft;
		if (!text.trim() || sending || !unlocked) return;
		setSending(true);
		setError(null);
		try {
			await send(chatId, text);
			setDraft("");
			stickRef.current = true;
		} catch (err) {
			setError(
				err instanceof Error && err.message === "Message is too long"
					? "Message is too long"
					: "Couldn't send — try again.",
			);
		} finally {
			setSending(false);
			inputRef.current?.focus();
		}
	}

	async function confirmDeleteChat() {
		setDeleting(true);
		try {
			await deleteChat(chatId);
			onBack();
		} catch {
			setDeleting(false);
			setConfirmDelete(false);
			setError("Couldn't delete the secret chat — try again.");
		}
	}

	return (
		<div className="secret-screen">
			<header className="chat-header secret-header">
				<button
					type="button"
					className="icon-button"
					title="Back"
					aria-label="Back"
					onClick={onBack}
				>
					<ArrowLeft size={18} />
				</button>
				<div className="chat-person secret-person">
					<span className={`avatar avatar-${colorForUsername(name || "?")}`}>
						{chat?.partnerAvatarUrl ? (
							// biome-ignore lint/performance/noImgElement: server-optimized, cache-friendly avatar URL — next/image's optimizer has no use here
							<img src={chat.partnerAvatarUrl} alt="" />
						) : (
							avatarForUsername(name)
						)}
					</span>
					<span className="chat-person-copy">
						<strong>{name}</strong>
						<small className="secret-header-label">
							<Lock size={10} />
							Secret chat
						</small>
					</span>
				</div>
				<div className="header-actions">
					<div className="chat-menu-wrap">
						<button
							type="button"
							className="icon-button"
							title="More"
							aria-label="More"
							aria-expanded={menuOpen}
							onClick={() => setMenuOpen((open) => !open)}
						>
							<MoreHorizontal size={20} />
						</button>
						{menuOpen && (
							<>
								<button
									type="button"
									className="chat-menu-backdrop"
									aria-label="Close menu"
									onClick={() => setMenuOpen(false)}
								/>
								<div className="chat-menu secret-menu">
									<button
										type="button"
										className="chat-menu-danger"
										onClick={() => {
											setMenuOpen(false);
											setConfirmDelete(true);
										}}
									>
										<Trash2 size={14} />
										Delete secret chat
									</button>
								</div>
							</>
						)}
					</div>
				</div>
			</header>

			<div
				className="message-scroll secret-scroll"
				ref={scrollRef}
				onScroll={handleScroll}
			>
				<div className="secret-banner">
					<ShieldCheck size={14} className="secret-banner-icon" />
					<span>
						End-to-end encrypted. Only you and {name} can read these messages.
					</span>
				</div>
				{!unlocked ? (
					<div className="empty-chat secret-locked">
						<span className="secret-locked-icon">
							<Lock size={22} />
						</span>
						<p className="empty-chat-title">Secret Chat is locked</p>
						<button
							type="button"
							className="modal-submit secret-unlock-button"
							onClick={onRequestUnlock}
						>
							Unlock
						</button>
					</div>
				) : loadError && messages.length === 0 ? (
					<div className="empty-chat">
						<p className="empty-chat-title">Couldn't load messages</p>
						<button
							type="button"
							className="modal-submit secret-unlock-button"
							onClick={() => {
								setLoadError(false);
								loadMessages(chatId).catch(() => setLoadError(true));
							}}
						>
							Retry
						</button>
					</div>
				) : (
					<div className="message-stack">
						{messages.map((message) => (
							<SecretMessageRow key={message.id} message={message} />
						))}
					</div>
				)}
			</div>

			<div className="composer-wrap">
				{error && <p className="media-error-banner">{error}</p>}
				<form className="composer secret-composer" onSubmit={submit}>
					<div className="composer-input-area">
						<textarea
							ref={inputRef}
							className="composer-textarea secret-textarea"
							aria-label="Secret message"
							placeholder={unlocked ? "Secret message" : "Unlock to write"}
							rows={1}
							value={draft}
							disabled={!unlocked}
							onChange={(e) => {
								setDraft(e.target.value);
								if (error) setError(null);
							}}
							onKeyDown={(e) => {
								if (
									e.key === "Enter" &&
									!e.shiftKey &&
									!e.nativeEvent.isComposing
								) {
									e.preventDefault();
									void submit();
								}
							}}
						/>
					</div>
					<button
						type="submit"
						className="send-button"
						aria-label="Send"
						disabled={!unlocked || sending || !draft.trim()}
					>
						<Send size={17} />
					</button>
				</form>
			</div>

			{confirmDelete && (
				<div className="modal-overlay secret-overlay">
					<div
						className="modal-card secret-dialog"
						role="alertdialog"
						aria-modal="true"
						aria-labelledby="secret-delete-title"
					>
						<h2 id="secret-delete-title">
							Delete this secret chat for both of you?
						</h2>
						<div className="modal-actions">
							<button
								type="button"
								ref={cancelDeleteRef}
								className="modal-cancel"
								disabled={deleting}
								onClick={() => setConfirmDelete(false)}
							>
								Cancel
							</button>
							<button
								type="button"
								className="modal-submit modal-submit-danger"
								disabled={deleting}
								onClick={() => void confirmDeleteChat()}
							>
								{deleting ? "Deleting…" : "Delete"}
							</button>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
