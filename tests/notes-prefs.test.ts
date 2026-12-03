import { describe, expect, it } from "vitest";
import type { NoteItem } from "../shared/backup";
import { DEFAULT_PREFS, parsePrefs, sortedNotes } from "../shared/notes-prefs";

const n = (id: string, title: string, created: string, updated?: string, extra: Partial<NoteItem> = {}): NoteItem => ({ id, text: "x", title, createdAt: created, updatedAt: updated, ...extra });
describe("notes prefs", () => {
  it("defaults and damage", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs({ sort: "bad", textSize: "huge", snippets: false, editProtect: true })).toEqual({ sort: "updated", snippets: false, textSize: "normal", editProtect: true });
  });
  it("sorts, pinned first, deleted hidden", () => {
    const list = [n("a", "Bravo", "2026-01-01T00:00:00Z", "2026-03-01T00:00:00Z"), n("b", "alpha", "2026-02-01T00:00:00Z", "2026-02-01T00:00:00Z"), n("c", "Zed", "2026-03-01T00:00:00Z", "2026-01-15T00:00:00Z", { pinned: true }), n("d", "Gone", "2026-04-01T00:00:00Z", undefined, { deletedAt: "2026-04-02T00:00:00Z" })];
    expect(sortedNotes(list, "updated").map((x) => x.id)).toEqual(["c", "a", "b"]);
    expect(sortedNotes(list, "created").map((x) => x.id)).toEqual(["c", "b", "a"]);
    expect(sortedNotes(list, "title").map((x) => x.id)).toEqual(["c", "b", "a"]);
  });
});
