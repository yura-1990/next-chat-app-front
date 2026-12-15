import { describe, expect, test } from "bun:test";
import {
	activePinIndex,
	formatClock,
	initialsFor,
	msUntilNextMinute,
	sanitizePin,
	secondsLeft,
} from "./lockUi";

describe("sanitizePin", () => {
	test("keeps digits only", () => {
		expect(sanitizePin("1a2b")).toBe("12");
	});
	test("caps at four digits", () => {
		expect(sanitizePin("123456")).toBe("1234");
	});
	test("a pasted PIN with separators fills all boxes", () => {
		expect(sanitizePin(" 12-34 ")).toBe("1234");
	});
	test("empty input stays empty", () => {
		expect(sanitizePin("")).toBe("");
		expect(sanitizePin("abc")).toBe("");
	});
});

describe("activePinIndex", () => {
	test("points at the first empty box", () => {
		expect(activePinIndex("")).toBe(0);
		expect(activePinIndex("12")).toBe(2);
	});
	test("stays on the last box once full", () => {
		expect(activePinIndex("1234")).toBe(3);
	});
});

describe("formatClock", () => {
	test("zero-pads hours and minutes", () => {
		expect(formatClock(new Date(2026, 0, 1, 7, 5))).toBe("07:05");
		expect(formatClock(new Date(2026, 0, 1, 23, 59))).toBe("23:59");
	});
});

describe("msUntilNextMinute", () => {
	test("counts to the next minute boundary", () => {
		expect(msUntilNextMinute(60_000 * 10 + 15_000)).toBe(45_000);
	});
	test("a full minute when exactly on a boundary", () => {
		expect(msUntilNextMinute(60_000 * 10)).toBe(60_000);
	});
});

describe("secondsLeft", () => {
	test("rounds up and never goes negative", () => {
		expect(secondsLeft(10_500, 10_000)).toBe(1);
		expect(secondsLeft(30_000, 0)).toBe(30);
		expect(secondsLeft(0, 5_000)).toBe(0);
	});
});

describe("initialsFor", () => {
	test("two words give two letters", () => {
		expect(initialsFor("john doe")).toBe("JD");
	});
	test("one word gives its first two letters", () => {
		expect(initialsFor("alice")).toBe("AL");
	});
	test("blank name falls back to ?", () => {
		expect(initialsFor("  ")).toBe("?");
	});
});
