/** Thin wrapper around the native file functions for the Files screen and the AI tools. Instant copy and move; deleting always goes through the recycle folder. */
import { addOp, describeTransfer, lastUndoableMove, undoGroups, type FileItem, type FileOp } from "../shared/files";
import { hasModule, nativeBool, nativeJson, parseNative, type NativeResult } from "./phone-control";
import { nativeAlarm } from "./alarm-native";

const OPS_KEY = "diablo.fileops.v1";

type Native = Record<string, (...args: never[]) => unknown>;
export async function callAsync(name: string, ...args: unknown[]): Promise<NativeResult> {
  const n = nativeAlarm() as unknown as Native | null;
  const fn = n?.[name] as ((...a: unknown[]) => unknown) | undefined;
  if (!fn) return { ok: false, error: "This build of the app cannot do that yet." };
  try {
    return parseNative(await fn.apply(n, args));
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "It did not work." };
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

async function record(kind: "copy" | "move", pairs: [string, string][], failed: number): Promise<void> {
  if (pairs.length === 0) return;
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

export function search(query: string, folder: string): FileItem[] {
  try {
    const r = nativeJson("searchFiles", query, "any", 0, 0, folder, 100);
    return r.ok ? ((r.data?.items ?? []) as FileItem[]) : [];
  } catch {
    return [];
  }
}

export type TransferResult = { ok: boolean; done: number; failed: number; text: string; error?: string };

function finish(kind: "copy" | "move", r: NativeResult, dest: string): TransferResult {
  if (!r.ok) return { ok: false, done: 0, failed: 0, text: r.error ?? "It did not work.", error: r.error };
  const pairs = (r.data?.done ?? []) as [string, string][];
  const failed = Array.isArray(r.data?.failed) ? (r.data?.failed as unknown[]).length : Number(r.data?.failedCount ?? 0);
  void record(kind, pairs, failed);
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
  if (!op || op.kind !== "move" || op.undone) return { ok: false, done: 0, failed: 0, text: "That cannot be undone.", error: "That cannot be undone." };
  let done = 0;
  let failed = 0;
  for (const g of undoGroups(op)) {
    const r = await callAsync("transferMany", JSON.stringify(g.paths), g.folder, false);
    if (r.ok) {
      done += ((r.data?.done ?? []) as unknown[]).length;
      failed += ((r.data?.failed ?? []) as unknown[]).length;
    } else failed += g.paths.length;
  }
  await saveOps(ops.map((o) => (o.id === id ? { ...o, undone: true } : o)));
  return { ok: done > 0, done, failed, text: `Put ${done} file${done === 1 ? "" : "s"} back${failed ? `; ${failed} could not be put back` : ""}.` };
}

export const makeFolder = (parent: string, name: string): NativeResult => nativeJson("makeFolder", parent, name);
export const renameItem = (path: string, name: string): NativeResult => nativeJson("renameFile", path, name);
export const zipItem = (path: string): NativeResult => nativeJson("zipPath", path);
export const trashItem = (path: string): NativeResult => nativeJson("trashFile", path);
export const openItem = (path: string, share: boolean): NativeResult => nativeJson("openFile", path, share);
export const listRecycle = (): { name: string; size: number; modified: number }[] => {
  const r = nativeJson("listRecycle");
  return r.ok ? ((r.data?.items ?? []) as { name: string; size: number; modified: number }[]) : [];
};
export const restoreItem = (name: string): NativeResult => nativeJson("restoreFile", name);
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
