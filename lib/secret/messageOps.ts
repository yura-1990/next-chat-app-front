// Pure, identity-preserving updates to a secret chat's decrypted message
// list. Rows that don't change keep their object, so memoized bubbles don't
// re-render; a list with no change at all comes back as the same array.

/** The quoted message a reply points at, decrypted in memory only. */
export type SecretReply = {
	id: string;
	authorId: string;
	fromMe: boolean;
	/** null = "Unable to decrypt" (or deleted) */
	text: string | null;
	deleted: boolean;
};

export type SecretMessage = {
	id: string;
	authorId: string;
	/** null = "Unable to decrypt" */
	text: string | null;
	fromMe: boolean;
	time: string;
	createdAtMs: number;
	replyTo?: SecretReply;
	editedAtMs?: number;
	pinned?: boolean;
	/** In the pinned list: a pin only this user sees ("only you"). */
	personalPin?: boolean;
	/**
	 * Local-only bubble for a message we sent (id `local:<client_nonce>`):
	 * "pending" until the server echoes it back, "failed" if no echo came in
	 * time. Absent on messages from the server.
	 */
	sendState?: "pending" | "failed";
};

function sameReply(a?: SecretReply, b?: SecretReply): boolean {
	if (a === b) return true;
	if (!a || !b) return false;
	return (
		a.id === b.id &&
		a.authorId === b.authorId &&
		a.fromMe === b.fromMe &&
		a.text === b.text &&
		a.deleted === b.deleted
	);
}

/** Same content (everything a bubble renders). */
export function sameMessage(a: SecretMessage, b: SecretMessage): boolean {
	return (
		a.id === b.id &&
		a.authorId === b.authorId &&
		a.text === b.text &&
		a.fromMe === b.fromMe &&
		a.time === b.time &&
		a.createdAtMs === b.createdAtMs &&
		a.editedAtMs === b.editedAtMs &&
		(a.pinned ?? false) === (b.pinned ?? false) &&
		(a.personalPin ?? false) === (b.personalPin ?? false) &&
		a.sendState === b.sendState &&
		sameReply(a.replyTo, b.replyTo)
	);
}

function mapList(
	list: SecretMessage[],
	fn: (m: SecretMessage) => SecretMessage,
): SecretMessage[] {
	let changed = false;
	const next = list.map((m) => {
		const out = fn(m);
		if (out !== m) changed = true;
		return out;
	});
	return changed ? next : list;
}

/** New text for message `id`, and for every quote of it. */
export function applyEdit(
	list: SecretMessage[],
	id: string,
	text: string | null,
	editedAtMs: number,
): SecretMessage[] {
	return mapList(list, (m) => {
		let out = m;
		if (m.id === id && (m.text !== text || m.editedAtMs !== editedAtMs)) {
			out = { ...out, text, editedAtMs };
		}
		if (m.replyTo?.id === id && m.replyTo.text !== text) {
			out = { ...out, replyTo: { ...m.replyTo, text } };
		}
		return out;
	});
}

/** Drops message `id`; quotes of it become deleted quotes. */
export function applyDelete(
	list: SecretMessage[],
	id: string,
): SecretMessage[] {
	const kept = list.some((m) => m.id === id)
		? list.filter((m) => m.id !== id)
		: list;
	return mapList(kept, (m) =>
		m.replyTo?.id === id && !m.replyTo.deleted
			? { ...m, replyTo: { ...m.replyTo, text: null, deleted: true } }
			: m,
	);
}

/**
 * Drops a message only from this user's own view ("delete for me"). Unlike
 * `applyDelete`, quotes of it stay as they are: the message still exists
 * for the partner.
 */
export function removeMessage(
	list: SecretMessage[],
	id: string,
): SecretMessage[] {
	return list.some((m) => m.id === id) ? list.filter((m) => m.id !== id) : list;
}

export function setPinnedFlag(
	list: SecretMessage[],
	id: string,
	pinned: boolean,
): SecretMessage[] {
	return mapList(list, (m) =>
		m.id === id && (m.pinned ?? false) !== pinned ? { ...m, pinned } : m,
	);
}
