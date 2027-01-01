/** Thin wrapper around the native file functions for the Files screen and the AI tools. Instant copy and move; deleting always goes through the recycle folder. */
import { LifoQueue } from "../shared/thumb-queue";
import { cleanModes, type ModeMap } from "../shared/gallery-view";
import { addOp, canUndo, describeTransfer, lastUndoableMove, planRename, undoAction, undoGroups, type FileItem, type FileOp, type Favorite, type RenameOptions, type RenameStep } from "../shared/files";
import type { ArchiveEntry } from "../shared/archive-view";
import { base64ToBytes, extractLegacyText, isLegacyOffice, LEGACY_MAX_BYTES } from "../shared/legacy-text";
import { logActivity } from "./activity";
import { hasModule, nativeBool, nativeFor, nativeJson, parseNative, type NativeResult } from "./phone-control";

const OPS_KEY = "diablo.fileops.v1";

const leaf = (p: string): string => String(p ?? "").split("/").filter(Boolean).pop() || String(p ?? "");
/** Writes one file action into the activity log and hands the result straight back. */
function logged(r: NativeResult, text: string, bad: string, size?: number): NativeResult {
  void logActivity({ tool: "files", cat: "file", ok: r.ok, size, summary: r.ok ? text : `${bad}${r.error ? `: ${r.error}` : ""}` });
  return r;
}
const OP_WORDS: Record<string, string> = { copy: "Copied", move: "Moved", rename: "Renamed", trash: "Deleted", zip: "Zipped", unzip: "Unzipped", sort: "Sorted" };

export async function callAsync(name: string, ...args: unknown[]): Promise<NativeResult> {
  const t = nativeFor(name);
  if (!t) return { ok: false, error: "This build of the app cannot do that yet." };
  try {
    return parseNative(await t.fn.apply(t.mod, args));
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "That did not work." };
  }
}

async function kvStore() {
  const { default: AsyncStorage } = await import("@react-native-async-storage/async-storage");
  return AsyncStorage;
}

export async function loadOps(): Promise<FileOp[]> {
  try {
    const raw = await (await kvStore()).getItem(OPS_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? (v as FileOp[]) : [];
  } catch {
    return [];
  }
}
async function saveOps(ops: FileOp[]): Promise<void> {
  try {
    await (await kvStore()).setItem(OPS_KEY, JSON.stringify(ops));
  } catch {
    /* the log is a convenience */
  }
}
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function recordOp(kind: FileOp["kind"], pairs: [string, string][], failed: number): Promise<void> {
  return record(kind, pairs, failed);
}

async function record(kind: FileOp["kind"], pairs: [string, string][], failed: number): Promise<void> {
  if (pairs.length === 0) return;
  void logActivity({ tool: "files", cat: "file", ok: failed === 0, summary: `${OP_WORDS[kind] ?? kind} ${pairs.length === 1 ? leaf(pairs[0][0]) : `${pairs.length} items`}${failed ? ` (${failed} failed)` : ""}` });
  await saveOps(addOp(await loadOps(), { at: Date.now(), kind, pairs, failed }, newId));
}

export const canUseFiles = (): boolean => hasModule();
export const hasAccess = (): boolean => {
  try {
    return hasModule() && nativeBool("hasAllFiles");
  } catch {
    return false;
  }
};
export const openAccessSettings = (): void => {
  try {
    nativeJson("openAllFilesSettings");
  } catch {
    /* ignore */
  }
};

export type Browse = { ok: true; path: string; items: FileItem[] } | { ok: false; error: string };

export function browse(path: string, showHidden: boolean): Browse {
  try {
    const r = nativeJson("browseFolder", path, showHidden);
    if (!r.ok) return { ok: false, error: r.error ?? "That folder could not be opened." };
    return { ok: true, path: String(r.data?.path ?? ""), items: (r.data?.items ?? []) as FileItem[] };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "That folder could not be opened." };
  }
}

