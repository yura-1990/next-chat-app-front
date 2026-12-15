import { describe, expect, test } from "bun:test";
import { resetWithPasswordBody } from "./lock";

describe("resetWithPasswordBody", () => {
	test("credentials only: no new_passcode key at all (check-only call)", () => {
		expect(JSON.parse(resetWithPasswordBody("ann", "pw"))).toEqual({
			username: "ann",
			password: "pw",
		});
	});
	test("with the new passcode, sent exactly as typed", () => {
		expect(JSON.parse(resetWithPasswordBody("ann", "pw", " ab c "))).toEqual({
			username: "ann",
			password: "pw",
			new_passcode: " ab c ",
		});
	});
});
