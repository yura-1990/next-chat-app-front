import { describe, expect, test } from "bun:test";
import {
	applyDelete,
	applyEdit,
	applyOverrides,
	collapseMessage,
	expandMessage,
	hideFromView,
	isSecretControlKind,
	isVisibilityKind,
	removeMessage,
	type SecretMessage,
	sameMessage,
	setHiddenFromPartner,
	setPinnedFlag,
} from "@/lib/secret/messageOps";

function msg(id: string, extra: Partial<SecretMessage> = {}): SecretMessage {
	return {
		id,
		authorId: "1",
		text: `text ${id}`,
		fromMe: true,
		time: "10:00",
		createdAtMs: Number(id),
		...extra,
	};
}

const quoteOf = (id: string) => ({
	id,
	authorId: "1",
	fromMe: true,
	text: `text ${id}`,
	deleted: false,
});

describe("sameMessage", () => {
	test("equal content with a fresh reply object is the same", () => {
		const a = msg("1", { replyTo: quoteOf("0") });
		const b = msg("1", { replyTo: quoteOf("0") });
		expect(sameMessage(a, b)).toBe(true);
	});

	test("a changed quote, edit or pin is different", () => {
		const a = msg("1", { replyTo: quoteOf("0") });
		expect(
			sameMessage(a, msg("1", { replyTo: { ...quoteOf("0"), text: "x" } })),
		).toBe(false);
		expect(sameMessage(a, msg("1", { editedAtMs: 5 }))).toBe(false);
		expect(sameMessage(msg("1"), msg("1", { pinned: true }))).toBe(false);
	});
});

describe("applyEdit", () => {
	test("replaces the text, marks it edited and updates quotes of it", () => {
		const list = [msg("1"), msg("2", { replyTo: quoteOf("1") }), msg("3")];
		const next = applyEdit(list, "1", "new", 99);
		expect(next[0].text).toBe("new");
		expect(next[0].editedAtMs).toBe(99);
		expect(next[1].replyTo?.text).toBe("new");
		// untouched rows keep their identity
		expect(next[2]).toBe(list[2]);
	});

	test("returns the same array when nothing shows the message", () => {
		const list = [msg("1"), msg("2")];
		expect(applyEdit(list, "7", "new", 1)).toBe(list);
	});
});

describe("applyDelete", () => {
	test("removes the message and turns quotes of it into deleted quotes", () => {
		const list = [msg("1"), msg("2", { replyTo: quoteOf("1") })];
		const next = applyDelete(list, "1");
		expect(next.length).toBe(1);
		expect(next[0].replyTo?.deleted).toBe(true);
		expect(next[0].replyTo?.text).toBe(null);
	});

	test("returns the same array when nothing changes", () => {
		const list = [msg("1")];
		expect(applyDelete(list, "9")).toBe(list);
	});
});

describe("removeMessage", () => {
	test("drops the row but leaves quotes of it alone", () => {
		const list = [msg("1"), msg("2", { replyTo: quoteOf("1") })];
		const next = removeMessage(list, "1");
		expect(next.length).toBe(1);
		expect(next[0]).toBe(list[1]);
		expect(next[0].replyTo?.deleted).toBe(false);
	});

	test("returns the same array when the id is absent", () => {
		const list = [msg("1")];
		expect(removeMessage(list, "9")).toBe(list);
	});
});

describe("setPinnedFlag", () => {
	test("flips only the target row", () => {
		const list = [msg("1"), msg("2")];
		const next = setPinnedFlag(list, "2", true);
		expect(next[1].pinned).toBe(true);
		expect(next[0]).toBe(list[0]);
		expect(setPinnedFlag(next, "2", true)).toBe(next);
	});
});

describe("setHiddenFromPartner", () => {
	test("flags only the target row; unchanged state keeps the array", () => {
		const list = [msg("1"), msg("2")];
		const next = setHiddenFromPartner(list, "2", true);
		expect(next[1].hiddenFromPartner).toBe(true);
		expect(next[0]).toBe(list[0]);
		expect(setHiddenFromPartner(next, "2", true)).toBe(next);
		const shown = setHiddenFromPartner(next, "2", false);
		expect(shown[1].hiddenFromPartner).toBe(undefined);
		expect(sameMessage(shown[1], list[1])).toBe(true);
	});

	test("is part of what a bubble renders", () => {
		expect(sameMessage(msg("1"), msg("1", { hiddenFromPartner: true }))).toBe(
			false,
		);
	});
});

