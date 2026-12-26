/**
 * Sharing lessons between every Diablo over the internet (through the public repo, see shared-lessons/).
 * Only a way of SAYING a request is shared, like "set an alarm for {time}". Never data, names, times of day or anything
 * from a person's life. Rules mirror shared-lessons/validate.js (a test keeps the two in step). Pure logic.
 */
import { templateOf, type Shortcut } from "./learned";

/** Pioneering stage: no limits on learning from other Diablos. Each lesson is still re-tested here before it is used. */
export const MAX_ADOPTED = Number.MAX_SAFE_INTEGER;
export const SEND_PER_RUN = 200;

export type SharedLesson = { t: string; n: number };

export function validTemplate(t: unknown): t is string {
  if (typeof t !== "string" || t.length < 6 || t.length > 90) return false;
  if (!/^[a-z' {}]+$/.test(t)) return false;
  if ((t.match(/\{time\}/g) ?? []).length !== 1) return false;
  const rest = t.replace("{time}", " ");
  if (rest.includes("{") || rest.includes("}")) return false;
  const words = rest.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 14) return false;
  if (!/\b(alarm|wake|ring|buzz)\b/.test(t)) return false;
  if (/\b(password|pin|card|account|bank|code|otp|secret|token|cvv|ssn)\b/.test(t)) return false;
  return true;
}

/** The lesson inside one of this phone's own shortcuts, or null when it is not safe to share. */
export function shareable(s: Shortcut): string | null {
  if (s.shared || !s.active || s.tool !== "set_alarm" || Object.keys(s.args).length) return null;
  const keys = Object.entries(s.bind);
  if (keys.length !== 1 || keys[0][0] !== "time" || keys[0][1] !== "time") return null;
  return validTemplate(s.template) ? s.template : null;
}

/** A lesson works only if filling in any time gives the same phrase back, so it is understood and nothing else is. */
export function retest(t: string): boolean {
  if (!validTemplate(t)) return false;
  return ["7:30 am", "6:15 pm", "10:05 pm"].every((c) => {
    const back = templateOf(t.replace("{time}", c));
    return back.template === t && back.slots.time !== undefined;
  });
}

/** A lesson from others as a shortcut for this phone, or null. */
export function adopt(l: SharedLesson, mine: Shortcut[], blocked: string[], now = new Date()): Shortcut | null {
  if (!l || !retest(l.t) || blocked.includes(l.t) || mine.some((s) => s.template === l.t)) return null;
  return { id: `sh_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 5)}`, shared: true, template: l.t, example: l.t.replace("{time}", "7:30 am"), tool: "set_alarm", args: {}, bind: { time: "time" }, seen: 2, uses: 0, active: true, createdAt: now.toISOString() };
}

/** Keeps the adopted shortcuts in step with the shared list: adds new lessons, drops ones that were blocked or removed. */
export function merge(mine: Shortcut[], lessons: SharedLesson[], blocked: string[], now = new Date()): { list: Shortcut[]; added: number; removed: number } {
  const live = new Set(lessons.map((l) => l.t));
  const kept = mine.filter((s) => !s.shared || (live.has(s.template) && !blocked.includes(s.template)));
  const removed = mine.length - kept.length;
  let list = kept, added = 0;
  for (const l of lessons) {
    if (list.filter((s) => s.shared).length >= MAX_ADOPTED) break;
    const s = adopt(l, list, blocked, now);
    if (s) { list = [...list, s]; added++; }
  }
  return { list, added, removed };
}

export function parseLessons(raw: unknown): { lessons: SharedLesson[]; blocked: string[] } {
  const j = raw as { lessons?: unknown } | null;
  const lessons = Array.isArray(j?.lessons) ? (j!.lessons as unknown[]).filter((x): x is SharedLesson => !!x && validTemplate((x as SharedLesson).t)).slice(0, 1_000_000) : [];
  return { lessons, blocked: [] };
}

export const parseBlocked = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string").slice(0, 1_000_000) : []);

/** The issue that reports lessons to the shared repo. Random install id; nothing that identifies the person. */
export function report(id: string, templates: string[]): { title: string; body: string } {
  return { title: "lesson report", body: JSON.stringify({ v: 1, id, lessons: templates.filter(validTemplate).slice(0, SEND_PER_RUN) }) };
}

export const newInstallId = (random: () => number = Math.random): string => Array.from({ length: 20 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(random() * 36)]).join("");
