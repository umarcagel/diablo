/** The music queue: pure logic for next, previous, shuffle and repeat. No sound code here. */
export type Track = { path: string; name: string };
export type Repeat = "off" | "all" | "one";
export type Queue = { items: Track[]; order: number[]; pos: number; shuffle: boolean; repeat: Repeat };

const inOrder = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

/** Fisher-Yates shuffle that keeps `first` at the front. */
function shuffled(n: number, first: number, rand: () => number): number[] {
  const rest = inOrder(n).filter((i) => i !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return n ? [first, ...rest] : [];
}

export function startQueue(items: Track[], index: number, opts: { shuffle?: boolean; repeat?: Repeat; rand?: () => number } = {}): Queue {
  const at = Math.min(Math.max(0, index), Math.max(0, items.length - 1));
  const shuffle = !!opts.shuffle;
  return { items, order: shuffle ? shuffled(items.length, at, opts.rand ?? Math.random) : inOrder(items.length), pos: shuffle ? 0 : at, shuffle, repeat: opts.repeat ?? "all" };
}

export const currentTrack = (q: Queue): Track | null => q.items[q.order[q.pos]] ?? null;

/** The next track. `auto` is true when a song ended by itself. Returns null when playing should stop. */
export function advance(q: Queue, auto: boolean): Queue | null {
  if (!q.items.length) return null;
  if (auto && q.repeat === "one") return q;
  if (q.pos + 1 < q.order.length) return { ...q, pos: q.pos + 1 };
  if (auto && q.repeat === "off") return null;
  return { ...q, pos: 0 };
}

export function back(q: Queue): Queue {
  if (!q.items.length) return q;
  return { ...q, pos: q.pos > 0 ? q.pos - 1 : q.order.length - 1 };
}

export function setShuffle(q: Queue, on: boolean, rand: () => number = Math.random): Queue {
  if (on === q.shuffle) return q;
  const now = q.order[q.pos] ?? 0;
  if (on) return { ...q, shuffle: true, order: shuffled(q.items.length, now, rand), pos: 0 };
  return { ...q, shuffle: false, order: inOrder(q.items.length), pos: now };
}

export const nextRepeat = (r: Repeat): Repeat => (r === "all" ? "one" : r === "one" ? "off" : "all");

/** "3 of 20" for the queue position. */
export const positionText = (q: Queue): string => (q.items.length ? `${q.order[q.pos] + 1} of ${q.items.length}` : "");

/** The song name without its file ending, for titles. */
export const songTitle = (name: string): string => name.replace(/\.[A-Za-z0-9]{2,5}$/, "").replace(/[_]+/g, " ").trim() || name;