describe("collapseMessage / expandMessage", () => {
	test("collapse drops the text and hides quotes of it", () => {
		const list = [msg("1"), msg("2", { replyTo: quoteOf("1") }), msg("3")];
		const next = collapseMessage(list, "1");
		expect(next[0].text).toBe(null);
		expect(next[0].selfHidden).toBe(true);
		expect(next[1].replyTo?.text).toBe(null);
		expect(next[1].replyTo?.hidden).toBe(true);
		expect(next[2]).toBe(list[2]);
		expect(collapseMessage(next, "1")).toBe(next);
	});

	test("expand restores the text on the row and its quotes", () => {
		const list = collapseMessage(
			[msg("1"), msg("2", { replyTo: quoteOf("1") })],
			"1",
		);
		const next = expandMessage(list, "1", "back");
		expect(next[0].text).toBe("back");
		expect(next[0].selfHidden).toBe(undefined);
		expect(next[1].replyTo?.text).toBe("back");
		expect(next[1].replyTo?.hidden).toBe(undefined);
		expect(expandMessage(next, "1", "back")).toBe(next);
	});

	test("an edit to a collapsed message doesn't reveal it", () => {
		const list = collapseMessage(
			[msg("1"), msg("2", { replyTo: quoteOf("1") })],
			"1",
		);
		const next = applyEdit(list, "1", "secret", 42);
		expect(next[0].text).toBe(null);
		expect(next[0].selfHidden).toBe(true);
		expect(next[0].editedAtMs).toBe(42);
		expect(next[1].replyTo?.text).toBe(null);
		expect(next[1]).toBe(list[1]);
	});
});

describe("hideFromView", () => {
	test("removes the message; quotes of it become hidden, not deleted", () => {
		const list = [msg("1"), msg("2", { replyTo: quoteOf("1") })];
		const next = hideFromView(list, "1");
		expect(next.length).toBe(1);
		expect(next[0].replyTo?.hidden).toBe(true);
		expect(next[0].replyTo?.text).toBe(null);
		expect(next[0].replyTo?.deleted).toBe(false);
	});

	test("returns the same array when nothing shows the message", () => {
		const list = [msg("1")];
		expect(hideFromView(list, "9")).toBe(list);
	});
});

describe("control kinds", () => {
	test("visibility kinds are recognised; real kinds are not", () => {
		for (const kind of [
			"secret_msg_hidden",
			"secret_msg_shown",
			"secret_msg_self_hidden",
			"secret_msg_self_shown",
		]) {
			expect(isVisibilityKind(kind)).toBe(true);
			expect(isSecretControlKind(kind)).toBe(true);
		}
		expect(isSecretControlKind("secret_chat_deleted")).toBe(true);
		expect(isVisibilityKind("secret_chat_deleted")).toBe(false);
		for (const kind of ["text", "system", ""]) {
			expect(isSecretControlKind(kind)).toBe(false);
		}
	});
});

describe("applyOverrides", () => {
	const none = {
		removed: new Set<string>(),
		partnerHidden: new Set<string>(),
		collapsed: new Map<string, boolean>(),
	};

	test("no overrides: same array", () => {
		const list = [msg("1"), msg("2", { replyTo: quoteOf("1") })];
		expect(applyOverrides(list, none)).toBe(list);
	});

	test("a row collapsed mid-fetch lands collapsed, with no plaintext", () => {
		const list = [msg("1"), msg("2", { replyTo: quoteOf("1") })];
		const next = applyOverrides(list, {
			...none,
			collapsed: new Map([["1", true]]),
		});
		expect(next[0].text).toBe(null);
		expect(next[0].selfHidden).toBe(true);
		expect(next[1].replyTo?.text).toBe(null);
		expect(next[1].replyTo?.hidden).toBe(true);
	});

	test("rows withheld or deleted-for-me mid-fetch are dropped", () => {
		const list = [msg("1"), msg("2", { replyTo: quoteOf("1") }), msg("3")];
		const next = applyOverrides(list, {
			...none,
			removed: new Set(["3"]),
			partnerHidden: new Set(["1"]),
		});
		expect(next.map((m) => m.id)).toEqual(["2"]);
		expect(next[0].replyTo?.hidden).toBe(true);
		expect(next[0].replyTo?.text).toBe(null);
	});

	test("collapsed = false leaves rows alone", () => {
		const list = [msg("1")];
		expect(
			applyOverrides(list, { ...none, collapsed: new Map([["1", false]]) }),
		).toBe(list);
	});
});
