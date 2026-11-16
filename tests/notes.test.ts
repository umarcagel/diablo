import { describe, expect, it } from "vitest";
import { addNote, binNote, loadNotes, saveNotes, unbinNote, updateNote, type KV } from "../lib/storage/store";
import { syncNotes, syncStatusLine, setNotesSync } from "../lib/notes-sync";
import { codeOf, contentHash, createNote, driveFileName, editNote, fileTextToNote, findNote, idFromCode, newNoteId, noteTitle, noteToFileText, parseFileName, planSync, purgeBin, resolveBoth, searchNotesIn, trashNote, visibleNotes } from "../shared/notes";
import { parseStoredList, type NoteItem } from "../shared/backup";
import { fromBase64Text } from "./helpers-notes";

const memoryKv = (): KV & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v), removeItem: async (k: string) => void m.delete(k) } as never;
};

/** A pretend Google Drive with the same four actions the real connection has. */
function fakeDrive() {
  let clock = Math.max(Date.parse("2026-11-16T08:00:00Z"), Date.now() + 3_600_000); // the fake web is always ahead of the real phone clock
  const files = new Map<string, { id: string; name: string; text: string; modified: number; trashed: boolean }>();
  let n = 0;
  const tick = () => (clock += 10_000);
  const iso = (t: number) => new Date(t).toISOString();
  const calls: string[] = [];
  const google = async (action: string, p: Record<string, unknown>) => {
    calls.push(action);
    if (action === "drive.search") {
      const items = [...files.values()].filter((f) => !f.trashed && f.name.toLowerCase().includes(String(p.query).toLowerCase())).map((f) => ({ id: f.id, name: f.name, modified: iso(f.modified) }));
      return { ok: true as const, data: { items } };
    }
    if (action === "drive.read") {
      const f = files.get(String(p.id));
      return f && !f.trashed ? { ok: true as const, data: { name: f.name, type: "text", text: f.text } } : { ok: false as const, error: "No such file" };
    }
    if (action === "drive.upload") {
      for (const f of files.values()) if (p.replace && f.name === p.name && !f.trashed) f.trashed = true;
      const f = { id: `f${++n}`, name: String(p.name), text: fromBase64Text(String(p.base64)), modified: tick(), trashed: false };
      files.set(f.id, f);
      return { ok: true as const, data: { id: f.id, name: f.name, modified: iso(f.modified) } };
    }
    if (action === "drive.trash") {
      const f = files.get(String(p.id));
      if (f) f.trashed = true;
      return { ok: true as const, data: { ok: true } };
    }
    return { ok: false as const, error: "unknown" };
  };
  return {
    files, calls, google, now: () => new Date(tick()),
    live: () => [...files.values()].filter((f) => !f.trashed),
    edit: (id: string, text: string) => { const f = files.get(id)!; f.text = text; f.modified = tick(); },
    makeByHand: (name: string, text: string) => { const f = { id: `f${++n}`, name, text, modified: tick(), trashed: false }; files.set(f.id, f); return f; },
  };
}

