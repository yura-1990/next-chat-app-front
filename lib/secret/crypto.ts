// Secret Chat end-to-end crypto. WebCrypto (`crypto.subtle`) only.
// The server only ever sees the strings produced here. Never log keys,
// passwords or plaintext from this module.

export const PBKDF2_ITERATIONS = 600_000;

const SALT_BYTES = 16;
const IV_BYTES = 12;
const CHAT_KEY_BYTES = 32;
const BODY_PREFIX = "sc1";
const HKDF_INFO = "connect-secret-chat-v1";
const HKDF_SALT_BYTES = 32;
const SNIPPET_CHARS = 24;

/** Thrown only when the password-derived key fails GCM authentication. */
export class WrongPasswordError extends Error {
	constructor(message = "Wrong password") {
		super(message);
		this.name = "WrongPasswordError";
	}
}

type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();

function utf8(s: string): Bytes {
	return encoder.encode(s) as Bytes;
}

/** Copies into a fresh ArrayBuffer-backed view, as WebCrypto expects. */
function own(bytes: Uint8Array): Bytes {
	return new Uint8Array(bytes);
}

function randomBytes(n: number): Bytes {
	return crypto.getRandomValues(new Uint8Array(n));
}

/** Standard base64 alphabet with padding. */
export function b64(bytes: Uint8Array): string {
	let bin = "";
	for (let i = 0; i < bytes.length; i++) {
		bin += String.fromCharCode(bytes[i]);
	}
	return btoa(bin);
}

export function unb64(s: string): Bytes {
	const bin = atob(s);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) {
		out[i] = bin.charCodeAt(i);
	}
	return out;
}

function decodeIv(s: string): Bytes {
	const iv = unb64(s);
	if (iv.length !== IV_BYTES) {
		throw new Error("Invalid IV length");
	}
	return iv;
}

function isAuthFailure(e: unknown): boolean {
	return (
		typeof e === "object" &&
		e !== null &&
		(e as { name?: unknown }).name === "OperationError"
	);
}

// ---------------------------------------------------------------------------
// Identity keys (ECDH P-256)
// ---------------------------------------------------------------------------

export async function generateIdentity(): Promise<{
	publicKey: string;
	pkcs8: Uint8Array;
}> {
	const pair = await crypto.subtle.generateKey(
		{ name: "ECDH", namedCurve: "P-256" },
		true,
		["deriveBits"],
	);
	const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
	const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
	return { publicKey: b64(new Uint8Array(spki)), pkcs8: new Uint8Array(pkcs8) };
}

export async function importPrivateKey(pkcs8: Uint8Array): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		"pkcs8",
		own(pkcs8),
		{ name: "ECDH", namedCurve: "P-256" },
		false,
		["deriveBits"],
	);
}

async function importPublicKey(spkiB64: string): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		"spki",
		unb64(spkiB64),
		{ name: "ECDH", namedCurve: "P-256" },
		true,
		[],
	);
}

// ---------------------------------------------------------------------------
// Private-key wrap (PBKDF2-SHA256 -> AES-256-GCM)
// ---------------------------------------------------------------------------

async function deriveKek(
	password: string,
	salt: Bytes,
	iterations: number,
): Promise<CryptoKey> {
	const base = await crypto.subtle.importKey(
		"raw",
		// NFC so the same password typed on different devices/IMEs (NFC vs NFD)
		// derives the same key.
		utf8(password.normalize("NFC")),
		"PBKDF2",
		false,
		["deriveKey"],
	);
	return crypto.subtle.deriveKey(
		{ name: "PBKDF2", hash: "SHA-256", salt, iterations },
		base,
		{ name: "AES-GCM", length: 256 },
		false,
		["encrypt", "decrypt"],
	);
}

export async function wrapPrivateKey(
	pkcs8: Uint8Array,
	password: string,
	iterations: number = PBKDF2_ITERATIONS,
): Promise<{ wrap: string; salt: string }> {
	const salt = randomBytes(SALT_BYTES);
	const iv = randomBytes(IV_BYTES);
	const kek = await deriveKek(password, salt, iterations);
	const ct = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv },
		kek,
		own(pkcs8),
	);
	return {
		wrap: `${b64(iv)}.${b64(new Uint8Array(ct))}`,
		salt: b64(salt),
	};
}

export async function unwrapPrivateKey(
	wrap: string,
	salt: string,
	password: string,
	iterations: number,
): Promise<Uint8Array> {
	const parts = wrap.split(".");
	if (parts.length !== 2) {
		throw new Error("Invalid private-key wrap format");
	}
	const iv = decodeIv(parts[0]);
	const ct = unb64(parts[1]);
	const kek = await deriveKek(password, unb64(salt), iterations);
	let pt: ArrayBuffer;
	try {
		pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, kek, ct);
	} catch (e) {
		if (isAuthFailure(e)) {
			throw new WrongPasswordError();
		}
		throw e;
	}
	return new Uint8Array(pt);
}

