import { dropHistory, parseHist, pushVersion, type HistMap, type Version } from "../shared/note-history";
import type { KV } from "./storage/store";

const KEY = "diablo.notehist.v1";
export async function loadHist(kv: KV): Promise<HistMap> {
  try {
    const raw = await kv.getItem(KEY);
    return raw ? parseHist(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}
// A history that could not be read is never treated as empty: nothing is recorded over it or cleaned out of it.
async function readHist(kv: KV): Promise<HistMap> {
  const raw = await kv.getItem(KEY);
  return raw ? parseHist(JSON.parse(raw)) : {};
}
export async function recordVersion(kv: KV, id: string, v: Pick<Version, "title" | "text">): Promise<void> {
  if (!v.text.trim() && !v.title.trim()) return;
  try {
    const h = await readHist(kv);
    const next = pushVersion(h, id, v);
    if (next !== h) await kv.setItem(KEY, JSON.stringify(next));
  } catch {
    /* history is a bonus; the note itself was already saved */
  }
}
export async function pruneHistory(kv: KV, live: Set<string>): Promise<void> {
  try {
    const h = await readHist(kv);
    const next = dropHistory(h, live);
    if (Object.keys(next).length !== Object.keys(h).length) await kv.setItem(KEY, JSON.stringify(next));
  } catch {
    /* nothing is cleaned when it cannot be read */
  }
}
