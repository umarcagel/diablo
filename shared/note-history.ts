/** The last few versions of each note, so a bad edit can be undone later. */
export type Version = { at: string; title: string; text: string };
export type HistMap = Record<string, Version[]>;
export const MAX_VERSIONS = 1_000_000_000; // never dropped: every saved version stays
export const MIN_GAP_MS = 5 * 60 * 1000;

export function parseHist(raw: unknown): HistMap {
  const out: HistMap = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const ok = list.filter((v): v is Version => !!v && typeof (v as Version).at === "string" && typeof (v as Version).text === "string" && typeof (v as Version).title === "string");
    if (ok.length) out[id] = ok.slice(0, MAX_VERSIONS);
  }
  return out;
}

/** Newest first. Same words as the newest version: nothing added. Within five minutes of the newest: it is replaced (one editing session = one version). */
export function pushVersion(h: HistMap, id: string, v: { title: string; text: string }, now: Date = new Date()): HistMap {
  const cur = h[id] ?? [];
  const top = cur[0];
  if (top && top.title === v.title && top.text === v.text) return h;
  const snap: Version = { at: now.toISOString(), title: v.title, text: v.text };
  const rest = top && now.getTime() - Date.parse(top.at) < MIN_GAP_MS && cur.length > 1 ? cur.slice(1) : cur;
  return { ...h, [id]: [snap, ...rest].slice(0, MAX_VERSIONS) };
}
export const versionsOf = (h: HistMap, id: string): Version[] => h[id] ?? [];
export function dropHistory(h: HistMap, liveIds: Set<string>): HistMap {
  return Object.fromEntries(Object.entries(h).filter(([id]) => liveIds.has(id)));
}
