/**
 * Notes (1.34.0). A note has a title and a body. This file is pure logic, unit tested:
 *  - the note model (create, edit, pin, recycle bin, search)
 *  - how a note looks as a file in Google Drive and how a file becomes a note again
 *  - the sync planner: given the notes on the phone, the files in Drive and what was true at the last sync,
 *    it decides what to do, and never throws anything away silently.
 */
import { LIMITS, type NoteItem } from "./backup";

export const BIN_DAYS = 30;
const DAY = 86_400_000;
const ms = (iso: string | undefined) => (iso ? Date.parse(iso) : NaN);

const clean = (s: string, n: number) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, n);

// ---------- the model ----------
export function noteTitle(n: Pick<NoteItem, "title" | "text"> & { locked?: boolean }): string {
  const t = n.title?.trim();
  if (t) return t.slice(0, 80);
  if (n.locked) return "Locked note"; // never show a line of the hidden text
  const first = n.text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const line = first.trim().replace(/\s+/g, " ");
  return (line.length > 60 ? `${line.slice(0, 59)}…` : line) || "Untitled";
}

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
/** A new note id. Its last seven characters are also the code in its Drive file name, so another phone can rebuild the same id. */
export function newNoteId(random: () => number = Math.random): string {
  let c = "";
  for (let i = 0; i < 7; i++) c += ALPHABET[Math.floor(random() * 36) % 36];
  return `note-${c}`;
}
export const idFromCode = (code: string) => `note-${code.toLowerCase()}`;

export function createNote(input: { title?: string; text: string; notebook?: string; tags?: string[] }, now: Date = new Date()): NoteItem {
  const iso = now.toISOString();
  const note: NoteItem = { id: newNoteId(), text: clean(input.text.trim(), LIMITS.noteText), createdAt: iso, updatedAt: iso };
  const title = input.title ? clean(input.title.trim(), LIMITS.noteTitle) : "";
  if (title) note.title = title;
  if (input.notebook) note.notebook = input.notebook;
  if (input.tags?.length) note.tags = input.tags.slice(0, 30);
  return note;
}

export function editNote(n: NoteItem, change: { title?: string; text?: string; append?: string; pinned?: boolean; notebook?: string | null; tags?: string[] }, now: Date = new Date()): NoteItem {
  const out: NoteItem = { ...n };
  if (change.title !== undefined) {
    const t = clean(change.title.trim(), LIMITS.noteTitle);
    if (t) out.title = t;
    else delete out.title;
  }
  if (change.text !== undefined) out.text = clean(change.text, LIMITS.noteText);
  if (change.append) out.text = clean(`${out.text.replace(/\s+$/, "")}${out.text.trim() ? "\n" : ""}${change.append.trim()}`, LIMITS.noteText);
  if (change.pinned !== undefined) {
    if (change.pinned) out.pinned = true;
    else delete out.pinned;
  }
  if (change.notebook !== undefined) {
    if (change.notebook) out.notebook = change.notebook;
    else delete out.notebook;
  }
  if (change.tags !== undefined) {
    if (change.tags.length) out.tags = change.tags.slice(0, 30);
    else delete out.tags;
  }
  const changed = out.title !== n.title || out.text !== n.text || out.pinned !== n.pinned || out.notebook !== n.notebook || (out.tags ?? []).join("\u0001") !== (n.tags ?? []).join("\u0001");
  if (changed) out.updatedAt = now.toISOString();
  return out;
}

export const trashNote = (n: NoteItem, now: Date = new Date()): NoteItem => ({ ...n, deletedAt: now.toISOString(), updatedAt: now.toISOString() });
export function restoreNote(n: NoteItem, now: Date = new Date()): NoteItem {
  const out = { ...n, updatedAt: now.toISOString() };
  delete out.deletedAt;
  return out;
}

/** Removes notes that have been in the bin longer than BIN_DAYS. Returns what is left and how many went. */
export function purgeBin(notes: NoteItem[], now: Date = new Date()): { notes: NoteItem[]; purged: number } {
  const keep = notes.filter((n) => !n.erased && (!n.deletedAt || now.getTime() - ms(n.deletedAt) < BIN_DAYS * DAY));
  return { notes: keep, purged: notes.length - keep.length };
}

export const isDeleted = (n: NoteItem) => Boolean(n.deletedAt);

/** Notes the assistant, search results and the inbox may read: never the locked ones. */
export const openNotes = (notes: NoteItem[]): NoteItem[] => notes.filter((n) => !n.locked && !n.private);

