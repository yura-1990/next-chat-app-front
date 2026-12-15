// Tamper guard for /lock: decides, from a measured snapshot of the frosted
// glass, whether someone removed, hid, un-blurred, moved or covered it.
// Pure so `bun test` covers it; the page does the DOM measuring.

export type Box = { x: number; y: number; width: number; height: number };

export type GlassSnapshot = {
	/** The glass element is still in the document. */
	connected: boolean;
	/** It or an ancestor is `display: none` / `visibility` not visible. */
	hidden: boolean;
	/** Product of its own and its ancestors' computed opacity. */
	opacity: number;
	/** Computed `backdrop-filter` (or the -webkit- one). */
	backdropFilter: string;
	glass: Box;
	/** Where the glass should be: the chat region of the app frame. */
	region: Box;
	viewport: { width: number; height: number };
	/** The element at the glass's centre isn't the glass or inside it. */
	covered: boolean;
};

export type TamperKind =
	| "glass-removed"
	| "glass-hidden"
	| "style-changed"
	| "glass-moved"
	| "glass-covered";

const MIN_OPACITY = 0.9;
const SIZE_TOLERANCE = 0.1;

function near(actual: number, expected: number): boolean {
	if (expected <= 0) return actual <= 1;
	return Math.abs(actual - expected) <= expected * SIZE_TOLERANCE;
}

/**
 * `null` when the glass is intact. Everything is compared relative to the
 * chat region, which moves and scales with it, so window resizes, zoom and
 * theme switches never trip it.
 */
export function detectTamper(s: GlassSnapshot): TamperKind | null {
	if (!s.connected) return "glass-removed";
	if (s.hidden || s.opacity < MIN_OPACITY) return "glass-hidden";
	const filter = s.backdropFilter.trim();
	if (!filter || filter === "none") return "style-changed";
	const { glass, region, viewport } = s;
	const sameSize =
		near(glass.width, region.width) && near(glass.height, region.height);
	const tolX = region.width * SIZE_TOLERANCE;
	const tolY = region.height * SIZE_TOLERANCE;
	const samePlace =
		Math.abs(glass.x - region.x) <= tolX &&
		Math.abs(glass.y - region.y) <= tolY;
	const centreX = glass.x + glass.width / 2;
	const centreY = glass.y + glass.height / 2;
	const onScreen =
		centreX >= 0 &&
		centreY >= 0 &&
		centreX <= viewport.width &&
		centreY <= viewport.height;
	if (!sameSize || !samePlace || !onScreen) return "glass-moved";
	// `covered` is measured but never counts: the app's own dialogs (Forgot
	// passcode, portals) and browser extensions draw over the centre too,
	// and that signed real users out. Removing / hiding / un-blurring /
	// moving the glass still does.
	return null;
}

/**
 * Debounces `detectTamper`: returns the kind only once the same kind was
 * seen `needed` checks in a row (≈ that many seconds at one check a
 * second). A single odd reading — a route switch, styles reloading, a tab
 * waking up — resets as soon as the next check is clean.
 */
export function createTamperConfirmer(
	needed: number,
): (kind: TamperKind | null) => TamperKind | null {
	let last: TamperKind | null = null;
	let streak = 0;
	return (kind) => {
		if (!kind) {
			last = null;
			streak = 0;
			return null;
		}
		streak = kind === last ? streak + 1 : 1;
		last = kind;
		return streak >= needed ? kind : null;
	};
}
