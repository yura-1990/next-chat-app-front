// The gateway answers 423 Locked to any non-allowlisted call made from a
// device session that App Lock has locked. Every HTTP helper reports that
// status here, and the chat page registers the one handler that sends the
// user to `/lock` — no API module needs to know about routing.

export const LOCKED_STATUS = 423;

let onLocked: (() => void) | null = null;
let onUnauthorized: (() => void) | null = null;

// In-memory only, on purpose: a client-side hop from /lock back to "/"
// right after a successful unlock must not lock again, but a reload (which
// wipes module state) always starts locked.
let justUnlocked = false;

/** /lock calls this just before navigating back to "/" after an unlock. */
export function markJustUnlocked(): void {
	justUnlocked = true;
}

/** "/" calls this once per load check; true only right after an unlock. */
export function consumeJustUnlocked(): boolean {
	const value = justUnlocked;
	justUnlocked = false;
	return value;
}

/** Registers the 423 handler; returns a function that removes it again. */
export function setOnLocked(handler: () => void): () => void {
	onLocked = handler;
	return () => {
		if (onLocked === handler) onLocked = null;
	};
}

/**
 * Registers the handler for a 401 on an authenticated call (expired token,
 * or a device session the server dropped); returns its remover.
 */
export function setOnUnauthorized(handler: () => void): () => void {
	onUnauthorized = handler;
	return () => {
		if (onUnauthorized === handler) onUnauthorized = null;
	};
}

/**
 * Call with every HTTP status received. 423 → locked. 401 counts only for
 * calls that carried a Bearer token (`authed`) — login's own 401 means
 * "wrong password", not "signed out".
 */
export function reportStatus(status: number, authed = true): void {
	if (status === LOCKED_STATUS) onLocked?.();
	else if (status === 401 && authed) onUnauthorized?.();
}