// ---------- private notes: they never leave the phone ----------
export const isPrivate = (n: Pick<NoteItem, "private">): boolean => n.private === true;
/** Everything that may be sent anywhere (an AI, Drive, another device, a share or export). */
export const withoutPrivate = (notes: NoteItem[]): NoteItem[] => notes.filter((n) => !n.private);
/** Marks or unmarks many notes at once. Only the notes whose mark really changes get a new updatedAt. */
export function setPrivate(notes: NoteItem[], ids: ReadonlySet<string> | string[], on: boolean, now: Date = new Date()): { notes: NoteItem[]; changed: number } {
  const want = new Set(ids);
  let changed = 0;
  const out = notes.map((n) => {
    if (!want.has(n.id) || Boolean(n.private) === on) return n;
    changed++;
    const m: NoteItem = { ...n, updatedAt: now.toISOString() };
    if (on) m.private = true;
    else delete m.private;
    return m;
  });
  return { notes: out, changed };
}

/** Archived notes, most recently changed first (deleted ones stay in the bin). */
export const archivedNotes = (notes: NoteItem[]): NoteItem[] =>
  notes.filter((n) => n.archivedAt && !isDeleted(n) && !n.erased).sort((a, b) => ms(lastChanged(b)) - ms(lastChanged(a)));

const stamp = (n: NoteItem, now: Date): NoteItem => ({ ...n, updatedAt: now.toISOString() });
export function archiveNote(n: NoteItem, now: Date = new Date()): NoteItem {
  return { ...stamp(n, now), archivedAt: now.toISOString() };
}
export function unarchiveNote(n: NoteItem, now: Date = new Date()): NoteItem {
  const out = stamp(n, now);
  delete out.archivedAt;
  return out;
}
export function lockNote(n: NoteItem, now: Date = new Date()): NoteItem {
  return { ...stamp(n, now), locked: true };
}
export function unlockNote(n: NoteItem, now: Date = new Date()): NoteItem {
  const out = stamp(n, now);
  delete out.locked;
  return out;
}
export const lastChanged = (n: NoteItem) => n.updatedAt ?? n.createdAt;

/** Pinned first, then most recently changed. */
export function visibleNotes(notes: NoteItem[]): NoteItem[] {
  return notes
    .filter((n) => !isDeleted(n) && !n.archivedAt)
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || ms(lastChanged(b)) - ms(lastChanged(a)));
}
export const binNotes = (notes: NoteItem[]) => notes.filter((n) => isDeleted(n) && !n.erased).sort((a, b) => ms(b.deletedAt) - ms(a.deletedAt));

export function searchNotesIn(notes: NoteItem[], query: string, limit = 10): NoteItem[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  return visibleNotes(notes)
    .map((n) => {
      const title = noteTitle(n).toLowerCase();
      const body = n.locked ? "" : `${n.text}\n${(n.tags ?? []).join(" ")}`.toLowerCase();
      let s = 0;
      for (const w of words) s += (title.includes(w) ? 3 : 0) + (body.includes(w) ? 1 : 0);
      return { n, s };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.n);
}

/** Find a note by its id, or by words from its title (the best match among notes not in the bin). */
export function findNote(notes: NoteItem[], idOrTitle: string): NoteItem | null {
  const live = notes.filter((n) => !isDeleted(n));
  const byId = live.find((n) => n.id === idOrTitle);
  if (byId) return byId;
  const q = idOrTitle.trim().toLowerCase();
  if (!q) return null;
  const exact = live.find((n) => noteTitle(n).toLowerCase() === q);
  if (exact) return exact;
  return searchNotesIn(live, idOrTitle, 1)[0] ?? null;
}

// ---------- the file in Google Drive ----------
const hash32 = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
};
/** A short code that identifies a note inside its Drive file name. */
export const codeOf = (id: string): string => {
  const m = /^note-([0-9a-z]{7})$/.exec(id);
  return m ? m[1] : hash32(id).toString(36).padStart(7, "0"); // notes from before 1.34.0 have long ids
};
/** A fingerprint of what the person would read: title and body. */
export const contentHash = (n: Pick<NoteItem, "title" | "text"> & { notebook?: string; tags?: string[] }): string => {
  // Notebook and tags only count once a note has them, so notes from before notebooks keep the fingerprint they had.
  const extra = n.notebook || n.tags?.length ? `|${n.notebook ?? ""}|${(n.tags ?? []).join(",")}` : "";
  return `${hash32(`${noteTitle(n)}\n${n.text}${extra}`).toString(36)}:${n.text.length}`;
};