/** The same as `browse`, but read off the screen's thread so a huge folder never freezes the app. */
export async function browseAsync(path: string, showHidden: boolean): Promise<Browse> {
  try {
    const r = await callAsync("browseFolderAsync", path, showHidden);
    if (!r.ok) return { ok: false, error: r.error ?? "That folder could not be opened." };
    return { ok: true, path: String(r.data?.path ?? ""), items: (r.data?.items ?? []) as FileItem[] };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "That folder could not be opened." };
  }
}

export async function search(query: string, folder: string): Promise<FileItem[]> {
  try {
    const r = await callAsync("searchFiles", query, "any", 0, 0, folder, 100000);
    return r.ok ? ((r.data?.items ?? []) as FileItem[]) : [];
  } catch {
    return [];
  }
}

export type TransferResult = { ok: boolean; done: number; failed: number; text: string; error?: string };

function finish(kind: "copy" | "move", r: NativeResult, dest: string): TransferResult {
  if (!r.ok) return { ok: false, done: 0, failed: 0, text: r.error ?? "That did not work.", error: r.error };
  const pairs = (r.data?.done ?? []) as [string, string][];
  const failed = Array.isArray(r.data?.failed) ? (r.data?.failed as unknown[]).length : Number(r.data?.failedCount ?? 0);
  void record(kind, pairs, failed);
  syncIndex(pairs.flatMap((p) => (kind === "move" ? [p[0], p[1]] : [p[1]])));
  return { ok: true, done: pairs.length, failed, text: describeTransfer(kind, pairs.length, failed, dest) };
}

export async function transfer(kind: "copy" | "move", paths: string[], toFolder: string): Promise<TransferResult> {
  return finish(kind, await callAsync("transferMany", JSON.stringify(paths), toFolder, kind === "copy"), toFolder);
}

export async function transferMatching(
  kind: "copy" | "move",
  o: { folder: string; query: string; fileKind: string; minMb: number; days: number },
  toFolder: string,
): Promise<TransferResult> {
  return finish(kind, await callAsync("transferMatching", o.folder, o.query, o.fileKind, Math.round(o.minMb * 1024 * 1024), o.days, toFolder, kind === "copy"), toFolder);
}

export async function undoLastMove(): Promise<TransferResult> {
  const ops = await loadOps();
  const op = lastUndoableMove(ops);
  if (!op) return { ok: false, done: 0, failed: 0, text: "There is no move to undo.", error: "No move to undo." };
  return undoOp(op.id);
}

export async function undoOp(id: string): Promise<TransferResult> {
  const ops = await loadOps();
  const op = ops.find((o) => o.id === id);
  if (!op || !canUndo(op)) return { ok: false, done: 0, failed: 0, text: "That cannot be undone.", error: "That cannot be undone." };
  let done = 0;
  let failed = 0;
  const action = undoAction(op);
  if (action === "restore") {
    for (const [, recycled] of op.pairs) {
      if (restoreItem(recycled).ok) done++;
      else failed++;
    }
    await saveOps(ops.map((o) => (o.id === id ? { ...o, undone: true } : o)));
    return { ok: done > 0, done, failed, text: `Put ${done} item${done === 1 ? "" : "s"} back${failed ? `; ${failed} could not be put back` : ""}.` };
  }
  if (action === "trash-created") {
    // Undoing a copy, zip or unzip: what it made goes to the recycle folder (so even this can be brought back).
    for (const [, made] of op.pairs) {
      if (trashItem(made).ok) done++;
      else failed++;
    }
    await saveOps(ops.map((o) => (o.id === id ? { ...o, undone: true } : o)));
    return { ok: done > 0, done, failed, text: `Removed ${done} item${done === 1 ? "" : "s"} that ${op.kind === "copy" ? "the copy" : op.kind === "zip" ? "the zip" : "the unzip"} made${failed ? `; ${failed} could not be removed` : ""}. They are in the recycle folder.` };
  }
  if (op.kind === "rename") {
    for (const [from, to] of op.pairs) {
      const back = renameItem(to, from.split("/").pop() ?? from);
      if (back.ok) done++;
      else failed++;
    }
    await saveOps(ops.map((o) => (o.id === id ? { ...o, undone: true } : o)));
    return { ok: done > 0, done, failed, text: `Changed ${done} name${done === 1 ? "" : "s"} back${failed ? `; ${failed} could not be changed back` : ""}.` };
  }
  for (const g of undoGroups(op)) {
    const r = await callAsync("transferMany", JSON.stringify(g.paths), g.folder, false);
    if (r.ok) {
      syncIndex(((r.data?.done ?? []) as [string, string][]).flatMap((p) => [p[0], p[1]]));
      done += ((r.data?.done ?? []) as unknown[]).length;
      failed += ((r.data?.failed ?? []) as unknown[]).length;
    } else failed += g.paths.length;
  }
  await saveOps(ops.map((o) => (o.id === id ? { ...o, undone: true } : o)));
  return { ok: done > 0, done, failed, text: `Put ${done} file${done === 1 ? "" : "s"} back${failed ? `; ${failed} could not be put back` : ""}.` };
}

