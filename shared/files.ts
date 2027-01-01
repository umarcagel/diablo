/** Pure helpers for the Files screen (sorting, paths, icons, undo log). No phone code here so they can be tested. */

export type FileItem = { path: string; name: string; dir: boolean; size: number; modified: number; count?: number };
export type SortKey = "name" | "date" | "size" | "type";

export const extOf = (name: string): string => {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
};

export type Kind = "folder" | "image" | "video" | "audio" | "pdf" | "doc" | "sheet" | "text" | "archive" | "apk" | "other";

export function kindOf(item: Pick<FileItem, "name" | "dir">): Kind {
  if (item.dir) return "folder";
  const e = extOf(item.name);
  if (["jpg", "jpeg", "png", "gif", "webp", "heic", "bmp"].includes(e)) return "image";
  if (["mp4", "mkv", "3gp", "mov", "avi", "webm"].includes(e)) return "video";
  if (["mp3", "m4a", "wav", "ogg", "aac", "flac", "opus"].includes(e)) return "audio";
  if (e === "pdf") return "pdf";
  if (["doc", "docx", "odt", "rtf"].includes(e)) return "doc";
  if (["xls", "xlsx", "csv", "ods"].includes(e)) return "sheet";
  if (["txt", "md", "log", "json", "xml"].includes(e)) return "text";
  if (["zip", "rar", "7z", "tar", "gz"].includes(e)) return "archive";
  if (e === "apk") return "apk";
  return "other";
}

export const ICONS: Record<Kind, string> = {
  folder: "folder",
  image: "image",
  video: "movie",
  audio: "audiotrack",
  pdf: "picture-as-pdf",
  doc: "description",
  sheet: "table-chart",
  text: "notes",
  archive: "folder-zip",
  apk: "android",
  other: "insert-drive-file",
};

/** Folders first, then the chosen order. Ties fall back to name. */
export function sortItems(items: FileItem[], key: SortKey, desc = false): FileItem[] {
  const by = (a: FileItem, b: FileItem): number => {
    switch (key) {
      case "date":
        return a.modified - b.modified;
      case "size":
        return a.size - b.size;
      case "type":
        return extOf(a.name).localeCompare(extOf(b.name));
      default:
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
    }
  };
  const nameTie = (a: FileItem, b: FileItem) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
  return [...items].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    const c = by(a, b);
    if (c !== 0) return desc ? -c : c;
    return nameTie(a, b);
  });
}

export function filterItems(items: FileItem[], query: string): FileItem[] {
  const q = query.trim().toLowerCase();
  return q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items;
}

export const parentOf = (path: string): string => {
  const parts = path.split("/").filter(Boolean);
  parts.pop();
  return parts.join("/");
};

export const joinPath = (folder: string, name: string): string => (folder ? `${folder.replace(/\/+$/, "")}/${name}` : name);

export function crumbs(path: string): { label: string; path: string }[] {
  const out = [{ label: "Phone", path: "" }];
  let acc = "";
  for (const p of path.split("/").filter(Boolean)) {
    acc = joinPath(acc, p);
    out.push({ label: p, path: acc });
  }
  return out;
}

export function toggleIn(selected: string[], path: string): string[] {
  return selected.includes(path) ? selected.filter((p) => p !== path) : [...selected, path];
}

export function describeItem(i: FileItem, fmt: (n: number) => string): string {
  const d = i.modified ? new Date(i.modified).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
  if (i.dir) return `${i.count ?? 0} item${i.count === 1 ? "" : "s"}${i.size > 0 ? ` · ${fmt(i.size)}` : ""}${d ? ` · ${d}` : ""}`;
  return `${fmt(i.size)}${d ? ` · ${d}` : ""}`;
}

/** What a folder of results looks like when dropping into a file name for a new folder. */
export const validName = (name: string): boolean => {
  const n = name.trim();
  return n.length > 0 && n.length <= 120 && !n.includes("/") && !n.startsWith(".");
};

// ---- operations log (what was copied or moved, so it can be seen and moves undone) ----

export type FileOp = { id: string; at: number; kind: "copy" | "move" | "rename" | "trash" | "zip" | "unzip"; pairs: [string, string][]; failed?: number; undone?: boolean };

