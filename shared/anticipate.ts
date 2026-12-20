/**
 * Asking before you ask: Diablo turns what it knows (screens you open at set times, unfinished tasks and notes) into
 * one small suggestion at the right moment, then checks whether the guess came true and keeps only guesses that do.
 * Pure logic; lib/anticipate.ts stores it. Suggestions only ask or tell, they never change anything by themselves.
 */
import { partOfDay, useName, usuals, type UseEvent } from "./usage";

export type Prediction = { id: string; kind: "usual" | "task" | "note" | "routine"; ref: string; at: number; result?: "hit" | "miss" };
export type TaskLite = { id: string; title: string; done?: boolean; dropped?: boolean; dueDate?: string };
export type NoteLite = { id: string; title: string; updatedAt: number; locked?: boolean; deleted?: boolean };
export type RoutineLite = { key: string; name: string; minute: number; steps: string[]; off?: boolean };
export type Context = { events: UseEvent[]; tasks: TaskLite[]; notes: NoteLite[]; routines?: RoutineLite[] };
export type Suggestion = { id: string; kind: Prediction["kind"]; ref: string; text: string };

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
export const USUAL_WINDOW = 45 * MIN; // a "usual screen" guess comes true if he opens it within 45 minutes
export const GOAL_WINDOW = 2 * DAY; // a task or note guess comes true if it moves within two days
export const GAP_BETWEEN = 3 * HOUR;
export const MAX_PER_DAY = 3;
export const MIN_TRIES = 5;
export const MIN_RATE = 0.3;

const dayKey = (t: number): string => new Date(t).toDateString();
const ymd = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Marks old guesses as hit or miss. Returns the same list object when nothing changed. */
export function resolve(log: Prediction[], ctx: Context, now: number): Prediction[] {
  let changed = false;
  const out = log.map((p) => {
    if (p.result) return p;
    let r: Prediction["result"];
    if (p.kind === "usual" || p.kind === "routine") {
      if (ctx.events.some((e) => e.k === p.ref && e.at > p.at && e.at <= p.at + USUAL_WINDOW)) r = "hit";
      else if (now > p.at + USUAL_WINDOW) r = "miss";
    } else if (p.kind === "task") {
      const t = ctx.tasks.find((x) => x.id === p.ref);
      if (!t || t.done || t.dropped) r = "hit";
      else if (now > p.at + GOAL_WINDOW) r = "miss";
    } else {
      const n = ctx.notes.find((x) => x.id === p.ref);
      if (n && n.updatedAt > p.at) r = "hit";
      else if (!n || now > p.at + GOAL_WINDOW) r = "miss";
    }
    if (!r) return p;
    changed = true;
    return { ...p, result: r };
  });
  return changed ? out : log;
}

export type Score = { hits: number; total: number };
export const score = (log: Prediction[], now: number, days = 7): Score => {
  const mine = log.filter((p) => p.result && now - p.at < days * DAY);
  return { hits: mine.filter((p) => p.result === "hit").length, total: mine.length };
};
export const scoreLine = (s: Score): string | null => (s.total ? `Guesses I made before you asked came true ${s.hits} times out of ${s.total} this week.` : null);

/** A kind of guess that keeps missing is switched off for that screen, task or note. */
const reliable = (log: Prediction[], kind: Prediction["kind"], ref: string): boolean => {
  const done = log.filter((p) => p.kind === kind && p.ref === ref && p.result);
  return done.length < MIN_TRIES || done.filter((p) => p.result === "hit").length / done.length >= MIN_RATE;
};

const cut = (s: string, n = 50): string => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

/** At most one suggestion, or null. */
export function suggest(ctx: Context, log: Prediction[], now: Date): Suggestion | null {
  const t = now.getTime();
  const today = log.filter((p) => dayKey(p.at) === dayKey(t));
  if (today.length >= MAX_PER_DAY) return null;
  if (log.length && t - log[log.length - 1].at < GAP_BETWEEN) return null;
  const asked = (kind: Prediction["kind"], ref: string, within: number): boolean => log.some((p) => p.kind === kind && p.ref === ref && t - p.at < within);

  // 1. A task that is due or late.
  const today_ = ymd(now), tomorrow_ = ymd(new Date(t + DAY));
  const task = ctx.tasks.filter((x) => !x.done && !x.dropped && x.dueDate && x.dueDate <= tomorrow_ && !asked("task", x.id, DAY) && reliable(log, "task", x.id)).sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1))[0];
  if (task) {
    const when = task.dueDate! < today_ ? "is late" : task.dueDate === today_ ? "is due today" : "is due tomorrow";
    return { id: `t${t}`, kind: "task", ref: task.id, text: `“${cut(task.title)}” ${when}. Want to deal with it now?` };
  }

  // 2. A routine Diablo wrote for him, around the time he usually does it.
  const minute0 = now.getHours() * 60 + now.getMinutes();
  const ran = (k: string): boolean => ctx.events.some((e) => e.k === k && dayKey(e.at) === dayKey(t));
  const routine = (ctx.routines ?? []).find((r) => {
    const d = Math.abs(r.minute - minute0);
    return !r.off && Math.min(d, 1440 - d) <= 40 && !ran(r.key) && !asked("routine", r.key, DAY) && reliable(log, "routine", r.key);
  });
  if (routine) return { id: `r${t}`, kind: "routine", ref: routine.key, text: `It is about the time you usually do your ${routine.name} (${routine.steps.slice(0, 3).join(", ")}). Say “run my ${routine.name}” and I'll do it.` };

  // 3. A screen he usually opens around now and has not opened today.
  const minute = now.getHours() * 60 + now.getMinutes();
  const openedToday = (k: string): boolean => ctx.events.some((e) => e.k === k && dayKey(e.at) === dayKey(t));
  const u = usuals(ctx.events).find((x) => {
    const d = Math.abs(x.minute - minute);
    return Math.min(d, 1440 - d) <= 40 && !openedToday(x.k) && !asked("usual", x.k, DAY) && reliable(log, "usual", x.k);
  });
  if (u) {
    const half = ctx.notes.filter((n) => !n.locked && !n.deleted && t - n.updatedAt > DAY && t - n.updatedAt < 14 * DAY).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    const extra = u.k === "notes" && half ? ` You were in the middle of “${cut(half.title, 40)}”.` : "";
    return { id: `u${t}`, kind: "usual", ref: u.k, text: `It is about the time you usually open ${useName(u.k)} (${partOfDay(u.minute)}).${extra}` };
  }

  // 4. A note he was working on a few days ago and left.
  const note = ctx.notes.filter((n) => !n.locked && !n.deleted && t - n.updatedAt > 2 * DAY && t - n.updatedAt < 10 * DAY && !asked("note", n.id, 5 * DAY) && reliable(log, "note", n.id)).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (note && ctx.events.filter((e) => e.k === "notes").length >= 3) return { id: `n${t}`, kind: "note", ref: note.id, text: `You left “${cut(note.title)}” unfinished a few days ago. Want to pick it up?` };
  return null;
}

export const record = (log: Prediction[], s: Suggestion, now: number): Prediction[] => [...log, { id: s.id, kind: s.kind, ref: s.ref, at: now }].slice(-200);
