/** Free my phone: removes big videos that Night shift has safely copied to the PC. Nothing is deleted outright: a removed video waits 7 days in the recycle folder. */
import { getFile } from "./link";
import { checkedCopies, findPc } from "./pc-link";
import { deleteRecycled, fileProperties, restoreItem, thumbUri, trashItem } from "./files-api";
import { kv } from "./storage";
import { DEFAULT_MIN_MB, dueForPurge, offers, parseGone, type Gone, type Offer } from "../shared/free-phone";
import type { Peer } from "../shared/link";

const MIN = "diablo.free.minMB";
const KEEP = "diablo.free.keep";
const GONE = "diablo.free.gone";

export const loadMinMb = async (): Promise<number> => Number(await kv.getItem(MIN)) || DEFAULT_MIN_MB;
export const saveMinMb = (mb: number): Promise<void> => kv.setItem(MIN, String(mb));
export const loadKeep = async (): Promise<string[]> => { try { const a = JSON.parse((await kv.getItem(KEEP)) ?? "[]"); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };
export const saveKeep = (list: string[]): Promise<void> => kv.setItem(KEEP, JSON.stringify(list));
export const loadGone = async (): Promise<Gone[]> => parseGone(await kv.getItem(GONE));
const saveGone = (list: Gone[]): Promise<void> => kv.setItem(GONE, JSON.stringify(list));

export type Look = { ok: true; pc: Peer; offers: Offer[]; copies: number } | { ok: false; error: string };

/** Asks the PC what it has checked, and works out which videos may be offered. */
export async function look(): Promise<Look> {
  const pc = await findPc();
  if (!pc) return { ok: false, error: "Your PC is not reachable. Free my phone only offers videos the PC has confirmed, so it needs the PC to be on and on the same Wi-Fi." };
  const c = await checkedCopies(pc);
  if (!c.ok) return { ok: false, error: c.error ?? "The PC did not answer." };
  if (!c.items.length) return { ok: false, error: "Night shift has not copied any videos from this phone yet. It runs at night on the PC (or tap Run Night shift now there)." };
  const minMb = await loadMinMb();
  const keep = await loadKeep();
  const list = offers(c.items, (p) => { const r = fileProperties(p); return r.ok && r.props && !r.props.dir ? { size: r.props.size, modified: r.props.modified } : null; }, { minBytes: minMb * 1048576, now: Date.now(), keep });
  return { ok: true, pc, offers: list, copies: c.items.length };
}

/** Removes the chosen videos: a preview is saved, then the video goes to the recycle folder for 7 days. */
export async function remove(pc: Peer, chosen: Offer[]): Promise<{ done: number; failed: number }> {
  const gone = await loadGone();
  let done = 0, failed = 0;
  for (const o of chosen) {
    const thumb = (await thumbUri(o.path, o.modified, 240)) ?? "";
    const r = trashItem(o.path);
    if (!r.ok) { failed++; continue; }
    gone.unshift({ id: `${Date.now()}-${done}`, path: o.path, name: o.name, size: o.size, pcName: pc.name, pcPath: o.pcPath, at: Date.now(), recycled: String(r.data?.recycled ?? ""), thumb, purged: false });
    done++;
  }
  await saveGone(gone);
  return { done, failed };
}

/** Clears what has waited 7 days in the recycle folder. The preview stays. */
export async function purgeExpired(): Promise<void> {
  try {
    const gone = await loadGone();
    const due = dueForPurge(gone, Date.now());
    if (!due.length) return;
    for (const g of due) { deleteRecycled(g.recycled); g.purged = true; }
    await saveGone(gone);
  } catch { /* best effort */ }
}

/** Gets a removed video back: from the recycle folder if it is still there, otherwise from the PC. */
export async function bringBack(g: Gone, pc: Peer | null): Promise<{ ok: boolean; error?: string }> {
  if (!g.purged && g.recycled && restoreItem(g.recycled).ok) { await forget(g.id); return { ok: true }; }
  const where = pc ?? (await findPc());
  if (!where) return { ok: false, error: "Your PC is not reachable. It will come back when you are near it." };
  const r = await getFile(where, g.pcPath, g.path);
  if (r.ok) await forget(g.id);
  return r.ok ? { ok: true } : { ok: false, error: String(r.error ?? "Could not get it from the PC.") };
}
export async function forget(id: string): Promise<void> { await saveGone((await loadGone()).filter((g) => g.id !== id)); }
