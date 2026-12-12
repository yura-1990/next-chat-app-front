"use client";

// The Secret Chat vault. Holds the unlocked identity key, per-chat keys and
// decrypted texts in memory only — never localStorage, IndexedDB, cookies or
// the console — and turns ciphertext into messages for the UI. Everything
// secret is dropped on lock(), on App Lock locking, on logout and on reload.

import { useEffect, useMemo, useState } from "react";
import {
	type ApiMessage,
	listMessages,
	MESSAGE_PAGE_SIZE,
	markChatRead,
} from "@/lib/chat/api";
import { playNotificationSound, type SoundTheme } from "@/lib/chat/sound";
import type { MessageCreated } from "@/lib/proto/chat";
import * as api from "@/lib/secret/api";
import {
	ciphertextSnippet,
	decryptMessage,
	encryptMessage,
	generateChatKey,
	generateIdentity,
	importPrivateKey,
	PBKDF2_ITERATIONS,
	unwrapChatKey,
	unwrapPrivateKey,
	WrongPasswordError,
	wrapChatKey,
	wrapPrivateKey,
} from "@/lib/secret/crypto";

export type SecretStatus = "loading" | "no_keys" | "locked" | "unlocked";

export type SecretChatItem = {
	chatId: string;
	partnerId: string;
	partnerUsername: string;
	partnerAvatarUrl: string | null;
	unreadCount: number;
	lastSnippet: string | null;
	lastAtMs: number | null;
};

export type SecretMessage = {
	id: string;
	/** null = "Unable to decrypt" */
	text: string | null;
	fromMe: boolean;
	time: string;
	createdAtMs: number;
	/**
	 * Local-only bubble for a message we sent (id `local:<client_nonce>`):
	 * "pending" until the server echoes it back, "failed" if no echo came in
	 * time. Absent on messages from the server.
	 */
	sendState?: "pending" | "failed";
};

export type OpenResult =
	| { ok: true; chatId: string }
	| {
			ok: false;
			reason: "no_keys" | "locked" | "partner_not_ready" | "blocked";
	  };

export type SecretRouter = {
	isSecret(chatId: string): boolean;
	refresh(): Promise<void>;
	onMessage(m: MessageCreated): void;
	onDeleted(chatId: string, messageId: string): void;
};

export type UseSecretChatOptions = {
	token: string | null;
	userId: string | null;
	appLocked: boolean;
	/**
	 * Sends the ciphertext and returns the client_nonce it used; throws
	 * "Not connected" if the socket isn't open (nothing was sent).
	 */
	sendCiphertext: (chatId: string, body: string) => string;
	/** The secret chat on screen: its incoming messages don't bump unread. */
	activeChatId?: string | null;
	/** Notification sound for incoming messages. Defaults to "chime". */
	soundTheme?: SoundTheme;
};

/** Spec: Secret Chat password is at least 6 characters (any characters). */
export const MIN_SECRET_PASSWORD_CHARS = 6;
/** Server cap on a secret message body (`sc1.…`), in bytes. */
const MAX_BODY_BYTES = 16_384;
/** Backoff after a failed key-bundle load; stops after the last entry. */
const BUNDLE_RETRY_DELAYS_MS = [2_000, 5_000, 15_000];
/** A sent message with no server echo after this long shows as failed. */
const SEND_ECHO_TIMEOUT_MS = 10_000;
/** Id prefix of local pending/failed bubbles; never a server id. */
const LOCAL_ID_PREFIX = "local:";

/** A message we sent that the server hasn't echoed yet. Memory only. */
type Outgoing = {
	chatId: string;
	/** `local:<nonce>`, the bubble's id. */
	id: string;
	text: string;
	timer: ReturnType<typeof setTimeout> | null;
};

const EMPTY_MESSAGES: SecretMessage[] = [];
const EMPTY_CHATS: SecretChatItem[] = [];
const EMPTY_MESSAGE_MAP: ReadonlyMap<string, SecretMessage[]> = new Map();

let timeFormat: Intl.DateTimeFormat | null = null;

function formatTime(createdAtMs: number): string {
	timeFormat ??= new Intl.DateTimeFormat(undefined, {
		hour: "2-digit",
		minute: "2-digit",
	});
	return timeFormat.format(createdAtMs);
}

/** Snowflake ids as decimal strings: shorter is smaller. */
function compareIds(a: string, b: string): number {
	if (a.length !== b.length) return a.length - b.length;
	return a < b ? -1 : a > b ? 1 : 0;
}

function compareMessages(a: SecretMessage, b: SecretMessage): number {
	return a.createdAtMs - b.createdAtMs || compareIds(a.id, b.id);
}

function insertMessage(
	list: SecretMessage[],
	msg: SecretMessage,
): SecretMessage[] {
	if (list.some((m) => m.id === msg.id)) return list;
	const last = list[list.length - 1];
	const next = [...list, msg];
	if (last && compareMessages(last, msg) > 0) next.sort(compareMessages);
	return next;
}

