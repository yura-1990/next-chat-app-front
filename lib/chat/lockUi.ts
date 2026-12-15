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

/**
 * What the PIN field holds after the browser reports `raw` (typing,
 * Backspace, autofill): digits only, capped at PIN_LENGTH. `complete` is
 * true only on the change that fills the last box, so it fires once.
 */
export function nextPinState(
	previous: string,
	raw: string,
): { pin: string; complete: boolean } {
	const pin = sanitizePin(raw);
	return {
		pin,
		complete: pin.length === PIN_LENGTH && previous.length !== PIN_LENGTH,
	};
}

/**
 * A paste replaces the whole PIN (never appends to what is there), so
 * pasting "5678" over "12" gives "5678", and "12 34" gives "1234".
 */
export function pinFromPaste(clipboard: string): {
	pin: string;
	complete: boolean;
} {
	const pin = sanitizePin(clipboard);
	return { pin, complete: pin.length === PIN_LENGTH };
}

/** Screen-reader progress line for the PIN field. */
export function pinProgressLabel(pin: string): string {
	return `${pin.length} of ${PIN_LENGTH} digits entered`;
}

/** Parses the shared last-activity timestamp; 0 when missing or junk. */
export function parseActivityStamp(raw: string | null): number {
	const value = raw === null ? Number.NaN : Number(raw);
	return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * App Lock idles out only when every tab has been idle: `lastActivity` is
 * the newest activity seen by any tab (shared via localStorage).
 */
export function isIdle(now: number, lastActivity: number, idleMs: number) {
	return now - lastActivity >= idleMs;
}

/** A heartbeat is due when some tab was active since the previous beat. */
export function heartbeatDue(lastActivity: number, lastBeat: number) {
	return lastActivity > lastBeat;
}