// ---------------------------------------------------------------------------
// Chat key (AES-256-GCM), wrapped per recipient via ephemeral ECDH + HKDF
// ---------------------------------------------------------------------------

export function generateChatKey(): Uint8Array {
	return randomBytes(CHAT_KEY_BYTES);
}

async function deriveWrapKey(
	privateKey: CryptoKey,
	publicKey: CryptoKey,
	usage: "encrypt" | "decrypt",
): Promise<CryptoKey> {
	const shared = await crypto.subtle.deriveBits(
		{ name: "ECDH", public: publicKey },
		privateKey,
		256,
	);
	const ikm = await crypto.subtle.importKey("raw", shared, "HKDF", false, [
		"deriveKey",
	]);
	return crypto.subtle.deriveKey(
		{
			name: "HKDF",
			hash: "SHA-256",
			salt: new Uint8Array(HKDF_SALT_BYTES),
			info: utf8(HKDF_INFO),
		},
		ikm,
		{ name: "AES-GCM", length: 256 },
		false,
		[usage],
	);
}

export async function wrapChatKey(
	raw: Uint8Array,
	recipientPublicKey: string,
): Promise<string> {
	if (raw.length !== CHAT_KEY_BYTES) {
		throw new Error("Invalid chat key length");
	}
	const recipient = await importPublicKey(recipientPublicKey);
	const eph = await crypto.subtle.generateKey(
		{ name: "ECDH", namedCurve: "P-256" },
		false,
		["deriveBits"],
	);
	const wrapKey = await deriveWrapKey(eph.privateKey, recipient, "encrypt");
	const iv = randomBytes(IV_BYTES);
	const ct = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv },
		wrapKey,
		own(raw),
	);
	const epk = await crypto.subtle.exportKey("spki", eph.publicKey);
	return JSON.stringify({
		epk: b64(new Uint8Array(epk)),
		iv: b64(iv),
		ct: b64(new Uint8Array(ct)),
	});
}

export async function unwrapChatKey(
	wrapped: string,
	myPrivateKey: CryptoKey,
): Promise<CryptoKey> {
	const parsed: unknown = JSON.parse(wrapped);
	if (typeof parsed !== "object" || parsed === null) {
		throw new Error("Invalid wrapped chat key");
	}
	const { epk, iv, ct } = parsed as Record<string, unknown>;
	if (
		typeof epk !== "string" ||
		typeof iv !== "string" ||
		typeof ct !== "string"
	) {
		throw new Error("Invalid wrapped chat key");
	}
	const ephPublic = await importPublicKey(epk);
	const wrapKey = await deriveWrapKey(myPrivateKey, ephPublic, "decrypt");
	const raw = new Uint8Array(
		await crypto.subtle.decrypt(
			{ name: "AES-GCM", iv: decodeIv(iv) },
			wrapKey,
			unb64(ct),
		),
	);
	try {
		if (raw.length !== CHAT_KEY_BYTES) {
			throw new Error("Invalid chat key length");
		}
		return await crypto.subtle.importKey(
			"raw",
			raw,
			{ name: "AES-GCM" },
			false,
			["encrypt", "decrypt"],
		);
	} finally {
		raw.fill(0);
	}
}

// ---------------------------------------------------------------------------
// Message bodies: sc1.<b64 iv>.<b64 ct>, AAD = "<chatId>:<authorId>"
// ---------------------------------------------------------------------------

function messageAad(chatId: string, authorId: string): Bytes {
	return utf8(`${chatId}:${authorId}`);
}

export async function encryptMessage(
	key: CryptoKey,
	text: string,
	chatId: string,
	authorId: string,
): Promise<string> {
	const iv = randomBytes(IV_BYTES);
	const ct = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv, additionalData: messageAad(chatId, authorId) },
		key,
		utf8(text),
	);
	return `${BODY_PREFIX}.${b64(iv)}.${b64(new Uint8Array(ct))}`;
}

export async function decryptMessage(
	key: CryptoKey,
	body: string,
	chatId: string,
	authorId: string,
): Promise<string> {
	const parts = body.split(".");
	if (parts.length !== 3 || parts[0] !== BODY_PREFIX) {
		throw new Error("Invalid message body format");
	}
	const pt = await crypto.subtle.decrypt(
		{
			name: "AES-GCM",
			iv: decodeIv(parts[1]),
			additionalData: messageAad(chatId, authorId),
		},
		key,
		unb64(parts[2]),
	);
	return new TextDecoder("utf-8", { fatal: true }).decode(pt);
}

/** First 24 chars after `sc1.` plus an ellipsis, for display only. */
export function ciphertextSnippet(body: string): string {
	const rest = body.startsWith(`${BODY_PREFIX}.`)
		? body.slice(BODY_PREFIX.length + 1)
		: body;
	return `${rest.slice(0, SNIPPET_CHARS)}…`;
}
