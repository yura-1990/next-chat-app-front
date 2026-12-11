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
	if (raw.reason === "wrong_passcode") {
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

// The backend requires and verifies `current_passcode` through the same
// shared attempt counter as `/verify`/`/disable` whenever the lock is
// already on — otherwise a bearer token alone could repoint the recovery
// email without ever guessing the passcode.
export async function setRecoveryEmail(
	token: string,
	email: string,
	currentPasscode?: string,
): Promise<LockOutcome> {
	const body = (await request("/account/email", {
		method: "PATCH",
		token,
		body: JSON.stringify({
			email,
			current_passcode: currentPasscode ?? null,
		}),
	})) as Parameters<typeof toLockOutcome>[0];
	return toLockOutcome(body);
}

export async function requestLockRecovery(email: string): Promise<void> {
	await request("/security/lock/recovery/request", {
		method: "POST",
		body: JSON.stringify({ email }),
	});
}

export async function confirmLockRecovery(
	token: string,
	newPasscode: string,
): Promise<void> {
	await request("/security/lock/recovery/confirm", {
		method: "POST",
		body: JSON.stringify({ token, new_passcode: newPasscode }),
	});
}
