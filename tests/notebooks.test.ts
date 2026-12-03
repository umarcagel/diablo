import { describe, expect, it } from "vitest";
import type { NoteItem } from "../shared/backup";
import { editNote, fileTextToNote, noteToFileText, searchNotesIn, contentHash } from "../shared/notes";
import { parseInline } from "../shared/note-format";
import { addNotebook, allTags, backlinks, deleteNotebook, emptyState, filterNotes, linkTitles, moveOut, normTag, notebookCounts, notebookIdOf, parseState, recentNotes, renameNotebook, resolveLink, setDefaultNotebook, setStack, stacked, suggestedNotes, toggleShortcut, withTag, withoutTag } from "../shared/notebooks";

const note = (id: string, title: string, extra: Partial<NoteItem> = {}): NoteItem => ({ id, title, text: "x", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", ...extra });

describe("notebooks", () => {
  it("always has a default notebook", () => {
    expect(parseState(null).notebooks).toHaveLength(1);
    const s = parseState({ notebooks: [{ id: "a", name: "A" }], defaultId: "zzz" });
    expect(s.defaultId).toBe("a");
  });
  it("add, rename, stack, default, delete", () => {
    let s = emptyState();
    const a = addNotebook(s, " Work ", "Jobs", new Date(), "nb-w");
    s = a.state;
    expect(a.notebook?.name).toBe("Work");
    expect(addNotebook(s, "work").notebook?.id).toBe("nb-w"); // same name, same notebook
    expect(s.notebooks).toHaveLength(2);
    s = renameNotebook(s, "nb-w", "Office");
    expect(s.notebooks[1].name).toBe("Office");
    expect(renameNotebook(s, "nb-w", "my NOTES")).toBe(s); // name taken
    s = setStack(s, "nb-w", "");
    expect(s.notebooks[1].stack).toBeUndefined();
    s = setDefaultNotebook(s, "nb-w");
    expect(deleteNotebook(s, "nb-w")).toBe(s); // not the default
    s = setDefaultNotebook(s, "nb-default");
    expect(deleteNotebook(s, "nb-w").notebooks).toHaveLength(1);
  });
  it("counts notes, falling back to the default", () => {
    let s = emptyState();
    s = addNotebook(s, "Work", undefined, new Date(), "nb-w").state;
    const notes = [note("1", "a", { notebook: "nb-w" }), note("2", "b"), note("3", "c", { notebook: "gone" }), note("4", "d", { deletedAt: "2026-02-01T00:00:00.000Z" })];
    expect(notebookCounts(notes, s)).toEqual({ "nb-default": 2, "nb-w": 1 });
    expect(notebookIdOf(notes[2], s)).toBe("nb-default");
    expect(moveOut(notes, "nb-w")[0].notebook).toBeUndefined();
  });
  it("stacks group notebooks", () => {
    let s = emptyState();
    s = addNotebook(s, "Zed", "School", new Date(), "nb-1").state;
    s = addNotebook(s, "Alpha", "School", new Date(), "nb-2").state;
    const g = stacked(s);
    expect(g[0].stack).toBeNull();
    expect(g[1].stack).toBe("School");
    expect(g[1].notebooks.map((n) => n.name)).toEqual(["Alpha", "Zed"]);
  });
});

describe("tags", () => {
  it("normalise, add once, remove, count", () => {
    expect(normTag("  #Tax  ")).toBe("Tax");
    expect(withTag(["Tax"], "tax")).toEqual(["Tax"]);
    expect(withTag(undefined, "#idea")).toEqual(["idea"]);
    expect(withoutTag(["Tax", "idea"], "TAX")).toEqual(["idea"]);
    const notes = [note("1", "a", { tags: ["Tax", "idea"] }), note("2", "b", { tags: ["tax"] }), note("3", "c", { tags: ["idea"], deletedAt: "2026-02-01T00:00:00.000Z" })];
    expect(allTags(notes)).toEqual([{ tag: "Tax", count: 2 }, { tag: "idea", count: 1 }]);
    expect(filterNotes(notes, { tag: "TAX" }, emptyState()).map((n) => n.id)).toEqual(["1", "2"]);
  });
});

describe("shortcuts, links and Home", () => {
  it("toggles a shortcut", () => {
    let s = toggleShortcut(emptyState(), "tag", "Tax");
    expect(s.shortcuts).toHaveLength(1);
    s = toggleShortcut(s, "tag", "Tax");
    expect(s.shortcuts).toHaveLength(0);
  });
  it("links resolve by title and give backlinks", () => {
    expect(linkTitles("see [[Plan]] and [[plan]] and [[Other]]")).toEqual(["Plan", "plan", "Other"]);
    const a = note("a", "Plan");
    const b = note("b", "Diary", { text: "today I did [[plan]]" });
    expect(resolveLink([a, b], "PLAN")?.id).toBe("a");
    expect(resolveLink([a, b], "nope")).toBeNull();
    expect(backlinks([a, b], a).map((n) => n.id)).toEqual(["b"]);
  });
  it("recent and suggested", () => {
    const now = new Date("2026-06-01T10:00:00Z");
    const notes = [note("1", "old1"), note("2", "old2"), note("3", "new", { updatedAt: "2026-05-31T10:00:00Z" })];
    expect(recentNotes(notes, 1)[0].id).toBe("3");
    const sug = suggestedNotes(notes, now, 5).map((n) => n.id).sort();
    expect(sug).toEqual(["1", "2"]);
  });
});

describe("notebook details travel with the note", () => {
  it("round-trips through the Drive file text", () => {
    const t = noteToFileText({ title: "Plan", text: "body" }, { notebook: "Work", tags: ["tax", "2026"] });
    const back = fileTextToNote(t, "x");
    expect(back.text).toBe("body");
    expect(back.notebook).toBe("Work");
    expect(back.tags).toEqual(["tax", "2026"]);
  });
  it("a file with no details line gives none", () => {
    const back = fileTextToNote(noteToFileText({ title: "Plan", text: "body" }), "x");
    expect(back.notebook).toBeUndefined();
    expect(back.tags).toBeUndefined();
  });
  it("changing the notebook or tags counts as a change", () => {
    const n = note("a", "A");
    const m = editNote(n, { notebook: "nb-x", tags: ["t"] });
    expect(m.notebook).toBe("nb-x");
    expect(contentHash(m)).not.toBe(contentHash(n));
    expect(editNote(m, { notebook: null, tags: [] }).tags).toBeUndefined();
  });
  it("search finds tags and [[links]] parse", () => {
    expect(searchNotesIn([note("a", "A", { tags: ["invoice"] })], "invoice")).toHaveLength(1);
    expect(parseInline("see [[Plan B]] now").find((x) => x.note)?.note).toBe("Plan B");
  });
});
