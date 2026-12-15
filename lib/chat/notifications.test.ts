import { describe, expect, test } from "bun:test";
import { badgeLabel } from "./notifications";

describe("badgeLabel", () => {
	test("caps at 99+", () => {
		expect(badgeLabel(0)).toBe(null);
		expect(badgeLabel(7)).toBe("7");
		expect(badgeLabel(99)).toBe("99");
		expect(badgeLabel(100)).toBe("99+");
	});
});