/** Right after a change: tells the private index about these paths (gone, moved or new) so the counts are right at once. Never throws. */
export function syncIndex(paths: string[]): void {
  try {
    const list = paths.filter(Boolean);
    if (list.length) nativeJson("indexResync", JSON.stringify(list));
  } catch {
    /* the next full listing will catch up */
  }
}
/** Runs a result through unchanged, telling the index about the paths when it worked. */
function synced(r: NativeResult, paths: (string | undefined)[]): NativeResult {
  if (r.ok) syncIndex(paths.filter((p): p is string => !!p));
  return r;
}

export const makeFolder = (parent: string, name: string): NativeResult => logged(nativeJson("makeFolder", parent, name), `Made a folder ${name}`, `Could not make the folder ${name}`);
export const renameItem = (path: string, name: string): NativeResult => {
  const r = nativeJson("renameFile", path, name);
  logged(r, `Renamed ${leaf(path)} to ${name}`, `Could not rename ${leaf(path)}`);
  return synced(r, [path, r.data?.path as string | undefined]);
};
export const zipItem = async (path: string): Promise<NativeResult> => {
  const r = await callAsync("zipPath", path);
  logged(r, `Zipped ${leaf(path)}`, `Could not zip ${leaf(path)}`);
  return synced(r, [r.data?.path as string | undefined]);
};
export const trashItem = (path: string): NativeResult => { const r = nativeJson("trashFile", path); logged(r, `Moved ${leaf(path)} to the recycle folder`, `Could not delete ${leaf(path)}`); return synced(r, [path]); };
/** Deletes (to the recycle folder) and logs it, so one tap on Undo puts everything back. */
export async function trashMany(paths: string[]): Promise<{ gone: string[]; failed: number; opId?: string }> {
  const gone: string[] = [];
  const pairs: [string, string][] = [];
  let failed = 0;
  for (const p of paths) {
    const r = trashItem(p);
    if (r.ok) {
      gone.push(p);
      pairs.push([p, String(r.data?.recycled ?? "")]);
    } else failed++;
  }
  const withName = pairs.filter((p) => p[1]);
  const ops = withName.length ? addOp(await loadOps(), { at: Date.now(), kind: "trash", pairs: withName, failed }, newId) : null;
  if (ops) await saveOps(ops);
  return { gone, failed, opId: ops?.[0]?.id };
}
export const openItem = (path: string, share: boolean): NativeResult => nativeJson("openFile", path, share);
export type RecycleItem = { name: string; size: number; modified: number; origin?: string };
export const listRecycle = (): RecycleItem[] => {
  const r = nativeJson("listRecycle");
  return r.ok ? ((r.data?.items ?? []) as RecycleItem[]) : [];
};
export const restoreItem = (name: string): NativeResult => {
  const r = nativeJson("restoreFile", name);
  logged(r, `Restored ${name} from the recycle folder`, `Could not restore ${name}`);
  return synced(r, [r.data?.path as string | undefined]);
};
export const deleteRecycled = (name: string): NativeResult => logged(nativeJson("deleteRecycled", name), `Deleted ${name} from the recycle folder for good`, `Could not delete ${name}`);
export const emptyRecycle = (): NativeResult => logged(nativeJson("emptyRecycle"), "Emptied the recycle folder", "Could not empty the recycle folder");
export function storageLine(): { free: number; total: number } | null {
  try {
    const r = nativeJson("phoneStatus");
    const free = Number(r.data?.storageFreeBytes);
    const total = Number(r.data?.storageTotalBytes);
    return r.ok && total ? { free, total } : null;
  } catch {
    return null;
  }
}

