// Pure, identity-preserving updates to a secret chat's decrypted message
// list. Rows that don't change keep their object, so memoized bubbles don't
// re-render; a list with no change at all comes back as the same array.

/** The quoted message a reply points at, decrypted in memory only. */
export type SecretReply = {
	id: string;
	authorId: string;
	fromMe: boolean;
	/** null = "Unable to decrypt" (or deleted / hidden) */
	text: string | null;
	deleted: boolean;
	/**
	 * "Hidden message": withheld from us by the partner, or collapsed by us
	 * ("Hide for me"). Its ciphertext is not decrypted.
	 */
	hidden?: boolean;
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
	/** We withheld this message (ours or theirs) from the partner. */
	hiddenFromPartner?: boolean;
	/**
	 * Collapsed by us ("Hide for me"): text stays null and the ciphertext
	 * is not decrypted until Show.
	 */
	selfHidden?: boolean;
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
		a.deleted === b.deleted &&
		(a.hidden ?? false) === (b.hidden ?? false)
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
		(a.hiddenFromPartner ?? false) === (b.hiddenFromPartner ?? false) &&
		(a.selfHidden ?? false) === (b.selfHidden ?? false) &&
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

/**
 * New text for message `id`, and for every quote of it. A collapsed
 * message, or a hidden quote, keeps showing as hidden: only the "edited"
 * mark moves.
 */
export function applyEdit(
	list: SecretMessage[],
	id: string,
	text: string | null,
	editedAtMs: number,
): SecretMessage[] {
	return mapList(list, (m) => {
		let out = m;
		if (m.id === id) {
			if (m.selfHidden) {
				if (m.editedAtMs !== editedAtMs) out = { ...out, editedAtMs };
			} else if (m.text !== text || m.editedAtMs !== editedAtMs) {
				out = { ...out, text, editedAtMs };
			}
		}
		if (m.replyTo?.id === id && !m.replyTo.hidden && m.replyTo.text !== text) {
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

/** Message `id` is (`true`) or isn't withheld by us from the partner. */
export function setHiddenFromPartner(
	list: SecretMessage[],
	id: string,
	hidden: boolean,
): SecretMessage[] {
	return mapList(list, (m) =>
		m.id === id && (m.hiddenFromPartner ?? false) !== hidden
			? { ...m, hiddenFromPartner: hidden || undefined }
			: m,
	);
}

/** Quotes of message `id` become "Hidden message" (no text). */
function hideQuotes(list: SecretMessage[], id: string): SecretMessage[] {
	return mapList(list, (m) =>
		m.replyTo?.id === id && !(m.replyTo.hidden && m.replyTo.text === null)
			? { ...m, replyTo: { ...m.replyTo, text: null, hidden: true } }
			: m,
	);
}

/**
 * "Hide for me": message `id` collapses (its text dropped) and quotes of
 * it show "Hidden message".
 */
export function collapseMessage(
	list: SecretMessage[],
	id: string,
): SecretMessage[] {
	const collapsed = mapList(list, (m) =>
		m.id === id && !(m.selfHidden && m.text === null)
			? { ...m, text: null, selfHidden: true }
			: m,
	);
	return hideQuotes(collapsed, id);
}

/** "Show": message `id` and quotes of it get `text` back. */
export function expandMessage(
	list: SecretMessage[],
	id: string,
	text: string | null,
): SecretMessage[] {
	return mapList(list, (m) => {
		let out = m;
		if (m.id === id && (m.selfHidden || m.text !== text)) {
			out = { ...out, text, selfHidden: undefined };
		}
		if (m.replyTo?.id === id && (m.replyTo.hidden || m.replyTo.text !== text)) {
			out = { ...out, replyTo: { ...m.replyTo, text, hidden: undefined } };
		}
		return out;
	});
}

/**
 * The partner hid message `id` from us: it leaves our view, and quotes of
 * it show "Hidden message" (unlike a delete, it may come back).
 */
export function hideFromView(
	list: SecretMessage[],
	id: string,
): SecretMessage[] {
	return hideQuotes(removeMessage(list, id), id);
}

/**
 * `MessageCreated.kind` values of the server's per-message visibility
 * control events (`id` 0, the message id in `text`). Never real messages.
 */
export const VISIBILITY_KINDS = [
	"secret_msg_hidden",
	"secret_msg_shown",
	"secret_msg_self_hidden",
	"secret_msg_self_shown",
] as const;

export type VisibilityKind = (typeof VISIBILITY_KINDS)[number];

export function isVisibilityKind(kind: string): kind is VisibilityKind {
	return (VISIBILITY_KINDS as readonly string[]).includes(kind);
}

/** Secret-chat control events: routed to the vault, never shown. */
export function isSecretControlKind(kind: string): boolean {
	return kind === "secret_chat_deleted" || isVisibilityKind(kind);
}

/**
 * The reply-preview `media_kind` the server puts on a quote whose message
 * is hidden from the viewer (its text is then empty).
 */
export const HIDDEN_REPLY_KIND = "hidden";

/** Visibility changes made this session, newer than any fetch in flight. */
export type VisibilityOverrides = {
	/** Deleted for me: gone from the view. */
	removed: ReadonlySet<string>;
	/** Withheld from us by the partner: gone, and quotes of them hidden. */
	partnerHidden: ReadonlySet<string>;
	/** "Hide" for me (true = collapsed); quotes of collapsed ones hidden. */
	collapsed: ReadonlyMap<string, boolean>;
};

/**
 * Re-applies this session's hides to rows decrypted by a fetch that was
 * already in flight, so a row hidden meanwhile never lands as plaintext.
 * Same array back when nothing changes.
 */
export function applyOverrides(
	list: SecretMessage[],
	o: VisibilityOverrides,
): SecretMessage[] {
	const kept = list.filter(
		(m) => !o.removed.has(m.id) && !o.partnerHidden.has(m.id),
	);
	return mapList(kept.length === list.length ? list : kept, (m) => {
		let out = m;
		if (o.collapsed.get(m.id) === true && !(m.selfHidden && m.text === null)) {
			out = { ...out, text: null, selfHidden: true };
		}
		const q = m.replyTo;
		if (
			q &&
			!(q.hidden && q.text === null) &&
			(o.partnerHidden.has(q.id) || o.collapsed.get(q.id) === true)
		) {
			out = { ...out, replyTo: { ...q, text: null, hidden: true } };
		}
		return out;
	});
}
