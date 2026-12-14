import type { NoteItem } from "./backup";
import { isDeleted, lastChanged, noteTitle } from "./notes";

export type NoteSort = "updated" | "created" | "title";
export type TextSize = "normal" | "large" | "xlarge";
export type NotesPrefs = { sort: NoteSort; snippets: boolean; textSize: TextSize; editProtect: boolean };

export const DEFAULT_PREFS: NotesPrefs = { sort: "updated", snippets: true, textSize: "normal", editProtect: false };
export const TEXT_PX: Record<TextSize, number> = { normal: 16, large: 19, xlarge: 23 };
export const SORTS: { id: NoteSort; label: string }[] = [
  { id: "updated", label: "Date updated" },
  { id: "created", label: "Date created" },
  { id: "title", label: "Title" },
];
export const SIZES: { id: TextSize; label: string }[] = [
  { id: "normal", label: "Normal" },
  { id: "large", label: "Large" },
  { id: "xlarge", label: "Extra large" },
];

export function parsePrefs(raw: unknown): NotesPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    sort: r.sort === "created" || r.sort === "title" ? r.sort : "updated",
    snippets: r.snippets !== false,
    textSize: r.textSize === "large" || r.textSize === "xlarge" ? r.textSize : "normal",
    editProtect: r.editProtect === true,
  };
}

const ms = (s: string) => Date.parse(s) || 0;

/** Pinned notes first, then the chosen order. */
export function sortedNotes(notes: NoteItem[], sort: NoteSort): NoteItem[] {
  const list = notes.filter((n) => !isDeleted(n) && !n.archivedAt);
  const by =
    sort === "created" ? (a: NoteItem, b: NoteItem) => ms(b.createdAt) - ms(a.createdAt)
    : sort === "title" ? (a: NoteItem, b: NoteItem) => noteTitle(a).localeCompare(noteTitle(b), undefined, { sensitivity: "base" })
    : (a: NoteItem, b: NoteItem) => ms(lastChanged(b)) - ms(lastChanged(a));
  return list.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || by(a, b));
}
