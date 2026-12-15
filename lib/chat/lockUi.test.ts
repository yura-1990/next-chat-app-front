import { describe, expect, test } from "bun:test";
import {
	bestUnit,
	canSubmitPasscode,
	describeInvalidPasscode,
	formatClock,
	formatIdle,
	fromSeconds,
	heartbeatDue,
	initialsFor,
	isIdle,
	isIdleChanged,
	isLockNotEnabledError,
	maskedCells,
	msUntilNextMinute,
	PASSCODE_MAX,
	parseActivityStamp,
	passcodeBoxSize,
	passcodeLength,
	passcodeProgressLabel,
	sanitizePasscode,
	secondsLeft,
	toSeconds,
	validateIdle,
	validatePasscodePair,
} from "./lockUi";

describe("sanitizePasscode", () => {
	test("keeps any printable characters, letters and spaces included", () => {
		expect(sanitizePasscode("aB 3!é")).toBe("aB 3!é");
	});
	test("strips control characters", () => {
		expect(sanitizePasscode("ab\ncd\t\u0000e")).toBe("abcde");
	});
	test("clamps to 32 code points, not UTF-16 units", () => {
		const long = "x".repeat(40);
		expect(sanitizePasscode(long)).toBe("x".repeat(PASSCODE_MAX));
		const emoji = "😀".repeat(40);
		expect(passcodeLength(sanitizePasscode(emoji))).toBe(32);
		expect(sanitizePasscode(emoji)).toBe("😀".repeat(32));
	});
});

describe("passcodeLength / canSubmitPasscode", () => {
	test("counts code points", () => {
		expect(passcodeLength("😀😀")).toBe(2);
	});
	test("needs at least 4 characters", () => {
		expect(canSubmitPasscode("abc")).toBe(false);
		expect(canSubmitPasscode("abcd")).toBe(true);
		expect(canSubmitPasscode("😀😀😀😀")).toBe(true);
	});
	test("only spaces is not a passcode; spaces inside one are kept", () => {
		expect(canSubmitPasscode("    ")).toBe(false);
		expect(canSubmitPasscode(" a  ")).toBe(true);
		expect(sanitizePasscode("  ab  ")).toBe("  ab  ");
	});
});

describe("passcodeBoxSize", () => {
	test("shrinks as the row grows, never below the floor", () => {
		const sizes = [1, 8, 12, 20, 33].map(passcodeBoxSize);
		for (let i = 1; i < sizes.length; i++) {
			expect(sizes[i] <= sizes[i - 1]).toBe(true);
		}
		expect(passcodeBoxSize(1)).toBe(44);
		expect(passcodeBoxSize(33) >= 18).toBe(true);
	});
});

describe("passcodeProgressLabel", () => {
	test("announces the count", () => {
		expect(passcodeProgressLabel("ab")).toBe("2 characters entered");
		expect(passcodeProgressLabel("a")).toBe("1 character entered");
	});
});

