"use client";

import {
	ArrowLeft,
	CheckCheck,
	Clock,
	Lock,
	MoreHorizontal,
	Send,
	ShieldCheck,
	Trash2,
} from "lucide-react";
import {
	type FormEvent,
	memo,
	useCallback,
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
	/** Resolves whether older messages may remain. */
	loadOlder: (chatId: string) => Promise<boolean>;
	send: (chatId: string, text: string) => Promise<void>;
	retry: (chatId: string, localId: string) => Promise<void>;
	discard: (chatId: string, localId: string) => void;
	/** The session's per-message delete (for everyone). */
	deleteMessage: (chatId: string, messageId: string) => void;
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
	menuOpen,
	onToggleMenu,
	onDelete,
	onRetry,
	onDiscard,
}: {
	message: SecretMessage;
	menuOpen: boolean;
	onToggleMenu: (id: string | null) => void;
	onDelete: (message: SecretMessage) => void;
	onRetry: (localId: string) => void;
	onDiscard: (localId: string) => void;
}) {
	const { sendState } = message;
	// Same "..." button + menu card as the main chat's message actions;
	// only our own, server-confirmed bubbles can be deleted for everyone.
	const actions = message.fromMe && sendState === undefined && (
		<div className="message-actions">
			<button
				type="button"
				className="icon-button message-action"
				aria-label="Message actions"
				aria-expanded={menuOpen}
				onClick={() => onToggleMenu(menuOpen ? null : message.id)}
			>
				<MoreHorizontal size={14} />
			</button>
			{menuOpen && (
				<div className="modal-overlay">
					<button
						type="button"
						className="chat-menu-backdrop"
						aria-label="Close menu"
						onClick={() => onToggleMenu(null)}
					/>
					<div className="chat-menu message-menu-card">
						<button
							type="button"
							className="chat-menu-danger"
							onClick={() => onDelete(message)}
						>
							<Trash2 size={14} />
							Delete
						</button>
					</div>
				</div>
			)}
		</div>
	);
	return (
		<div
			data-secret-id={message.id}
			className={`message-row secret-message-row ${message.fromMe ? "message-row-mine" : ""}`}
		>
			{actions}
			<div
				className={`message-bubble secret-bubble ${message.fromMe ? "bubble-mine" : ""} ${sendState ? `secret-bubble-${sendState}` : ""}`}
			>
				{message.text === null ? (
					<p className="secret-undecryptable">Unable to decrypt</p>
				) : (
					<p>{message.text}</p>
				)}
				<span className="message-meta">
					{message.time}
					{sendState === "pending" ? (
						<Clock size={12} aria-label="Sending" />
					) : sendState === undefined && message.fromMe ? (
						<CheckCheck size={14} />
					) : null}
				</span>
				{sendState === "failed" && (
					<span className="secret-send-failed" role="alert">
						Couldn't send
						<button type="button" onClick={() => onRetry(message.id)}>
							Retry
						</button>
						<button type="button" onClick={() => onDiscard(message.id)}>
							Delete
						</button>
					</span>
				)}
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
	loadOlder,
	send,
	retry,
	discard,
	deleteMessage,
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
	const [messageMenuId, setMessageMenuId] = useState<string | null>(null);
	const [deletingMessage, setDeletingMessage] = useState<SecretMessage | null>(
		null,
	);
	// The newest page is in (older paging starts only after that).
	const [ready, setReady] = useState(false);
	const [olderDone, setOlderDone] = useState(false);
	const scrollRef = useRef<HTMLDivElement>(null);
	const sentinelRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const stickRef = useRef(true);
	const seenChatRef = useRef(false);
	const loadingOlderRef = useRef(false);
	// The first bubble (and its offset in the viewport) before an older
	// page loads, so prepending keeps what the user sees in place.
	const anchorRef = useRef<{ id: string; offset: number } | null>(null);
	const cancelDeleteRef = useRef<HTMLButtonElement>(null);
	const cancelMessageDeleteRef = useRef<HTMLButtonElement>(null);
	const unlocked = status === "unlocked";
	const name = chat?.partnerUsername ?? "";

	// Decrypt + show history on open (and again after an unlock). The vault
	// marks the chat read once the page is in.
	useEffect(() => {
		setReady(false);
		if (!unlocked) return;
		setLoadError(false);
		stickRef.current = true;
		let cancelled = false;
		loadMessages(chatId).then(
			() => {
				if (!cancelled) setReady(true);
			},
			() => {
				if (!cancelled) setLoadError(true);
			},
		);
		return () => {
			cancelled = true;
		};
	}, [chatId, unlocked, loadMessages]);

	// Scrolled to the top: load the page before the oldest bubble. Stops
	// once a page comes back short.
	useEffect(() => {
		const root = scrollRef.current;
		const sentinel = sentinelRef.current;
		if (!ready || olderDone || !root || !sentinel) return;
		let cancelled = false;
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((e) => e.isIntersecting)) return;
				if (loadingOlderRef.current) return;
				loadingOlderRef.current = true;
				const first = root.querySelector<HTMLElement>("[data-secret-id]");
				const id = first?.dataset.secretId;
				anchorRef.current =
					first && id ? { id, offset: first.offsetTop - root.scrollTop } : null;
				loadOlder(chatId)
					.then(
						(more) => {
							if (cancelled) return;
							if (!more) {
								setOlderDone(true);
							} else {
								// Re-arm: fires again if the top is still in view.
								observer.unobserve(sentinel);
								observer.observe(sentinel);
							}
						},
						() => {},
					)
					.finally(() => {
						loadingOlderRef.current = false;
					});
			},
			{ root, rootMargin: "200px 0px 0px 0px" },
		);
		observer.observe(sentinel);
		return () => {
			cancelled = true;
			observer.disconnect();
		};
	}, [ready, olderDone, chatId, loadOlder]);

	// An older page was prepended: keep the previously-first bubble where
	// it was on screen.
	useLayoutEffect(() => {
		const anchor = anchorRef.current;
		const el = scrollRef.current;
		if (!anchor || !el) return;
		const index = messages.findIndex((m) => m.id === anchor.id);
		if (index === 0) return; // nothing prepended (yet)
		anchorRef.current = null;
		if (index === -1) return; // the anchor itself went away
		const node = el.querySelector<HTMLElement>(
			`[data-secret-id="${CSS.escape(anchor.id)}"]`,
		);
		if (node) el.scrollTop = node.offsetTop - anchor.offset;
	}, [messages]);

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
	useEffect(() => {
		if (deletingMessage) cancelMessageDeleteRef.current?.focus();
	}, [deletingMessage]);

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
	const overlayOpen =
		menuOpen ||
		confirmDelete ||
		messageMenuId !== null ||
		deletingMessage !== null;
	useEffect(() => {
		if (!overlayOpen) return;
		function onKeyDown(event: KeyboardEvent) {
			if (event.key !== "Escape") return;
			setMenuOpen(false);
			setConfirmDelete(false);
			setMessageMenuId(null);
			setDeletingMessage(null);
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [overlayOpen]);

	// Stable row callbacks, so memoized rows don't re-render on each draft
	// keystroke.
	const requestDeleteMessage = useCallback((message: SecretMessage) => {
		setMessageMenuId(null);
		setDeletingMessage(message);
	}, []);
	const retryMessage = useCallback(
		(localId: string) => {
			setError(null);
			retry(chatId, localId).catch(() =>
				setError("Not connected — couldn't send. Try again."),
			);
		},
		[chatId, retry],
	);
	const discardMessage = useCallback(
		(localId: string) => discard(chatId, localId),
		[chatId, discard],
	);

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
			// Nothing was sent: the draft stays for another try.
			const message = err instanceof Error ? err.message : "";
			setError(
				message === "Message is too long"
					? "Message is too long"
					: message === "Not connected"
						? "Not connected — your message wasn't sent."
						: "Couldn't send — try again.",
			);
		} finally {
			setSending(false);
			inputRef.current?.focus();
		}
	}

	function confirmDeleteMessage() {
		if (!deletingMessage) return;
		// The bubble goes away when the server's MessageDeleted comes back.
		deleteMessage(chatId, deletingMessage.id);
		setDeletingMessage(null);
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
								loadMessages(chatId).then(
									() => setReady(true),
									() => setLoadError(true),
								);
							}}
						>
							Retry
						</button>
					</div>
				) : (
					<div className="message-stack">
						<div ref={sentinelRef} aria-hidden="true" />
						{messages.map((message) => (
							<SecretMessageRow
								key={message.id}
								message={message}
								menuOpen={messageMenuId === message.id}
								onToggleMenu={setMessageMenuId}
								onDelete={requestDeleteMessage}
								onRetry={retryMessage}
								onDiscard={discardMessage}
							/>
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

			{deletingMessage && (
				<div className="modal-overlay secret-overlay">
					<div
						className="modal-card secret-dialog"
						role="alertdialog"
						aria-modal="true"
						aria-labelledby="secret-delete-message-title"
					>
						<h2 id="secret-delete-message-title">Delete message?</h2>
						<p className="modal-copy">
							This removes it for both of you. This can't be undone.
						</p>
						<div className="modal-actions">
							<button
								type="button"
								ref={cancelMessageDeleteRef}
								className="modal-cancel"
								onClick={() => setDeletingMessage(null)}
							>
								Cancel
							</button>
							<button
								type="button"
								className="modal-submit modal-submit-danger"
								onClick={confirmDeleteMessage}
							>
								Delete
							</button>
						</div>
					</div>
				</div>
			)}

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
