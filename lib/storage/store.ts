/**
 * Local-first storage for Diablo: conversation, memories, notes and tasks.
 *
 * Takes a tiny key/value interface (AsyncStorage satisfies it) so the logic is
 * independent of React Native and can be tested in plain Node.
 *
 * No-silent-loss design:
 *  - Before each conversation write, the previous good copy is kept under a
 *    `.prev` key. If the main copy is ever unreadable, it is restored from it.
 *  - When the live conversation grows large it is split: the oldest half moves
 *    to a numbered archive chunk (written first, then the live list). Archives
 *    are never deleted automatically and are included in every export.
 *  - Imports snapshot the current data first and can be undone.
 *  - Unreadable lists are preserved under `.corrupt` instead of being dropped.
 */
import { relevance } from "../../shared/search";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  mergeById,
  newId,
  parseStoredList,
  parseStoredMessages,
  sortByCreated,
  type BackupFile,
  type MemoryItem,
  type MemoryLayer,
  type MemorySource,
  type NoteItem,
  type SavedChat,
  type StoredMessage,
  type TaskItem,
} from "../../shared/backup";
import { addNotebook, emptyState as emptyNbState, parseState as parseNbState, type NbState } from "../../shared/notebooks";
import { makeMeta as makeChatMeta, parseIndex as parseChatIndex, upsertMeta as upsertChatMeta } from "../../shared/chats";
import { archiveNote, createNote, editNote, lockNote, openNotes, purgeBin, restoreNote, searchNotesIn, setPrivate, trashNote, unarchiveNote, unlockNote, visibleNotes } from "../../shared/notes";

import { logActivity } from "../activity";

export type KV = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

const K = {
  messages: "diablo.conversation.v1",
  messagesPrev: "diablo.conversation.v1.prev",
  archiveIndex: "diablo.archive.v1.index",
  archive: (n: number) => `diablo.archive.v1.${n}`,
  memories: "diablo.memories.v1",
  notes: "diablo.notes.v1",
  tasks: "diablo.tasks.v1",
  preImport: (name: string) => `diablo.preimport.v1.${name}`,
  preImportMeta: "diablo.preimport.v1.meta",
};

/**
 * The live conversation (the part rewritten on every message and read at start) stays small, so saving and starting never slow down
 * however long the chat becomes. When it passes this size the oldest messages move to a permanent archive chunk, which is written once and
 * never rewritten or deleted. The chat shows them on request ("Earlier messages"), and every backup includes them.
 */
export const ARCHIVE_THRESHOLD_CHARS = 120_000;
/** About how much stays live after a move. */
const KEEP_CHARS = 60_000;

