// Login notices in the system Notifications chat: "New sign-in on …",
// with "It's me" / "Terminate" while pending.

import type { LockOutcome } from "./lock";

export type LoginNoticeStatus = "pending" | "confirmed" | "terminated";

export type LoginNotice = {
	kind: "login";
	/** The device session the sign-in created. */
	sid: string;
	status: LoginNoticeStatus;
	/** The sign-in is this very device. */
	current: boolean;
};

const STATUSES: readonly string[] = ["pending", "confirmed", "terminated"];

/** `notice` from a message as the server sent it; `null` if not a login notice. */
export function parseLoginNotice(raw: unknown): LoginNotice | null {
	if (!raw || typeof raw !== "object") return null;
	const value = raw as Record<string, unknown>;
	if (value.kind !== "login") return null;
	if (typeof value.status !== "string" || !STATUSES.includes(value.status)) {
		return null;
	}
	if (typeof value.sid !== "string" && typeof value.sid !== "number") {
		return null;
	}
	return {
		kind: "login",
		sid: String(value.sid),
		status: value.status as LoginNoticeStatus,
		current: value.current === true,
	};
}

/**
 * Inline error for the terminate dialog. `force_logout` is not covered:
 * the caller signs out instead ("Please sign in again.").
 */
export function terminateErrorFor(outcome: LockOutcome): string | null {
	if (outcome.ok) return null;
	if (outcome.reason === "wrong_passcode") {
		const n = outcome.attemptsRemaining;
		return `Wrong password — ${n} ${n === 1 ? "attempt" : "attempts"} left`;
	}
	if (outcome.reason === "locked_out") {
		return `Too many attempts — try again in ${Math.ceil(outcome.retryAfterMs / 1000)}s`;
	}
	return null;
}