export const MAX_OPS = 1_000_000_000;
export const MAX_PAIRS_KEPT = 1_000_000;

export function addOp(log: FileOp[], op: Omit<FileOp, "id">, newId: () => string): FileOp[] {
  const entry: FileOp = { ...op, id: newId(), pairs: op.pairs.slice(0, MAX_PAIRS_KEPT) };
  return [entry, ...log].slice(0, MAX_OPS);
}

export function opSummary(op: FileOp): string {
  const n = op.pairs.length;
  const dest = n ? parentOf(op.pairs[0][1]) || "Phone" : "";
  const what = n === 1 ? op.pairs[0][1].split("/").pop() : `${n} files`;
  if (op.kind === "rename") return n === 1 ? `Renamed ${op.pairs[0][0].split("/").pop()} to ${what}` : `Renamed ${n} files`;
  if (op.kind === "trash") return n === 1 ? `Deleted ${op.pairs[0][0].split("/").pop()}` : `Deleted ${n} items`;
  if (op.kind === "zip") return `Zipped into ${op.pairs[0]?.[1].split("/").pop() ?? "a zip"}`;
  if (op.kind === "unzip") return `Unzipped ${op.pairs[0]?.[0].split("/").pop() ?? "an archive"}`;
  return `${op.kind === "copy" ? "Copied" : "Moved"} ${what}${dest ? ` to ${dest}` : ""}`;
}

/** What Undo does for each kind of operation. */
export type UndoAction = "move-back" | "rename-back" | "trash-created" | "restore";
export const undoAction = (o: FileOp): UndoAction =>
  o.kind === "move" ? "move-back" : o.kind === "rename" ? "rename-back" : o.kind === "trash" ? "restore" : "trash-created";

/** The newest move that has not been undone yet. */
export const lastUndoableMove = (log: FileOp[]): FileOp | undefined => log.find((o) => o.kind === "move" && !o.undone && o.pairs.length > 0);
export const canUndo = (o: FileOp): boolean => !o.undone && o.pairs.length > 0;

/** To undo a move, each moved item goes back into the folder it came from. Grouped so each folder is one call. */
export function undoGroups(op: FileOp): { folder: string; paths: string[] }[] {
  const by = new Map<string, string[]>();
  for (const [from, to] of op.pairs) {
    const f = parentOf(from);
    by.set(f, [...(by.get(f) ?? []), to]);
  }
  return [...by.entries()].map(([folder, paths]) => ({ folder, paths }));
}

export function describeTransfer(kind: "copy" | "move", done: number, failed: number, destFolder: string): string {
  const verb = kind === "copy" ? "Copied" : "Moved";
  const to = destFolder ? ` to ${destFolder}` : " to the top of the phone";
  if (done === 0 && failed === 0) return "Nothing matched, so nothing was done.";
  const base = `${verb} ${done} file${done === 1 ? "" : "s"}${to}.`;
  return failed ? `${base} ${failed} could not be ${kind === "copy" ? "copied" : "moved"}.` : base;
}

/** "open my files" / "file manager": opens the Files screen directly. Anything longer or more specific goes to the assistant. */
export function wantsFilesScreen(text: string): boolean {
  const t = text.toLowerCase().replace(/[.!?,]/g, " ").replace(/\s+/g, " ").trim();
  if (t.length > 40) return false;
  return /^(please )?(open|show|go to|launch)( me)?( the| my)? (file manager|files|files screen|files app)( please)?$/.test(t);
}

// ---- zip, text files ----

export const isZip = (name: string): boolean => name.toLowerCase().endsWith(".zip");
/** Archives Diablo can open: zip (also with a password), 7z and the older RAR format. */
export const isArchive = (name: string): boolean => /\.(zip|7z|rar)$/i.test(name);
const EDITABLE = ["txt", "md", "log", "csv", "json", "xml", "html", "htm", "ini", "conf", "yaml", "yml", "vcf", "ics"];
export const isEditable = (name: string): boolean => EDITABLE.includes(extOf(name));

// ---- batch rename ----

export type RenameOptions = {
  mode: "pattern" | "replace";
  /** pattern mode: {n} counts up, {name} is the old name, {date} is the day the file was last changed. */
  pattern: string;
  find: string;
  replace: string;
  start: number;
  /** Digits to pad the number to (3 gives 001). */
  pad: number;
};

