"use client";

import {
	ArrowLeft,
	CheckCheck,
	Clock,
	CornerUpLeft,
	Eye,
	EyeOff,
	Lock,
	MoreHorizontal,
	Pencil,
	Pin,
	PinOff,
	Reply,
	Send,
	ShieldCheck,
	Trash2,
	X,
} from "lucide-react";
import {
	type FormEvent,
	memo,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { DeleteMessageDialog } from "@/components/DeleteMessageDialog";
import { HideFromPartnerDialog } from "@/components/HideFromPartnerDialog";
import { PinMessageDialog } from "@/components/PinMessageDialog";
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
	/** Pinned messages, newest pin first (shared + this user's personal). */
	pinned: SecretMessage[];
	loadMessages: (chatId: string) => Promise<void>;
	/** Resolves whether older messages may remain. */
	loadOlder: (chatId: string) => Promise<boolean>;
	send: (chatId: string, text: string, replyToId?: string) => Promise<void>;
	edit: (chatId: string, messageId: string, text: string) => Promise<void>;
	pin: (chatId: string, messageId: string, forBoth: boolean) => Promise<void>;
	unpin: (chatId: string, messageId: string) => Promise<void>;
	/** "Delete for me": hide one message from this user's view only. */
	hide: (chatId: string, messageId: string) => Promise<void>;
	/** Author only: hide our message from the partner, or show it again. */
	hideFromPartner: (chatId: string, messageId: string) => Promise<void>;
	showToPartner: (chatId: string, messageId: string) => Promise<void>;
	/** Collapse any message in our own view, or expand it again. */
	hideForMe: (chatId: string, messageId: string) => Promise<void>;
	showForMe: (chatId: string, messageId: string) => Promise<void>;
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
/** A quote's line: plain text, never parsed (no links, no previews). */
function quoteText(q: {
	text: string | null;
	deleted: boolean;
	hidden?: boolean;
}): string {
	if (q.deleted) return "Message deleted";
	if (q.hidden) return "Hidden message";
	return q.text ?? "Unable to decrypt";
}

/** One line for the pinned bar / reply bar. */
function previewText(m: SecretMessage): string {
	if (m.selfHidden) return "Hidden message";
	return m.text === null ? "Unable to decrypt" : m.text.split("\n")[0];
}

type RowActions = {
	onToggleMenu: (id: string | null) => void;
	onReply: (message: SecretMessage) => void;
	onPin: (message: SecretMessage, isPinned: boolean) => void;
	onEdit: (message: SecretMessage) => void;
	onDelete: (message: SecretMessage) => void;
	/** Own message: hide from / show to the partner. */
	onPartnerVisibility: (message: SecretMessage) => void;
	onHideForMe: (message: SecretMessage) => void;
	onShowForMe: (message: SecretMessage) => void;
	onJump: (id: string) => void;
	onRetry: (localId: string) => void;
	onDiscard: (localId: string) => void;
};

const SecretMessageRow = memo(function SecretMessageRow({
	message,
	menuOpen,
	isPinned,
	partnerName,
	actions: a,
}: {
	message: SecretMessage;
	menuOpen: boolean;
	isPinned: boolean;
	partnerName: string;
	actions: RowActions;
}) {
	const { sendState, replyTo } = message;
	if (message.selfHidden) {
		// Collapsed ("Hide for me"): no text, nothing decrypted until Show.
		return (
			<div
				data-secret-id={message.id}
				className={`message-row secret-message-row ${message.fromMe ? "message-row-mine" : ""}`}
			>
				<div className="secret-collapsed-row">
					<EyeOff size={12} aria-hidden="true" />
					<span>Hidden message</span>
					<span aria-hidden="true">·</span>
					<button type="button" onClick={() => a.onShowForMe(message)}>
						Show
					</button>
				</div>
			</div>
		);
	}
	// Same "..." button + menu card as the main chat's message actions, on
	// every server-confirmed bubble. Edit is author-only (the server
	// enforces it) and an undecryptable bubble can't be edited; Delete is
	// open to both sides of the 1:1 chat.
	const actions = sendState === undefined && (
		<div className="message-actions">
			<button
				type="button"
				className="icon-button message-action"
				aria-label="Message actions"
				aria-expanded={menuOpen}
				onClick={() => a.onToggleMenu(menuOpen ? null : message.id)}
			>
				<MoreHorizontal size={14} />
			</button>
			{menuOpen && (
				<div className="modal-overlay">
					<button
						type="button"
						className="chat-menu-backdrop"
						aria-label="Close menu"
						onClick={() => a.onToggleMenu(null)}
					/>
					<div className="chat-menu message-menu-card">
						<button type="button" onClick={() => a.onReply(message)}>
							<Reply size={14} />
							Reply
						</button>
						<button type="button" onClick={() => a.onPin(message, isPinned)}>
							{isPinned ? <PinOff size={14} /> : <Pin size={14} />}
							{isPinned ? "Unpin message" : "Pin message"}
						</button>
						{message.fromMe && message.text !== null && (
							<button type="button" onClick={() => a.onEdit(message)}>
								<Pencil size={14} />
								Edit
							</button>
						)}
						{message.fromMe && (
							<button
								type="button"
								onClick={() => a.onPartnerVisibility(message)}
							>
								{message.hiddenFromPartner ? (
									<Eye size={14} />
								) : (
									<EyeOff size={14} />
								)}
								{message.hiddenFromPartner
									? `Show to ${partnerName}`
									: `Hide from ${partnerName}`}
							</button>
						)}
						<button type="button" onClick={() => a.onHideForMe(message)}>
							<EyeOff size={14} />
							Hide for me
						</button>
						{/* Every secret chat is 1:1: either side may delete any message. */}
						<button
							type="button"
							className="chat-menu-danger"
							onClick={() => a.onDelete(message)}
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
			{message.fromMe && actions}
			<div
				className={`message-bubble secret-bubble ${message.fromMe ? "bubble-mine" : ""} ${sendState ? `secret-bubble-${sendState}` : ""}`}
			>
				{replyTo && (
					<button
						type="button"
						className="reply-quote"
						onClick={() => a.onJump(replyTo.id)}
					>
						<CornerUpLeft size={11} />
						<span className="reply-quote-text">{quoteText(replyTo)}</span>
					</button>
				)}
				{message.text === null ? (
					<p className="secret-undecryptable">Unable to decrypt</p>
				) : (
					<p>{message.text}</p>
				)}
				<span className="message-meta">
					{message.hiddenFromPartner && (
						<span
							className="secret-hidden-badge"
							title={`${partnerName} can't see this message`}
						>
							<EyeOff size={11} aria-hidden="true" />
							Hidden from {partnerName}
						</span>
					)}
					{message.editedAtMs !== undefined && (
						<span className="edited-tag">edited</span>
					)}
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
						<button type="button" onClick={() => a.onRetry(message.id)}>
							Retry
						</button>
						<button type="button" onClick={() => a.onDiscard(message.id)}>
							Delete
						</button>
					</span>
				)}
			</div>
			{!message.fromMe && actions}
		</div>
	);
});

/** Replaces the main chat area while a secret chat is open. */
export function SecretChatScreen({
	chatId,
	chat,
	status,
	messages,
	pinned,
	loadMessages,
	loadOlder,
	send,
	edit,
	pin,
	unpin,
	hide,
	hideFromPartner,
	showToPartner,
	hideForMe,
	showForMe,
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
	// Composer modes (memory only, like everything decrypted): quoting a
	// message, or editing one of ours.
	const [replyTo, setReplyTo] = useState<SecretMessage | null>(null);
	const [editing, setEditing] = useState<SecretMessage | null>(null);
	const [pinning, setPinning] = useState<SecretMessage | null>(null);
	const [hidingFromPartner, setHidingFromPartner] =
		useState<SecretMessage | null>(null);
	const [pinnedIndex, setPinnedIndex] = useState(0);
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
	// (The delete-message dialog handles its own Escape.)
	const overlayOpen = menuOpen || confirmDelete || messageMenuId !== null;
	useEffect(() => {
		if (!overlayOpen) return;
		function onKeyDown(event: KeyboardEvent) {
			if (event.key !== "Escape") return;
			setMenuOpen(false);
			setConfirmDelete(false);
			setMessageMenuId(null);
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [overlayOpen]);

	// Locked: drop the composer modes (an edit's draft is decrypted text).
	useEffect(() => {
		if (unlocked) return;
		setReplyTo(null);
		setPinning(null);
	}, [unlocked]);
	useEffect(() => {
		if (!editing) return;
		// Locked, or the message went away (deleted): leave edit mode.
		if (
			!unlocked ||
			!messages.some((m) => m.id === editing.id && !m.selfHidden)
		) {
			setEditing(null);
			setDraft("");
		}
	}, [unlocked, editing, messages]);
	useEffect(() => {
		if (
			replyTo &&
			!messages.some((m) => m.id === replyTo.id && !m.selfHidden)
		) {
			setReplyTo(null);
		}
	}, [replyTo, messages]);

	const pinnedIds = useMemo(() => new Set(pinned.map((m) => m.id)), [pinned]);
	const clampedPinnedIndex = pinned.length
		? Math.min(pinnedIndex, pinned.length - 1)
		: 0;
	const activePinned = pinned[clampedPinnedIndex] ?? null;

	/** Scrolls to a loaded bubble and flashes it; no-op if not loaded. */
	const scrollToMessage = useCallback((id: string) => {
		const el = scrollRef.current?.querySelector<HTMLElement>(
			`[data-secret-id="${CSS.escape(id)}"]`,
		);
		if (!el) return;
		el.scrollIntoView({ behavior: "smooth", block: "center" });
		el.classList.add("message-highlight");
		setTimeout(() => el.classList.remove("message-highlight"), 1200);
	}, []);

	function jumpToPinned() {
		if (!activePinned) return;
		scrollToMessage(activePinned.id);
		setPinnedIndex((clampedPinnedIndex + 1) % pinned.length);
	}

	function cancelComposerMode() {
		if (editing) {
			setEditing(null);
			setDraft("");
		} else {
			setReplyTo(null);
		}
	}

	// Stable row callbacks, so memoized rows don't re-render on each draft
	// keystroke.
	const rowActions = useMemo<RowActions>(
		() => ({
			onToggleMenu: setMessageMenuId,
			onReply: (message) => {
				setMessageMenuId(null);
				setReplyTo(message);
				inputRef.current?.focus();
			},
			onPin: (message, isPinned) => {
				setMessageMenuId(null);
				if (isPinned) {
					unpin(chatId, message.id).catch(() =>
						setError("Couldn't unpin — try again."),
					);
				} else {
					setPinning(message);
				}
			},
			onEdit: (message) => {
				setMessageMenuId(null);
				setReplyTo(null);
				setEditing(message);
				setDraft(message.text ?? "");
				inputRef.current?.focus();
			},
			onDelete: (message) => {
				setMessageMenuId(null);
				setDeletingMessage(message);
			},
			onPartnerVisibility: (message) => {
				setMessageMenuId(null);
				if (message.hiddenFromPartner) {
					showToPartner(chatId, message.id).catch(() =>
						setError("Couldn't show the message — try again."),
					);
				} else {
					setHidingFromPartner(message);
				}
			},
			onHideForMe: (message) => {
				setMessageMenuId(null);
				hideForMe(chatId, message.id).catch(() =>
					setError("Couldn't hide the message — try again."),
				);
			},
			onShowForMe: (message) => {
				showForMe(chatId, message.id).catch(() =>
					setError("Couldn't show the message — try again."),
				);
			},
			onJump: scrollToMessage,
			onRetry: (localId) => {
				setError(null);
				retry(chatId, localId).catch(() =>
					setError("Not connected — couldn't send. Try again."),
				);
			},
			onDiscard: (localId) => discard(chatId, localId),
		}),
		[
			chatId,
			retry,
			discard,
			unpin,
			showToPartner,
			hideForMe,
			showForMe,
			scrollToMessage,
		],
	);
	const cancelPinning = useCallback(() => setPinning(null), []);
	const cancelHidingFromPartner = useCallback(
		() => setHidingFromPartner(null),
		[],
	);
	function confirmHideFromPartner() {
		if (!hidingFromPartner) return;
		hideFromPartner(chatId, hidingFromPartner.id).catch(() =>
			setError("Couldn't hide the message — try again."),
		);
		setHidingFromPartner(null);
	}
	function confirmPin(forBoth: boolean) {
		if (!pinning) return;
		pin(chatId, pinning.id, forBoth).catch(() =>
			setError("Couldn't pin — try again."),
		);
		setPinning(null);
	}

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
			if (editing) {
				// The bubble updates when the server's MessageEdited comes back.
				if (text !== editing.text) await edit(chatId, editing.id, text);
				setEditing(null);
				setDraft("");
			} else {
				await send(chatId, text, replyTo?.id);
				setDraft("");
				setReplyTo(null);
				stickRef.current = true;
			}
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

	const cancelDeletingMessage = useCallback(() => setDeletingMessage(null), []);
	function confirmDeleteMessage(forBoth: boolean) {
		if (!deletingMessage) return;
		const id = deletingMessage.id;
		setDeletingMessage(null);
		if (forBoth) {
			// The bubble goes away when the server's MessageDeleted comes back.
			deleteMessage(chatId, id);
			return;
		}
		// "Delete for me": the vault drops it locally once the server confirms.
		hide(chatId, id).catch(() =>
			setError("Couldn't delete the message — try again."),
		);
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

			{unlocked && activePinned && (
				<div className="pinned-message-bar">
					<button
						type="button"
						className="pinned-message-jump"
						onClick={jumpToPinned}
					>
						<Pin size={14} />
						<span className="pinned-message-copy">
							<strong>
								Pinned message
								{activePinned.personalPin && (
									<span className="pinned-personal-hint">· only you</span>
								)}
							</strong>
							<span className="pinned-message-text">
								{activePinned.selfHidden
									? "Hidden message"
									: (activePinned.text ?? "Unable to decrypt")}
							</span>
						</span>
						{pinned.length > 1 && (
							<span className="pinned-message-count">
								{clampedPinnedIndex + 1}/{pinned.length}
							</span>
						)}
					</button>
					<button
						type="button"
						className="icon-button"
						aria-label="Unpin message"
						onClick={() =>
							unpin(chatId, activePinned.id).catch(() =>
								setError("Couldn't unpin — try again."),
							)
						}
					>
						<X size={14} />
					</button>
				</div>
			)}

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
								isPinned={message.pinned === true || pinnedIds.has(message.id)}
								partnerName={name}
								actions={rowActions}
							/>
						))}
					</div>
				)}
			</div>

			<div className="composer-wrap">
				{error && <p className="media-error-banner">{error}</p>}
				{editing && (
					<div className="reply-compose-bar">
						<Pencil size={14} />
						<div className="reply-compose-text">
							<span className="reply-compose-author">Editing message</span>
						</div>
						<button
							type="button"
							className="icon-button"
							onClick={cancelComposerMode}
							aria-label="Cancel edit"
						>
							<X size={16} />
						</button>
					</div>
				)}
				{replyTo && !editing && (
					<div className="reply-compose-bar">
						<CornerUpLeft size={14} />
						<div className="reply-compose-text">
							<span className="reply-compose-author">
								{replyTo.fromMe ? "You" : name}
							</span>
							<span className="reply-compose-snippet">
								{previewText(replyTo)}
							</span>
						</div>
						<button
							type="button"
							className="icon-button"
							onClick={cancelComposerMode}
							aria-label="Cancel reply"
						>
							<X size={16} />
						</button>
					</div>
				)}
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
								if (e.key === "Escape" && (editing || replyTo)) {
									e.preventDefault();
									cancelComposerMode();
									return;
								}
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

			{pinning && (
				<PinMessageDialog
					partnerName={name}
					onCancel={cancelPinning}
					onConfirm={confirmPin}
					overlayClassName="secret-overlay"
					cardClassName="secret-dialog"
				/>
			)}

			{hidingFromPartner && (
				<HideFromPartnerDialog
					partnerName={name}
					onCancel={cancelHidingFromPartner}
					onConfirm={confirmHideFromPartner}
					overlayClassName="secret-overlay"
					cardClassName="secret-dialog"
				/>
			)}

			{deletingMessage && (
				<DeleteMessageDialog
					partnerName={name}
					onCancel={cancelDeletingMessage}
					onConfirm={confirmDeleteMessage}
					overlayClassName="secret-overlay"
					cardClassName="secret-dialog"
				/>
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
