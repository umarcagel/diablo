/**
 * How the Files category screens (Images, Videos, Audio, Documents ...) are laid out: grouped by date, as folder tiles, or as the
 * plain list. Pure code that only decides the arrangement (the files, their order and every action stay as they were).
 */
import { parentOf, type FileItem } from "./files";

export type ViewMode = "dates" | "folders" | "list";
export const MODES: ViewMode[] = ["dates", "folders", "list"];

/** Pictures open grouped by date; everything else opens as folder tiles. */
export const defaultMode = (kind: string): ViewMode => (kind === "image" ? "dates" : "folders");

export const modeLabel = (m: ViewMode): string => (m === "dates" ? "By date" : m === "folders" ? "By folder" : "List");
export const nextMode = (m: ViewMode): ViewMode => MODES[(MODES.indexOf(m) + 1) % MODES.length];

export type ModeMap = Record<string, ViewMode>;
export function cleanModes(raw: unknown): ModeMap {
  const out: ModeMap = {};
  if (raw && typeof raw === "object") for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (MODES.includes(v as ViewMode)) out[k] = v as ViewMode;
  return out;
}
export const modeFor = (map: ModeMap, kind: string): ViewMode => map[kind] ?? defaultMode(kind);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "Today", "Yesterday", "Dec 25", or "Dec 25, 2025" for another year. `ms` is a file's modified time in milliseconds. */
export function dateTitle(ms: number, now: Date = new Date()): string {
  const d = new Date(ms > 1e12 || ms === 0 ? ms : ms * 1000);
  const diff = Math.round((dayStart(now) - dayStart(d)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  const base = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base}, ${d.getFullYear()}`;
}

export type DateGroup = { key: string; title: string; items: FileItem[] };
/** Newest day first; newest file first inside a day. A file with no date goes in the last group. */
export function groupByDate(items: FileItem[], now: Date = new Date()): DateGroup[] {
  const groups = new Map<string, DateGroup>();
  const sorted = [...items].sort((a, b) => b.modified - a.modified);
  for (const i of sorted) {
    const title = i.modified > 0 ? dateTitle(i.modified, now) : "Earlier";
    const d = i.modified > 0 ? new Date(i.modified > 1e12 ? i.modified : i.modified * 1000) : null;
    const key = d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : "earlier";
    const g = groups.get(key);
    if (g) g.items.push(i); else groups.set(key, { key, title, items: [i] });
  }
  return [...groups.values()];
}

export type Album = { path: string; name: string; count: number; cover: FileItem; items: FileItem[] };
export const folderName = (path: string): string => parentOf(path).split("/").filter(Boolean).pop() || "Phone";
/** One tile per folder, the folder with the newest file first. The cover is that newest file. */
export function groupByFolder(items: FileItem[]): Album[] {
  const by = new Map<string, FileItem[]>();
  for (const i of items) {
    if (i.dir) continue;
    const p = parentOf(i.path);
    const list = by.get(p);
    if (list) list.push(i); else by.set(p, [i]);
  }
  const albums: Album[] = [];
  for (const [path, list] of by) {
    list.sort((a, b) => b.modified - a.modified);
    albums.push({ path, name: folderName(list[0].path), count: list.length, cover: list[0], items: list });
  }
  return albums.sort((a, b) => b.cover.modified - a.cover.modified || a.name.localeCompare(b.name));
}

export type GridRow<T> = { type: "head"; key: string; title: string; count: number } | { type: "row"; key: string; items: T[] };
export function chunk<T>(items: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += Math.max(1, n)) out.push(items.slice(i, i + Math.max(1, n)));
  return out;
}
/** Date groups as a flat list of heading and thumbnail rows (so the screen can virtualise it). */
export function dateRows(groups: DateGroup[], cols: number): GridRow<FileItem>[] {
  const out: GridRow<FileItem>[] = [];
  for (const g of groups) {
    out.push({ type: "head", key: `h-${g.key}`, title: g.title, count: g.items.length });
    chunk(g.items, cols).forEach((items, n) => out.push({ type: "row", key: `${g.key}-${n}`, items }));
  }
  return out;
}
export function albumRows(albums: Album[], cols: number): GridRow<Album>[] {
  return chunk(albums, cols).map((items, n) => ({ type: "row" as const, key: `a-${n}-${items[0].path}`, items }));
}

/** The files of one folder tile. */
export const inAlbum = (items: FileItem[], path: string): FileItem[] => items.filter((i) => !i.dir && parentOf(i.path) === path);