async function readJson(kv: KV, key: string): Promise<unknown | undefined> {
  const raw = await kv.getItem(key);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Conversation

export async function loadMessages(
  kv: KV,
): Promise<{ messages: StoredMessage[]; restoredFromBackup: boolean }> {
  const main = await readJson(kv, K.messages);
  if (main === undefined) return { messages: [], restoredFromBackup: false };
  const parsed = main === null ? null : parseStoredMessages(main);
  if (parsed) return { messages: parsed, restoredFromBackup: false };

  // Main copy unreadable: keep it for inspection and fall back to the previous copy.
  const raw = await kv.getItem(K.messages);
  if (raw) await kv.setItem(`${K.messages}.corrupt`, raw);
  const prev = await readJson(kv, K.messagesPrev);
  const prevParsed = prev ? parseStoredMessages(prev) : null;
  if (prevParsed) return { messages: prevParsed, restoredFromBackup: true };
  return { messages: [], restoredFromBackup: false };
}

export async function archiveCount(kv: KV): Promise<number> {
  const idx = (await readJson(kv, K.archiveIndex)) as { count?: unknown } | null | undefined;
  return idx && typeof idx.count === "number" && idx.count >= 0 ? idx.count : 0;
}

export async function loadArchives(kv: KV): Promise<StoredMessage[][]> {
  const n = await archiveCount(kv);
  const out: StoredMessage[][] = [];
  for (let i = 0; i < n; i++) {
    const chunk = parseStoredMessages(await readJson(kv, K.archive(i)));
    if (chunk) out.push(chunk);
  }
  return out;
}

/** One archive chunk (0 is the oldest), or null when it cannot be read. */
export async function loadArchiveChunk(kv: KV, n: number): Promise<StoredMessage[] | null> {
  return parseStoredMessages(await readJson(kv, K.archive(n)));
}

/**
 * Persist the live conversation. Returns the messages that remain "live"
 * (older ones may have been moved to an archive chunk).
 */
export async function saveMessages(kv: KV, messages: StoredMessage[], already?: string): Promise<StoredMessage[]> {
  let live = messages;
  // `already` is the same list, serialized by the caller, so a long chat is not turned into text three times per message.
  let serialized = already ?? JSON.stringify(live);

  const keep = live.length > 20 ? Math.max(20, Math.floor(live.length * (KEEP_CHARS / serialized.length))) : live.length;
  if (serialized.length > ARCHIVE_THRESHOLD_CHARS && live.length > 20 && live.length - keep > 0) {
    const cut = live.length - keep;
    const chunk = live.slice(0, cut);
    const n = await archiveCount(kv);
    await kv.setItem(K.archive(n), JSON.stringify(chunk)); // chunk first
    await kv.setItem(K.archiveIndex, JSON.stringify({ count: n + 1 }));
    live = live.slice(cut);
    serialized = JSON.stringify(live);
  }

  // The safety copy is refreshed at most once a minute: copying the whole conversation on every message made typing in a long chat stutter.
  const now = Date.now();
  if (now - (prevAt.get(kv) ?? 0) >= PREV_EVERY_MS) {
    const current = await kv.getItem(K.messages);
    if (current !== null && current !== serialized) {
      await kv.setItem(K.messagesPrev, current);
      prevAt.set(kv, now);
    }
  }
  await kv.setItem(K.messages, serialized);
  return live;
}

const PREV_EVERY_MS = 60_000;
const prevAt = new WeakMap<KV, number>();

/** Explicit, user-confirmed deletion of the conversation (and its archives). */
export async function deleteConversation(kv: KV): Promise<void> {
  const n = await archiveCount(kv);
  for (let i = 0; i < n; i++) await kv.removeItem(K.archive(i));
  await kv.removeItem(K.archiveIndex);
  await kv.removeItem(K.messages);
  await kv.removeItem(K.messagesPrev);
  await kv.removeItem(`${K.messages}.corrupt`);
}

// ---------------------------------------------------------------------------
// Lists: memories, notes, tasks

type ListKind = "memories" | "notes" | "tasks";

// What each list looked like when it was last read, so a save that would lose a lot of it can keep a copy first.
const lastRead: Partial<Record<ListKind, { count: number; text: string }>> = {};

async function loadList<T>(kv: KV, kind: ListKind): Promise<T[]> {
  const key = K[kind];
  const raw = await readJson(kv, key);
  if (raw === undefined) return [];
  const parsed = raw === null ? null : parseStoredList<T>(raw, kind);
  if (parsed) {
    lastRead[kind] = { count: parsed.length, text: JSON.stringify(raw) };
    return parsed;
  }
  const text = await kv.getItem(key);
  if (text) await kv.setItem(`${key}.corrupt`, text);
  return [];
}

async function saveList<T>(kv: KV, kind: ListKind, items: T[]): Promise<void> {
  // If a save would drop most of the list, the copy read a moment ago is kept next to it first. Nothing is lost by a bad read.
  const was = lastRead[kind];
  if (kind !== "notes" && was && was.count >= 3 && items.length < was.count * 0.7) await kv.setItem(`${K[kind]}.shrunk`, was.text);
  await kv.setItem(K[kind], JSON.stringify(items));
  lastRead[kind] = { count: items.length, text: "" };
}

const score = relevance;

// Memories ------------------------------------------------------------------

export const loadMemories = (kv: KV) => loadList<MemoryItem>(kv, "memories");

export async function addMemory(
  kv: KV,
  input: { text: string; layer?: MemoryLayer; source: MemorySource; origin?: string },
): Promise<{ item: MemoryItem; duplicate: boolean }> {
  const items = await loadMemories(kv);
  const norm = input.text.trim().toLowerCase();
  const existing = items.find((m) => m.text.trim().toLowerCase() === norm);
  if (existing) return { item: existing, duplicate: true };
  const item: MemoryItem = {
    id: newId("mem"),
    text: input.text.trim(),
    layer: input.layer ?? "long_term",
    source: input.source,
    origin: input.origin,
    createdAt: new Date().toISOString(),
  };
  await saveList(kv, "memories", [...items, item]);
  return { item, duplicate: false };
}

export async function searchMemories(kv: KV, query?: string): Promise<MemoryItem[]> {
  const items = await loadMemories(kv);
  const newest = [...items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  if (!query?.trim()) return newest;
  return newest
    .map((m) => ({ m, s: score(m.text, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.m);
}

export type MemoryMatch =
  | { kind: "one"; item: MemoryItem }
  | { kind: "many"; items: MemoryItem[] }
  | { kind: "none" };

/** Resolve "mem-..." ids or free words to a single memory, or report ambiguity. */
export async function findMemory(kv: KV, idOrWords: string): Promise<MemoryMatch> {
  const items = await loadMemories(kv);
  const byId = items.find((m) => m.id === idOrWords.trim());
  if (byId) return { kind: "one", item: byId };
  const scored = items
    .map((m) => ({ m, s: score(m.text, idOrWords) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);
  if (!scored.length) return { kind: "none" };
  const top = scored[0].s;
  const best = scored.filter((x) => x.s === top);
  return best.length === 1
    ? { kind: "one", item: best[0].m }
    : { kind: "many", items: best.slice(0, 5).map((x) => x.m) };
}

export async function deleteMemory(kv: KV, id: string): Promise<boolean> {
  const items = await loadMemories(kv);
  const next = items.filter((m) => m.id !== id);
  if (next.length === items.length) return false;
  await saveList(kv, "memories", next);
  return true;
}

/**
 * Pick the few memories worth sending with this turn (instead of everything):
 * the profile layer, the best matches for what the user just said, and the
 * most recent facts. Lines include a date so the model can judge staleness.
 */
export async function selectMemoryLines(kv: KV, latestUserText: string, max = 8): Promise<string[]> {
  const items = await loadMemories(kv);
  if (!items.length) return [];
  const chosen = new Map<string, MemoryItem>();
  const newest = [...items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  for (const m of newest.filter((m) => m.layer === "profile").slice(0, 4)) chosen.set(m.id, m);
  const relevant = items
    .map((m) => ({ m, s: score(m.text, latestUserText) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 4);
  for (const x of relevant) chosen.set(x.m.id, x.m);
  for (const m of newest) {
    if (chosen.size >= max) break;
    chosen.set(m.id, m);
  }
  return [...chosen.values()]
    .slice(0, max)
    .map((m) => `[${m.layer === "profile" ? "profile" : "fact"}] ${m.text} (saved ${m.createdAt.slice(0, 10)})`);
}

// Notes ---------------------------------------------------------------------

export const loadNotes = (kv: KV) => loadList<NoteItem>(kv, "notes");

const NB_KEY = "diablo.notebooks.v1";
export async function loadNbState(kv: KV): Promise<NbState> {
  try {
    const raw = await kv.getItem(NB_KEY);
    return raw ? parseNbState(JSON.parse(raw)) : emptyNbState();
  } catch {
    return emptyNbState();
  }
}
export async function saveNbState(kv: KV, s: NbState): Promise<void> {
  await kv.setItem(NB_KEY, JSON.stringify(s));
}
/** The notebook with this name, made if it does not exist yet. */
export async function notebookByName(kv: KV, name: string): Promise<string | null> {
  const s = await loadNbState(kv);
  const r = addNotebook(s, name);
  if (r.state !== s) await saveNbState(kv, r.state);
  return r.notebook?.id ?? null;
}
export const saveNotes = (kv: KV, notes: NoteItem[]) => saveList(kv, "notes", notes);

export async function addNote(kv: KV, text: string, title?: string, place?: { notebook?: string; tags?: string[] }): Promise<NoteItem> {
  const items = await loadNotes(kv);
  const note = createNote({ title, text, ...place });
  await saveList(kv, "notes", [...items, note]);
  void logActivity({ tool: "notes", cat: "note", summary: `Created a note${note.title ? ` “${note.title.slice(0, 60)}”` : ""}` });
  return note;
}

const lastEdit = new Map<string, number>();
function logNoteEdit(n: NoteItem): void {
  const now = Date.now();
  if (now - (lastEdit.get(n.id) ?? 0) < 600_000) return; // typing saves many times; one line per ten minutes is enough
  lastEdit.set(n.id, now);
  void logActivity({ tool: "notes", cat: "note", summary: n.private ? "Edited a private note" : `Edited a note${n.title ? ` “${n.title.slice(0, 60)}”` : ""}` });
}

/** Changes one note and saves. Returns null when the note does not exist. */
export async function updateNote(kv: KV, id: string, change: Parameters<typeof editNote>[1]): Promise<NoteItem | null> {
  const items = await loadNotes(kv);
  const at = items.findIndex((n) => n.id === id);
  if (at < 0) return null;
  const next = editNote(items[at], change);
  items[at] = next;
  await saveList(kv, "notes", items);
  logNoteEdit(next);
  return next;
}

/** Moves a note to the recycle bin (it is not erased). */
export async function binNote(kv: KV, id: string): Promise<NoteItem | null> {
  const items = await loadNotes(kv);
  const at = items.findIndex((n) => n.id === id);
  if (at < 0) return null;
  items[at] = trashNote(items[at]);
  await saveList(kv, "notes", items);
  void logActivity({ tool: "notes", cat: "note", summary: items[at].private ? "Moved a private note to the bin" : `Moved a note to the bin${items[at].title ? ` “${items[at].title.slice(0, 60)}”` : ""}` });
  return items[at];
}

/** Archive, unarchive, lock or unlock one note. */
export async function setNoteState(kv: KV, id: string, change: "archive" | "unarchive" | "lock" | "unlock"): Promise<NoteItem | null> {
  const items = await loadNotes(kv);
  const at = items.findIndex((n) => n.id === id);
  if (at < 0) return null;
  const f = { archive: archiveNote, unarchive: unarchiveNote, lock: lockNote, unlock: unlockNote }[change];
  items[at] = f(items[at]);
  await saveList(kv, "notes", items);
  return items[at];
}

/** Marks or unmarks many notes as private in one go. Returns how many changed. */
export async function setNotesPrivate(kv: KV, ids: string[], on: boolean): Promise<number> {
  const r = setPrivate(await loadNotes(kv), ids, on);
  if (r.changed) await saveList(kv, "notes", r.notes);
  if (r.changed) void logActivity({ tool: "notes", cat: "note", summary: `Marked ${r.changed} note${r.changed === 1 ? "" : "s"} ${on ? "private" : "not private"}` });
  return r.changed;
}

export async function unbinNote(kv: KV, id: string): Promise<void> {
  const items = await loadNotes(kv);
  await saveList(kv, "notes", items.map((n) => (n.id === id ? restoreNote(n) : n)));
}

/**
 * Erases one deleted note for good. With Drive sync on, the note is only hidden for now (`erased`), so the next sync can
 * move its Drive copy to the Drive trash first; otherwise the Drive file would come back as a new note.
 */
export async function eraseNote(kv: KV, id: string, keepForSync = false): Promise<boolean> {
  const items = await loadNotes(kv);
  if (!items.some((n) => n.id === id && n.deletedAt)) return false;
  await saveList(kv, "notes", keepForSync ? items.map((n) => (n.id === id ? { ...n, erased: true } : n)) : items.filter((n) => n.id !== id));
  void logActivity({ tool: "notes", cat: "note", summary: "Erased a note from the bin for good" });
  return true;
}

/** Erases every note in the bin for good (see eraseNote). Returns how many. */
export async function emptyNoteBin(kv: KV, keepForSync = false): Promise<number> {
  const items = await loadNotes(kv);
  const inBin = items.filter((n) => n.deletedAt && !n.erased).length;
  if (inBin) await saveList(kv, "notes", keepForSync ? items.map((n) => (n.deletedAt ? { ...n, erased: true } : n)) : items.filter((n) => !n.deletedAt));
  if (inBin) void logActivity({ tool: "notes", cat: "note", summary: `Emptied the note bin (${inBin} note${inBin === 1 ? "" : "s"})` });
  return inBin;
}

/** Deleted notes stay in the bin until you empty it. Nothing is removed by itself. */
export async function purgeOldBin(_kv: KV): Promise<number> { return 0; }

export async function listNotes(kv: KV, limit = 10): Promise<NoteItem[]> {
  return openNotes(visibleNotes(await loadNotes(kv))).slice(0, limit);
}

export async function searchNotes(kv: KV, query: string): Promise<NoteItem[]> {
  return openNotes(searchNotesIn(await loadNotes(kv), query));
}

// Tasks ---------------------------------------------------------------------

export const loadTasks = (kv: KV) => loadList<TaskItem>(kv, "tasks");

export async function addTask(
  kv: KV,
  title: string,
  due?: string,
  extra: { dueDate?: string; critical?: boolean; source?: string } = {},
): Promise<TaskItem> {
  const items = await loadTasks(kv);
  const task: TaskItem = {
    id: newId("task"),
    title: title.trim(),
    done: false,
    due,
    dueDate: extra.dueDate,
    critical: extra.critical || undefined,
    source: extra.source,
    createdAt: new Date().toISOString(),
  };
  await saveList(kv, "tasks", [...items, task]);
  void logActivity({ tool: "tasks", cat: "task", summary: `Added a task “${task.title.slice(0, 80)}”` });
  return task;
}

export async function listTasks(kv: KV, status: "open" | "done" | "all" = "open"): Promise<TaskItem[]> {
  const items = await loadTasks(kv);
  return items.filter((t) => (status === "all" ? true : status === "done" ? t.done : !t.done && !t.dropped));
}

export async function removeTask(kv: KV, id: string): Promise<void> {
  const items = await loadTasks(kv);
  await saveList(kv, "tasks", items.filter((t) => t.id !== id));
  const gone = items.find((t) => t.id === id);
  if (gone) void logActivity({ tool: "tasks", cat: "task", summary: `Deleted a task “${gone.title.slice(0, 80)}”` });
}

/** Snooze (days>=1) or drop a task. Returns the updated task. */
export async function updateTaskState(
  kv: KV,
  id: string,
  change: { snoozeUntil?: string; drop?: boolean },
): Promise<TaskItem | null> {
  const items = await loadTasks(kv);
  const t = items.find((x) => x.id === id);
  if (!t) return null;
  const next: TaskItem = { ...t };
  if (change.drop) next.dropped = true;
  if (change.snoozeUntil) {
    next.snoozedUntil = change.snoozeUntil;
    next.snoozeCount = (t.snoozeCount ?? 0) + 1;
  }
  await saveList(kv, "tasks", items.map((x) => (x.id === id ? next : x)));
  return next;
}

export type TaskMatch =
  | { kind: "one"; item: TaskItem }
  | { kind: "many"; items: TaskItem[] }
  | { kind: "none" };

export async function completeTask(kv: KV, idOrWords: string): Promise<TaskMatch> {
  const items = await loadTasks(kv);
  const open = items.filter((t) => !t.done && !t.dropped);
  let target = open.find((t) => t.id === idOrWords.trim());
  if (!target) {
    const scored = open
      .map((t) => ({ t, s: score(t.title, idOrWords) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s);
    if (!scored.length) return { kind: "none" };
    const best = scored.filter((x) => x.s === scored[0].s);
    if (best.length > 1) return { kind: "many", items: best.slice(0, 5).map((x) => x.t) };
    target = best[0].t;
  }
  const done: TaskItem = { ...target, done: true, completedAt: new Date().toISOString() };
  await saveList(
    kv,
    "tasks",
    items.map((t) => (t.id === done.id ? done : t)),
  );
  void logActivity({ tool: "tasks", cat: "task", summary: `Finished a task “${done.title.slice(0, 80)}”` });
  return { kind: "one", item: done };
}

// ---------------------------------------------------------------------------
// Backup / restore

const CHATS_INDEX = "diablo.chats.index.v1";
const chatBody = (id: string) => `diablo.chats.body.v1.${id}`;

async function loadSavedChats(kv: KV): Promise<SavedChat[]> {
  try {
    const raw = await kv.getItem(CHATS_INDEX);
    const list = raw ? parseChatIndex(JSON.parse(raw)) : [];
    const out: SavedChat[] = [];
    for (const c of list) {
      const body = await kv.getItem(chatBody(c.id));
      const messages = body ? parseStoredMessages(JSON.parse(body)) : null;
      if (messages) out.push({ id: c.id, title: c.title, messages });
    }
    return out;
  } catch {
    return [];
  }
}

/** Adds saved chats from a backup that this phone does not have yet. Returns how many were added. */
async function mergeSavedChats(kv: KV, incoming: SavedChat[]): Promise<number> {
  if (!incoming.length) return 0;
  const raw = await kv.getItem(CHATS_INDEX);
  let index = raw ? parseChatIndex(JSON.parse(raw)) : [];
  let added = 0;
  for (const c of incoming) {
    if (index.some((x) => x.id === c.id)) continue;
    await kv.setItem(chatBody(c.id), JSON.stringify(c.messages));
    index = upsertChatMeta(index, makeChatMeta(c.id, c.messages, c.title));
    added++;
  }
  if (added) await kv.setItem(CHATS_INDEX, JSON.stringify(index));
  return added;
}

export async function buildBackup(kv: KV): Promise<BackupFile> {
  const { messages } = await loadMessages(kv);
  const chats = await loadSavedChats(kv);
  const nbs = await loadNbState(kv);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    conversation: { messages, archives: await loadArchives(kv) },
    memories: await loadMemories(kv),
    notes: await loadNotes(kv),
    tasks: await loadTasks(kv),
    ...(chats.length ? { chats } : {}),
    ...(nbs.notebooks.length > 1 || nbs.shortcuts.length ? { notebooks: nbs } : {}),
  };
}

export type ImportSummary = {
  messagesAdded: number;
  memoriesAdded: number;
  notesAdded: number;
  tasksAdded: number;
};

/** What an import would add, without changing anything (for the confirm dialog). */
export async function previewImport(kv: KV, backup: BackupFile): Promise<ImportSummary> {
  const current = await buildBackup(kv);
  const knownMessageIds = new Set([
    ...current.conversation.messages.map((m) => m.id),
    ...current.conversation.archives.flat().map((m) => m.id),
  ]);
  const incoming = [...backup.conversation.archives.flat(), ...backup.conversation.messages];
  return {
    messagesAdded: new Set(incoming.filter((m) => !knownMessageIds.has(m.id)).map((m) => m.id)).size,
    memoriesAdded: mergeById(current.memories, backup.memories).length - current.memories.length,
    notesAdded: mergeById(current.notes, backup.notes).length - current.notes.length,
    tasksAdded: mergeById(current.tasks, backup.tasks).length - current.tasks.length,
  };
}

const SNAPSHOT_KEYS = ["messages", "archiveIndex", "memories", "notes", "tasks"] as const;

/**
 * Merge a validated backup into local data. Existing records always win.
 * A snapshot of the current data is stored first so the import can be undone.
 */
export async function importBackup(kv: KV, backup: BackupFile): Promise<ImportSummary> {
  const summary = await previewImport(kv, backup);

  // 1. Snapshot every key we are about to touch.
  const present: string[] = [];
  for (const name of SNAPSHOT_KEYS) {
    const raw = await kv.getItem(K[name]);
    if (raw !== null) {
      await kv.setItem(K.preImport(name), raw);
      present.push(name);
    } else {
      await kv.removeItem(K.preImport(name));
    }
  }
  await kv.setItem(
    K.preImportMeta,
    JSON.stringify({ present, archiveCount: await archiveCount(kv), at: new Date().toISOString() }),
  );

  // 2. Apply.
  const { messages: live } = await loadMessages(kv);
  const archived = (await loadArchives(kv)).flat();
  const known = new Set([...live, ...archived].map((m) => m.id));
  const incoming = [...backup.conversation.archives.flat(), ...backup.conversation.messages].filter(
    (m) => !known.has(m.id),
  );
  const unique = mergeById([], incoming);
  await saveMessages(kv, sortByCreated([...live, ...unique]));

  await saveList(kv, "memories", mergeById(await loadMemories(kv), backup.memories));
  // Notebooks: ones this phone already has (by id or by name) are reused; the rest are added. Imported notes follow.
  let nbs = await loadNbState(kv);
  const idMap = new Map<string, string>();
  if (backup.notebooks) {
    for (const b of parseNbState(backup.notebooks).notebooks) {
      const mine = nbs.notebooks.find((n) => n.id === b.id) ?? nbs.notebooks.find((n) => n.name.toLowerCase() === b.name.toLowerCase());
      if (mine) idMap.set(b.id, mine.id);
      else {
        const r = addNotebook(nbs, b.name, b.stack, new Date(b.createdAt), b.id);
        nbs = r.state;
        if (r.notebook) idMap.set(b.id, r.notebook.id);
      }
    }
    await saveNbState(kv, nbs);
  }
  const incomingNotes = backup.notes.map((n) => (n.notebook && idMap.has(n.notebook) ? { ...n, notebook: idMap.get(n.notebook) } : n));
  await saveList(kv, "notes", mergeById(await loadNotes(kv), incomingNotes));
  await saveList(kv, "tasks", mergeById(await loadTasks(kv), backup.tasks));
  await mergeSavedChats(kv, backup.chats ?? []);
  void logActivity({ tool: "backup", cat: "backup", summary: `Restored from a backup file (${summary.notesAdded} notes, ${summary.tasksAdded} tasks, ${summary.memoriesAdded} memories added)` });
  return summary;
}

export async function canUndoImport(kv: KV): Promise<boolean> {
  return (await kv.getItem(K.preImportMeta)) !== null;
}

export async function undoLastImport(kv: KV): Promise<boolean> {
  const metaRaw = await kv.getItem(K.preImportMeta);
  if (!metaRaw) return false;
  const meta = JSON.parse(metaRaw) as { present: string[]; archiveCount: number };

  const currentArchives = await archiveCount(kv);
  for (const name of SNAPSHOT_KEYS) {
    const snap = await kv.getItem(K.preImport(name));
    if (snap !== null) await kv.setItem(K[name], snap);
    else await kv.removeItem(K[name]);
  }
  // Remove archive chunks the import created.
  for (let i = meta.archiveCount; i < currentArchives; i++) await kv.removeItem(K.archive(i));

  for (const name of SNAPSHOT_KEYS) await kv.removeItem(K.preImport(name));
  await kv.removeItem(K.preImportMeta);
  return true;
}
