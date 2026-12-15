// Tamper guard for /lock: decides, from a measured snapshot of the frosted
// glass, whether someone removed, hid, un-blurred, moved or covered it.
// Pure so `bun test` covers it; the page does the DOM measuring.

export type Box = { x: number; y: number; width: number; height: number };

export type GlassSnapshot = {
	/** The glass element is still in the document. */
	connected: boolean;
	/** The glass itself is `display: none` / `visibility` not visible. */
	hidden: boolean;
	/** The glass's own computed opacity. */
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

const MIN_OPACITY = 0.5;

/** `null` when the glass is intact. */
export function detectTamper(s: GlassSnapshot): TamperKind | null {
	// Only changes made to the glass element itself count — the things an
	// attacker does in DevTools (delete it, display:none / visibility, fade
	// it out, strip the blur). Ancestor state, size, position and what is
	// drawn on top are ignored: route switches (Next hides preserved
	// routes), zoom, scrolling, the app's own dialogs and browser
	// extensions all change those for real users.
	if (!s.connected) return "glass-removed";
	if (s.hidden || s.opacity < MIN_OPACITY) return "glass-hidden";
	// "" = the browser didn't report it; only an explicit "none" counts.
	if (s.backdropFilter.trim() === "none") return "style-changed";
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
