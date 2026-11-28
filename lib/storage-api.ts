/** Storage numbers and lists for the Files home, from the private file index and a live duplicate scan. Nothing here changes any file. */
import type { FileItem } from "../shared/files";
import type { DupGroup, Stats } from "../shared/storage-view";
import { callAsync } from "./files-api";
import { nativeJson } from "./phone-control";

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

export function categoryFiles(kind: string, sort: LensSort, offset: number, limit: number, minBytes = 0, sinceDays = 0): { items: FileItem[]; total: number } {
  try {
    const r = nativeJson("indexCategoryFiles", kind, sort, offset, limit, minBytes, sinceDays);
    return r.ok ? { items: (r.data?.items ?? []) as FileItem[], total: Number(r.data?.total ?? 0) } : { items: [], total: 0 };
  } catch {
    return { items: [], total: 0 };
  }
}

export async function duplicateGroups(limit = 60): Promise<DupGroup[]> {
  const r = await callAsync("findDuplicatesAsync", limit);
  return r.ok ? ((r.data?.groups ?? []) as DupGroup[]) : [];
}