// ---- zip, folder sizes, text files, batch rename, favorites ----

export async function unzipItem(path: string, password = ""): Promise<NativeResult> {
  const r = await callAsync("unpackArchive", path, password);
  if (r.ok && r.data?.path) await record("unzip", [[path, String(r.data.path)]], 0);
  return synced(r, [r.data?.path as string | undefined]);
}
export async function archiveEntries(path: string, password = ""): Promise<{ ok: true; entries: ArchiveEntry[]; total: number } | { ok: false; error: string }> {
  const r = await callAsync("archiveList", path, password);
  if (!r.ok) return { ok: false, error: r.error ?? "That archive could not be read." };
  return { ok: true, entries: (r.data?.entries ?? []) as ArchiveEntry[], total: Number(r.data?.total ?? 0) };
}
/** Takes only the chosen files and folders out of an archive, into a new folder beside it. */
export async function unpackSelected(path: string, names: string[], password = ""): Promise<NativeResult> {
  const r = await callAsync("unpackSome", path, password, JSON.stringify(names));
  if (r.ok && r.data?.path) await record("unzip", [[path, String(r.data.path)]], 0);
  return synced(r, [r.data?.path as string | undefined]);
}
export async function sevenZipPaths(paths: string[], name = ""): Promise<NativeResult> {
  const r = await callAsync("sevenZip", JSON.stringify(paths), name);
  if (r.ok && r.data?.path) await record("zip", [[paths[0] ?? "", String(r.data.path)]], 0);
  return synced(r, [r.data?.path as string | undefined]);
}
export async function zipWithPassword(paths: string[], password: string, name = ""): Promise<NativeResult> {
  const r = await callAsync("zipProtected", JSON.stringify(paths), name, password);
  logged(r, `Made a password-protected zip of ${paths.length === 1 ? leaf(paths[0]) : `${paths.length} items`}`, "Could not make the zip");
  return synced(r, [r.data?.path as string | undefined]);
}
export async function zipPaths(paths: string[], name = ""): Promise<NativeResult> {
  const r = await callAsync("zipMany", JSON.stringify(paths), name);
  logged(r, `Zipped ${paths.length === 1 ? leaf(paths[0]) : `${paths.length} items`}`, "Could not zip");
  return synced(r, [r.data?.path as string | undefined]);
}
export async function folderSize(path: string): Promise<{ bytes: number; files: number; partial: boolean } | null> {
  const r = await callAsync("folderSize", path);
  return r.ok ? { bytes: Number(r.data?.bytes ?? 0), files: Number(r.data?.files ?? 0), partial: Boolean(r.data?.partial) } : null;
}
export function readText(path: string): { ok: boolean; text: string; error?: string } {
  const r = nativeJson("readTextFile", path);
  return r.ok ? { ok: true, text: String(r.data?.text ?? "") } : { ok: false, text: "", error: r.error ?? "That file could not be read." };
}
export const saveText = (path: string, text: string): NativeResult => logged(nativeJson("saveTextFile", path, text), `Saved changes to ${leaf(path)}`, `Could not save ${leaf(path)}`);
export const createText = (folder: string, name: string, text = ""): NativeResult => {
  const r = nativeJson("createTextFile", folder, name, text);
  logged(r, `Created the file ${name}`, `Could not create ${name}`);
  return synced(r, [r.data?.path as string | undefined]);
};

