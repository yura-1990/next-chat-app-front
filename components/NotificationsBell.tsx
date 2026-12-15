"use client";

import { Bell } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { badgeLabel } from "@/lib/chat/notifications";

type Props = {
	/** Notifications chat is pinned into the chat list. */
	pinned: boolean;
	unread: number;
	onClick: () => void;
};

/**
 * Header bell: toggles the system Notifications chat in the chat list,
 * the same way the bookmark toggles Saved Messages. Red unread badge
 * (99+ cap) in both states; it pops when the count rises.
 */
export function NotificationsBell({ pinned, unread, onClick }: Props) {
	const [popKey, setPopKey] = useState(0);
	const lastUnread = useRef(unread);
	useEffect(() => {
		if (unread > lastUnread.current) setPopKey((key) => key + 1);
		lastUnread.current = unread;
	}, [unread]);

	const label = badgeLabel(unread);
	return (
		<button
			type="button"
			className={`icon-button notif-bell ${pinned ? "settings-trigger-active" : ""}`}
			onClick={onClick}
			aria-label={label ? `Notifications, ${label} unread` : "Notifications"}
			aria-pressed={pinned}
			title="Notifications"
		>
			<Bell size={19} />
			{label ? (
				<span key={popKey} className="notif-badge" aria-hidden="true">
					{label}
				</span>
			) : null}
		</button>
	);
}
