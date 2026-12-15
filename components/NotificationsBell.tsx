"use client";

import { AlertTriangle, Bell, ShieldAlert, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
	badgeLabel,
	formatRelativeTime,
	type NotificationKind,
	notificationKind,
	stripLeadingEmoji,
	unreadIds,
} from "@/lib/chat/notifications";
import type { UIConversation } from "@/lib/chat/useChatSession";

type Props = {
	/** The system "Notifications" chat; undefined until it is listed. */
	chat: UIConversation | undefined;
	loadHistory: (chatId: string) => void;
	loadOlder: (chatId: string) => void;
	markRead: (chatId: string) => void;
	hide: (chatId: string, messageId: string) => void;
};

/** Seen for this long while the panel is open → the chat is marked read. */
const MARK_READ_AFTER_MS = 1000;

const KIND_ICON: Record<NotificationKind, typeof Bell> = {
	warning: AlertTriangle,
	tamper: ShieldAlert,
	info: Bell,
};

/**
 * Header bell for the system Notifications chat: unread badge, and a
 * popover listing its messages newest first. The chat itself never shows
 * in the chat list.
 */
export function NotificationsBell({
	chat,
	loadHistory,
	loadOlder,
	markRead,
	hide,
}: Props) {
	const [open, setOpen] = useState(false);
	const [highlighted, setHighlighted] = useState<Set<string>>(new Set());
	const [now, setNow] = useState(() => Date.now());
	const [popKey, setPopKey] = useState(0);
	const wrapRef = useRef<HTMLDivElement>(null);
	const unread = chat?.unreadCount ?? 0;
	const chatId = chat?.id ?? null;

	const items = useMemo(
		() =>
			(chat?.messages ?? [])
				.filter((m) => !m.deleted && !m.isCallEvent)
				.slice()
				.reverse(),
		[chat?.messages],
	);

	// Badge pops when the count goes up.
	const lastUnread = useRef(unread);
	useEffect(() => {
		if (unread > lastUnread.current) setPopKey((key) => key + 1);
		lastUnread.current = unread;
	}, [unread]);

	useEffect(() => {
		if (open && chatId) loadHistory(chatId);
	}, [open, chatId, loadHistory]);

	// Remember which items were unread when seen, so they keep their dot
	// after the chat is marked read; then mark read once visible ~1 s.
	useEffect(() => {
		if (!open || !chatId || unread === 0) return;
		const fresh = unreadIds(items, unread);
		setHighlighted((current) => new Set([...current, ...fresh]));
		const timer = setTimeout(() => markRead(chatId), MARK_READ_AFTER_MS);
		return () => clearTimeout(timer);
	}, [open, chatId, unread, items, markRead]);

	useEffect(() => {
		if (!open) {
			setHighlighted(new Set());
			return;
		}
		setNow(Date.now());
		const tick = setInterval(() => setNow(Date.now()), 30_000);
		function onPointerDown(event: PointerEvent) {
			if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
		}
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") setOpen(false);
		}
		document.addEventListener("pointerdown", onPointerDown);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			clearInterval(tick);
			document.removeEventListener("pointerdown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [open]);

	const label = badgeLabel(unread);

	return (
		<div className="notif-wrap" ref={wrapRef}>
			<button
				type="button"
				className={`icon-button ${open ? "settings-trigger-active" : ""}`}
				onClick={() => setOpen((value) => !value)}
				aria-label={label ? `Notifications, ${label} unread` : "Notifications"}
				aria-haspopup="dialog"
				aria-expanded={open}
				title="Notifications"
			>
				<Bell size={19} />
				{label ? (
					<span key={popKey} className="notif-badge" aria-hidden="true">
						{label}
					</span>
				) : null}
			</button>
			{open ? (
				<div className="notif-panel" role="dialog" aria-label="Notifications">
					<div className="notif-head">
						<h2 className="notif-title">Notifications</h2>
						<button
							type="button"
							className="notif-mark"
							disabled={!chatId || (unread === 0 && highlighted.size === 0)}
							onClick={() => {
								if (chatId) markRead(chatId);
								setHighlighted(new Set());
							}}
						>
							Mark all as read
						</button>
					</div>
					<div
						className="notif-list"
						onScroll={(event) => {
							const el = event.currentTarget;
							if (
								chatId &&
								chat?.hasMoreHistory &&
								el.scrollHeight - el.scrollTop - el.clientHeight < 80
							) {
								loadOlder(chatId);
							}
						}}
					>
						{items.length === 0 ? (
							<div className="notif-empty">
								<span className="notif-empty-art" aria-hidden="true">
									<Bell size={30} />
								</span>
								<p>No notifications yet</p>
							</div>
						) : (
							items.map((item) => {
								const kind = notificationKind(item.text);
								const Icon = KIND_ICON[kind];
								const isUnread = highlighted.has(item.id);
								return (
									<div
										key={item.id}
										className={`notif-item${isUnread ? " is-unread" : ""}`}
									>
										<span
											className={`notif-icon is-${kind}`}
											aria-hidden="true"
										>
											<Icon size={16} />
										</span>
										<div className="notif-body">
											<p className="notif-text">
												{stripLeadingEmoji(item.text)}
											</p>
											{item.createdAtMs !== undefined ? (
												<time
													className="notif-time"
													dateTime={new Date(item.createdAtMs).toISOString()}
													title={new Date(item.createdAtMs).toLocaleString()}
												>
													{formatRelativeTime(item.createdAtMs, now)}
												</time>
											) : (
												<span className="notif-time">{item.time}</span>
											)}
										</div>
										{isUnread ? (
											<span className="notif-dot" aria-hidden="true" />
										) : null}
										<button
											type="button"
											className="notif-delete"
											aria-label="Delete notification"
											title="Delete"
											onClick={() => chatId && hide(chatId, item.id)}
										>
											<Trash2 size={14} />
										</button>
									</div>
								);
							})
						)}
					</div>
				</div>
			) : null}
		</div>
	);
}
