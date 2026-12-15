// Header notifications bell: badge text for the system Notifications chat.

/** Header badge text; `null` hides the badge. */
export function badgeLabel(count: number): string | null {
	if (count <= 0) return null;
	return count > 99 ? "99+" : String(count);
}
