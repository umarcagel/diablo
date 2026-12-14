import { describe, expect, it } from "vitest";
import type { NoteItem } from "../shared/backup";
import { noteTitle, archiveNote, archivedNotes, lockNote, openNotes, searchNotesIn, unarchiveNote, unlockNote, visibleNotes } from "../shared/notes";

const mk = (id: string, text: string): NoteItem => ({ id, text, createdAt: "2026-12-01T10:00:00.000Z" });

describe("note lock and archive", () => {
  it("archived notes leave the main list but are kept", () => {
    const a = archiveNote(mk("a", "one"));
    const list = [a, mk("b", "two")];
    expect(visibleNotes(list).map((n) => n.id)).toEqual(["b"]);
    expect(archivedNotes(list).map((n) => n.id)).toEqual(["a"]);
    expect(visibleNotes([unarchiveNote(a)]).length).toBe(1);
    expect(unarchiveNote(a).archivedAt).toBeUndefined();
  });
  it("locked notes are hidden from the assistant and body search", () => {
    const l = lockNote(mk("l", "secret plan"));
    expect(noteTitle(l)).toBe("Locked note");
    const list = [l, mk("o", "open plan")];
    expect(openNotes(list).map((n) => n.id)).toEqual(["o"]);
    expect(searchNotesIn(list, "secret").length).toBe(0);
    expect(searchNotesIn(list, "plan").map((n) => n.id)).toEqual(["o"]);
    expect(unlockNote(l).locked).toBeUndefined();
  });
});
