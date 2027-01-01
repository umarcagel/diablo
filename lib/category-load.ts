/**
 * A whole category (all pictures, all videos …) from the saved index, read in big pieces off the app's main thread, so the screen
 * never waits and your finger is never blocked. `onPart` gets the list so far; the first piece arrives at once.
 */
import { callAsync } from "./files-api";
import type { FileItem } from "../shared/files";

export async function loadCategoryAll(kind: string, sort: string, onPart: (items: FileItem[]) => void, stillWanted: () => boolean, startWith: FileItem[] = []): Promise<FileItem[]> {
  let items: FileItem[] = startWith;
  for (let guard = 0; guard < 2000; guard++) {
    if (!stillWanted()) return items;
    const r = await callAsync("indexCategoryAsync", kind, sort, items.length, 2000, "[]");
    if (!r.ok) break;
    const d = (r.data ?? {}) as { items?: FileItem[]; total?: number };
    const part = d.items ?? [];
    if (!part.length) break;
    items = items.concat(part);
    if (!stillWanted()) return items;
    onPart(items);
    if (items.length >= Number(d.total ?? 0)) break;
  }
  return items;
}