/** Merges a fetched page into what's shown; same array back if unchanged. */
function mergeMessages(
	existing: SecretMessage[],
	incoming: SecretMessage[],
	removedIds: ReadonlySet<string>,
): SecretMessage[] {
	const byId = new Map<string, SecretMessage>();
	for (const m of existing) {
		if (!removedIds.has(m.id)) byId.set(m.id, m);
	}
	let changed = byId.size !== existing.length;
	for (const m of incoming) {
		if (byId.get(m.id) === m) continue;
		byId.set(m.id, m);
		changed = true;
	}
	if (!changed) return existing;
	return [...byId.values()].sort(compareMessages);
}

function chatItemFrom(
	s: api.SecretChatSummary,
	prev: SecretChatItem | undefined,
	isActive: boolean,
): SecretChatItem {
	const lastSnippet = s.lastMessage
		? ciphertextSnippet(s.lastMessage.body)
		: null;
	const lastAtMs = s.lastMessage?.createdAtMs ?? null;
	const unreadCount = isActive ? 0 : s.unreadCount;
	if (
		prev &&
		prev.partnerId === s.partnerId &&
		prev.partnerUsername === s.partnerUsername &&
		prev.partnerAvatarUrl === s.partnerAvatarUrl &&
		prev.unreadCount === unreadCount &&
		prev.lastSnippet === lastSnippet &&
		prev.lastAtMs === lastAtMs
	) {
		return prev;
	}
	return {
		chatId: s.chatId,
		partnerId: s.partnerId,
		partnerUsername: s.partnerUsername,
		partnerAvatarUrl: s.partnerAvatarUrl,
		unreadCount,
		lastSnippet,
		lastAtMs,
	};
}

function assertSecretPassword(password: string): void {
	if ([...password.normalize("NFC")].length < MIN_SECRET_PASSWORD_CHARS) {
		throw new Error(
			`Secret Chat password must be at least ${MIN_SECRET_PASSWORD_CHARS} characters`,
		);
	}
}

function importChatKey(raw: Uint8Array): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		"raw",
		new Uint8Array(raw),
		{ name: "AES-GCM" },
		false,
		["encrypt", "decrypt"],
	);
}

type ActionContext = { token: string; session: number; epoch: number };

type UiSetters = {
	setStatus: (s: SecretStatus) => void;
	setChats: (c: SecretChatItem[]) => void;
	setMessages: (m: ReadonlyMap<string, SecretMessage[]>) => void;
};

/**
 * All vault state lives here, outside React's render cycle, so the router
 * and actions are stable for the hook's lifetime. Two counters guard async
 * work: `session` changes on login/logout (bundle + chat list), `epoch`
 * changes on every lock too (anything derived from the private key).
 */
class Vault {
	live: UseSecretChatOptions = {
		token: null,
		userId: null,
		appLocked: false,
		sendCiphertext: () => {
			throw new Error("Not connected");
		},
	};

