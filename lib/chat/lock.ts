import { reportStatus } from "@/lib/chat/lockSignal";

const HTTP_URL =
	process.env.NEXT_PUBLIC_GATEWAY_HTTP_URL ?? "http://127.0.0.1:8080";

export class ApiError extends Error {
	constructor(
		public status: number,
		message: string,
	) {
		super(message);
	}
}

async function request(
	path: string,
	init: (RequestInit & { token?: string }) | undefined = undefined,
) {
	const { token, headers, ...rest } = init ?? {};
	const res = await fetch(`${HTTP_URL}${path}`, {
		...rest,
		headers: {
			...(rest.body ? { "Content-Type": "application/json" } : {}),
			...(token ? { Authorization: `Bearer ${token}` } : {}),
			...headers,
		},
	});
	// The lock screens handle their own 401s; only 423 is broadcast.
	reportStatus(res.status, false);
	const text = await res.text();
	const body = text ? safeJsonParse(text) : null;
	if (!res.ok) {
		throw new ApiError(
			res.status,
			typeof body === "string" ? body : text || res.statusText,
		);
	}
	return body;
}

function safeJsonParse(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

export type LockOutcome =
	| { ok: true }
	| { ok: false; reason: "wrong_passcode"; attemptsRemaining: number }
	| { ok: false; reason: "force_logout" }
	| { ok: false; reason: "locked_out"; retryAfterMs: number };

function toLockOutcome(raw: {
	ok: boolean;
	reason?: string;
	attempts_remaining?: number;
	retry_after_ms?: number;
}): LockOutcome {
	if (raw.ok) return { ok: true };
	// `wrong_credentials` is reset-with-password's "wrong username or
	// password", `wrong_password` is session terminate's — same counter,
	// same shape.
	if (
		raw.reason === "wrong_passcode" ||
		raw.reason === "wrong_credentials" ||
		raw.reason === "wrong_password"
	) {
		return {
			ok: false,
			reason: "wrong_passcode",
			attemptsRemaining: raw.attempts_remaining ?? 0,
		};
	}
	if (raw.reason === "locked_out") {
		return {
			ok: false,
			reason: "locked_out",
			retryAfterMs: raw.retry_after_ms ?? 0,
		};
	}
	return { ok: false, reason: "force_logout" };
}

export async function setupLock(
	token: string,
	passcode: string,
	currentPasscode?: string,
): Promise<LockOutcome> {
	const body = (await request("/security/lock/setup", {
		method: "POST",
		token,
		body: JSON.stringify({
			passcode,
			current_passcode: currentPasscode ?? null,
		}),
	})) as Parameters<typeof toLockOutcome>[0];
	return toLockOutcome(body);
}

export async function verifyLock(
	token: string,
	passcode: string,
): Promise<LockOutcome> {
	const body = (await request("/security/lock/verify", {
		method: "POST",
		token,
		body: JSON.stringify({ passcode }),
	})) as Parameters<typeof toLockOutcome>[0];
	return toLockOutcome(body);
}

export async function disableLock(
	token: string,
	currentPasscode: string,
): Promise<LockOutcome> {
	const body = (await request("/security/lock/disable", {
		method: "POST",
		token,
		body: JSON.stringify({ passcode: currentPasscode }),
	})) as Parameters<typeof toLockOutcome>[0];
	return toLockOutcome(body);
}

/** `POST /security/lock/lock` — locks this device session server-side. */
export async function lockSession(
	token: string,
	signal?: AbortSignal,
): Promise<void> {
	await request("/security/lock/lock", { method: "POST", token, signal });
}

/**
 * `POST /security/lock/heartbeat` — keeps an unlocked session unlocked
 * for another idle window. Throws `ApiError` 423 when it is already locked.
 */
export async function sendLockHeartbeat(token: string): Promise<void> {
	await request("/security/lock/heartbeat", { method: "POST", token });
}

/**
 * Forgot PIN: `POST /security/lock/reset-with-password`. The account's
 * username + password stand in for the old PIN; failures share the PIN's
 * attempt counter and come back in the same shape as `/verify`. Success is
 * 204 (no body), which also unlocks this session server-side.
 */
/**
 * Body for reset-with-password. Without `newPasscode` the key is left out
 * entirely: the server then only checks username + password (same
 * outcomes, nothing changes) — the "verify credentials first" call.
 */
export function resetWithPasswordBody(
	username: string,
	password: string,
	newPasscode?: string,
): string {
	return JSON.stringify(
		newPasscode === undefined
			? { username, password }
			: { username, password, new_passcode: newPasscode },
	);
}

/**
 * Forgot passcode, step 1: check the account username + password without
 * changing anything. Failures count against the same attempt limit.
 */
export function checkLockCredentials(
	token: string,
	username: string,
	password: string,
): Promise<LockOutcome> {
	return resetLockWithPassword(token, username, password);
}

export async function resetLockWithPassword(
	token: string,
	username: string,
	password: string,
	newPasscode?: string,
): Promise<LockOutcome> {
	let body: unknown;
	try {
		body = await request("/security/lock/reset-with-password", {
			method: "POST",
			token,
			body: resetWithPasswordBody(username, password, newPasscode),
		});
	} catch (err) {
		// Tolerate the failure shape arriving with a non-2xx status too.
		const parsed =
			err instanceof ApiError ? safeJsonParse(err.message) : undefined;
		if (isOutcomeBody(parsed)) return toLockOutcome(parsed);
		throw err;
	}
	return isOutcomeBody(body) ? toLockOutcome(body) : { ok: true };
}

function isOutcomeBody(
	value: unknown,
): value is Parameters<typeof toLockOutcome>[0] {
	return (
		typeof value === "object" &&
		value !== null &&
		typeof (value as { ok?: unknown }).ok === "boolean"
	);
}

/**
 * `PATCH /security/lock/settings` — auto-lock idle time in seconds
 * (10 .. 30 days). 204 on success; 400 when out of range; 423 while
 * locked (the page is then sent to /lock by lockSignal).
 */
export async function setLockIdleSeconds(
	token: string,
	idleSeconds: number,
): Promise<void> {
	await request("/security/lock/settings", {
		method: "PATCH",
		token,
		body: JSON.stringify({ idle_seconds: idleSeconds }),
	});
}

/**
 * `POST /security/lock/tamper` — tells the server (and so the account
 * owner) that the lock screen was tampered with. Fire-and-forget, capped
 * at 3 s; the caller signs the device out either way.
 */
export function reportTamper(token: string, kind: string): void {
	void request("/security/lock/tamper", {
		method: "POST",
		token,
		body: JSON.stringify({ kind }),
		signal: AbortSignal.timeout(3_000),
		// Survive the navigation to /blocked that follows immediately.
		keepalive: true,
	}).catch(() => {});
}

/**
 * "It's me" on a login notice: `POST /security/sessions/{sid}/confirm`.
 * 401 / 423 throw `ApiError` (423 is broadcast like every lock call).
 */
export async function confirmLoginSession(
	token: string,
	sid: string,
): Promise<void> {
	await request(`/security/sessions/${encodeURIComponent(sid)}/confirm`, {
		method: "POST",
		token,
	});
}

/**
 * "Terminate" on a login notice: `POST /security/sessions/{sid}/terminate`
 * with the account password. Failures come back like reset-with-password
 * (`wrong_credentials` + attempts, `locked_out`, `force_logout`).
 */
export async function terminateLoginSession(
	token: string,
	sid: string,
	password: string,
): Promise<LockOutcome> {
	const body = (await request(
		`/security/sessions/${encodeURIComponent(sid)}/terminate`,
		{ method: "POST", token, body: JSON.stringify({ password }) },
	)) as Parameters<typeof toLockOutcome>[0];
	return toLockOutcome(body);
}
