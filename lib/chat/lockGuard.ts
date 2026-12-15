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
	if (s.covered) return "glass-covered";
	return null;
}
