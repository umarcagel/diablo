/**
 * Routines Diablo writes for itself: when the user asks for the same few things in the same order on several days
 * ("read my tasks", then "ring my other phone"), Diablo offers to save the sequence under a short name and run it
 * with one phrase. Stays on the phone. Pure logic, unit tested.
 */
import type { HabitEvent } from "./habits";
import { minuteOfDay } from "./habits";

export type Routine = { name: string; steps: string[]; keys: string[]; at: number; minute?: number; off?: boolean };

/** The key under which a routine's runs are counted in the usage record. */
export const routineKey = (name: string): string => `r-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 26)}`;
export type Candidate = { key: string; keys: string[]; steps: string[]; days: number; minute: number };

const GAP = 8 * 60_000;
const DAY = 86_400_000;
export const MIN_DAYS = 3;

/** Events grouped into stretches of conversation with no pause longer than eight minutes. */
export function episodes(events: HabitEvent[]): HabitEvent[][] {
  const sorted = [...events].sort((a, b) => a.at - b.at);
  const out: HabitEvent[][] = [];
  for (const e of sorted) {
    const last = out[out.length - 1];
    if (last && e.at - last[last.length - 1].at <= GAP) last.push(e);
    else out.push([e]);
  }
  return out;
}

/** Sequences of 2 to 4 different steps that were repeated, in the same order, on at least three days. */
export function candidates(events: HabitEvent[]): Candidate[] {
  const groups = new Map<string, { keys: string[]; steps: string[]; days: Set<number>; mins: number[]; at: number }>();
  for (const ep of episodes(events)) {
    // Drop immediate repeats of the same step.
    const seq = ep.filter((e, i) => i === 0 || e.t !== ep[i - 1].t).slice(0, 4);
    if (seq.length < 2 || new Set(seq.map((e) => e.t)).size < 2) continue;
    // Any run of 2-4 steps inside a longer episode also counts, so a routine can start mid-conversation.
    for (let len = 2; len <= Math.min(4, seq.length); len++) {
      for (let s = 0; s + len <= seq.length; s++) {
        const part = seq.slice(s, s + len);
        const key = part.map((e) => e.t).join(">");
        const g = groups.get(key) ?? { keys: part.map((e) => e.t), steps: [], days: new Set<number>(), mins: [], at: 0 };
        g.days.add(Math.floor(part[0].at / DAY));
        g.mins.push(part[0].min);
        if (part[0].at >= g.at) { g.at = part[0].at; g.steps = part.map((e) => e.ex); }
        groups.set(key, g);
      }
    }
  }
  const all = [...groups.entries()].filter(([, g]) => g.days.size >= MIN_DAYS).map(([key, g]) => ({ key, keys: g.keys, steps: g.steps, days: g.days.size, minute: Math.round(g.mins.reduce((a, b) => a + b, 0) / g.mins.length) }));
  // Prefer the longest sequence; drop shorter ones it already contains.
  return all.filter((c) => !all.some((o) => o !== c && o.keys.length > c.keys.length && o.key.includes(c.key))).sort((a, b) => b.days - a.days);
}

const part = (minute: number): string => (minute < 11 * 60 ? "morning" : minute < 17 * 60 ? "afternoon" : minute < 21 * 60 ? "evening" : "night");

/** A short name such as "morning routine", made unique among the saved ones. */
export function nameFor(c: Candidate, saved: Routine[]): string {
  const base = `${part(c.minute)} routine`;
  let name = base;
  for (let i = 2; saved.some((r) => r.name === name); i++) name = `${part(c.minute)} routine ${i}`;
  return name;
}

export function nextOffer(events: HabitEvent[], saved: Routine[], offered: Record<string, number>, now: number): Candidate | null {
  const today = Math.floor(now / DAY);
  for (const c of candidates(events)) {
    if (saved.some((r) => r.keys.join(">") === c.key)) continue;
    if ((offered[c.key] ?? -1) === today) continue;
    return c;
  }
  return null;
}

export const offerText = (c: Candidate): string => `You often do these in a row: ${c.steps.map((s, i) => `${i + 1}) ${s}`).join(", ")}. Want me to save them as a routine you can start with one phrase? Just say yes.`;

export function save(list: Routine[], c: Candidate, now: number): { list: Routine[]; routine: Routine } {
  const routine: Routine = { name: nameFor(c, list), steps: c.steps.slice(0, 4), keys: c.keys, at: now, minute: c.minute };
  return { list: [...list, routine].slice(-20), routine };
}

export type Command = { kind: "pause" | "resume"; routine: Routine } | { kind: "run"; routine: Routine } | { kind: "list" } | { kind: "delete"; routine: Routine } | { kind: "unknown"; name: string };

const find = (list: Routine[], word: string): Routine | undefined => {
  const w = word.toLowerCase().replace(/^my\s+/, "").replace(/\s*routine$/, "").trim();
  if (!w) return undefined;
  return list.find((r) => r.name === `${w} routine`) ?? list.find((r) => r.name.startsWith(w));
};

/** Understands "run my morning routine", "morning routine", "what routines do I have", "delete my morning routine". */
export function parseCommand(list: Routine[], text: string): Command | null {
  const t = String(text ?? "").trim().replace(/[.!?]+$/, "");
  if (/^(?:what|which|show|list)(?: are)?(?: me)?(?: my| the)? routines?(?: do i have)?$/i.test(t) || /^my routines$/i.test(t)) return { kind: "list" };
  const del = /^(?:delete|remove|forget|cancel) (?:my |the )?(.+?) routine$/i.exec(t);
  if (del) { const r = find(list, del[1]); return r ? { kind: "delete", routine: r } : { kind: "unknown", name: del[1] }; }
  const pr = /^(pause|turn off|switch off|disable|stop|resume|turn on|switch on|enable) (?:my |the )?(.+?) routine$/i.exec(t);
  if (pr) { const r = find(list, pr[2]); return r ? { kind: /^(?:pause|turn off|switch off|disable|stop)$/i.test(pr[1]) ? "pause" : "resume", routine: r } : { kind: "unknown", name: pr[2] }; }
  const run = /^(?:(?:please )?(?:run|do|start|begin|play|go through|open|launch) )?(?:my |the )?(.+?) routine$/i.exec(t);
  if (run) {
    const r = find(list, run[1]);
    if (r) return { kind: "run", routine: r };
    if (/^(?:run|do|start|begin|play|go through|launch) /i.test(t)) return { kind: "unknown", name: run[1] };
  }
  return null;
}

export function parseList(raw: string | null | undefined): Routine[] {
  try {
    const v = JSON.parse(String(raw ?? "[]")) as unknown;
    return Array.isArray(v) ? v.filter((r): r is Routine => !!r && typeof (r as Routine).name === "string" && Array.isArray((r as Routine).steps)) : [];
  } catch { return []; }
}

export { minuteOfDay };
