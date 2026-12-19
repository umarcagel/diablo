/** Free my phone: which big videos may be offered for removal, and what happens afterwards. Pure rules, no phone or PC calls. */
export type Backed = { r: string; s: number; n: string; t: number; p: string }; // a copy the PC has checked: phone path, size, name, when, PC path
export type Local = { size: number; modified: number };
export type Offer = { path: string; name: string; size: number; modified: number; pcPath: string };

export const DEFAULT_MIN_MB = 100;
export const MIN_MB_STEPS = [50, 100, 200, 300, 500, 1000];
export const RECENT_DAYS = 3;
export const RECYCLE_DAYS = 7;
const DAY = 86400000;
const VIDEO = /\.(mp4|mkv|mov|avi|webm|3gp|m4v)$/i;

/** Videos the user may remove: big enough, already on the PC with the same size, not brand new, not marked Keep on phone, still on the phone. */
export function offers(backed: Backed[], local: (path: string) => Local | null, o: { minBytes: number; now: number; keep: string[] }): Offer[] {
  const keep = new Set(o.keep);
  const out: Offer[] = [];
  for (const b of backed) {
    if (!VIDEO.test(b.n) || b.s < o.minBytes || keep.has(b.r)) continue;
    const l = local(b.r);
    if (!l || l.size !== b.s) continue; // gone, or changed since the PC copied it: never offered
    if (o.now - l.modified < RECENT_DAYS * DAY) continue;
    out.push({ path: b.r, name: b.n, size: b.s, modified: l.modified, pcPath: b.p });
  }
  return out.sort((a, b) => b.size - a.size);
}

/** A video that was removed from the phone. It waits in the recycle folder, then only this small preview is left. */
export type Gone = { id: string; path: string; name: string; size: number; pcName: string; pcPath: string; at: number; recycled: string; thumb: string; purged: boolean };

export const daysLeft = (g: Gone, now: number): number => Math.max(0, Math.ceil((g.at + RECYCLE_DAYS * DAY - now) / DAY));
export const dueForPurge = (list: Gone[], now: number): Gone[] => list.filter((g) => !g.purged && g.recycled && now - g.at >= RECYCLE_DAYS * DAY);

export function parseGone(raw: string | null): Gone[] {
  try {
    const a = JSON.parse(raw ?? "[]");
    return Array.isArray(a) ? a.filter((g) => g && typeof g.path === "string" && typeof g.id === "string").map((g) => ({ id: String(g.id), path: String(g.path), name: String(g.name ?? ""), size: Number(g.size) || 0, pcName: String(g.pcName ?? ""), pcPath: String(g.pcPath ?? ""), at: Number(g.at) || 0, recycled: String(g.recycled ?? ""), thumb: String(g.thumb ?? ""), purged: !!g.purged })) : [];
  } catch {
    return [];
  }
}

export const humanBytes = (b: number): string => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : `${Math.round(b / 1048576)} MB`);
