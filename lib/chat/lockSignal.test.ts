import { describe, expect, test } from "bun:test";
import {
	consumeJustUnlocked,
	markJustUnlocked,
	reportStatus,
	reportTerminated,
	setOnLocked,
	setOnUnauthorized,
} from "./lockSignal";

describe("just-unlocked handoff", () => {
	test("is false unless /lock marked it", () => {
		expect(consumeJustUnlocked()).toBe(false);
	});
	test("is consumed once", () => {
		markJustUnlocked();
		expect(consumeJustUnlocked()).toBe(true);
		expect(consumeJustUnlocked()).toBe(false);
	});
});

describe("reportStatus", () => {
	test("423 calls the locked handler; removal stops it", () => {
		let calls = 0;
		const off = setOnLocked(() => {
			calls += 1;
		});
		reportStatus(423);
		reportStatus(200);
		off();
		reportStatus(423);
		expect(calls).toBe(1);
	});
	test("401 signs out only for authenticated calls", () => {
		let calls = 0;
		const off = setOnUnauthorized(() => {
			calls += 1;
		});
		reportStatus(401, false);
		reportStatus(401);
		off();
		expect(calls).toBe(1);
	});
});

describe("terminated (WS 4401)", () => {
	test("goes down the signed-out path with its own notice", () => {
		const notices: (string | undefined)[] = [];
		const off = setOnUnauthorized((notice) => notices.push(notice));
		reportTerminated();
		reportStatus(401);
		off();
		expect(notices).toEqual([
			"This session was terminated from another device.",
			undefined,
		]);
	});
});