	private session = 0;
	private epoch = 0;
	private status: SecretStatus = "loading";
	private bundle: api.SecretKeyBundle | null = null;
	private bundleLoad: Promise<api.SecretKeyBundle | null> | null = null;
	private privateKey: CryptoKey | null = null;
	private readonly chatKeys = new Map<string, CryptoKey>();
	private readonly chatKeysPending = new Map<string, Promise<CryptoKey>>();
	/** Decrypted text by message id; null = failed with a valid chat key. */
	private readonly plain = new Map<string, string | null>();
	/** Chats whose messages are on screen, so live messages get appended. */
	private readonly loaded = new Set<string>();
	/** Chats deleted this session; their late events are ignored. */
	private readonly deleted = new Set<string>();
	/** Sent, not yet echoed, by client_nonce (plaintext: memory only). */
	private readonly outbox = new Map<string, Outgoing>();
	/** Oldest server message id fetched per chat (paging cursor). */
	private readonly oldestFetched = new Map<string, string>();
	/** false once a page came back short: nothing older to load. */
	private readonly hasOlder = new Map<string, boolean>();
	private readonly olderInflight = new Map<string, Promise<boolean>>();
	private chats: SecretChatItem[] = EMPTY_CHATS;
	private chatIds = new Set<string>();
	private messageMap: ReadonlyMap<string, SecretMessage[]> = EMPTY_MESSAGE_MAP;
	private fetchSeq = 0;
	private refreshInflight: Promise<void> | null = null;
	private bundleRetryTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly ui: UiSetters) {}

	// -- state commits -------------------------------------------------------

	private setStatus(s: SecretStatus): void {
		if (this.status === s) return;
		this.status = s;
		this.ui.setStatus(s);
	}

	private commitChats(next: SecretChatItem[]): void {
		if (next === this.chats) return;
		this.chats = next;
		this.chatIds = new Set(next.map((c) => c.chatId));
		this.ui.setChats(next);
	}

	private commitMessages(
		chatId: string,
		list: SecretMessage[] | undefined,
	): void {
		if (this.messageMap.get(chatId) === list) return;
		const next = new Map(this.messageMap);
		if (list) next.set(chatId, list);
		else next.delete(chatId);
		this.messageMap = next;
		this.ui.setMessages(next);
	}

	private wipeSecrets(): void {
		this.epoch++;
		this.privateKey = null;
		this.chatKeys.clear();
		this.chatKeysPending.clear();
		this.plain.clear();
		this.loaded.clear();
		for (const out of this.outbox.values()) {
			if (out.timer !== null) clearTimeout(out.timer);
		}
		this.outbox.clear();
		this.oldestFetched.clear();
		this.hasOlder.clear();
		this.olderInflight.clear();
		if (this.messageMap.size > 0) {
			this.messageMap = EMPTY_MESSAGE_MAP;
			this.ui.setMessages(EMPTY_MESSAGE_MAP);
		}
	}

	private adoptPrivateKey(key: CryptoKey): void {
		this.privateKey = key;
		this.setStatus("unlocked");
	}

	private requireToken(): string {
		const token = this.live.token;
		if (!token) throw new Error("Not signed in");
		return token;
	}

	// -- session lifecycle ---------------------------------------------------

	startSession(token: string | null, userId: string | null): void {
		if (!token || !userId) return;
		// A failure is retried by loadBundle's own backoff.
		void this.loadBundle(token).catch(() => {});
	}

	endSession(): void {
		this.session++;
		this.clearBundleRetry();
		this.wipeSecrets();
		this.bundle = null;
		this.bundleLoad = null;
		this.refreshInflight = null;
		this.deleted.clear();
		this.commitChats(EMPTY_CHATS);
		this.setStatus("loading");
	}

	private clearBundleRetry(): void {
		if (this.bundleRetryTimer !== null) {
			clearTimeout(this.bundleRetryTimer);
			this.bundleRetryTimer = null;
		}
	}

	/**
	 * `attempt` indexes BUNDLE_RETRY_DELAYS_MS. A failed load schedules the
	 * next attempt until the delays run out; after that status stays
	 * "loading" and the next refresh() or action starts a fresh series.
	 *
	 * Resolves null only for "no keys" (404); a failed load rejects, so
	 * callers can tell "not set up" from "couldn't check".
	 */
	private loadBundle(
		token: string,
		attempt = 0,
	): Promise<api.SecretKeyBundle | null> {
		const session = this.session;
		this.clearBundleRetry();
		const load = api.getMyKeys(token).then(
			(bundle) => {
				if (session !== this.session) return null;
				this.bundle = bundle;
				if (!bundle) {
					this.setStatus("no_keys");
				} else {
					if (this.status === "loading") this.setStatus("locked");
					void this.fetchChats().catch(() => {});
				}
				return bundle;
			},
			(err: unknown) => {
				// Network/server error: stay "loading" and retry with a
				// bounded backoff; refresh() and actions also retry.
				if (session !== this.session) throw err;
				this.bundleLoad = null;
				const delay = BUNDLE_RETRY_DELAYS_MS[attempt];
				if (delay !== undefined) {
					this.bundleRetryTimer = setTimeout(() => {
						this.bundleRetryTimer = null;
						if (session !== this.session || this.bundle || this.bundleLoad) {
							return;
						}
						void this.loadBundle(token, attempt + 1).catch(() => {});
					}, delay);
				}
				throw err;
			},
		);
		this.bundleLoad = load;
		return load;
	}

	private ensureBundle(): Promise<api.SecretKeyBundle | null> {
		if (this.bundle) return Promise.resolve(this.bundle);
		if (this.bundleLoad) return this.bundleLoad;
		const token = this.live.token;
		if (!token || !this.live.userId) return Promise.resolve(null);
		return this.loadBundle(token);
	}

	private async fetchChats(): Promise<void> {
		const token = this.live.token;
		if (!token) return;
		const session = this.session;
		const seq = ++this.fetchSeq;
		const list = await api.listSecretChats(token);
		if (session !== this.session || seq !== this.fetchSeq) return;
		const prevById = new Map(this.chats.map((c) => [c.chatId, c]));
		const active = this.live.activeChatId ?? null;
		const next: SecretChatItem[] = [];
		let same = true;
		for (const s of list) {
			if (this.deleted.has(s.chatId)) continue;
			const item = chatItemFrom(s, prevById.get(s.chatId), s.chatId === active);
			if (item !== this.chats[next.length]) same = false;
			next.push(item);
		}
		if (same && next.length === this.chats.length) return;
		this.commitChats(next);
	}

	private dropChat(chatId: string): void {
		this.deleted.add(chatId);
		this.chatKeys.delete(chatId);
		this.chatKeysPending.delete(chatId);
		this.loaded.delete(chatId);
		this.oldestFetched.delete(chatId);
		this.hasOlder.delete(chatId);
		this.olderInflight.delete(chatId);
		for (const [nonce, out] of this.outbox) {
			if (out.chatId !== chatId) continue;
			if (out.timer !== null) clearTimeout(out.timer);
			this.outbox.delete(nonce);
		}
		for (const m of this.messageMap.get(chatId) ?? EMPTY_MESSAGES) {
			this.plain.delete(m.id);
		}
		this.commitMessages(chatId, undefined);
		if (this.chatIds.has(chatId)) {
			this.commitChats(this.chats.filter((c) => c.chatId !== chatId));
		}
	}

	// -- keys + decryption ---------------------------------------------------

	private chatKey(chatId: string): Promise<CryptoKey> {
		const cached = this.chatKeys.get(chatId);
		if (cached) return Promise.resolve(cached);
		const pending = this.chatKeysPending.get(chatId);
		if (pending) return pending;
		const privateKey = this.privateKey;
		const token = this.live.token;
		if (!privateKey || !token) {
			return Promise.reject(new Error("Secret Chat is locked"));
		}
		const epoch = this.epoch;
		const load: Promise<CryptoKey> = api
			.getChatKey(token, chatId)
			.then((wrapped) => unwrapChatKey(wrapped, privateKey))
			.then((key) => {
				if (epoch === this.epoch) this.chatKeys.set(chatId, key);
				return key;
			})
			.finally(() => {
				if (this.chatKeysPending.get(chatId) === load) {
					this.chatKeysPending.delete(chatId);
				}
			});
		this.chatKeysPending.set(chatId, load);
		return load;
	}

	/** Memoized by message id. `key === null` (fetch failed) isn't memoized. */
	private async decrypt(
		key: CryptoKey | null,
		chatId: string,
		id: string,
		authorId: string,
		body: string,
		epoch: number,
	): Promise<string | null> {
		const memo = this.plain.get(id);
		if (memo !== undefined) return memo;
		if (!key) return null;
		let text: string | null;
		try {
			text = await decryptMessage(key, body, chatId, authorId);
		} catch {
			text = null;
		}
		if (epoch === this.epoch) this.plain.set(id, text);
		return text;
	}

	/** Token/session/epoch as they were when a user action started. */
	private actionContext(): ActionContext {
		return {
			token: this.requireToken(),
			session: this.session,
			epoch: this.epoch,
		};
	}

	/** Throws if the user logged out / switched account since `ctx`. */
	private assertSameSession(ctx: ActionContext): void {
		if (ctx.session !== this.session) throw new Error("Signed out");
	}

	/** Zeroes `pkcs8` whatever happens. */
	private async rewrapWith(
		pkcs8: Uint8Array,
		newSecret: string,
		accountPassword: string,
		bundle: api.SecretKeyBundle,
		ctx: ActionContext,
	): Promise<void> {
		const { token, session, epoch } = ctx;
		try {
			this.assertSameSession(ctx);
			// The rewrap endpoint keeps the stored kdf_iterations, so the new
			// wrap must use the bundle's count, not today's default.
			const [wrapped, key] = await Promise.all([
				wrapPrivateKey(pkcs8, newSecret, bundle.kdf_iterations),
				importPrivateKey(pkcs8),
			]);
			this.assertSameSession(ctx);
			await api.rewrapMyKeys(
				token,
				accountPassword,
				wrapped.wrap,
				wrapped.salt,
			);
			if (session !== this.session) return;
			const next = {
				...bundle,
				secret_wrap: wrapped.wrap,
				secret_salt: wrapped.salt,
			};
			this.bundle = next;
			this.bundleLoad = Promise.resolve(next);
			// The user just proved the password: leave the vault unlocked
			// rather than make them pay another PBKDF2 round to unlock.
			if (epoch === this.epoch && !this.live.appLocked) {
				this.adoptPrivateKey(key);
			}
		} finally {
			pkcs8.fill(0);
		}
	}

	// -- public actions (arrow fields: stable identities) --------------------

	lock = (): void => {
		this.wipeSecrets();
		if (this.bundle) this.setStatus("locked");
	};

	unlock = async (password: string): Promise<boolean> => {
		const bundle = await this.ensureBundle();
		if (!bundle) throw new Error("Secret Chat is not set up");
		const epoch = this.epoch;
		let pkcs8: Uint8Array;
		try {
			pkcs8 = await unwrapPrivateKey(
				bundle.secret_wrap,
				bundle.secret_salt,
				password,
				bundle.kdf_iterations,
			);
		} catch (err) {
			if (err instanceof WrongPasswordError) return false;
			throw err;
		}
		let key: CryptoKey;
		try {
			key = await importPrivateKey(pkcs8);
		} finally {
			pkcs8.fill(0);
		}
		if (epoch !== this.epoch || this.live.appLocked) {
			throw new Error("Secret Chat was locked while unlocking");
		}
		this.adoptPrivateKey(key);
		return true;
	};

	setup = async (
		secretPassword: string,
		accountPassword: string,
	): Promise<void> => {
		const ctx = this.actionContext();
		const { token, session, epoch } = ctx;
		assertSecretPassword(secretPassword);
		if (await this.ensureBundle()) {
			throw new Error("Secret Chat is already set up");
		}
		this.assertSameSession(ctx);
		const { publicKey, pkcs8 } = await generateIdentity();
		try {
			// Both PBKDF2 derivations run concurrently (WebCrypto is off the
			// main thread).
			const [secretWrap, accountWrap, key] = await Promise.all([
				wrapPrivateKey(pkcs8, secretPassword, PBKDF2_ITERATIONS),
				wrapPrivateKey(pkcs8, accountPassword, PBKDF2_ITERATIONS),
				importPrivateKey(pkcs8),
			]);
			const bundle: api.SecretKeyBundle = {
				public_key: publicKey,
				secret_wrap: secretWrap.wrap,
				secret_salt: secretWrap.salt,
				account_wrap: accountWrap.wrap,
				account_salt: accountWrap.salt,
				kdf_iterations: PBKDF2_ITERATIONS,
			};
			this.assertSameSession(ctx);
			await api.createMyKeys(token, accountPassword, bundle);
			if (session !== this.session) return;
			this.bundle = bundle;
			this.bundleLoad = Promise.resolve(bundle);
			if (epoch === this.epoch && !this.live.appLocked) {
				this.adoptPrivateKey(key);
			} else {
				this.setStatus("locked");
			}
			void this.fetchChats().catch(() => {});
		} finally {
			pkcs8.fill(0);
		}
	};

	changePassword = async (
		oldSecret: string,
		newSecret: string,
		accountPassword: string,
	): Promise<void> => {
		const ctx = this.actionContext();
		assertSecretPassword(newSecret);
		const bundle = await this.ensureBundle();
		if (!bundle) throw new Error("Secret Chat is not set up");
		// Throws WrongPasswordError for a wrong old password.
		const pkcs8 = await unwrapPrivateKey(
			bundle.secret_wrap,
			bundle.secret_salt,
			oldSecret,
			bundle.kdf_iterations,
		);
		await this.rewrapWith(pkcs8, newSecret, accountPassword, bundle, ctx);
	};

	forgotReset = async (
		accountPassword: string,
		newSecret: string,
	): Promise<void> => {
		const ctx = this.actionContext();
		assertSecretPassword(newSecret);
		const bundle = await this.ensureBundle();
		if (!bundle) throw new Error("Secret Chat is not set up");
		// Throws WrongPasswordError for a wrong account password.
		const pkcs8 = await unwrapPrivateKey(
			bundle.account_wrap,
			bundle.account_salt,
			accountPassword,
			bundle.kdf_iterations,
		);
		await this.rewrapWith(pkcs8, newSecret, accountPassword, bundle, ctx);
	};

	openWith = async (partnerId: string): Promise<OpenResult> => {
		const token = this.requireToken();
		// Rejects if the bundle couldn't be loaded (network/5xx): that's a
		// retryable error, not "no keys" — no setup prompt for it.
		const bundle = await this.ensureBundle();
		if (!bundle) return { ok: false, reason: "no_keys" };
		// Captured with the unlocked check: any lock/logout after this point
		// changes the epoch and is seen by the checks below.
		const epoch = this.epoch;
		if (!this.privateKey) return { ok: false, reason: "locked" };
		const existing = this.chats.find((c) => c.partnerId === partnerId);
		if (existing) return { ok: true, chatId: existing.chatId };

		const partnerKey = await api.getPublicKey(token, partnerId);
		if (epoch !== this.epoch) return { ok: false, reason: "locked" };
		if (!partnerKey) return { ok: false, reason: "partner_not_ready" };

		const raw = generateChatKey();
		try {
			const [mine, theirs] = await Promise.all([
				wrapChatKey(raw, bundle.public_key),
				wrapChatKey(raw, partnerKey),
			]);
			if (epoch !== this.epoch) return { ok: false, reason: "locked" };
			let result: { chatId: string; created: boolean };
			try {
				result = await api.createSecretChat(token, partnerId, mine, theirs);
			} catch (err) {
				if (err instanceof api.SecretApiError) {
					if (err.code === "partner_not_ready") {
						return { ok: false, reason: "partner_not_ready" };
					}
					if (err.code === "keys_required") {
						return { ok: false, reason: "no_keys" };
					}
					if (err.status === 403) return { ok: false, reason: "blocked" };
				}
				throw err;
			}
			// Only a chat we just created uses our key; an existing one
			// (lost race) keeps the server's wrap, fetched on demand.
			if (result.created && epoch === this.epoch) {
				const key = await importChatKey(raw);
				// Re-check: a lock during importKey must not refill the cache.
				if (epoch === this.epoch) this.chatKeys.set(result.chatId, key);
			}
			await this.fetchChats().catch(() => {});
			return { ok: true, chatId: result.chatId };
		} finally {
			raw.fill(0);
		}
	};

	/**
	 * Decrypts one fetched page in a single Promise.all. Messages already on
	 * screen keep their object (identity) when nothing changed.
	 */
	private async decryptPage(
		chatId: string,
		page: ApiMessage[],
		key: CryptoKey | null,
		userId: string,
		epoch: number,
	): Promise<{ decrypted: SecretMessage[]; removed: Set<string> }> {
		const shown = this.messageMap.get(chatId) ?? EMPTY_MESSAGES;
		const shownById = new Map(shown.map((m) => [m.id, m]));
		const removed = new Set<string>();
		const live: ApiMessage[] = [];
		for (const m of page) {
			if (m.deleted || m.isSystem) removed.add(m.id);
			else live.push(m);
		}
		const decrypted = await Promise.all(
			live.map(async (m): Promise<SecretMessage> => {
				const old = shownById.get(m.id);
				if (old && old.text !== null) return old;
				const text = await this.decrypt(
					key,
					chatId,
					m.id,
					m.authorId,
					m.text,
					epoch,
				);
				if (old && old.text === text) return old;
				return {
					id: m.id,
					text,
					fromMe: m.authorId === userId,
					time: formatTime(m.createdAtMs),
					createdAtMs: m.createdAtMs,
				};
			}),
		);
		return { decrypted, removed };
	}

	/** Records a fetched page's paging cursor (oldest id, more or not). */
	private notePage(chatId: string, page: ApiMessage[], older: boolean): void {
		let oldest = this.oldestFetched.get(chatId);
		for (const m of page) {
			if (oldest === undefined || compareIds(m.id, oldest) < 0) oldest = m.id;
		}
		if (oldest !== undefined) this.oldestFetched.set(chatId, oldest);
		// The newest page only seeds "more?"; once older pages ran, they own it.
		if (older || !this.hasOlder.has(chatId)) {
			this.hasOlder.set(chatId, page.length >= MESSAGE_PAGE_SIZE);
		}
	}

	loadMessages = async (chatId: string): Promise<void> => {
		const token = this.live.token;
		const userId = this.live.userId;
		if (!token || !userId || !this.privateKey || this.deleted.has(chatId)) {
			return;
		}
		const epoch = this.epoch;
		this.loaded.add(chatId);
		let page: ApiMessage[];
		let key: CryptoKey | null;
		try {
			[page, key] = await Promise.all([
				listMessages(token, chatId),
				this.chatKey(chatId).catch(() => null),
			]);
		} catch (err) {
			if (epoch === this.epoch) this.loaded.delete(chatId);
			throw err;
		}
		if (epoch !== this.epoch) return;

		const { decrypted, removed } = await this.decryptPage(
			chatId,
			page,
			key,
			userId,
			epoch,
		);
		if (epoch !== this.epoch || !this.loaded.has(chatId)) return;
		this.notePage(chatId, page, false);
		for (const id of removed) this.plain.delete(id);
		this.commitMessages(
			chatId,
			mergeMessages(
				this.messageMap.get(chatId) ?? EMPTY_MESSAGES,
				decrypted,
				removed,
			),
		);

		const idx = this.chats.findIndex((c) => c.chatId === chatId);
		if (idx !== -1 && this.chats[idx].unreadCount !== 0) {
			const next = [...this.chats];
			next[idx] = { ...next[idx], unreadCount: 0 };
			this.commitChats(next);
		}
		void markChatRead(token, chatId).catch(() => {});
	};

	/**
	 * Loads the page before the oldest message fetched so far. Resolves
	 * whether there may be more (false once a page comes back short, or if
	 * the chat isn't loaded). Concurrent calls share one request.
	 */
	loadOlder = (chatId: string): Promise<boolean> => {
		const running = this.olderInflight.get(chatId);
		if (running) return running;
		const token = this.live.token;
		const userId = this.live.userId;
		const before = this.oldestFetched.get(chatId);
		if (
			!token ||
			!userId ||
			!this.privateKey ||
			!this.loaded.has(chatId) ||
			before === undefined ||
			this.hasOlder.get(chatId) !== true
		) {
			return Promise.resolve(false);
		}
		const epoch = this.epoch;
		const run = (async (): Promise<boolean> => {
			const [page, key] = await Promise.all([
				listMessages(token, chatId, { before }),
				this.chatKey(chatId).catch(() => null),
			]);
			if (epoch !== this.epoch || !this.loaded.has(chatId)) return false;
			const { decrypted, removed } = await this.decryptPage(
				chatId,
				page,
				key,
				userId,
				epoch,
			);
			if (epoch !== this.epoch || !this.loaded.has(chatId)) return false;
			this.notePage(chatId, page, true);
			for (const id of removed) this.plain.delete(id);
			this.commitMessages(
				chatId,
				mergeMessages(
					this.messageMap.get(chatId) ?? EMPTY_MESSAGES,
					decrypted,
					removed,
				),
			);
			return this.hasOlder.get(chatId) === true;
		})().finally(() => {
			if (this.olderInflight.get(chatId) === run) {
				this.olderInflight.delete(chatId);
			}
		});
		this.olderInflight.set(chatId, run);
		return run;
	};

	/**
	 * Encrypts and sends. Throws (nothing sent: keep the draft) if locked,
	 * too long or not connected. On success a pending bubble with the typed
	 * text shows until the server echoes the message back.
	 */
	send = async (chatId: string, text: string): Promise<void> => {
		const userId = this.live.userId;
		if (!this.privateKey || !userId) throw new Error("Secret Chat is locked");
		if (!text.trim()) return;
		const epoch = this.epoch;
		const key = await this.chatKey(chatId);
		const body = await encryptMessage(key, text, chatId, userId);
		if (epoch !== this.epoch) throw new Error("Secret Chat is locked");
		// The body is pure ASCII (prefix + base64), so length === bytes.
		if (body.length > MAX_BODY_BYTES) throw new Error("Message is too long");
		const nonce = this.live.sendCiphertext(chatId, body);
		// Synchronous from here on, so the echo can't beat the entry.
		this.addOutgoing(chatId, nonce, text);
	};

	/** Re-sends a failed bubble; a new pending bubble replaces it. */
	retry = async (chatId: string, localId: string): Promise<void> => {
		const out = this.outbox.get(localId.slice(LOCAL_ID_PREFIX.length));
		if (!out || out.chatId !== chatId) return;
		await this.send(chatId, out.text);
		this.discard(chatId, localId);
	};

	/** Drops a local (pending/failed) bubble without sending anything. */
	discard = (chatId: string, localId: string): void => {
		this.settleOutgoing(localId.slice(LOCAL_ID_PREFIX.length));
		this.removeLocal(chatId, localId);
	};

	private addOutgoing(chatId: string, nonce: string, text: string): void {
		const id = `${LOCAL_ID_PREFIX}${nonce}`;
		const timer = setTimeout(
			() => this.failOutgoing(nonce),
			SEND_ECHO_TIMEOUT_MS,
		);
		this.outbox.set(nonce, { chatId, id, text, timer });
		const createdAtMs = Date.now();
		this.commitMessages(
			chatId,
			insertMessage(this.messageMap.get(chatId) ?? EMPTY_MESSAGES, {
				id,
				text,
				fromMe: true,
				time: formatTime(createdAtMs),
				createdAtMs,
				sendState: "pending",
			}),
		);
	}

	/** No echo in time: the bubble turns "failed" (a late echo still lands). */
	private failOutgoing(nonce: string): void {
		const out = this.outbox.get(nonce);
		if (!out) return;
		out.timer = null;
		const list = this.messageMap.get(out.chatId);
		const idx = list ? list.findIndex((m) => m.id === out.id) : -1;
		if (!list || idx === -1) return;
		const next = [...list];
		next[idx] = { ...list[idx], sendState: "failed" };
		this.commitMessages(out.chatId, next);
	}

	/** Forgets an outbox entry; returns it if there was one. */
	private settleOutgoing(nonce: string): Outgoing | undefined {
		const out = this.outbox.get(nonce);
		if (!out) return undefined;
		if (out.timer !== null) clearTimeout(out.timer);
		this.outbox.delete(nonce);
		return out;
	}

	private removeLocal(chatId: string, localId: string): void {
		const list = this.messageMap.get(chatId);
		if (list?.some((m) => m.id === localId)) {
			this.commitMessages(
				chatId,
				list.filter((m) => m.id !== localId),
			);
		}
	}

	deleteChat = async (chatId: string): Promise<void> => {
		const token = this.requireToken();
		try {
			await api.deleteSecretChat(token, chatId);
		} catch (err) {
			if (!(err instanceof api.SecretApiError && err.status === 404)) {
				throw err;
			}
		}
		this.dropChat(chatId);
	};

	// -- router (called by the WS session) -----------------------------------

	/**
	 * Reloads the bundle (if needed) and the secret chat list. Rejects when
	 * either load fails, so the WS session can retry; concurrent callers
	 * share one run. Fire-and-forget callers must catch.
	 */
	private refresh = (): Promise<void> => {
		if (this.refreshInflight) return this.refreshInflight;
		const run = (async () => {
			const bundle = await this.ensureBundle();
			if (bundle) await this.fetchChats();
		})().finally(() => {
			if (this.refreshInflight === run) this.refreshInflight = null;
		});
		this.refreshInflight = run;
		return run;
	};

	private onMessage = (m: MessageCreated): void => {
		const chatId = String(m.chatId);
		if (this.deleted.has(chatId)) return;
		if (m.kind === "secret_chat_deleted") {
			this.dropChat(chatId);
			return;
		}
		const live = this.live;
		const userId = live.userId;
		const authorId = String(m.authorId);
		const fromMe = userId !== null && authorId === userId;
		const isActive = chatId === (live.activeChatId ?? null);
		const createdAtMs = Number(m.createdAtMs);

		// Our own send coming back: it replaces its pending/failed bubble.
		const echoed =
			fromMe && m.clientNonce ? this.settleOutgoing(m.clientNonce) : undefined;
		const outgoing = echoed?.chatId === chatId ? echoed : undefined;

		const idx = this.chats.findIndex((c) => c.chatId === chatId);
		if (idx === -1) {
			void this.refresh().catch(() => {});
		} else {
			const prev = this.chats[idx];
			const updated: SecretChatItem = {
				...prev,
				lastSnippet: ciphertextSnippet(m.text),
				lastAtMs: createdAtMs,
				unreadCount:
					!fromMe && !isActive ? prev.unreadCount + 1 : prev.unreadCount,
			};
			this.commitChats([
				updated,
				...this.chats.slice(0, idx),
				...this.chats.slice(idx + 1),
			]);
		}

		if (!fromMe) {
			playNotificationSound(live.soundTheme ?? "chime");
			if (isActive && live.token) {
				void markChatRead(live.token, chatId).catch(() => {});
			}
		}

		if (!this.privateKey || !userId || !this.loaded.has(chatId)) {
			if (outgoing) this.removeLocal(chatId, outgoing.id);
			return;
		}
		const epoch = this.epoch;
		const id = String(m.id);
		// We know what we typed: no need to decrypt our own echo. The outbox
		// is wiped on every lock, so the entry belongs to this epoch.
		if (outgoing) this.plain.set(id, outgoing.text);
		void this.chatKey(chatId)
			.catch(() => null)
			.then((key) => this.decrypt(key, chatId, id, authorId, m.text, epoch))
			.then((text) => {
				if (epoch !== this.epoch || !this.loaded.has(chatId)) return;
				const shown = this.messageMap.get(chatId) ?? EMPTY_MESSAGES;
				const list = outgoing
					? shown.filter((x) => x.id !== outgoing.id)
					: shown;
				this.commitMessages(
					chatId,
					insertMessage(list, {
						id,
						text,
						fromMe,
						time: formatTime(createdAtMs),
						createdAtMs,
					}),
				);
			});
	};

	private onDeleted = (chatId: string, messageId: string): void => {
		this.plain.delete(messageId);
		const list = this.messageMap.get(chatId);
		if (list?.some((m) => m.id === messageId)) {
			this.commitMessages(
				chatId,
				list.filter((m) => m.id !== messageId),
			);
		}
		// The list snippet may have been this message; let the server say.
		void this.refresh().catch(() => {});
	};

	readonly router: SecretRouter = {
		isSecret: (chatId) => this.chatIds.has(chatId) || this.deleted.has(chatId),
		refresh: () => this.refresh(),
		onMessage: (m) => this.onMessage(m),
		onDeleted: (chatId, messageId) => this.onDeleted(chatId, messageId),
	};
}

