/**
 * Next step: after you ask for one thing, what do you usually ask for next? Diablo looks at pairs of requests that came
 * within 15 minutes of each other. When one request is followed by the same next request at least 4 times, and in at least
 * half of the times it was asked, Diablo offers that next step (it only offers, you say yes). Each offer is made at most
 * once in 3 days unless you accept it. Pure code, unit tested.
 */
import type { HabitEvent } from "./habits";

export const MIN_PAIRS = 4;
export const MIN_RATE = 0.5;
export const PAIR_GAP_MIN = 15;
export const OFFER_AGAIN_DAYS = 3;
const MIN = 60_000, DAY = 86_400_000;

export type Step = { from: string; to: string; fromEx: string; ex: string; pairs: number; total: number };

/** Every pair "after this, that" with how often it happened and how often the first one was asked at all. */
export function steps(events: HabitEvent[]): Step[] {
  const list = [...events].sort((a, b) => a.at - b.at);
  const total = new Map<string, number>();
  for (const e of list) total.set(e.t, (total.get(e.t) ?? 0) + 1);
  const pair = new Map<string, Step>();
  for (let i = 0; i + 1 < list.length; i++) {
    const a = list[i], b = list[i + 1];
    if (a.t === b.t || b.at - a.at > PAIR_GAP_MIN * MIN) continue;
    const k = `${a.t}\u0000${b.t}`;
    const s = pair.get(k);
    pair.set(k, { from: a.t, to: b.t, fromEx: a.ex, ex: b.ex, pairs: (s?.pairs ?? 0) + 1, total: total.get(a.t) ?? 1 });
  }
  return [...pair.values()];
}

export const key = (s: Step): string => `${s.from}>${s.to}`;

/** The offer to make right now, or null: the request just made has a usual next step that was not offered lately. */
export function nextFor(events: HabitEvent[], offered: Record<string, number>, now: number): Step | null {
  const last = events.reduce<HabitEvent | null>((m, e) => (!m || e.at > m.at ? e : m), null);
  if (!last || now - last.at > 5 * MIN || now < last.at) return null;
  const good = steps(events)
    .filter((s) => s.from === last.t && s.pairs >= MIN_PAIRS && s.pairs / s.total >= MIN_RATE)
    .filter((s) => now - (offered[key(s)] ?? 0) > OFFER_AGAIN_DAYS * DAY)
    .sort((a, b) => b.pairs / b.total - a.pairs / a.total || b.pairs - a.pairs);
  const s = good[0];
  return s ? { ...s, fromEx: last.ex } : null;
}

export const nextText = (s: Step): string => `After “${s.fromEx.slice(0, 60)}” you usually ask “${s.ex.slice(0, 80)}” (${s.pairs} of ${s.total} times). Want me to do that?`;
