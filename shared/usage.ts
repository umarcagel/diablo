/**
 * Quiet usage learning: which parts of Diablo he opens, and when, without him saying anything about it.
 * Only the screen's name and the time of day are kept (never what is inside). Stays on the phone and in the locked
 * backup. Pure logic; the phone code that stores it is lib/usage.ts.
 */
export type UseEvent = { k: string; at: number; min: number };
export type Usual = { k: string; days: number; minute: number };

export const USE_KEEP_DAYS = 36500;
export const USE_MIN_DAYS = 4;
export const USE_WINDOW_MIN = 120;
const DAY = 86_400_000;

const NAMES: Record<string, string> = {
  workspace: "the chat", files: "Files", notes: "Notes", alarms: "Alarms", browser: "the browser", inbox: "the inbox", people: "People",
  data: "Data", devices: "Devices", model: "the AI models", saved: "Saved videos",
};
export const useName = (k: string): string => NAMES[k] ?? k.replace(/[-_]/g, " ");

const gap = (a: number, b: number): number => { const d = Math.abs(a - b); return Math.min(d, 1440 - d); };

/** Only well-formed events: drops nulls and anything that is not {k, at, min}. Repairs a list damaged earlier. */
export const cleanEvents = (raw: unknown): UseEvent[] =>
  (Array.isArray(raw) ? raw : []).filter((e): e is UseEvent => !!e && typeof e.k === "string" && typeof e.at === "number" && typeof e.min === "number");

export function recordUse(events: UseEvent[], key: string, now: Date): UseEvent[] {
  const k = String(key ?? "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,30}$/.test(k)) return events;
  const at = now.getTime();
  events = cleanEvents(events);
  const last = events[events.length - 1];
  if (last && last.k === k && at - last.at < 10 * 60_000) return events; // same screen again within 10 minutes is one use
  return [...events.filter((e) => at - e.at < USE_KEEP_DAYS * DAY), { k, at, min: now.getHours() * 60 + now.getMinutes() }].slice(-1_000_000);
}

/** Screens opened on at least USE_MIN_DAYS different days at about the same time of day. Chat is skipped (always open). */
export function usuals(events0: UseEvent[]): Usual[] {
  const events = cleanEvents(events0);
  const by = new Map<string, UseEvent[]>();
  for (const e of events) if (e.k !== "workspace" && !e.k.startsWith("r-")) by.set(e.k, [...(by.get(e.k) ?? []), e]);
  const out: Usual[] = [];
  for (const [k, list] of by) {
    let best: { minute: number; days: number } | null = null;
    for (const c of list) {
      const near = list.filter((e) => gap(e.min, c.min) <= USE_WINDOW_MIN / 2);
      const days = new Set(near.map((e) => Math.floor(e.at / DAY))).size;
      if (!best || days > best.days) best = { minute: Math.round(near.reduce((s, e) => s + e.min, 0) / near.length), days };
    }
    if (best && best.days >= USE_MIN_DAYS) out.push({ k, ...best });
  }
  return out.sort((a, b) => b.days - a.days);
}

export const partOfDay = (minute: number): string => (minute < 5 * 60 ? "at night" : minute < 12 * 60 ? "in the morning" : minute < 17 * 60 ? "in the afternoon" : minute < 21 * 60 ? "in the evening" : "late at night");

export function usualLine(u: Usual): string {
  return `You open ${useName(u.k)} most days ${partOfDay(u.minute)} (${u.days} days lately).`;
}
