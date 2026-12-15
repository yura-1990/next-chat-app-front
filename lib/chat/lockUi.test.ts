import { describe, expect, test } from "bun:test";
import {
	activePinIndex,
	formatClock,
	heartbeatDue,
	initialsFor,
	isIdle,
	msUntilNextMinute,
	nextPinState,
	parseActivityStamp,
	pinFromPaste,
	pinProgressLabel,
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

describe("nextPinState", () => {
	test("typing the fourth digit completes once", () => {
		expect(nextPinState("123", "1234")).toEqual({
			pin: "1234",
			complete: true,
		});
		expect(nextPinState("1234", "12345")).toEqual({
			pin: "1234",
			complete: false,
		});
	});
	test("Backspace shortens without completing", () => {
		expect(nextPinState("123", "12")).toEqual({ pin: "12", complete: false });
	});
});

describe("pinFromPaste", () => {
	test("replaces, never appends", () => {
		expect(pinFromPaste("5678")).toEqual({ pin: "5678", complete: true });
	});
	test("separators are dropped before capping", () => {
		expect(pinFromPaste("12 34")).toEqual({ pin: "1234", complete: true });
		expect(pinFromPaste("1-2")).toEqual({ pin: "12", complete: false });
	});
});

describe("pinProgressLabel", () => {
	test("announces how many digits are in", () => {
		expect(pinProgressLabel("12")).toBe("2 of 4 digits entered");
	});
});

describe("shared idle / heartbeat", () => {
	test("parseActivityStamp tolerates junk", () => {
		expect(parseActivityStamp(null)).toBe(0);
		expect(parseActivityStamp("abc")).toBe(0);
		expect(parseActivityStamp("1700")).toBe(1700);
	});
	test("idle only after the full window since the newest activity", () => {
		expect(isIdle(100_000, 50_000, 60_000)).toBe(false);
		expect(isIdle(110_000, 50_000, 60_000)).toBe(true);
	});
	test("heartbeat only after activity since the last beat", () => {
		expect(heartbeatDue(2_000, 1_000)).toBe(true);
		expect(heartbeatDue(1_000, 1_000)).toBe(false);
	});
});