const safeTitle = (t: string) => t.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").replace(/^\.+/, "").trim().slice(0, 60) || "Untitled";

export const FILE_PREFIX = "Diablo note - ";
export const DRIVE_FOLDER = "Diablo Notes";

export function driveFileName(n: Pick<NoteItem, "id" | "title" | "text">): string {
  return `${FILE_PREFIX}${safeTitle(noteTitle(n))} [${codeOf(n.id)}].txt`;
}

/** What a Drive file name tells us. A name without a code is a note someone made by hand in Drive. */
export function parseFileName(name: string): { title: string; code: string | null } | null {
  const m = /^Diablo note - (.*?)(?: \[([0-9a-z]{6,8})\])?\.txt$/i.exec(name.trim());
  if (!m) return null;
  return { title: m[1].trim() || "Untitled", code: m[2] ? m[2].toLowerCase() : null };
}

const META_LINE = /^<!-- diablo: (.*) -->$/;
/** Where a note lives, written as one comment line at the end of its Drive file so other phones get it too. */
export function noteToFileText(n: Pick<NoteItem, "title" | "text">, meta?: { notebook?: string; tags?: string[] }): string {
  const parts: string[] = [];
  if (meta?.notebook) parts.push(`notebook=${meta.notebook.replace(/[;\n]/g, " ")}`);
  if (meta?.tags?.length) parts.push(`tags=${meta.tags.map((t) => t.replace(/[,;\n]/g, " ")).join(",")}`);
  return `${noteTitle(n)}\n\n${n.text.replace(/\s+$/, "")}\n${parts.length ? `\n<!-- diablo: ${parts.join("; ")} -->\n` : ""}`;
}

/** A Drive file's text as a title and a body. The first line is the title. */
export function fileTextToNote(text: string, fallbackTitle: string): { title: string; text: string; notebook?: string; tags?: string[] } {
  const lines = text.replace(/\r\n?/g, "\n").replace(/^﻿/, "").split("\n");
  let notebook: string | undefined;
  let tags: string[] | undefined;
  for (let k = lines.length - 1; k >= 0 && k >= lines.length - 4; k--) {
    const m = META_LINE.exec(lines[k].trim());
    if (!m) continue;
    for (const part of m[1].split("; ")) {
      if (part.startsWith("notebook=")) notebook = part.slice(9).trim() || undefined;
      else if (part.startsWith("tags=")) tags = part.slice(5).split(",").map((t) => t.trim()).filter(Boolean).slice(0, 30);
    }
    lines.splice(k, 1);
    break;
  }
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const title = clean((lines[i] ?? "").trim(), LIMITS.noteTitle) || fallbackTitle;
  let rest = lines.slice(i + 1);
  while (rest.length && !rest[0].trim()) rest = rest.slice(1);
  return { title, text: clean(rest.join("\n").trim(), LIMITS.noteText), ...(notebook ? { notebook } : {}), ...(tags?.length ? { tags } : {}) };
}

// ---------- the sync planner ----------
export type RemoteFile = { id: string; name: string; modified: string };
/** What was true for one note the last time it was in step with Drive. */
export type SyncMeta = { syncedAt: string; remoteModified: string; driveId: string; name: string; hash: string };
export type SyncMetaMap = Record<string, SyncMeta>;

export type SyncAction =
  | { kind: "push"; noteId: string; oldDriveId?: string }
  | { kind: "pull"; noteId: string; remote: RemoteFile }
  | { kind: "merge"; noteId: string; remote: RemoteFile }
  | { kind: "import"; remote: RemoteFile; originalIsHandMade: boolean }
  | { kind: "trash-remote"; noteId: string; driveId: string }
  | { kind: "bin-local"; noteId: string }
  | { kind: "record"; noteId: string; remote: RemoteFile };

export type SyncPlan = { actions: SyncAction[]; skippedDeletes: number; remoteCount: number };

const TOLERANCE_MS = 2500;

/**
 * Decides what to do. Rules:
 *  - changed only on the phone: send it. Changed only in Drive: bring it in. Changed in both: "merge" (the newest wins, the other is kept as a copy).
 *  - deleted on the phone (bin): the Drive file goes to the Drive trash. A change made in Drive after that brings the note back.
 *  - gone from Drive: the note goes to the bin on the phone, never erased. If many vanish at once, nothing is deleted (probably a Drive problem).
 *  - a file in Drive that the phone has never seen becomes a note.
 */