describe("the note model", () => {
  it("titles come from the title or the first line", () => {
    expect(noteTitle({ title: "Solar", text: "x" })).toBe("Solar");
    expect(noteTitle({ text: "\n\nBuy panels on Friday\nmore" })).toBe("Buy panels on Friday");
    expect(noteTitle({ text: "" })).toBe("Untitled");
    expect(noteTitle({ text: "a".repeat(200) }).length <= 60).toBe(true);
  });
  it("edit, append, pin and recycle bin", () => {
    const n = createNote({ title: "T", text: "one" }, new Date("2026-11-16T08:00:00Z"));
    const e = editNote(n, { append: "two", pinned: true }, new Date("2026-11-16T09:00:00Z"));
    expect(e.text).toBe("one\ntwo");
    expect(e.pinned).toBe(true);
    expect(e.updatedAt).toBe("2026-11-16T09:00:00.000Z");
    expect(editNote(e, {}, new Date()).updatedAt).toBe(e.updatedAt); // nothing changed, no new time
    const gone = trashNote(e, new Date("2026-11-16T10:00:00Z"));
    expect(visibleNotes([gone]).length).toBe(0);
    expect(purgeBin([gone], new Date("2026-12-10T00:00:00Z")).purged).toBe(0);
    expect(purgeBin([gone], new Date("2026-12-17T00:00:00Z")).purged).toBe(1);
  });
  it("pinned first, then newest; search weighs titles; find by words", () => {
    const a = createNote({ title: "Rent", text: "pay landlord" }, new Date("2026-11-01T00:00:00Z"));
    const b = createNote({ title: "Panels", text: "5kVA inverter quote" }, new Date("2026-11-10T00:00:00Z"));
    const c = { ...createNote({ title: "Old", text: "x" }, new Date("2026-10-01T00:00:00Z")), pinned: true };
    expect(visibleNotes([a, b, c]).map(noteTitle)).toEqual(["Old", "Panels", "Rent"]);
    expect(searchNotesIn([a, b, c], "inverter")[0].id).toBe(b.id);
    expect(findNote([a, b, c], "panels")!.id).toBe(b.id);
    expect(findNote([a, b, c], b.id)!.id).toBe(b.id);
  });
  it("ids carry their Drive code", () => {
    const id = newNoteId();
    expect(/^note-[0-9a-z]{7}$/.test(id)).toBe(true);
    expect(codeOf(id)).toBe(id.slice(5));
    expect(idFromCode(codeOf(id))).toBe(id);
    expect(codeOf("note-lzx1abc-1d4e5f").length).toBe(7); // an old id still gets a code
  });
  it("older notes and backups still load; new fields survive", () => {
    const old = parseStoredList<NoteItem>([{ id: "note-1", text: "hello", createdAt: "2026-01-01T00:00:00Z" }], "notes");
    expect(old!.length).toBe(1);
    const n = parseStoredList<NoteItem>([{ id: "x", text: "", title: "Only a title", createdAt: "2026-01-01T00:00:00Z", pinned: true, updatedAt: "2026-01-02T00:00:00Z", deletedAt: "2026-01-03T00:00:00Z" }], "notes")!;
    expect(n[0].pinned && n[0].title === "Only a title" && Boolean(n[0].deletedAt)).toBe(true);
    expect(parseStoredList<NoteItem>([{ id: "x", text: "", createdAt: "2026-01-01T00:00:00Z" }], "notes")).toBe(null);
  });
});

describe("the Drive file", () => {
  it("names are safe and readable back", () => {
    const n = { id: "note-abc1234", title: 'Plan: A/B "test"?', text: "x" };
    const name = driveFileName(n);
    expect(name).toBe("Diablo note - Plan A B test [abc1234].txt");
    expect(parseFileName(name)).toEqual({ title: "Plan A B test", code: "abc1234" });
    expect(parseFileName("Diablo note - Made by hand.txt")).toEqual({ title: "Made by hand", code: null });
    expect(parseFileName("diablo-backup.json")).toBe(null);
  });
  it("text round trips and tolerates hand edits", () => {
    const t = noteToFileText({ title: "Hello", text: "line one\nline two" });
    expect(fileTextToNote(t, "x")).toEqual({ title: "Hello", text: "line one\nline two" });
    expect(fileTextToNote("﻿Just a title", "x")).toEqual({ title: "Just a title", text: "" });
    expect(fileTextToNote("Title\nbody right away\r\nmore", "x")).toEqual({ title: "Title", text: "body right away\nmore" });
    expect(fileTextToNote("", "Fallback").title).toBe("Fallback");
  });
  it("content hash ignores nothing the reader would see", () => {
    expect(contentHash({ title: "a", text: "b" })).not.toBe(contentHash({ title: "a", text: "c" }));
    expect(contentHash({ title: "a", text: "b" })).toBe(contentHash({ title: "a", text: "b" }));
  });
});

describe("the sync plan", () => {
  it("a conflict keeps both versions", () => {
    const local = { ...createNote({ title: "T", text: "phone" }, new Date("2026-11-16T08:00:00Z")), updatedAt: "2026-11-16T09:00:00Z" };
    const r1 = resolveBoth(local, { title: "T", text: "drive" }, "2026-11-16T10:00:00Z");
    expect(r1.kind).toBe("remote-wins");
    const r2 = resolveBoth(local, { title: "T", text: "drive" }, "2026-11-16T08:30:00Z");
    expect(r2.kind).toBe("local-wins");
    expect(resolveBoth(local, { title: "T", text: "phone" }, "2026-11-16T10:00:00Z").kind).toBe("same");
    expect("copy" in r1 && r1.copy.text).toBe("phone");
  });
  it("a flood of missing files is not treated as deletions", () => {
    const notes = Array.from({ length: 10 }, (_, i) => createNote({ title: `N${i}`, text: `t${i}` }));
    const meta = Object.fromEntries(notes.map((n) => [n.id, { syncedAt: "2026-11-16T08:00:00Z", remoteModified: "2026-11-16T08:00:00Z", driveId: "x", name: driveFileName(n), hash: contentHash(n) }]));
    const plan = planSync({ notes, remote: [], meta });
    expect(plan.skippedDeletes).toBe(10);
    expect(plan.actions.some((a) => a.kind === "bin-local")).toBe(false);
  });
});

