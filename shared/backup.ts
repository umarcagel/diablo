/**
 * Diablo data model and the versioned backup format.
 *
 * Backup file (JSON, version 1):
 * {
 *   "format": "diablo-backup",
 *   "version": 1,
 *   "exportedAt": "<ISO timestamp>",
 *   "conversation": { "messages": [...], "archives": [[...], ...] },
 *   "memories": [...], "notes": [...], "tasks": [...]
 * }
 *
 * Every record carries an id and ISO timestamps; memories also carry
 * provenance (`source`, optional `origin` message id). Imports are validated
 * completely before anything is applied.
 */

import type { NbState } from "./notebooks";

export const BACKUP_FORMAT = "diablo-backup";
export const BACKUP_VERSION = 1;

export type MessageRole = "user" | "assistant";
export type MessageKind = "text" | "voice" | "tool" | "error" | "system";

export type StoredMessage = {
  id: string;
  role: MessageRole;
  text: string;
  createdAt: string;
  kind: MessageKind;
};

export type MemorySource = "user_command" | "agent" | "import";
export type MemoryLayer = "profile" | "long_term";

export type MemoryItem = {
  id: string;
  text: string;
  layer: MemoryLayer;
  source: MemorySource;
  /** Id of the conversation message that caused this memory, when known. */
  origin?: string;
  createdAt: string;
};

export type NoteItem = {
  id: string;
  text: string;
  createdAt: string;
  /** Added in 1.34.0. Older notes have none: the first line of the text is used as the title. */
  title?: string;
  updatedAt?: string;
  pinned?: boolean;
  /** When the note was moved to the recycle bin (it is removed for good after 30 days). */
  deletedAt?: string;
  /** Erased for good by the person. Hidden from the bin; removed after the next Drive sync has cleaned up the Drive copy. */
  erased?: boolean;
  /** Notebook id (see shared/notebooks.ts). Missing means the default notebook. */
  notebook?: string;
  tags?: string[];
  /** Hidden behind the phone's fingerprint or PIN; kept away from search, the assistant and the inbox. */
  locked?: boolean;
  /** Never leaves this phone: kept away from every AI, sharing, Drive sync and other devices. Still shown and editable here, and included in backups. */
  private?: boolean;
  /** Put away without deleting: out of the main list, kept in "Archived". */
  archivedAt?: string;
};

export type TaskItem = {
  id: string;
  title: string;
  done: boolean;
  due?: string;
  createdAt: string;
  completedAt?: string;
  /** Exact due day, YYYY-MM-DD (drives lead-up reminders). */
  dueDate?: string;
  dropped?: boolean;
  critical?: boolean;
  snoozeCount?: number;
  snoozedUntil?: string;
  /** Where the task came from: the user, or a suggestion they accepted. */
  source?: string;
};

export type BackupFile = {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  conversation: { messages: StoredMessage[]; archives: StoredMessage[][] };
  memories: MemoryItem[];
  notes: NoteItem[];
  tasks: TaskItem[];
  /** Saved chats (older backups have none). */
  chats?: SavedChat[];
  /** Notebooks, stacks and shortcuts (older backups have none). */
  notebooks?: NbState;
};

export type SavedChat = { id: string; title: string; messages: StoredMessage[] };

export const LIMITS = {
  messageText: Infinity, // no cut-off for what you write or what Diablo answers
  itemText: Infinity,
  noteText: Infinity, // notes have no length limit
  noteTitle: 2_000,
  maxMessages: 100_000,
  maxItems: 20_000,
};

