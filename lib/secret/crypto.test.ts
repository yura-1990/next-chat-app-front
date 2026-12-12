import { describe, expect, test } from "bun:test";
import {
	ciphertextSnippet,
	decryptMessage,
	encryptMessage,
	generateChatKey,
	generateIdentity,
	importPrivateKey,
	unwrapChatKey,
	unwrapPrivateKey,
	WrongPasswordError,
	wrapChatKey,
	wrapPrivateKey,
} from "./crypto";

const ITER = 1000;

async function rawAesKey(raw: Uint8Array): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		"raw",
		raw as Uint8Array<ArrayBuffer>,
		{ name: "AES-GCM" },
		false,
		["encrypt", "decrypt"],
	);
}

describe("secret crypto", () => {
	test("wrap/unwrap private key round-trips", async () => {
		const { pkcs8 } = await generateIdentity();
		const { wrap, salt } = await wrapPrivateKey(pkcs8, "hunter2", ITER);
		const out = await unwrapPrivateKey(wrap, salt, "hunter2", ITER);
		expect(out).toEqual(pkcs8);
	});

	test("unwrapPrivateKey rejects wrong password", async () => {
		const { pkcs8 } = await generateIdentity();
		const { wrap, salt } = await wrapPrivateKey(pkcs8, "right", ITER);
		await expect(
			unwrapPrivateKey(wrap, salt, "wrong", ITER),
		).rejects.toBeInstanceOf(WrongPasswordError);
	});

	test("password is Unicode-normalized (NFD wrap, NFC unwrap)", async () => {
		const nfd = "Salom é";
		const nfc = "Salom é";
		expect(nfd).not.toBe(nfc);
		const { pkcs8 } = await generateIdentity();
		const { wrap, salt } = await wrapPrivateKey(pkcs8, nfd, ITER);
		const out = await unwrapPrivateKey(wrap, salt, nfc, ITER);
		expect(out).toEqual(pkcs8);
	});

	test("chat key wrapped for B is unwrappable only by B", async () => {
		const a = await generateIdentity();
		const b = await generateIdentity();
		const aPriv = await importPrivateKey(a.pkcs8);
		const bPriv = await importPrivateKey(b.pkcs8);
		const raw = generateChatKey();
		const wrapped = await wrapChatKey(raw, b.publicKey);

		await expect(unwrapChatKey(wrapped, aPriv)).rejects.toThrow();

		const bKey = await unwrapChatKey(wrapped, bPriv);
		const body = await encryptMessage(await rawAesKey(raw), "hi", "1", "2");
		expect(await decryptMessage(bKey, body, "1", "2")).toBe("hi");
	});

	test("encrypt/decrypt round-trips unicode", async () => {
		const key = await rawAesKey(generateChatKey());
		const text = "Salom 👋 секрет";
		const body = await encryptMessage(key, text, "1", "2");
		expect(await decryptMessage(key, body, "1", "2")).toBe(text);
	});

	test("body matches wire format", async () => {
		const key = await rawAesKey(generateChatKey());
		const body = await encryptMessage(key, "hello", "1", "2");
		expect(body).toMatch(/^sc1\.[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]+=*$/);
	});

	test("decryptMessage rejects wrong AAD", async () => {
		const key = await rawAesKey(generateChatKey());
		const body = await encryptMessage(key, "hello", "1", "2");
		await expect(decryptMessage(key, body, "1", "3")).rejects.toThrow();
	});

	test("decryptMessage rejects tampered ciphertext", async () => {
		const key = await rawAesKey(generateChatKey());
		const body = await encryptMessage(key, "hello world", "1", "2");
		const [prefix, iv, ct] = body.split(".");
		const c = ct[0] === "A" ? "B" : "A";
		const tampered = `${prefix}.${iv}.${c}${ct.slice(1)}`;
		await expect(decryptMessage(key, tampered, "1", "2")).rejects.toThrow();
	});

	test("two encryptions of same text differ", async () => {
		const key = await rawAesKey(generateChatKey());
		const x = await encryptMessage(key, "same", "1", "2");
		const y = await encryptMessage(key, "same", "1", "2");
		expect(x).not.toBe(y);
		expect(x.split(".")[1]).not.toBe(y.split(".")[1]);
	});

	test("ciphertextSnippet", async () => {
		const key = await rawAesKey(generateChatKey());
		const body = await encryptMessage(key, "hello", "1", "2");
		const s = ciphertextSnippet(body);
		expect(s.length).toBe(25);
		expect(s.endsWith("…")).toBe(true);
	});
});
