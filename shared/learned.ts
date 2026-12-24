/**
 * Learned shortcuts: when the user phrases a simple request the same way and the AI handles it with
 * one safe tool call, Diablo remembers the phrasing and next time handles it on the phone (instant, free,
 * works offline). Only fixed phrases plus a time or a duration are learned. Pure logic, unit tested.
 */
import { parseClock } from "./alarms";

export const LEARNABLE = ["set_alarm", "add_task", "add_note", "list_alarms"] as const;
export const ACTIVATE_AFTER = 2;
export const MAX_SHORTCUTS = 1_000_000;

export type Shortcut = {
  /** Came from other Diablos (see shared-lessons/). */
  shared?: boolean;
  id: string;
  template: string;
  example: string;
  tool: string;
  /** Fixed arguments (the ones that never change between uses). */
  args: Record<string, unknown>;
  /** Argument name -> slot name filled from the new phrase ("time" or "dur"). */
  bind: Record<string, "time" | "dur">;
  seen: number;
  uses: number;
  active: boolean;
  createdAt: string;
};

export type Slots = { time?: string; dur?: number };

const TIME_RE = /\b(\d{1,2}[:.]\d{2}\s*(?:[ap]\.?m\.?)?|\d{1,2}\s*[ap]\.?m\.?)(?=\s|$)/;
const DUR_RE = /\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?)\b/;

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));

export function templateOf(text: string): { template: string; slots: Slots } {
  let t = text
    .toLowerCase()
    .replace(/[“”"!?,;]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^(hey |ok |okay )?diablo( ai)?\s+/, "")
    .replace(/^(please|can you|could you|would you)\s+/, "")
    .replace(/\s+please\.?$/, "")
    .trim();
  const slots: Slots = {};
  const time = TIME_RE.exec(t);
  if (time) {
    slots.time = time[1].replace(/\s+/g, "");
    t = t.replace(TIME_RE, "{time}");
  }
  const dur = DUR_RE.exec(t);
  if (dur) {
    const n = Number(dur[1]);
    slots.dur = Math.round(/^h/.test(dur[2]) ? n * 60 : n);
    t = t.replace(DUR_RE, "{dur}");
  }
  return { template: t.replace(/[.]+$/, "").trim(), slots };
}

const hhmm = (clock: string): string | null => {
  const c = parseClock(clock);
  return c ? `${pad(c.hour)}:${pad(c.minute)}` : null;
};

export type Candidate = Pick<Shortcut, "template" | "example" | "tool" | "args" | "bind">;

/** Turn "what the user said + the one tool call the AI made" into something learnable, or null. */
export function candidateFrom(text: string, calls: Array<{ name: string; arguments: string; ok: boolean }>): Candidate | null {
  if (calls.length !== 1 || !calls[0].ok) return null;
  const call = calls[0];
  if (!(LEARNABLE as readonly string[]).includes(call.name)) return null;
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(call.arguments) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!args || typeof args !== "object") return null;
  const { template, slots } = templateOf(text);
  if (template.length < 6 || template.length > 90) return null;
  if ("date" in args) return null; // dates go stale
  const bind: Candidate["bind"] = {};
  const fixed = { ...args };
  if (template.includes("{time}")) {
    if (typeof args.time !== "string" || !slots.time || hhmm(slots.time) !== hhmm(args.time)) return null;
    bind.time = "time";
    delete fixed.time;
  }
  if (template.includes("{dur}")) {
    if (typeof args.minutes_from_now !== "number" || slots.dur !== args.minutes_from_now) return null;
    bind.minutes_from_now = "dur";
    delete fixed.minutes_from_now;
  }
  // Free-form content (a task or note) only learns when the whole phrase is the same each time.
  return { template, example: text.trim().slice(0, 90), tool: call.name, args: fixed, bind };
}

const sameArgs = (a: Record<string, unknown>, b: Record<string, unknown>) => JSON.stringify(a) === JSON.stringify(b);

/** Add one observation. Returns the new list. */
export function observe(list: Shortcut[], c: Candidate, now = new Date()): Shortcut[] {
  const i = list.findIndex((s) => s.template === c.template && s.tool === c.tool && sameArgs(s.args, c.args) && sameArgs(s.bind, c.bind));
  if (i >= 0) {
    const s = list[i];
    const seen = s.seen + 1;
    const next = [...list];
    next[i] = { ...s, seen, active: s.active || seen >= ACTIVATE_AFTER };
    return next;
  }
  const item: Shortcut = { ...c, id: `sc_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 5)}`, seen: 1, uses: 0, active: false, createdAt: now.toISOString() };
  const next = [...list, item];
  return next.length > MAX_SHORTCUTS ? next.sort((a, b) => b.seen + b.uses - (a.seen + a.uses)).slice(0, MAX_SHORTCUTS) : next;
}

/** Find an active shortcut for this phrase and build the tool arguments. */
export function matchShortcut(list: Shortcut[], text: string): { shortcut: Shortcut; args: Record<string, unknown> } | null {
  const { template, slots } = templateOf(text);
  const s = list.find((x) => x.active && x.template === template);
  if (!s) return null;
  const args: Record<string, unknown> = { ...s.args };
  for (const [arg, slot] of Object.entries(s.bind)) {
    if (slot === "time") {
      const v = slots.time ? hhmm(slots.time) : null;
      if (!v) return null;
      args[arg] = v;
    } else {
      if (!slots.dur) return null;
      args[arg] = slots.dur;
    }
  }
  return { shortcut: s, args };
}