let idCounter = 0;
/** Unique, sortable id. The counter prevents collisions inside one millisecond. */
export function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}${rand}`;
}

// ---------------------------------------------------------------------------
// Validation helpers

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isIso = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v));

class Errors {
  list: string[] = [];
  add(msg: string) {
    if (this.list.length < 12) this.list.push(msg);
    else if (this.list.length === 12) this.list.push("…and more problems");
  }
}

function readMessage(v: unknown, where: string, errs: Errors): StoredMessage | null {
  if (!isRec(v)) return errs.add(`${where}: not an object`), null;
  const { id, role, text, createdAt, kind } = v;
  if (typeof id !== "string" || !id || id.length > 100)
    return errs.add(`${where}: missing id`), null;
  if (role !== "user" && role !== "assistant")
    return errs.add(`${where}: role must be "user" or "assistant"`), null;
  if (typeof text !== "string" || text.length > LIMITS.messageText)
    return errs.add(`${where}: text missing or too long`), null;
  if (!isIso(createdAt)) return errs.add(`${where}: createdAt is not a timestamp`), null;
  const k: MessageKind =
    kind === "voice" || kind === "tool" || kind === "error" || kind === "system"
      ? kind
      : "text";
  return { id, role, text, createdAt, kind: k };
}

function readMemory(v: unknown, where: string, errs: Errors): MemoryItem | null {
  if (!isRec(v)) return errs.add(`${where}: not an object`), null;
  const { id, text, layer, source, origin, createdAt } = v;
  if (typeof id !== "string" || !id || id.length > 100)
    return errs.add(`${where}: missing id`), null;
  if (typeof text !== "string" || !text.trim() || text.length > LIMITS.itemText)
    return errs.add(`${where}: text missing or too long`), null;
  if (!isIso(createdAt)) return errs.add(`${where}: createdAt is not a timestamp`), null;
  return {
    id,
    text,
    layer: layer === "profile" ? "profile" : "long_term",
    // An imported memory keeps its own provenance when it is a known value,
    // otherwise it is marked as imported.
    source: source === "user_command" || source === "agent" ? source : "import",
    origin: typeof origin === "string" ? origin.slice(0, 100) : undefined,
    createdAt,
  };
}

function readNote(v: unknown, where: string, errs: Errors): NoteItem | null {
  if (!isRec(v)) return errs.add(`${where}: not an object`), null;
  const { id, text, createdAt, title, updatedAt, pinned, deletedAt, notebook, tags, locked, archivedAt } = v;
  if (typeof id !== "string" || !id || id.length > 100)
    return errs.add(`${where}: missing id`), null;
  const t = typeof title === "string" ? title.slice(0, LIMITS.noteTitle) : undefined;
  if (typeof text !== "string" || text.length > LIMITS.noteText || (!text.trim() && !t?.trim()))
    return errs.add(`${where}: text missing or too long`), null;
  if (!isIso(createdAt)) return errs.add(`${where}: createdAt is not a timestamp`), null;
  const out: NoteItem = { id, text, createdAt };
  if (t !== undefined) out.title = t;
  if (isIso(updatedAt)) out.updatedAt = updatedAt;
  if (pinned === true) out.pinned = true;
  if (isIso(deletedAt)) out.deletedAt = deletedAt;
  if (locked === true) out.locked = true;
  if (v.private === true) out.private = true;
  if (isIso(archivedAt)) out.archivedAt = archivedAt;
  if (typeof notebook === "string" && notebook && notebook.length <= 60) out.notebook = notebook;
  if (Array.isArray(tags)) {
    const t = tags.filter((x): x is string => typeof x === "string" && !!x.trim() && x.length <= 30).slice(0, 30);
    if (t.length) out.tags = t;
  }
  return out;
}
function readTask(v: unknown, where: string, errs: Errors): TaskItem | null {
  if (!isRec(v)) return errs.add(`${where}: not an object`), null;
  const { id, title, done, due, createdAt, completedAt, dueDate, dropped, critical, snoozeCount, snoozedUntil, source } = v;
  if (typeof id !== "string" || !id || id.length > 100)
    return errs.add(`${where}: missing id`), null;
  if (typeof title !== "string" || !title.trim() || title.length > 500)
    return errs.add(`${where}: title missing or too long`), null;
  if (typeof done !== "boolean") return errs.add(`${where}: done must be true/false`), null;
  if (!isIso(createdAt)) return errs.add(`${where}: createdAt is not a timestamp`), null;
  return {
    id,
    title,
    done,
    due: typeof due === "string" ? due.slice(0, 40) : undefined,
    createdAt,
    completedAt: isIso(completedAt) ? completedAt : undefined,
    dueDate: typeof dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dueDate : undefined,
    dropped: dropped === true ? true : undefined,
    critical: critical === true ? true : undefined,
    snoozeCount: typeof snoozeCount === "number" && snoozeCount >= 0 && snoozeCount < 1000 ? Math.floor(snoozeCount) : undefined,
    snoozedUntil: typeof snoozedUntil === "string" && /^\d{4}-\d{2}-\d{2}$/.test(snoozedUntil) ? snoozedUntil : undefined,
    source: typeof source === "string" ? source.slice(0, 40) : undefined,
  };
}

function readList<T>(
  raw: unknown,
  name: string,
  reader: (v: unknown, where: string, errs: Errors) => T | null,
  errs: Errors,
  max: number,
): T[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    errs.add(`${name}: must be a list`);
    return [];
  }
  if (raw.length > max) {
    errs.add(`${name}: too many entries (${raw.length})`);
    return [];
  }
  const out: T[] = [];
  raw.forEach((item, i) => {
    const r = reader(item, `${name}[${i}]`, errs);
    if (r) out.push(r);
  });
  return out;
}

/** Strictly parse a stored message list; returns null when anything is malformed. */
export function parseStoredMessages(raw: unknown): StoredMessage[] | null {
  if (!Array.isArray(raw)) return null;
  const errs = new Errors();
  const out: StoredMessage[] = [];
  raw.forEach((m, i) => {
    const r = readMessage(m, `messages[${i}]`, errs);
    if (r) out.push(r);
  });
  return errs.list.length ? null : out;
}

export function parseStoredList<T>(
  raw: unknown,
  kind: "memories" | "notes" | "tasks",
): T[] | null {
  if (!Array.isArray(raw)) return null;
  const errs = new Errors();
  const reader = (kind === "memories" ? readMemory : kind === "notes" ? readNote : readTask) as (
    v: unknown,
    where: string,
    errs: Errors,
  ) => T | null;
  const out: T[] = [];
  raw.forEach((m, i) => {
    const r = reader(m, `${kind}[${i}]`, errs);
    if (r) out.push(r);
  });
  return errs.list.length ? null : out;
}

export type ValidationResult =
  | { ok: true; backup: BackupFile }
  | { ok: false; errors: string[] };

/** Validate untrusted JSON (already parsed) as a Diablo backup. */
export function validateBackup(raw: unknown): ValidationResult {
  const errs = new Errors();
  if (!isRec(raw)) return { ok: false, errors: ["The file is not a Diablo backup."] };
  if (raw.format !== BACKUP_FORMAT)
    return { ok: false, errors: [`Not a Diablo backup (format must be "${BACKUP_FORMAT}").`] };
  if (typeof raw.version !== "number" || raw.version > BACKUP_VERSION || raw.version < 1)
    return {
      ok: false,
      errors: [
        `Unsupported backup version ${String(raw.version)}. This build reads version ${BACKUP_VERSION}.`,
      ],
    };

  const conv = isRec(raw.conversation) ? raw.conversation : {};
  const messages = readList(conv.messages, "conversation.messages", readMessage, errs, LIMITS.maxMessages);
  const archivesRaw = conv.archives;
  const archives: StoredMessage[][] = [];
  if (archivesRaw !== undefined) {
    if (!Array.isArray(archivesRaw)) errs.add("conversation.archives: must be a list");
    else
      archivesRaw.forEach((a, i) =>
        archives.push(
          readList(a, `conversation.archives[${i}]`, readMessage, errs, LIMITS.maxMessages),
        ),
      );
  }
  const memories = readList(raw.memories, "memories", readMemory, errs, LIMITS.maxItems);
  const notes = readList(raw.notes, "notes", readNote, errs, LIMITS.maxItems);
  const tasks = readList(raw.tasks, "tasks", readTask, errs, LIMITS.maxItems);
  // Checked when it is used (parseState in lib/storage/store.ts); kept as is here so this file needs nothing from notebooks.ts at run time.
  const nb = isRec(raw.notebooks) ? (raw.notebooks as unknown as NbState) : null;
  const chats: SavedChat[] = [];
  if (Array.isArray(raw.chats)) {
    raw.chats.slice(0, 500).forEach((c, i) => {
      if (!isRec(c) || typeof c.id !== "string" || !c.id || typeof c.title !== "string") return errs.add(`chats[${i}]: not a saved chat`);
      chats.push({ id: c.id, title: c.title.slice(0, 200), messages: readList(c.messages, `chats[${i}].messages`, readMessage, errs, LIMITS.maxMessages) });
    });
  }

  if (errs.list.length) return { ok: false, errors: errs.list };
  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: isIso(raw.exportedAt) ? raw.exportedAt : new Date().toISOString(),
      conversation: { messages, archives },
      memories,
      notes,
      tasks,
      ...(chats.length ? { chats } : {}),
      ...(nb ? { notebooks: nb } : {}),
    },
  };
}

export function parseBackupText(text: string): ValidationResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["That text is not valid JSON."] };
  }
  return validateBackup(raw);
}

/** Union by id; existing records win, so importing never overwrites local data. */
export function mergeById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const seen = new Set(existing.map((e) => e.id));
  const added = incoming.filter((i) => !seen.has(i.id));
  return [...existing, ...added];
}

export function sortByCreated<T extends { createdAt: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}
