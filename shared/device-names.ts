/** Device names. A device is always told apart by its hidden id; names are only labels, so they can never clash.
 *  What this phone shows: my own nickname for it first, then the name its owner chose, then the name it had when it was paired. */
export type Names = { nick: Record<string, string>; owner: Record<string, string> };
export const NO_NAMES: Names = { nick: {}, owner: {} };

const clean = (s: unknown) => String(s ?? "").trim().slice(0, 40);

export const displayName = (n: Names, pid: string, stored: string): string => n.nick[pid] || n.owner[pid] || stored;

export function withNick(n: Names, pid: string, nick: string): Names {
  const next = { ...n.nick };
  const v = clean(nick);
  if (v) next[pid] = v; else delete next[pid];
  return { ...n, nick: next };
}

/** The device told us its own name. Returns the same object when nothing changed. */
export function withOwner(n: Names, pid: string, name: string): Names {
  const v = clean(name);
  if (!pid || !v || n.owner[pid] === v) return n;
  return { ...n, owner: { ...n.owner, [pid]: v } };
}

export function parseNames(raw: string | null): Names {
  try {
    const j = JSON.parse(raw ?? "{}") as Partial<Names>;
    const pick = (o: unknown) => Object.fromEntries(Object.entries((o && typeof o === "object" ? o : {}) as Record<string, unknown>).map(([k, v]) => [k, clean(v)]).filter(([, v]) => v));
    return { nick: pick(j.nick), owner: pick(j.owner) };
  } catch {
    return NO_NAMES;
  }
}
