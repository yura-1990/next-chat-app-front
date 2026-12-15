import { describe, expect, test } from "bun:test";
import { parseLoginNotice, terminateErrorFor } from "./loginNotice";

describe("parseLoginNotice", () => {
	test("a valid login notice", () => {
		expect(
			parseLoginNotice({
				kind: "login",
				sid: "42",
				status: "pending",
				current: true,
			}),
		).toEqual({ kind: "login", sid: "42", status: "pending", current: true });
	});
	test("current defaults to false; numeric sid becomes a string", () => {
		expect(
			parseLoginNotice({ kind: "login", sid: 7, status: "confirmed" }),
		).toEqual({ kind: "login", sid: "7", status: "confirmed", current: false });
	});
	test("anything else is ignored", () => {
		expect(parseLoginNotice(null)).toBe(null);
		expect(parseLoginNotice(undefined)).toBe(null);
		expect(
			parseLoginNotice({ kind: "other", sid: "1", status: "pending" }),
		).toBe(null);
		expect(parseLoginNotice({ kind: "login", sid: "1", status: "weird" })).toBe(
			null,
		);
		expect(parseLoginNotice({ kind: "login", status: "pending" })).toBe(null);
	});
});

describe("terminateErrorFor", () => {
	test("wrong password with attempts left", () => {
		expect(
			terminateErrorFor({
				ok: false,
				reason: "wrong_passcode",
				attemptsRemaining: 2,
			}),
		).toBe("Wrong password — 2 attempts left");
		expect(
			terminateErrorFor({
				ok: false,
				reason: "wrong_passcode",
				attemptsRemaining: 1,
			}),
		).toBe("Wrong password — 1 attempt left");
	});
	test("locked out", () => {
		expect(
			terminateErrorFor({
				ok: false,
				reason: "locked_out",
				retryAfterMs: 61_500,
			}),
		).toBe("Too many attempts — try again in 62s");
	});
	test("ok has no error", () => {
		expect(terminateErrorFor({ ok: true })).toBe(null);
	});
});
