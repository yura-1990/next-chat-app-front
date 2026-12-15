// Header notifications panel: pure helpers for the items shown from the
// system "Notifications" chat (messages from the `connect` user).

export type NotificationKind = "warning" | "tamper" | "info";

const LEADING_EMOJI =
	/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:\uFE0F|\u200D(?:\p{Extended_Pictographic}))*\s+/u;

/** Icon choice: ⚠️ / "wrong passcode" → warning, 🚫 / "tamper" → tamper. */
export function notificationKind(text: string): NotificationKind {
	const trimmed = text.trimStart();
	if (trimmed.startsWith("🚫") || /tamper/i.test(trimmed)) return "tamper";
	if (trimmed.startsWith("⚠") || /wrong passcode/i.test(trimmed)) {
		return "warning";
	}
	return "info";
}

/** The icon already shows the emoji; a lone emoji is kept as the text. */
export function stripLeadingEmoji(text: string): string {
	const trimmed = text.trimStart();
	const stripped = trimmed.replace(LEADING_EMOJI, "");
	return stripped.trim() ? stripped : trimmed;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function formatRelativeTime(atMs: number, nowMs: number): string {
	const age = nowMs - atMs;
	if (age < MINUTE) return "just now";
	if (age < HOUR) return `${Math.floor(age / MINUTE)} min ago`;
	if (age < DAY) return `${Math.floor(age / HOUR)} h ago`;
	const days = Math.floor(age / DAY);
	if (days === 1) return "yesterday";
	if (days < 30) return `${days} days ago`;
	return new Date(atMs).toLocaleDateString();
}

/** Header badge text; `null` hides the badge. */
export function badgeLabel(count: number): string | null {
	if (count <= 0) return null;
	return count > 99 ? "99+" : String(count);
}

/** Ids of the newest `count` items (list is newest first). */
export function unreadIds(
	newestFirst: readonly { id: string; deleted?: boolean }[],
	count: number,
): Set<string> {
	const ids = new Set<string>();
	for (const item of newestFirst) {
		if (ids.size >= count) break;
		if (!item.deleted) ids.add(item.id);
	}
	return ids;
}