export function useSecretChat(opts: UseSecretChatOptions): {
	status: SecretStatus;
	chats: SecretChatItem[];
	unreadTotal: number;
	router: SecretRouter;
	unlock(password: string): Promise<boolean>;
	lock(): void;
	setup(secretPassword: string, accountPassword: string): Promise<void>;
	changePassword(
		oldSecret: string,
		newSecret: string,
		accountPassword: string,
	): Promise<void>;
	forgotReset(accountPassword: string, newSecret: string): Promise<void>;
	openWith(partnerId: string): Promise<OpenResult>;
	messages(chatId: string): SecretMessage[];
	loadMessages(chatId: string): Promise<void>;
	loadOlder(chatId: string): Promise<boolean>;
	send(chatId: string, text: string): Promise<void>;
	retry(chatId: string, localId: string): Promise<void>;
	discard(chatId: string, localId: string): void;
	deleteChat(chatId: string): Promise<void>;
} {
	const { token, userId, appLocked } = opts;
	const [status, setStatus] = useState<SecretStatus>("loading");
	const [chats, setChats] = useState<SecretChatItem[]>(EMPTY_CHATS);
	const [messageMap, setMessages] =
		useState<ReadonlyMap<string, SecretMessage[]>>(EMPTY_MESSAGE_MAP);
	const [vault] = useState(
		() => new Vault({ setStatus, setChats, setMessages }),
	);

	// Latest options for the vault's async work and stable callbacks. Runs
	// before the effects below (declaration order) on every commit.
	useEffect(() => {
		vault.live = opts;
	});

	useEffect(() => {
		vault.startSession(token, userId);
		// Logout / account switch / unmount: drop every key and the list.
		return () => vault.endSession();
	}, [vault, token, userId]);

	useEffect(() => {
		if (appLocked) vault.lock();
	}, [vault, appLocked]);

	const unreadTotal = useMemo(
		() => chats.reduce((sum, c) => sum + c.unreadCount, 0),
		[chats],
	);

	return useMemo(
		() => ({
			status,
			chats,
			unreadTotal,
			router: vault.router,
			unlock: vault.unlock,
			lock: vault.lock,
			setup: vault.setup,
			changePassword: vault.changePassword,
			forgotReset: vault.forgotReset,
			openWith: vault.openWith,
			messages: (chatId: string) => messageMap.get(chatId) ?? EMPTY_MESSAGES,
			loadMessages: vault.loadMessages,
			loadOlder: vault.loadOlder,
			send: vault.send,
			retry: vault.retry,
			discard: vault.discard,
			deleteChat: vault.deleteChat,
		}),
		[vault, status, chats, unreadTotal, messageMap],
	);
}