export function planSync(input: { notes: NoteItem[]; remote: RemoteFile[]; meta: SyncMetaMap }): SyncPlan {
  const { notes, meta } = input;
  const remote = input.remote.filter((r) => parseFileName(r.name));
  const byCode = new Map<string, RemoteFile>();
  const codeless: RemoteFile[] = [];
  for (const r of remote) {
    const p = parseFileName(r.name)!;
    if (!p.code) codeless.push(r);
    else {
      const old = byCode.get(p.code);
      if (!old || ms(r.modified) > ms(old.modified)) byCode.set(p.code, r);
    }
  }
  const actions: SyncAction[] = [];
  const noteCodes = new Set(notes.map((n) => codeOf(n.id)));
  const vanished: string[] = [];

  for (const n of notes) {
    const r = byCode.get(codeOf(n.id));
    const m = meta[n.id];
    const deleted = isDeleted(n);
    if (!m) {
      if (deleted) continue; // never reached Drive, nothing to clean up
      actions.push(r ? { kind: "merge", noteId: n.id, remote: r } : { kind: "push", noteId: n.id });
      continue;
    }
    const localChanged = contentHash(n) !== m.hash;
    if (deleted) {
      if (!r) continue; // already gone from both sides
      const remoteChanged = ms(r.modified) - ms(m.remoteModified) > TOLERANCE_MS;
      actions.push(remoteChanged ? { kind: "pull", noteId: n.id, remote: r } : { kind: "trash-remote", noteId: n.id, driveId: r.id });
      continue;
    }
    if (!r) {
      if (localChanged) actions.push({ kind: "push", noteId: n.id });
      else vanished.push(n.id);
      continue;
    }
    const remoteChanged = ms(r.modified) - ms(m.remoteModified) > TOLERANCE_MS;
    const titleRenamed = driveFileName(n) !== r.name && !remoteChanged;
    if (localChanged && remoteChanged) actions.push({ kind: "merge", noteId: n.id, remote: r });
    else if (localChanged || titleRenamed) actions.push({ kind: "push", noteId: n.id, oldDriveId: r.name === driveFileName(n) ? undefined : r.id });
    else if (remoteChanged) actions.push({ kind: "pull", noteId: n.id, remote: r });
  }

  // Guard: a few notes missing from Drive is normal (deleted on the web). A flood is not.
  const synced = Object.keys(meta).length;
  const limit = Math.max(3, Math.ceil(synced * 0.3));
  let skippedDeletes = 0;
  if (vanished.length > limit) skippedDeletes = vanished.length;
  else for (const id of vanished) actions.push({ kind: "bin-local", noteId: id });

  for (const [code, r] of byCode) if (!noteCodes.has(code)) actions.push({ kind: "import", remote: r, originalIsHandMade: false });
  for (const r of codeless) actions.push({ kind: "import", remote: r, originalIsHandMade: true });
  return { actions, skippedDeletes, remoteCount: remote.length };
}

/** Both sides changed. The newest edit wins and the other is kept as a copy so nothing is lost. Equal content needs no copy. */
export function resolveBoth(
  local: NoteItem,
  remoteDoc: { title: string; text: string },
  remoteModified: string,
  now: Date = new Date(),
): { kind: "same" } | { kind: "remote-wins"; copy: NoteItem } | { kind: "local-wins"; copy: NoteItem } {
  if (contentHash(local) === contentHash({ title: remoteDoc.title, text: remoteDoc.text })) return { kind: "same" };
  const stamp = now.toISOString().slice(0, 16).replace("T", " ");
  const remoteNewer = ms(remoteModified) >= ms(lastChanged(local));
  if (remoteNewer) {
    return { kind: "remote-wins", copy: createNote({ title: `${noteTitle(local)} (phone copy ${stamp})`, text: local.text }, now) };
  }
  return { kind: "local-wins", copy: createNote({ title: `${remoteDoc.title} (Drive copy ${stamp})`, text: remoteDoc.text }, now) };
}

/** Oldest visible notes not touched for 30+ days, for the weekly review. */
export function oldNotes(notes: NoteItem[], now: Date, n: number): NoteItem[] {
  const cutoff = now.getTime() - 30 * 86_400_000;
  return visibleNotes(notes)
    .filter((x) => new Date(x.updatedAt ?? x.createdAt).getTime() < cutoff)
    .sort((a, b) => (a.updatedAt ?? a.createdAt).localeCompare(b.updatedAt ?? b.createdAt))
    .slice(0, n);
}
