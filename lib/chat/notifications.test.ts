import { describe, expect, test } from "bun:test";
import {
	badgeLabel,
	formatRelativeTime,
	notificationKind,
	stripLeadingEmoji,
	unreadIds,
} from "./notifications";

describe("notificationKind", () => {
	test("by leading emoji", () => {
		expect(notificationKind("⚠️ Wrong passcode entered")).toBe("warning");
		expect(notificationKind("🚫 Lock screen tampering")).toBe("tamper");
		expect(notificationKind("Hello")).toBe("info");
	});
	test("by wording when there is no emoji", () => {
		expect(notificationKind("Wrong passcode on Chrome")).toBe("warning");
		expect(notificationKind("Tampering detected on a device")).toBe("tamper");
	});
});

describe("stripLeadingEmoji", () => {
	test("drops the emoji, variation selector and spaces", () => {
		expect(stripLeadingEmoji("⚠️ Wrong passcode")).toBe("Wrong passcode");
		expect(stripLeadingEmoji("🚫  Tamper")).toBe("Tamper");
		expect(stripLeadingEmoji("Plain ⚠️ text")).toBe("Plain ⚠️ text");
		expect(stripLeadingEmoji("⚠️")).toBe("⚠️");
	});
});

describe("formatRelativeTime", () => {
	const now = 1_000_000_000_000;
	test("steps", () => {
		expect(formatRelativeTime(now - 10_000, now)).toBe("just now");
		expect(formatRelativeTime(now - 60_000, now)).toBe("1 min ago");
		expect(formatRelativeTime(now - 2 * 60_000, now)).toBe("2 min ago");
		expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe("3 h ago");
		expect(formatRelativeTime(now - 86_400_000, now)).toBe("yesterday");
		expect(formatRelativeTime(now - 5 * 86_400_000, now)).toBe("5 days ago");
	});
	test("future clock skew reads as just now", () => {
		expect(formatRelativeTime(now + 5_000, now)).toBe("just now");
	});
});

describe("badgeLabel", () => {
	test("caps at 99+", () => {
		expect(badgeLabel(0)).toBe(null);
		expect(badgeLabel(7)).toBe("7");
		expect(badgeLabel(99)).toBe("99");
		expect(badgeLabel(100)).toBe("99+");
	});
});

describe("unreadIds", () => {
	test("the newest N, skipping deleted", () => {
		const items = [
			{ id: "5" },
			{ id: "4", deleted: true },
			{ id: "3" },
			{ id: "2" },
		];
		expect([...unreadIds(items, 2)]).toEqual(["5", "3"]);
		expect([...unreadIds(items, 0)]).toEqual([]);
	});
});
