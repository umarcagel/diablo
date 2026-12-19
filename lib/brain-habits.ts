/** Habits on this phone (see shared/brain/habits.ts): stored locally, never shared. */
import { dueNow, habits, isYes, offerText, record, type HabitEvent } from "../shared/brain/habits";
import { brainOn } from "./brain";
import { kv } from "./storage";

const EVENTS = "diablo.habits.events.v1";
const OFFERED = "diablo.habits.offered.v1";
let pending: { ex: string; at: number } | null = null;

const load = async <T,>(key: string, fallback: T): Promise<T> => {
  try { const raw = await kv.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
};

export async function noteSaid(text: string): Promise<void> {
  try {
    if (!(await brainOn())) return;
    const events = await load<HabitEvent[]>(EVENTS, []);
    const next = record(events, text, new Date());
    if (next !== events) await kv.setItem(EVENTS, JSON.stringify(next));
  } catch { /* never breaks a turn */ }
}

/** If the user answers "yes" to an offered habit, return the phrase to run; otherwise the text unchanged. */
export function confirmHabit(text: string): string {
  if (pending && Date.now() - pending.at < 15 * 60_000 && isYes(text)) {
    const ex = pending.ex;
    pending = null;
    return ex;
  }
  return text;
}

/** A line offering the usual thing for this time of day, or null. At most once a day per habit. */
export async function habitOffer(): Promise<string | null> {
  try {
    if (!(await brainOn())) return null;
    const events = await load<HabitEvent[]>(EVENTS, []);
    const offered = await load<Record<string, number>>(OFFERED, {});
    const now = new Date();
    const h = dueNow(habits(events), events, offered, now);
    if (!h) return null;
    offered[h.t] = Math.floor(now.getTime() / 86_400_000);
    await kv.setItem(OFFERED, JSON.stringify(offered));
    pending = { ex: h.ex, at: Date.now() };
    return offerText(h);
  } catch { return null; }
}
