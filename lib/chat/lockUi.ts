// Pure helpers behind the PIN boxes and the /lock page — kept free of
// React and the DOM so `bun test` can cover them directly.

export const PIN_LENGTH = 4;

/**
 * What the PIN holds after the hidden input reports `raw`: digits only,
 * capped at PIN_LENGTH. Covers typing (one more digit), Backspace (one
 * fewer) and paste (`"12 34"`, `"1-2-3-4-5"` fill the boxes from the left).
 */
export function sanitizePin(raw: string): string {
	return raw.replace(/\D/g, "").slice(0, PIN_LENGTH);
}

/** Index of the box that shows the caret: the first empty one. */
export function activePinIndex(pin: string): number {
	return Math.min(pin.length, PIN_LENGTH - 1);
}

/** `HH:MM`, 24-hour, zero-padded — the lock page's big clock. */
export function formatClock(date: Date): string {
	const hh = String(date.getHours()).padStart(2, "0");
	const mm = String(date.getMinutes()).padStart(2, "0");
	return `${hh}:${mm}`;
}

/** Milliseconds from `now` to the next whole minute (never 0). */
export function msUntilNextMinute(now: number): number {
	const rest = 60_000 - (now % 60_000);
	return rest === 0 ? 60_000 : rest;
}

/** Whole seconds left until `until`, rounded up, never negative. */
export function secondsLeft(until: number, now: number): number {
	return Math.max(0, Math.ceil((until - now) / 1000));
}

/** Up to two letters for an avatar placeholder (`"john doe"` -> `"JD"`). */
export function initialsFor(name: string): string {
	const words = name
		.trim()
		.split(/[\s._-]+/)
		.filter(Boolean);
	if (words.length === 0) return "?";
	if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
	return `${words[0][0]}${words[1][0]}`.toUpperCase();
}