/** Renames many files at once (one step each, logged so it can be undone). Returns the steps that were done. */
export async function renameMany(items: { path: string; name: string; modified?: number }[], o: RenameOptions, folderNames: string[]): Promise<{ done: RenameStep[]; failed: number; text: string }> {
  const plan = planRename(items, o, folderNames).filter((p) => p.ok);
  const pairs: [string, string][] = [];
  const done: RenameStep[] = [];
  let failed = 0;
  for (const p of plan) {
    const r = renameItem(p.path, p.to);
    if (r.ok) {
      pairs.push([p.path, String(r.data?.path ?? p.path)]);
      done.push(p);
    } else failed++;
  }
  await record("rename", pairs, failed);
  return { done, failed, text: `Renamed ${done.length} file${done.length === 1 ? "" : "s"}.${failed ? ` ${failed} could not be renamed.` : ""}` };
}

const FAV_KEY = "diablo.favorites.v1";
export async function loadFavorites(): Promise<Favorite[]> {
  try {
    const raw = await (await kvStore()).getItem(FAV_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? (v as Favorite[]) : [];
  } catch {
    return [];
  }
}
export async function saveFavorites(list: Favorite[]): Promise<void> {
  try {
    await (await kvStore()).setItem(FAV_KEY, JSON.stringify(list));
  } catch {
    /* a convenience only */
  }
}
const RECENT_KEY = "diablo.files.recent.v1";
export async function loadRecents(): Promise<Favorite[]> {
  try {
    const raw = await (await kvStore()).getItem(RECENT_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? (v as Favorite[]) : [];
  } catch {
    return [];
  }
}
export async function saveRecents(list: Favorite[]): Promise<void> {
  try {
    await (await kvStore()).setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* a convenience only */
  }
}
const VIEW_KEY = "diablo.files.grid";
export async function loadGrid(): Promise<boolean> {
  try {
    return (await (await kvStore()).getItem(VIEW_KEY)) === "1";
  } catch {
    return false;
  }
}
export async function saveGrid(on: boolean): Promise<void> {
  try {
    await (await kvStore()).setItem(VIEW_KEY, on ? "1" : "0");
  } catch {
    /* ignore */
  }
}

// ---- Wi-Fi sharing, properties, checksum, app backup ----

export type WifiStatus = { running: boolean; port?: number; pin?: string; urls?: string[] };

export function wifiStatus(): WifiStatus {
  const r = nativeJson("wifiShareStatus");
  return r.ok ? (r.data as unknown as WifiStatus) : { running: false };
}
export function wifiStart(): { ok: boolean; status?: WifiStatus; error?: string; needsAccess?: boolean } {
  const r = nativeJson("wifiShareStart");
  if (!r.ok) return { ok: false, error: r.error, needsAccess: r.needs === "all_files" };
  return { ok: true, status: r.data as unknown as WifiStatus };
}
export function wifiStop(): void {
  nativeJson("wifiShareStop");
}

export type FileProps = { name: string; path: string; dir: boolean; size: number; modified: number; mime?: string; ext?: string; items?: number; width?: number; height?: number; durationMs?: number; readable?: boolean; writable?: boolean; hidden?: boolean };
export function fileProperties(path: string): { ok: boolean; props?: FileProps; error?: string } {
  const r = nativeJson("fileProperties", path);
  return r.ok ? { ok: true, props: r.data as unknown as FileProps } : { ok: false, error: r.error };
}
export async function fileChecksum(path: string): Promise<{ ok: boolean; sha256?: string; md5?: string; error?: string }> {
  const r = await callAsync("fileChecksum", path);
  return r.ok ? { ok: true, sha256: String(r.data?.sha256 ?? ""), md5: String(r.data?.md5 ?? "") } : { ok: false, error: r.error };
}

export type InstalledApp = { package: string; label: string; version: string; bytes: number; parts: number; system: boolean; updated: number };
const iconCache = new Map<string, string | null>();
/** The icon inside an .apk file as a picture file address, or null. Remembered for the session. */
export async function apkIconUri(path: string): Promise<string | null> {
  if (iconCache.has(path)) return iconCache.get(path) ?? null;
  const r = await callAsync("apkIcon", path);
  const uri = r.ok && r.data?.path ? `file://${String(r.data.path)}` : null;
  iconCache.set(path, uri);
  return uri;
}

const thumbCache = new Map<string, string | null>();
// Only a few thumbnails are made at once, newest request first, and tiles scrolled past are cancelled before they start.
const thumbQueue = new LifoQueue<string | null>(3);
const thumbKey = (path: string, modified: number | undefined, px: number) => `${path}|${modified ?? 0}|${px}`;
/** A thumbnail that is already made, or undefined when it still has to be made (null: none can be made). */
export const thumbCached = (path: string, modified: number | undefined, px = 160): string | null | undefined => thumbCache.get(thumbKey(path, modified, px));
/** A small cached picture for a photo or video (also on the SD card). Null when none can be made. `cancel` drops it if it has not started. */
export function thumbRequest(path: string, modified: number | undefined, px = 160): { promise: Promise<string | null>; cancel: () => void } {
  const key = thumbKey(path, modified, px);
  if (thumbCache.has(key)) return { promise: Promise.resolve(thumbCache.get(key) ?? null), cancel: () => undefined };
  const h = thumbQueue.add(key, async () => {
    const r = await callAsync("thumbnail", path, px);
    const uri = r.ok && r.data?.path ? `file://${String(r.data.path)}` : null;
    if (thumbCache.size > 3000) thumbCache.clear();
    thumbCache.set(key, uri);
    return uri;
  });
  return { promise: h.promise.then((v) => v ?? null), cancel: h.cancel };
}
export const thumbUri = (path: string, modified: number | undefined, px = 160): Promise<string | null> => thumbRequest(path, modified, px).promise;

/** A content:// address other apps can open, for one of Diablo's own private files. Falls back to the original address. */
export function shareableUri(uri: string): string {
  if (!uri.startsWith("file://")) return uri;
  try {
    const r = nativeJson("contentUri", uri);
    const u = r.ok ? String(r.data?.uri ?? "") : "";
    return u || uri;
  } catch {
    return uri;
  }
}

/** A file:// address for a file in this app's path form, including files on a memory card. */
export function fileUriFor(path: string, fallbackRoot = "file:///storage/emulated/0/"): string {
  const r = nativeJson("absPath", path);
  const abs = r.ok ? String(r.data?.path ?? "") : "";
  if (abs.startsWith("/")) return "file://" + abs.split("/").map(encodeURIComponent).join("/");
  return fallbackRoot + path.split("/").map(encodeURIComponent).join("/");
}

export async function installedApps(): Promise<InstalledApp[]> {
  const r = await callAsync("installedApps");
  return r.ok ? ((r.data?.items ?? []) as InstalledApp[]) : [];
}
export type BackupResult = { done: { package: string; label: string; path: string; bytes: number; parts: number }[]; failed: { package: string; error: string }[]; folder: string };
export async function backupApps(packages: string[]): Promise<{ ok: boolean; result?: BackupResult; error?: string }> {
  const r = await callAsync("backupApps", JSON.stringify(packages));
  return r.ok ? { ok: true, result: r.data as unknown as BackupResult } : { ok: false, error: r.error };
}

// ---- reading documents ----

export type DocBlock = { t: "h" | "p" | "li" | "tbl"; l?: number; x?: string; rows?: string[][] };
export type DocData =
  | { kind: "docx"; blocks: DocBlock[]; truncated: boolean; pictures: number }
  | { kind: "xlsx"; sheets: { name: string; rows: string[][]; totalRows: number }[]; truncated: boolean }
  | { kind: "pptx"; slides: { n: number; lines: string[] }[] };

/** An older .doc, .xls or .ppt: a basic view of the text found inside, with no formatting. */
async function readLegacy(path: string): Promise<{ ok: boolean; doc?: DocData; error?: string }> {
  try {
    const FileSystem = await import("expo-file-system/legacy");
    const uri = fileUriFor(path);
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists) return { ok: false, error: "That file could not be opened." };
    if ("size" in info && info.size > LEGACY_MAX_BYTES) return { ok: false, error: "This older file is too large to show inside Diablo. Open it in another app." };
    const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    const lines = extractLegacyText(base64ToBytes(b64));
    if (!lines.length) return { ok: false, error: "I could not find any readable text in this older file. Open it in another app." };
    const blocks: DocBlock[] = [{ t: "p", x: "Basic view of an older file: only the text that could be found, with no formatting. Open it in another app for the full document." }, ...lines.map((x) => ({ t: "p" as const, x }))];
    return { ok: true, doc: { kind: "docx", blocks, truncated: lines.length >= 20000, pictures: 0 } };
  } catch {
    return { ok: false, error: "That older file could not be read." };
  }
}

export async function readDocument(path: string): Promise<{ ok: boolean; doc?: DocData; error?: string }> {
  if (isLegacyOffice(path)) return readLegacy(path);
  const r = await callAsync("docRead", path);
  return r.ok ? { ok: true, doc: r.data as unknown as DocData } : { ok: false, error: r.error };
}
export async function pdfInfo(path: string): Promise<{ ok: boolean; pages?: number; sizes?: [number, number][]; error?: string }> {
  const r = await callAsync("pdfInfo", path);
  return r.ok ? { ok: true, pages: Number(r.data?.pages ?? 0), sizes: (r.data?.sizes ?? []) as [number, number][] } : { ok: false, error: r.error };
}
export async function pdfPage(path: string, page: number, width: number): Promise<string | null> {
  const r = await callAsync("pdfPage", path, page, width);
  return r.ok ? String(r.data?.path ?? "") || null : null;
}

// ---- private vault ----

export type VaultItem = { id: string; name: string; size: number; from: string; added: number };
export function vaultStatus(): { exists: boolean; unlocked: boolean } {
  const r = nativeJson("vaultStatus");
  return { exists: Boolean(r.ok && r.data?.exists), unlocked: Boolean(r.ok && r.data?.unlocked) };
}
export const vaultSetup = (pw: string) => callAsync("vaultSetup", pw);
export const vaultUnlock = (pw: string) => callAsync("vaultUnlock", pw);
export function vaultLock(): void {
  nativeJson("vaultLock");
}
export function vaultList(): { ok: boolean; items: VaultItem[]; error?: string } {
  const r = nativeJson("vaultList");
  return r.ok ? { ok: true, items: (r.data?.items ?? []) as VaultItem[] } : { ok: false, items: [], error: r.error };
}
export const vaultAdd = (paths: string[]) => callAsync("vaultAdd", JSON.stringify(paths));
export const vaultExtract = (ids: string[], dest = "") => callAsync("vaultExtract", JSON.stringify(ids), dest);
export const vaultDelete = (ids: string[]) => callAsync("vaultDelete", JSON.stringify(ids));
export const vaultPeek = (id: string) => callAsync("vaultPeek", id);

// ---- what each app uses ----

export type AppSize = { package: string; label: string; app: number; data: number; cache: number; system: boolean };
export const hasUsageAccess = (): boolean => nativeBool("hasUsageAccess");
export const openUsageSettings = (): void => {
  nativeJson("openUsageSettings");
};
export const openAppDetails = (pkg: string): void => {
  nativeJson("openAppDetails", pkg);
};
export async function appSizes(): Promise<{ ok: boolean; items: AppSize[]; total: number; needsAccess?: boolean; error?: string }> {
  const r = await callAsync("appSizes");
  if (!r.ok) return { ok: false, items: [], total: 0, needsAccess: r.error === "needs_usage_access", error: r.error };
  return { ok: true, items: (r.data?.items ?? []) as AppSize[], total: Number(r.data?.total ?? 0) };
}

// ---- How each category screen is arranged (by date, by folder or as a list), remembered per kind ----
const MODES_KEY = "diablo.files.view.v1";
export async function loadViewModes(): Promise<ModeMap> {
  try {
    const raw = await (await kvStore()).getItem(MODES_KEY);
    return cleanModes(raw ? JSON.parse(raw) : {});
  } catch {
    return {};
  }
}
export async function saveViewModes(map: ModeMap): Promise<void> {
  try {
    await (await kvStore()).setItem(MODES_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}
