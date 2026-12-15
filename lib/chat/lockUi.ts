// Pure helpers behind the passcode boxes and the /lock page — kept free
// of React and the DOM so `bun test` can cover them directly.

/** App Lock passcode: any characters, 4–32 Unicode code points. */
export const PASSCODE_MIN = 4;
export const PASSCODE_MAX = 32;

// Control characters (newlines, tabs, NUL, …) can't be typed into a
// single-line field anyway and only sneak in via paste.
const CONTROL_CHARS = /\p{Cc}/gu;

/**
 * What the passcode holds after the field reports `raw` (typing,
 * Backspace, paste): control characters dropped, clamped to PASSCODE_MAX
 * code points (so an emoji counts once and is never cut in half).
 */
export function sanitizePasscode(raw: string): string {
	return Array.from(raw.replace(CONTROL_CHARS, ""))
		.slice(0, PASSCODE_MAX)
		.join("");
}

/** Length in Unicode code points — the unit the server counts too. */
export function passcodeLength(passcode: string): number {
	return Array.from(passcode).length;
}

/**
 * At least PASSCODE_MIN characters and not only whitespace (the server
 * rejects that). The passcode is otherwise sent exactly as typed — no
 * trimming, spaces count.
 */
export function canSubmitPasscode(passcode: string): boolean {
	return passcodeLength(passcode) >= PASSCODE_MIN && /\S/u.test(passcode);
}

/** Copy for the server's 400 "invalid passcode" (never counts as a try). */
export function describeInvalidPasscode(): string {
	return `${PASSCODE_MIN}–${PASSCODE_MAX} characters, not only spaces`;
}

/**
 * `/verify` answers 400 both for "lock not enabled" and for an invalid
 * passcode; only the former means "nothing to unlock, go back in".
 */
export function isLockNotEnabledError(message: string): boolean {
	return /not enabled/i.test(message);
}

/**
 * Box edge in px for a row of `boxes` boxes (typed characters + the
 * empty caret box): full size for short passcodes, smaller as it grows so
 * up to 32 stay on one or two centered lines.
 */
export function passcodeBoxSize(boxes: number): number {
	if (boxes <= 6) return 44;
	if (boxes <= 9) return 36;
	if (boxes <= 14) return 28;
	if (boxes <= 22) return 22;
	return 18;
}

/** Screen-reader progress line for the passcode field. */
export function passcodeProgressLabel(passcode: string): string {
	const count = passcodeLength(passcode);
	return `${count} ${count === 1 ? "character" : "characters"} entered`;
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

/**
 * Keep the server's short (90 s) unlock window topped up for as long as
 * the client still considers the user present — i.e. some tab was active
 * within the chosen auto-lock window. Past it, beats stop and the server
 * lets the session lapse on its own.
 */
export function heartbeatDue(
	now: number,
	lastActivity: number,
	idleMs: number,
) {
	return now - lastActivity < idleMs;
}

/**
 * What the `* * * _` field draws: one cell per code point — `*` while
 * hidden, the real character when the eye is on.
 */
export function maskedCells(value: string, reveal: boolean): string[] {
	const chars = Array.from(value);
	return reveal ? chars : chars.map(() => "*");
}

export const PASSCODES_DONT_MATCH = "Passcodes don't match";

/**
 * Checks the "Passcode" + "Repeat passcode" pair. `null` = OK to send
 * (compared exactly, no trimming); otherwise the message for the field
 * that needs fixing.
 */
export function validatePasscodePair(
	first: string,
	repeat: string,
): { first: string } | { repeat: string } | null {
	if (!canSubmitPasscode(first)) return { first: describeInvalidPasscode() };
	if (first !== repeat) return { repeat: PASSCODES_DONT_MATCH };
	return null;
}

// ---- Auto-lock time: number + unit, stored as seconds ----

export type IdleUnit = "seconds" | "minutes" | "hours" | "days" | "weeks";

export const IDLE_UNITS: { unit: IdleUnit; label: string }[] = [
	{ unit: "seconds", label: "Seconds" },
	{ unit: "minutes", label: "Minutes" },
	{ unit: "hours", label: "Hours" },
	{ unit: "days", label: "Days" },
	{ unit: "weeks", label: "Weeks" },
];

const UNIT_SECONDS: Record<IdleUnit, number> = {
	seconds: 1,
	minutes: 60,
	hours: 3_600,
	days: 86_400,
	weeks: 604_800,
};

/** Server-accepted auto-lock range: 10 seconds .. 30 days. */
export const IDLE_SECONDS_MIN = 10;
export const IDLE_SECONDS_MAX = 30 * 86_400;
export const DEFAULT_IDLE_SECONDS = 60;
export const IDLE_RANGE_MESSAGE = "Between 10 seconds and 30 days";

export function toSeconds(value: number, unit: IdleUnit): number {
	return value * UNIT_SECONDS[unit];
}

/** The largest unit that expresses `seconds` as a whole number. */
export function bestUnit(seconds: number): { value: number; unit: IdleUnit } {
	const units: IdleUnit[] = ["weeks", "days", "hours", "minutes"];
	for (const unit of units) {
		const size = UNIT_SECONDS[unit];
		if (seconds >= size && seconds % size === 0) {
			return { value: seconds / size, unit };
		}
	}
	return { value: seconds, unit: "seconds" };
}

/** Same as bestUnit — the picker's starting value for a stored time. */
export const fromSeconds = bestUnit;

/** "1 hour", "90 seconds", "2 weeks". */
export function formatIdle(seconds: number): string {
	const { value, unit } = bestUnit(seconds);
	const word = value === 1 ? unit.slice(0, -1) : unit;
	return `${value} ${word}`;
}

/** `null` when `value` `unit` is a whole, positive, in-range time. */
export function validateIdle(value: number, unit: IdleUnit): string | null {
	if (!Number.isInteger(value) || value < 1) return IDLE_RANGE_MESSAGE;
	const total = toSeconds(value, unit);
	return total < IDLE_SECONDS_MIN || total > IDLE_SECONDS_MAX
		? IDLE_RANGE_MESSAGE
		: null;
}

/**
 * Whether the picker's draft differs from the saved auto-lock time —
 * compared as totals, so "60 minutes" over a saved hour is no change.
 * An invalid draft always counts as a change (it can't be the saved one).
 */
export function isIdleChanged(
	value: number,
	unit: IdleUnit,
	savedSeconds: number,
): boolean {
	if (validateIdle(value, unit)) return true;
	return toSeconds(value, unit) !== savedSeconds;
}