describe("syncing with Drive", () => {
  const setup = async () => {
    const kv = memoryKv();
    const drive = fakeDrive();
    const sync = () => syncNotes({ kv, google: drive.google, now: drive.now });
    return { kv, drive, sync };
  };
  it("sends a new note once, and does nothing the second time", async () => {
    const { kv, drive, sync } = await setup();
    const n = await addNote(kv, "buy 4 panels", "Solar shopping");
    const r1 = await sync();
    expect(r1.pushed).toBe(1);
    const f = drive.live()[0];
    expect(f.name).toBe(`Diablo note - Solar shopping [${codeOf(n.id)}].txt`);
    expect(f.text).toBe("Solar shopping\n\nbuy 4 panels\n");
    drive.calls.length = 0;
    const r2 = await sync();
    expect(r2.pushed + r2.pulled + r2.imported + r2.conflicts).toBe(0);
    expect(drive.calls).toEqual(["drive.search"]);
  });
  it("an edit on the phone replaces the file; a new title renames it", async () => {
    const { kv, drive, sync } = await setup();
    const n = await addNote(kv, "v1", "Plan");
    await sync();
    await updateNote(kv, n.id, { text: "v2" });
    await sync();
    expect(drive.live().length).toBe(1);
    expect(drive.live()[0].text.includes("v2")).toBe(true);
    await updateNote(kv, n.id, { title: "Better plan" });
    await sync();
    expect(drive.live().length).toBe(1);
    expect(drive.live()[0].name.startsWith("Diablo note - Better plan")).toBe(true);
  });
  it("an edit in Drive comes to the phone", async () => {
    const { kv, drive, sync } = await setup();
    const n = await addNote(kv, "old", "Doc");
    await sync();
    drive.edit(drive.live()[0].id, "Doc\n\nnew words from the web\n");
    const r = await sync();
    expect(r.pulled).toBe(1);
    expect((await loadNotes(kv)).find((x) => x.id === n.id)!.text).toBe("new words from the web");
    expect((await sync()).pulled).toBe(0); // settled, no ping-pong
  });
  it("both edited: newest wins and the other is kept as a copy", async () => {
    const { kv, drive, sync } = await setup();
    const n = await addNote(kv, "start", "Both");
    await sync();
    await updateNote(kv, n.id, { text: "phone edit" });
    drive.edit(drive.live()[0].id, "Both\n\nweb edit\n"); // later than the phone edit
    const r = await sync();
    expect(r.conflicts).toBe(1);
    const all = await loadNotes(kv);
    expect(all.find((x) => x.id === n.id)!.text).toBe("web edit");
    expect(all.some((x) => x.text === "phone edit" && noteTitle(x).includes("phone copy"))).toBe(true);
    await sync();
    await sync();
    expect(drive.live().length).toBe(2); // the note and its copy, nothing multiplied
  });
  it("deleting on the phone trashes the Drive file; the note stays in the bin", async () => {
    const { kv, drive, sync } = await setup();
    const n = await addNote(kv, "x", "Gone");
    await sync();
    await binNote(kv, n.id);
    await sync();
    expect(drive.live().length).toBe(0);
    expect((await loadNotes(kv)).find((x) => x.id === n.id)!.deletedAt).toBeTruthy();
  });
  it("a note restored from the bin goes back to Drive", async () => {
    const { kv, drive, sync } = await setup();
    const n = await addNote(kv, "x", "Back");
    await sync();
    await binNote(kv, n.id);
    await sync();
    await unbinNote(kv, n.id);
    await sync();
    expect(drive.live().length).toBe(1);
  });
  it("deleted in Drive: the note goes to the bin, never erased", async () => {
    const { kv, drive, sync } = await setup();
    for (let i = 0; i < 6; i++) await addNote(kv, `n${i}`, `T${i}`);
    await sync();
    drive.files.get(drive.live()[0].id)!.trashed = true;
    const r = await sync();
    expect(r.binned).toBe(1);
    const all = await loadNotes(kv);
    expect(all.length).toBe(6);
    expect(all.filter((x) => x.deletedAt).length).toBe(1);
  });
  it("if Drive suddenly shows nothing, no notes are touched", async () => {
    const { kv, drive, sync } = await setup();
    for (let i = 0; i < 6; i++) await addNote(kv, `n${i}`, `T${i}`);
    await sync();
    for (const f of drive.live()) f.trashed = true;
    const r = await sync();
    expect(r.skippedDeletes).toBe(6);
    expect((await loadNotes(kv)).filter((x) => x.deletedAt).length).toBe(0);
    expect(syncStatusLine(r).includes("kept")).toBe(true);
  });
  it("a file made by hand in Drive becomes a note, and is replaced by the coded copy", async () => {
    const { kv, drive, sync } = await setup();
    const hand = drive.makeByHand("Diablo note - Made on the web.txt", "Made on the web\n\nfrom my laptop\n");
    const r = await sync();
    expect(r.imported).toBe(1);
    const all = await loadNotes(kv);
    expect(all[0].text).toBe("from my laptop");
    expect(drive.files.get(hand.id)!.trashed).toBe(true);
    expect(drive.live().length).toBe(1);
    await sync();
    expect(drive.live().length).toBe(1);
  });
  it("a note from another phone is imported with the same code and never duplicated", async () => {
    const { kv, drive, sync } = await setup();
    drive.makeByHand("Diablo note - From my tablet [k3j2h1g].txt", "From my tablet\n\nhello\n");
    await sync();
    const all = await loadNotes(kv);
    expect(all.length).toBe(1);
    expect(all[0].id).toBe("note-k3j2h1g");
    await sync();
    await sync();
    expect((await loadNotes(kv)).length).toBe(1);
    expect(drive.live().length).toBe(1);
  });
  it("it stays quiet when sync is off or Google is not connected, and reports Drive problems", async () => {
    const { kv, drive } = await setup();
    await addNote(kv, "x", "T");
    await setNotesSync(kv, false);
    expect((await syncNotes({ kv, google: drive.google })).skipped).toBe("off");
    await setNotesSync(kv, true);
    expect((await syncNotes({ kv, google: drive.google, connected: async () => false })).skipped).toBe("not-connected");
    const bad = await syncNotes({ kv, google: async () => ({ ok: false as const, error: "Google took too long." }) });
    expect(bad.ok).toBe(false);
    expect(syncStatusLine(bad)).toContain("problem");
    expect((await loadNotes(kv)).length).toBe(1);
  });
  it("a long list is done in steps, not all at once", async () => {
    const { kv, drive } = await setup();
    for (let i = 0; i < 10; i++) await addNote(kv, `n${i}`, `T${i}`);
    const r = await syncNotes({ kv, google: drive.google, now: drive.now, maxCalls: 6 });
    expect(r.pushed < 10 && r.pending > 0).toBe(true);
    const r2 = await syncNotes({ kv, google: drive.google, now: drive.now });
    expect(r2.pushed + r.pushed).toBe(10);
  });
  it("edits made during a sync are not lost", async () => {
    const { kv, drive } = await setup();
    const n = await addNote(kv, "first", "Race");
    let once = true;
    const google = async (a: string, p: Record<string, unknown>) => {
      if (a === "drive.upload" && once) {
        once = false;
        await updateNote(kv, n.id, { text: "typed while syncing" });
      }
      return drive.google(a, p);
    };
    await syncNotes({ kv, google, now: drive.now });
    expect((await loadNotes(kv))[0].text).toBe("typed while syncing");
    const r = await syncNotes({ kv, google, now: drive.now });
    expect(r.pushed).toBe(1); // the later edit is sent next time
    expect(drive.live()[0].text.includes("typed while syncing")).toBe(true);
  });
  it("saveNotes keeps working with plain lists", async () => {
    const kv = memoryKv();
    await saveNotes(kv, []);
    expect((await loadNotes(kv)).length).toBe(0);
  });
});