describe("idle time units", () => {
	test("toSeconds multiplies by the unit", () => {
		expect(toSeconds(10, "seconds")).toBe(10);
		expect(toSeconds(5, "minutes")).toBe(300);
		expect(toSeconds(2, "hours")).toBe(7200);
		expect(toSeconds(1, "days")).toBe(86_400);
		expect(toSeconds(1, "weeks")).toBe(604_800);
	});
	test("bestUnit picks the largest whole unit", () => {
		expect(bestUnit(60)).toEqual({ value: 1, unit: "minutes" });
		expect(bestUnit(90)).toEqual({ value: 90, unit: "seconds" });
		expect(bestUnit(3600)).toEqual({ value: 1, unit: "hours" });
		expect(bestUnit(5400)).toEqual({ value: 90, unit: "minutes" });
		expect(bestUnit(86_400 * 3)).toEqual({ value: 3, unit: "days" });
		expect(bestUnit(604_800 * 2)).toEqual({ value: 2, unit: "weeks" });
		expect(bestUnit(30 * 86_400)).toEqual({ value: 30, unit: "days" });
	});
	test("fromSeconds is the inverse for any whole unit", () => {
		const { value, unit } = fromSeconds(7200);
		expect(toSeconds(value, unit)).toBe(7200);
	});
	test("formatIdle says it in words", () => {
		expect(formatIdle(3600)).toBe("1 hour");
		expect(formatIdle(90)).toBe("90 seconds");
		expect(formatIdle(60)).toBe("1 minute");
		expect(formatIdle(1_209_600)).toBe("2 weeks");
	});
	test("validateIdle: 10 seconds .. 30 days, whole positive numbers", () => {
		const range = "Between 10 seconds and 30 days";
		expect(validateIdle(10, "seconds")).toBe(null);
		expect(validateIdle(9, "seconds")).toBe(range);
		expect(validateIdle(30, "days")).toBe(null);
		expect(validateIdle(31, "days")).toBe(range);
		expect(validateIdle(4, "weeks")).toBe(null);
		expect(validateIdle(5, "weeks")).toBe(range);
		expect(validateIdle(720, "hours")).toBe(null);
		expect(validateIdle(721, "hours")).toBe(range);
		expect(validateIdle(1.5, "hours")).toBe(range);
		expect(validateIdle(0, "minutes")).toBe(range);
		expect(validateIdle(Number.NaN, "minutes")).toBe(range);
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
	test("heartbeat keeps going while activity is within the idle window", () => {
		// 5-minute auto-lock, last activity 3 minutes ago: still beating.
		expect(heartbeatDue(200_000, 20_000, 300_000)).toBe(true);
		// Past the window: stop, the server lets the session lapse.
		expect(heartbeatDue(400_000, 20_000, 300_000)).toBe(false);
	});
});

describe("400 handling", () => {
	test("invalid-passcode copy", () => {
		expect(describeInvalidPasscode()).toBe("4–32 characters, not only spaces");
	});
	test("tells 'lock not enabled' apart from an invalid passcode", () => {
		expect(isLockNotEnabledError("passcode lock is not enabled")).toBe(true);
		expect(isLockNotEnabledError("passcode must be 4-32 characters")).toBe(
			false,
		);
	});
});

describe("maskedCells", () => {
	test("one asterisk per code point when hidden", () => {
		expect(maskedCells("ab😀", false)).toEqual(["*", "*", "*"]);
	});
	test("the real characters when revealed", () => {
		expect(maskedCells("a 😀", true)).toEqual(["a", " ", "😀"]);
	});
	test("empty value gives no cells", () => {
		expect(maskedCells("", false)).toEqual([]);
	});
});

describe("validatePasscodePair", () => {
	test("too short or only spaces flags the first field", () => {
		expect(validatePasscodePair("abc", "abc")).toEqual({
			first: "4–32 characters, not only spaces",
		});
		expect(validatePasscodePair("    ", "    ")).toEqual({
			first: "4–32 characters, not only spaces",
		});
	});
	test("a mismatch flags the repeat field", () => {
		expect(validatePasscodePair("abcd", "abce")).toEqual({
			repeat: "Passcodes don't match",
		});
	});
	test("matching valid passcodes pass, exactly as typed", () => {
		expect(validatePasscodePair(" ab ", " ab ")).toBe(null);
		expect(validatePasscodePair(" ab ", "ab")).toEqual({
			repeat: "Passcodes don't match",
		});
	});
});

describe("isIdleChanged", () => {
	test("same total in another unit is not a change", () => {
		expect(isIdleChanged(60, "minutes", 3600)).toBe(false);
		expect(isIdleChanged(1, "hours", 3600)).toBe(false);
	});
	test("a different value or unit is a change", () => {
		expect(isIdleChanged(2, "hours", 3600)).toBe(true);
		expect(isIdleChanged(1, "days", 3600)).toBe(true);
	});
	test("an unparseable or invalid draft counts as changed", () => {
		expect(isIdleChanged(Number.NaN, "hours", 3600)).toBe(true);
		expect(isIdleChanged(0, "hours", 3600)).toBe(true);
	});
});
