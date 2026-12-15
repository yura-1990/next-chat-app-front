import { describe, expect, test } from "bun:test";
import {
	createTamperConfirmer,
	detectTamper,
	type GlassSnapshot,
} from "./lockGuard";

const ok: GlassSnapshot = {
	connected: true,
	hidden: false,
	opacity: 1,
	backdropFilter: "blur(22px) saturate(1.3)",
	glass: { x: 36, y: 90, width: 1200, height: 700 },
	region: { x: 36, y: 90, width: 1200, height: 700 },
	viewport: { width: 1280, height: 860 },
	covered: false,
};

describe("detectTamper", () => {
	test("an intact glass is fine", () => {
		expect(detectTamper(ok)).toBe(null);
	});
	test("resize / zoom: glass and region scale together, no alarm", () => {
		expect(
			detectTamper({
				...ok,
				glass: { x: 18, y: 45, width: 600, height: 350 },
				region: { x: 18, y: 45, width: 600, height: 350 },
				viewport: { width: 640, height: 430 },
			}),
		).toBe(null);
	});
	test("within 10% of the region is tolerated", () => {
		expect(detectTamper({ ...ok, glass: { ...ok.glass, width: 1100 } })).toBe(
			null,
		);
	});
	test("removed from the DOM", () => {
		expect(detectTamper({ ...ok, connected: false })).toBe("glass-removed");
	});
	test("hidden (display/visibility) or faded", () => {
		expect(detectTamper({ ...ok, hidden: true })).toBe("glass-hidden");
		expect(detectTamper({ ...ok, opacity: 0.3 })).toBe("glass-hidden");
		expect(detectTamper({ ...ok, opacity: 0.6 })).toBe(null);
	});
	test("blur stripped", () => {
		expect(detectTamper({ ...ok, backdropFilter: "none" })).toBe(
			"style-changed",
		);
		// Unreadable / not reported by the browser: not proof of tampering.
		expect(detectTamper({ ...ok, backdropFilter: "" })).toBe(null);
	});
	test("size / position differences are NOT tamper (layout, zoom, scroll)", () => {
		expect(detectTamper({ ...ok, glass: { ...ok.glass, width: 400 } })).toBe(
			null,
		);
		expect(detectTamper({ ...ok, glass: { ...ok.glass, x: 2000 } })).toBe(null);
	});
	test("something drawn on top is NOT tamper (own dialogs, extensions)", () => {
		expect(detectTamper({ ...ok, covered: true })).toBe(null);
	});
});

describe("createTamperConfirmer", () => {
	test("a one-off bad reading never fires", () => {
		const confirm = createTamperConfirmer(3);
		expect(confirm("style-changed")).toBe(null);
		expect(confirm(null)).toBe(null);
		expect(confirm("style-changed")).toBe(null);
		expect(confirm(null)).toBe(null);
	});
	test("fires only after the same kind 3 checks in a row", () => {
		const confirm = createTamperConfirmer(3);
		expect(confirm("glass-removed")).toBe(null);
		expect(confirm("glass-removed")).toBe(null);
		expect(confirm("glass-removed")).toBe("glass-removed");
	});
	test("a different kind restarts the count", () => {
		const confirm = createTamperConfirmer(3);
		expect(confirm("glass-hidden")).toBe(null);
		expect(confirm("glass-hidden")).toBe(null);
		expect(confirm("style-changed")).toBe(null);
		expect(confirm("style-changed")).toBe(null);
		expect(confirm("style-changed")).toBe("style-changed");
	});
});
