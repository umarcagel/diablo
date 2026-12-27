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

export type GallerySort = "date" | "size" | "name";
const byNewest = (a: FileItem, b: FileItem) => b.modified - a.modified;
const fileOrder = (sort: GallerySort) => (a: FileItem, b: FileItem) => (sort === "size" ? b.size - a.size : sort === "name" ? a.name.localeCompare(b.name, undefined, { numeric: true }) : byNewest(a, b));

export type DateGroup = { key: string; title: string; items: FileItem[] };
/** Newest day first (oldest first when `reverse`); inside a day the files follow `sort`. A file with no date goes in the last group. */
export function groupByDate(items: FileItem[], now: Date = new Date(), sort: GallerySort = "date", reverse = false): DateGroup[] {
  const groups = new Map<string, DateGroup>();
  const sorted = [...items].sort(byNewest);
  for (const i of sorted) {
    const title = i.modified > 0 ? dateTitle(i.modified, now) : "Earlier";
    const d = i.modified > 0 ? new Date(i.modified > 1e12 ? i.modified : i.modified * 1000) : null;
    const key = d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : "earlier";
    const g = groups.get(key);
    if (g) g.items.push(i); else groups.set(key, { key, title, items: [i] });
  }
  const out = [...groups.values()];
  for (const g of out) g.items.sort(fileOrder(sort));
  if (reverse) {
    out.reverse();
    for (const g of out) g.items.reverse();
  }
  return out;
}

export type Album = { path: string; name: string; count: number; bytes: number; /** Files changed in the last 2 days. */ fresh: number; pinned: boolean; cover: FileItem; items: FileItem[] };
const FRESH_MS = 2 * 86_400_000;
export const folderName = (path: string): string => parentOf(path).split("/").filter(Boolean).pop() || "Phone";
/** One tile per folder. Pinned folders come first; then by newest file, by total size or by name (reversed when asked). The cover is the folder's newest file. */
export function groupByFolder(items: FileItem[], o: { sort?: GallerySort; reverse?: boolean; pinned?: string[]; now?: number } = {}): Album[] {
  const by = new Map<string, FileItem[]>();
  for (const i of items) {
    if (i.dir) continue;
    const p = parentOf(i.path);
    const list = by.get(p);
    if (list) list.push(i); else by.set(p, [i]);
  }
  const now = o.now ?? Date.now();
  const pins = new Set(o.pinned ?? []);
  const albums: Album[] = [];
  for (const [path, list] of by) {
    list.sort(byNewest);
    const ms = (x: FileItem) => (x.modified > 1e12 ? x.modified : x.modified * 1000);
    albums.push({ path, name: folderName(list[0].path), count: list.length, bytes: list.reduce((a, x) => a + x.size, 0), fresh: list.filter((x) => x.modified > 0 && now - ms(x) < FRESH_MS).length, pinned: pins.has(path), cover: list[0], items: list.sort(fileOrder(o.sort ?? "date")) });
  }
  const order = (a: Album, b: Album) => (o.sort === "size" ? b.bytes - a.bytes : o.sort === "name" ? a.name.localeCompare(b.name, undefined, { numeric: true }) : byNewest(a.cover, b.cover) || a.name.localeCompare(b.name));
  albums.sort(order);
  if (o.reverse) albums.reverse();
  return [...albums.filter((a) => a.pinned), ...albums.filter((a) => !a.pinned)];
}

export type GridRow<T> = { type: "head"; key: string; title: string; count: number; files: FileItem[] } | { type: "row"; key: string; items: T[] };
export function chunk<T>(items: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += Math.max(1, n)) out.push(items.slice(i, i + Math.max(1, n)));
  return out;
}
/** Date groups as a flat list of heading and thumbnail rows (so the screen can virtualise it). */
export function dateRows(groups: DateGroup[], cols: number): GridRow<FileItem>[] {
  const out: GridRow<FileItem>[] = [];
  for (const g of groups) {
    out.push({ type: "head", key: `h-${g.key}`, title: g.title, count: g.items.length, files: g.items });
    chunk(g.items, cols).forEach((items, n) => out.push({ type: "row", key: `${g.key}-${n}`, items }));
  }
  return out;
}
export function albumRows(albums: Album[], cols: number): GridRow<Album>[] {
  return chunk(albums, cols).map((items, n) => ({ type: "row" as const, key: `a-${n}-${items[0].path}`, items }));
}

/** The files of one folder tile. */
export const inAlbum = (items: FileItem[], path: string): FileItem[] => items.filter((i) => !i.dir && parentOf(i.path) === path);

/** Row numbers of the headings (so they can stick to the top while scrolling). */
export const headIndexes = <T>(rows: GridRow<T>[]): number[] => rows.flatMap((r, i) => (r.type === "head" ? [i] : []));

/** For each row, the label the fast-scroll bubble shows: the date heading it belongs to, or the first letter of a folder tile. */
export function rowLabels(rows: GridRow<FileItem | Album>[]): string[] {
  let cur = "";
  return rows.map((r) => {
    if (r.type === "head") { cur = r.title; return cur; }
    const first = r.items[0] as FileItem | Album | undefined;
    if (cur) return cur;
    return first && "name" in first && "cover" in first ? (first as Album).name.slice(0, 1).toUpperCase() : "";
  });
}

export const PIN_KEY = "diablo.files.pins.v1";
export const cleanPins = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
export const togglePin = (pins: string[], path: string): string[] => (pins.includes(path) ? pins.filter((p) => p !== path) : [...pins, path]);

/** The newest few files of a category for the "Recent" strip. */
export const recentOf = (items: FileItem[], n = 10): FileItem[] => [...items].filter((i) => !i.dir && i.modified > 0).sort(byNewest).slice(0, n);

/** Bytes as "3.1 GB" for folder tiles. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const u = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024, i = 0;
  while (v >= 1000 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
}
