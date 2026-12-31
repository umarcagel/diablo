import type { FileItem } from "../shared/files";
import { DEFAULT_RULES, excludeJson, parseRules } from "../shared/music-hide";
import { callAsync } from "./files-api";
import { kv } from "./storage";

const KEY = "diablo.music.hidden.v1"; // the folders you hid, for good

export async function loadHidden(): Promise<string[]> {
  try {
    const raw = await kv.getItem(KEY);
    return parseRules(raw === null || raw === undefined ? null : JSON.parse(raw));
  } catch {
    return [...DEFAULT_RULES];
  }
}
export const saveHidden = (rules: string[]): Promise<void> => kv.setItem(KEY, JSON.stringify(rules)).catch(() => undefined);

export type SongSort = "new" | "old" | "name" | "size";
export type Loaded = { items: FileItem[]; total: number; all: number };

/**
 * Every song from the saved index, outside the hidden folders, read in big pieces off the app's main thread.
 * `onPart` gets the list so far (the first piece arrives at once), so the screen is never waiting for the whole list.
 */
export async function loadSongs(sort: SongSort, rules: readonly string[], onPart?: (items: FileItem[]) => void): Promise<Loaded> {
  let items: FileItem[] = [];
  let total = 0, all = 0;
  for (let guard = 0; guard < 100; guard++) {
    const r = await callAsync("indexCategoryAsync", "audio", sort, items.length, 2000, excludeJson(rules));
    if (!r.ok) break;
    const d = (r.data ?? {}) as { items?: FileItem[]; total?: number; all?: number };
    const part = d.items ?? [];
    total = Number(d.total ?? 0);
    all = Number(d.all ?? 0);
    if (!part.length) break;
    items = items.concat(part);
    if (items.length < total) onPart?.(items);
    if (items.length >= total) break;
  }
  return { items, total, all };
}

export async function loadAudioFolders(): Promise<{ dir: string; count: number }[]> {
  const r = await callAsync("indexFoldersAsync", "audio");
  const list = r.ok ? ((r.data as { folders?: { dir: string; count: number }[] } | undefined)?.folders ?? []) : [];
  return list.map((f) => ({ dir: String(f.dir ?? ""), count: Number(f.count ?? 0) }));
}