export type RenameStep = { path: string; from: string; to: string; ok: boolean; why?: string };

const stem = (name: string): { base: string; ext: string } => {
  const i = name.lastIndexOf(".");
  return i > 0 ? { base: name.slice(0, i), ext: name.slice(i) } : { base: name, ext: "" };
};
const day = (ms: number): string => (ms ? new Date(ms).toISOString().slice(0, 10) : "");

/**
 * Works out the new names. The extension is always kept. A name that would clash with another file in the folder
 * (or with another new name) gets (1), (2)… so nothing is ever overwritten.
 */
export function planRename(items: { path: string; name: string; modified?: number }[], o: RenameOptions, existing: string[] = []): RenameStep[] {
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  const moving = new Set(items.map((i) => i.name.toLowerCase()));
  for (const m of moving) taken.delete(m); // these names are about to be freed
  const out: RenameStep[] = [];
  items.forEach((it, idx) => {
    const { base, ext } = stem(it.name);
    let nb = base;
    if (o.mode === "replace") {
      nb = o.find ? base.split(o.find).join(o.replace) : base;
    } else {
      const n = String(o.start + idx).padStart(Math.max(0, o.pad), "0");
      nb = (o.pattern || "{name}").replaceAll("{n}", n).replaceAll("{name}", base).replaceAll("{date}", day(it.modified ?? 0));
    }
    nb = nb.replace(/[\\/:*?"<>|]/g, "_").trim();
    if (!nb || nb.startsWith(".")) {
      out.push({ path: it.path, from: it.name, to: it.name, ok: false, why: "That would make an empty or hidden name." });
      return;
    }
    let to = nb + ext;
    let k = 1;
    while (taken.has(to.toLowerCase())) to = `${nb} (${k++})${ext}`;
    if (to === it.name) {
      out.push({ path: it.path, from: it.name, to, ok: false, why: "Same name." });
      return;
    }
    taken.add(to.toLowerCase());
    out.push({ path: it.path, from: it.name, to, ok: true });
  });
  return out;
}

// ---- favorites ----

export type Favorite = { path: string; label: string; /** False for a pinned file; folders (the default) open as a folder. */ dir?: boolean };
export const favLabel = (path: string): string => (path ? path.split("/").filter(Boolean).pop() ?? "Phone" : "Phone");
export const isFavorite = (list: Favorite[], path: string): boolean => list.some((f) => f.path === path);
export function toggleFavorite(list: Favorite[], path: string, dir = true): Favorite[] {
  return isFavorite(list, path) ? list.filter((f) => f.path !== path) : [...list, dir ? { path, label: favLabel(path) } : { path, label: favLabel(path), dir: false }].slice(0, 30);
}

/** The folders opened most recently, newest first, without repeats. The top of the phone is not worth listing. */
export const MAX_RECENT_PLACES = 20;
export function pushRecent(list: Favorite[], path: string): Favorite[] {
  if (!path) return list;
  return [{ path, label: favLabel(path) }, ...list.filter((f) => f.path !== path)].slice(0, MAX_RECENT_PLACES);
}


// ---- sort remembered per folder ----

export type SortMemory = Record<string, { key: SortKey; desc: boolean }>;
export const SORT_MEMORY_MAX = 1_000_000_000;
export const DEFAULT_SORT = { key: "name" as SortKey, desc: false };

export const sortFor = (mem: SortMemory, folder: string): { key: SortKey; desc: boolean } => mem[folder] ?? mem[""] ?? DEFAULT_SORT;

/** Remembers the choice for one folder; the oldest entries drop out past the limit. The top folder's choice is the default. */
export function rememberSort(mem: SortMemory, folder: string, key: SortKey, desc: boolean): SortMemory {
  const rest = Object.fromEntries(Object.entries(mem).filter(([k]) => k !== folder));
  const next: SortMemory = { ...rest, [folder]: { key, desc } };
  const keys = Object.keys(next);
  if (keys.length <= SORT_MEMORY_MAX) return next;
  return Object.fromEntries(keys.slice(keys.length - SORT_MEMORY_MAX).map((k) => [k, next[k]]));
}
