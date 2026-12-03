import { describe, expect, it } from "vitest";
import type { StoredMessage } from "../shared/backup";
import { chatPreview, chatTitle, dayLabel, makeMeta, matchesQuery, parseIndex, upsertMeta, worthSaving } from "../shared/chats";

const m = (role: "user" | "assistant", text: string, kind: StoredMessage["kind"] = "text", at = "2026-12-02T10:00:00.000Z"): StoredMessage => ({ id: `${role}${text}`, role, text, kind, createdAt: at });

describe("saved chats", () => {
  it("titles come from the first thing the person said, without attachment lines", () => {
    expect(chatTitle([m("assistant", "Hello"), m("user", "Plan my week\n📎 a.pdf")])).toBe("Plan my week");
    expect(chatTitle([m("assistant", "Hello")])).toBe("Chat");
    expect(chatTitle([m("user", "x".repeat(100))].slice(0, 1)).length).toBeLessThanOrEqual(48);
  });
  it("an empty or assistant-only chat is not worth saving", () => {
    expect(worthSaving([])).toBe(false);
    expect(worthSaving([m("assistant", "Hi")])).toBe(false);
    expect(worthSaving([m("user", "Hi")])).toBe(true);
  });
  it("preview skips tool lines", () => {
    expect(chatPreview([m("user", "a"), m("assistant", "done"), m("assistant", "Using tool", "tool")])).toBe("done");
  });
  it("search needs every word", () => {
    expect(matchesQuery("Solar panel quote", "quote solar")).toBe(true);
    expect(matchesQuery("Solar panel quote", "quote wind")).toBe(false);
    expect(matchesQuery("anything", "  ")).toBe(true);
  });
  it("keeps newest first and replaces by id", () => {
    const a = makeMeta("a", [m("user", "one", "text", "2026-12-01T10:00:00.000Z")]);
    const b = makeMeta("b", [m("user", "two", "text", "2026-12-02T10:00:00.000Z")]);
    const list = upsertMeta(upsertMeta([], a), b);
    expect(list.map((c) => c.id)).toEqual(["b", "a"]);
    expect(upsertMeta(list, { ...a, title: "New" }).filter((c) => c.id === "a")).toHaveLength(1);
  });
  it("a damaged list reads as empty", () => {
    expect(parseIndex("nope")).toEqual([]);
    expect(parseIndex([{ id: 1 }, null])).toEqual([]);
  });
  it("day labels", () => {
    const now = new Date(2026, 11, 3, 12);
    expect(dayLabel(new Date(2026, 11, 3, 1).toISOString(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 11, 2, 23).toISOString(), now)).toBe("Yesterday");
  });
});
