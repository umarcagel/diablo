/**
 * Persistent reminders: pure planning, no device access.
 * Every open task gets a reminder every day at the chosen hour until the user
 * confirms it is done (or drops it). Tone escalates with the task's age; dated
 * tasks get lead-up reminders. Diablo never marks a task done by itself.
 */
export type ReminderTask = {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
  dueDate?: string; // YYYY-MM-DD
  dropped?: boolean;
  critical?: boolean;
  snoozeCount?: number;
  snoozedUntil?: string; // YYYY-MM-DD: no reminders before this day
};

export type ReminderPrefs = { enabled: boolean; hour: number; quietStart: number; quietEnd: number; hushUntil?: string };
export const DEFAULT_PREFS: ReminderPrefs = { enabled: true, hour: 11, quietStart: 22, quietEnd: 7 };

export type Tone = "gentle" | "firm" | "ask" | "lead" | "due" | "overdue" | "replan";
export type PlannedReminder = { taskId: string; at: Date; title: string; body: string; tone: Tone };

export const WINDOW_DAYS = 14;
export const MAX_INDIVIDUAL = 10;
const DAY = 86_400_000;

export function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function dayStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
export function parseDueDate(s: string | undefined): string | undefined {
  if (!s) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim());
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}
function daysBetween(a: Date, b: Date): number {
  return Math.round((dayStart(b).getTime() - dayStart(a).getTime()) / DAY);
}
export function inQuiet(hour: number, prefs: ReminderPrefs): boolean {
  const { quietStart: s, quietEnd: e } = prefs;
  if (s === e) return false;
  return s < e ? hour >= s && hour < e : hour >= s || hour < e;
}

export function wording(t: ReminderTask, age: number, daysToDue: number | null): { tone: Tone; title: string; body: string } {
  const name = t.title;
  if ((t.snoozeCount ?? 0) >= 3)
    return { tone: "replan", title: "This one keeps slipping", body: `"${name}" has been put off ${t.snoozeCount} times. Do it, split it, hand it off, or drop it?` };
  if (daysToDue !== null) {
    if (daysToDue < 0) return { tone: "overdue", title: "Overdue", body: `"${name}" was due ${-daysToDue} day${daysToDue === -1 ? "" : "s"} ago. Is it done?` };
    if (daysToDue === 0) return { tone: "due", title: "Due today", body: `"${name}" is due today. Tap when it's done.` };
    return { tone: "lead", title: `Due in ${daysToDue} day${daysToDue === 1 ? "" : "s"}`, body: `"${name}" — coming up.` };
  }
  if (age >= 7) return { tone: "ask", title: "Still open after a week", body: `"${name}" — do it, split it, delegate it, or drop it?` };
  if (age >= 3) return { tone: "firm", title: "Reminder", body: `"${name}" is still open (day ${age}). Please deal with it or tell me why not.` };
  return { tone: "gentle", title: "Gentle reminder", body: `"${name}" — when you have a moment.` };
}

/** Rolling window of notifications for the next WINDOW_DAYS days. */
export function planReminders(tasks: ReminderTask[], prefs: ReminderPrefs, now: Date): PlannedReminder[] {
  if (!prefs.enabled) return [];
  const open = tasks
    .filter((t) => !t.done && !t.dropped)
    .sort((a, b) => Number(!!b.critical) - Number(!!a.critical) || a.createdAt.localeCompare(b.createdAt));
  const out: PlannedReminder[] = [];
  const hour = inQuiet(prefs.hour, prefs) ? prefs.quietEnd : prefs.hour;
  for (let i = 0; i < WINDOW_DAYS; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hour, 0, 0);
    if (day.getTime() <= now.getTime() + 30_000) continue;
    if (prefs.hushUntil && day.getTime() < new Date(prefs.hushUntil).getTime()) continue;
    const key = dayKey(day);
    const due: PlannedReminder[] = [];
    for (const t of open) {
      if (t.snoozedUntil && key < t.snoozedUntil) continue;
      const age = Math.max(0, daysBetween(new Date(t.createdAt), day));
      if (age < 1 && !t.dueDate) continue; // the day it was added, the chat already knows
      const dd = t.dueDate ? daysBetween(day, new Date(`${t.dueDate}T12:00:00`)) : null;
      // far-off dated tasks: only 7/3/1 days before, the day itself, then daily once overdue
      if (dd !== null && dd > 0 && ![7, 3, 1].includes(dd)) continue;
      const w = wording(t, age, dd);
      due.push({ taskId: t.id, at: day, title: w.title, body: w.body, tone: w.tone });
    }
    out.push(...due.slice(0, MAX_INDIVIDUAL));
    if (due.length > MAX_INDIVIDUAL) {
      const n = due.length - MAX_INDIVIDUAL;
      out.push({ taskId: "", at: new Date(day.getTime() + 60_000), title: "More open tasks", body: `${n} more task${n === 1 ? "" : "s"} waiting. Open Diablo to go through them.`, tone: "firm" });
    }
  }
  return out;
}

/** Next day string (for "snooze until tomorrow"). */
export function tomorrowKey(now: Date): string {
  return dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
}

/** Text for the 11am briefing inside the chat. */
export function briefingText(tasks: ReminderTask[], now: Date): string | null {
  const open = tasks.filter((t) => !t.done && !t.dropped);
  if (!open.length) return null;
  const today = dayKey(now);
  const lines = open.slice(0, 8).map((t) => {
    const flag = t.dueDate ? (t.dueDate < today ? " (overdue)" : t.dueDate === today ? " (due today)" : ` (due ${t.dueDate})`) : "";
    return `• ${t.title}${flag}`;
  });
  const more = open.length > 8 ? `\n…and ${open.length - 8} more.` : "";
  return `You have ${open.length} open task${open.length === 1 ? "" : "s"}:\n${lines.join("\n")}${more}\nTell me when one is done and I'll stop reminding you.`;
}

/** Sunday-afternoon review notifications for the next two Sundays. */
export function planWeekly(prefs: ReminderPrefs, now: Date, openCount: number): PlannedReminder[] {
  if (!prefs.enabled) return [];
  const out: PlannedReminder[] = [];
  const hour = inQuiet(17, prefs) ? prefs.quietEnd : 17;
  for (let i = 0; i < 15; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hour, 0, 0);
    if (d.getDay() !== 0 || d.getTime() <= now.getTime() + 30_000) continue;
    out.push({
      taskId: "",
      at: d,
      title: "Weekly review",
      body: openCount ? `Let's look at your ${openCount} open task${openCount === 1 ? "" : "s"} and an old note or two. Tap to start.` : "Quick look at the week and an old note or two. Tap to start.",
      tone: "gentle",
    });
  }
  return out;
}

/** Parse "until 15:00" style times into a Date today (or tomorrow if already past). */
export function hushUntilDate(hhmm: string, now: Date): Date | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(m[1]), Number(m[2]), 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d;
}
