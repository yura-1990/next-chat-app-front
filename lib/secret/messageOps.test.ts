import { describe, expect, test } from "bun:test";
import {
	applyDelete,
	applyEdit,
	removeMessage,
	type SecretMessage,
	sameMessage,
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
