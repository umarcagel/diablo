/**
 * Habits: things the user asks for again and again around the same time of day. Diablo notices them and offers to do
 * them at that time. Stays on the phone; nothing here is ever shared with other devices or providers. Pure logic.
 */
import { templateOf } from "../learned";
import { isPrivate } from "./private";

export type HabitEvent = { t: string; ex: string; at: number; min: number };
export type Habit = { t: string; ex: string; minute: number; days: number };

export const KEEP_DAYS = 36500;
export const MIN_DAYS = 3;
export const WINDOW_MIN = 75;
const DAY = 86_400_000;

export const minuteOfDay = (d: Date): number => d.getHours() * 60 + d.getMinutes();
const gap = (a: number, b: number): number => { const d = Math.abs(a - b); return Math.min(d, 1440 - d); };

/** Add what the user just said. Returns the (trimmed) list. */
export function record(events: HabitEvent[], text: string, now: Date): HabitEvent[] {
  const ex = String(text ?? "").trim();
  if (ex.length < 6 || ex.length > 120 || isPrivate(ex) || /^(?:yes|yeah|ok|okay|sure|no|thanks|thank you|stop|cancel)\b/i.test(ex)) return events;
  const { template } = templateOf(ex);
  if (template.length < 6) return events;
  const at = now.getTime();
  return [...events.filter((e) => at - e.at < KEEP_DAYS * DAY), { t: template, ex, at, min: minuteOfDay(now) }].slice(-1_000_000);
}

/** Phrases said on at least MIN_DAYS different days at about the same time of day. */
export function habits(events: HabitEvent[]): Habit[] {
  const groups = new Map<string, HabitEvent[]>();
  for (const e of events) groups.set(e.t, [...(groups.get(e.t) ?? []), e]);
  const out: Habit[] = [];
  for (const [t, list] of groups) {
    // Find the time of day where the most distinct days cluster.
    let best: { minute: number; days: Set<string>; ex: string } | null = null;
    for (const c of list) {
      const near = list.filter((e) => gap(e.min, c.min) <= WINDOW_MIN / 2);
      const days = new Set(near.map((e) => Math.floor((e.at + 0) / DAY)));
      if (!best || days.size > best.days.size) best = { minute: Math.round(near.reduce((s, e) => s + e.min, 0) / near.length), days, ex: near[near.length - 1].ex };
    }
    if (best && best.days.size >= MIN_DAYS) out.push({ t, ex: best.ex, minute: best.minute, days: best.days.size });
  }
  return out.sort((a, b) => b.days - a.days);
}

/** The habit to offer right now, if any: its time is near, and it was not offered or done today. */
export function dueNow(list: Habit[], events: HabitEvent[], offered: Record<string, number>, now: Date): Habit | null {
  const today = Math.floor(now.getTime() / DAY);
  const m = minuteOfDay(now);
  for (const h of list) {
    if (gap(h.minute, m) > WINDOW_MIN / 2) continue;
    if ((offered[h.t] ?? -1) === today) continue;
    if (events.some((e) => e.t === h.t && Math.floor(e.at / DAY) === today)) continue;
    return h;
  }
  return null;
}

export const clock = (minute: number): string => {
  const h = Math.floor(minute / 60) % 24;
  const m = minute % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${m < 10 ? "0" : ""}${m} ${h < 12 ? "am" : "pm"}`;
};

export const offerText = (h: Habit): string => `Around ${clock(h.minute)} you often ask “${h.ex}” (${h.days} days lately). Want me to do it now? Just say yes.`;

export const isYes = (text: string): boolean => /^(?:yes|yeah|yep|yup|sure|ok|okay|do it|go ahead|please do|yes please)[.! ]*$/i.test(String(text ?? "").trim());
