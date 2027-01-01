/** Where you stopped reading or scrolling, per file, note or list. Pure helpers; saving is in lib/position.ts. */
export type PosEntry = { y: number; at: number };
export type PosMap = Record<string, PosEntry>;

export const MAX_POSITIONS = 1_000_000_000;
/** Closer to the top than this is "the start": nothing to resume. */
export const MIN_RESUME = 120;

export function parsePositions(raw: unknown): PosMap {
  const out: PosMap = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const e = v as PosEntry;
    if (e && typeof e === "object" && Number.isFinite(e.y) && Number.isFinite(e.at)) out[k] = { y: Math.max(0, e.y), at: e.at };
  }
  return out;
}

/** Remember a position (back at the top forgets it). Keeps only the most recent MAX_POSITIONS. */
export function setPosition(m: PosMap, key: string, y: number, now: number, cap: number = MAX_POSITIONS): PosMap {
  const { [key]: _old, ...rest } = m;
  const next: PosMap = y < 1 ? rest : { ...rest, [key]: { y: Math.round(y), at: now } };
  const keys = Object.keys(next);
  if (keys.length <= cap) return next;
  keys.sort((a, b) => next[b].at - next[a].at);
  const keep: PosMap = {};
  for (const k of keys.slice(0, cap)) keep[k] = next[k];
  return keep;
}
