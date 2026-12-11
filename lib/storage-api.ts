/** Storage numbers and lists for the Files home, from the private file index and a live duplicate scan. Nothing here changes any file. */
import type { FileItem } from "../shared/files";
import type { DupGroup, Stats } from "../shared/storage-view";
import type { ApkRow } from "../shared/apk";
import { callAsync } from "./files-api";
import { nativeBool, nativeJson, nativeString } from "./phone-control";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Lists the phone's files again (quick) and waits for it, so the numbers are fresh. */
export async function prepareIndex(maxMs = 25000): Promise<void> {
  try {
    nativeJson("indexRefresh", false);
    const end = Date.now() + maxMs;
    await sleep(400);
    while (Date.now() < end) {
      const st = nativeJson("indexStatus");
      if (!st.ok || !(st.data as { running?: boolean }).running) return;
      await sleep(600);
    }
  } catch {
    /* use whatever the index already holds */
  }
}

export function categoryStats(): Stats | null {
  try {
    const r = nativeJson("indexCategoryStats");
    return r.ok ? ((r.data?.categories ?? {}) as Stats) : null;
  } catch {
    return null;
  }
}

export type LensSort = "date" | "size" | "name";

export function categoryFiles(kind: string, sort: LensSort, offset: number, limit: number, minBytes = 0, sinceDays = 0, olderDays = 0, under = ""): { items: FileItem[]; total: number } {
  try {
    const r = nativeJson("indexCategoryFiles", kind, sort, offset, limit, minBytes, sinceDays, olderDays, under);
    return r.ok ? { items: (r.data?.items ?? []) as FileItem[], total: Number(r.data?.total ?? 0) } : { items: [], total: 0 };
  } catch {
    return { items: [], total: 0 };
  }
}

export async function duplicateGroups(limit = 60): Promise<DupGroup[]> {
  const r = await callAsync("findDuplicatesAsync", limit);
  return r.ok ? ((r.data?.groups ?? []) as DupGroup[]) : [];
}

export type Junk = { empty: FileItem[]; thumbs: FileItem[]; temp: FileItem[]; zero: FileItem[]; thumbBytes: number; tempBytes: number };

/** Looks for empty folders, thumbnail caches and temp files. Only looks; nothing is deleted here. */
export async function junkScan(): Promise<Junk | null> {
  const r = await callAsync("junkScan");
  if (!r.ok) return null;
  const d = r.data ?? {};
  return {
    empty: (d.empty ?? []) as FileItem[],
    thumbs: (d.thumbs ?? []) as FileItem[],
    temp: (d.temp ?? []) as FileItem[],
    zero: (d.zero ?? []) as FileItem[],
    thumbBytes: Number(d.thumbBytes ?? 0),
    tempBytes: Number(d.tempBytes ?? 0),
  };
}

export async function apkInfo(paths: string[]): Promise<Partial<ApkRow>[]> {
  const r = await callAsync("apkInfo", JSON.stringify(paths));
  return r.ok ? ((r.data?.items ?? []) as Partial<ApkRow>[]) : [];
}

export const canInstallApks = (): boolean => {
  try {
    return nativeBool("canInstallApks");
  } catch {
    return true;
  }
};
export const openInstallSettings = (): void => {
  try {
    nativeJson("openInstallSettings");
  } catch {
    /* ignore */
  }
};

export type Volume = { name: string; free: number; total: number };
export function storageVolumes(): Volume[] {
  try {
    const r = nativeJson("storageVolumes");
    return r.ok ? ((r.data?.volumes ?? []) as Volume[]) : [];
  } catch {
    return [];
  }
}

/** The real file path, needed to show or play a file from a memory card. */
export function absolutePath(path: string): string {
  try {
    return nativeString("absolutePath", path);
  } catch {
    return "";
  }
}

export { syncIndex } from "./files-api";
