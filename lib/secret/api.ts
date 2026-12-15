// HTTP client for the Secret Chat endpoints. Only ever carries public keys,
// password-wrapped private keys, wrapped chat keys and ciphertext — never
// plaintext or raw keys. The account password is sent only to the two
// endpoints that verify it server-side (create / rewrap).

import { mediaUrl } from "@/lib/chat/api";
import { reportStatus } from "@/lib/chat/lockSignal";

const HTTP_URL =
	process.env.NEXT_PUBLIC_GATEWAY_HTTP_URL ?? "http://127.0.0.1:8080";

/**
 * A non-2xx response. `code` is the plain-text response body (e.g.
 * `partner_not_ready`, `keys_required`, `blocked`), or "" when the server
 * sent none.
 */
export class SecretApiError extends Error {
	constructor(
		public status: number,
		public code: string,
	) {
		super(code || `HTTP ${status}`);
		this.name = "SecretApiError";
	}
}

async function request(
	path: string,
	init: RequestInit & { token: string },
): Promise<unknown> {
	const { token, headers, ...rest } = init;
	const res = await fetch(`${HTTP_URL}${path}`, {
		...rest,
		headers: {
			...(rest.body ? { "Content-Type": "application/json" } : {}),
			Authorization: `Bearer ${token}`,
			...headers,
		},
	});
	// 401 here means "wrong account password", not "signed out".
	reportStatus(res.status, false);
	const text = await res.text();
	if (!res.ok) {
		throw new SecretApiError(res.status, text.trim());
	}
	return text ? JSON.parse(text) : null;
}

function isNotFound(err: unknown): boolean {
	return err instanceof SecretApiError && err.status === 404;
}

export type SecretKeyBundle = {
	public_key: string;
	secret_wrap: string;
	secret_salt: string;
	account_wrap: string;
	account_salt: string;
	kdf_iterations: number;
};

/** `GET /secret/keys/me`. `null` when the caller has no bundle yet (404). */
export async function getMyKeys(
	token: string,
): Promise<SecretKeyBundle | null> {
	try {
		return (await request("/secret/keys/me", { token })) as SecretKeyBundle;
	} catch (err) {
		if (isNotFound(err)) return null;
		throw err;
	}
}

/**
 * `POST /secret/keys/me`. Throws `SecretApiError` 401 (wrong account
 * password), 409 (bundle already exists) or 400 (invalid fields).
 */
export async function createMyKeys(
	token: string,
	accountPassword: string,
	bundle: SecretKeyBundle,
): Promise<void> {
	await request("/secret/keys/me", {
		method: "POST",
		token,
		body: JSON.stringify({ password: accountPassword, ...bundle }),
	});
}

/**
 * `POST /secret/keys/me/rewrap`. Replaces only the Secret-Chat-password
 * wrap. Throws `SecretApiError` 401 (wrong account password), 404 (no
 * bundle) or 400.
 */
export async function rewrapMyKeys(
	token: string,
	accountPassword: string,
	secretWrap: string,
	secretSalt: string,
): Promise<void> {
	await request("/secret/keys/me/rewrap", {
		method: "POST",
		token,
		body: JSON.stringify({
			password: accountPassword,
			secret_wrap: secretWrap,
			secret_salt: secretSalt,
		}),
	});
}

/** `GET /secret/keys/{userId}`. `null` when that user has no bundle (404). */
export async function getPublicKey(
	token: string,
	userId: string,
): Promise<string | null> {
	try {
		const body = (await request(`/secret/keys/${encodeURIComponent(userId)}`, {
			token,
		})) as { public_key: string };
		return body.public_key;
	} catch (err) {
		if (isNotFound(err)) return null;
		throw err;
	}
}

/**
 * `POST /secret/chats` — get-or-create the pair's secret chat. Throws
 * `SecretApiError` 409 `partner_not_ready` / `keys_required`, 403 `blocked`,
 * 400 (self / non-numeric id).
 */
export async function createSecretChat(
	token: string,
	partnerId: string,
	myWrappedKey: string,
	partnerWrappedKey: string,
): Promise<{ chatId: string; created: boolean }> {
	const body = (await request("/secret/chats", {
		method: "POST",
		token,
		body: JSON.stringify({
			partner_id: partnerId,
			my_wrapped_key: myWrappedKey,
			partner_wrapped_key: partnerWrappedKey,
		}),
	})) as { chat_id: string; created: boolean };
	return { chatId: body.chat_id, created: body.created };
}

export type SecretChatSummary = {
	chatId: string;
	partnerId: string;
	partnerUsername: string;
	partnerAvatarUrl: string | null;
	unreadCount: number;
	/** Ciphertext (`sc1.…`), never decrypted here. */
	lastMessage: { body: string; authorId: string; createdAtMs: number } | null;
};

type RawSecretChatSummary = {
	chat_id: string;
	partner_id: string;
	partner_username: string;
	partner_avatar_url: string | null;
	unread_count: number;
	last_message: {
		body: string;
		author_id: string;
		created_at_ms: number;
	} | null;
};

/** `GET /secret/chats`, newest activity first. */
export async function listSecretChats(
	token: string,
): Promise<SecretChatSummary[]> {
	const body = (await request("/secret/chats", {
		token,
	})) as RawSecretChatSummary[];
	return body.map((c) => ({
		chatId: c.chat_id,
		partnerId: c.partner_id,
		partnerUsername: c.partner_username,
		partnerAvatarUrl: c.partner_avatar_url
			? mediaUrl(c.partner_avatar_url)
			: null,
		unreadCount: c.unread_count,
		lastMessage: c.last_message
			? {
					body: c.last_message.body,
					authorId: c.last_message.author_id,
					createdAtMs: c.last_message.created_at_ms,
				}
			: null,
	}));
}

/** `GET /secret/chats/{chatId}/key` — the caller's own wrap. Throws 404. */
export async function getChatKey(
	token: string,
	chatId: string,
): Promise<string> {
	const body = (await request(
		`/secret/chats/${encodeURIComponent(chatId)}/key`,
		{ token },
	)) as { wrapped_key: string };
	return body.wrapped_key;
}

/** `DELETE /secret/chats/{chatId}` — removes it for both members. Throws 404. */
export async function deleteSecretChat(
	token: string,
	chatId: string,
): Promise<void> {
	await request(`/secret/chats/${encodeURIComponent(chatId)}`, {
		method: "DELETE",
		token,
	});
}

function visibilityPath(chatId: string, messageId: string, what: string) {
	return `/secret/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}/${what}`;
}

/**
 * `PUT` / `DELETE .../hidden-from-partner` — withholds any message we can
 * see from the partner, or (only if we withheld it) shows it again.
 * Idempotent. Throws `SecretApiError` 403 (not a member), 404 (unknown or
 * withheld from us), 400.
 */
export async function setHiddenFromPartner(
	token: string,
	chatId: string,
	messageId: string,
	hidden: boolean,
): Promise<void> {
	await request(visibilityPath(chatId, messageId, "hidden-from-partner"), {
		method: hidden ? "PUT" : "DELETE",
		token,
	});
}

/**
 * `PUT` / `DELETE .../hidden-for-me` — collapses a message in the caller's
 * own view ("Hide for me"), or expands it again. Idempotent; synced to the
 * caller's other sessions. Throws `SecretApiError` 403, 404, 400.
 */
export async function setHiddenForMe(
	token: string,
	chatId: string,
	messageId: string,
	hidden: boolean,
): Promise<void> {
	await request(visibilityPath(chatId, messageId, "hidden-for-me"), {
		method: hidden ? "PUT" : "DELETE",
		token,
	});
}
