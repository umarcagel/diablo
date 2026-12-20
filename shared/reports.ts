/**
 * Diablo's own reports and ideas. It writes them itself, saves them as notes and tells the person the title.
 * Ideas come from what Diablo can measure about itself (what it misses, what it was corrected on, what its screenshots
 * show), never from the person's private text. Pure logic, unit tested.
 */
import type { Lesson } from "./lessons";
import type { Finding } from "./self-review";

export const IDEAS_EVERY_MS = 7 * 86_400_000;
export const REPORT_NOTEBOOK = "Diablo reports";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayLabel = (d: Date): string => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

export type Signals = {
  gaps: string[];
  lessons: Lesson[];
  findings: Finding[];
  practised: number;
  right: number;
  learned: number;
  facts: number;
  habits: number;
  routines: number;
  backupAgeDays: number | null; // null = never backed up
  guess?: string | null; // how often its guesses before being asked came true
  usual?: string[]; // screens he opens at about the same time most days
};

export type Idea = { title: string; why: string; kind: "fix" | "feature" | "habit" };

/** Ideas Diablo can justify from its own numbers. Most useful first. */
export function ideasFrom(s: Signals): Idea[] {
  const out: Idea[] = [];
  if (s.findings.length) {
    const f = s.findings[0];
    out.push({ kind: "fix", title: `Fix: ${f.issue}`, why: `Seen in your screenshots${f.where ? ` (${f.where})` : ""}. ${f.fix ? `Suggested: ${f.fix}` : ""}`.trim() });
  }
  if (s.gaps.length >= 2) out.push({ kind: "fix", title: "Understand more ways of asking for alarms and reminders", why: `There are ${s.gaps.length} phrasings it still does not understand by itself, for example “${s.gaps[0]}”.` });
  const repeat = s.lessons.find((l) => l.n >= 2);
  if (repeat) out.push({ kind: "feature", title: "Read the time back after setting an alarm", why: `You corrected the same kind of alarm ${repeat.n} times (${repeat.wrong} to ${repeat.right}). Saying the time back to you would catch the mistake sooner.` });
  else if (s.lessons.length >= 3) out.push({ kind: "feature", title: "Read the time back after setting an alarm", why: `You have corrected ${s.lessons.length} alarms or reminders after setting them.` });
  if (s.backupAgeDays === null) out.push({ kind: "habit", title: "Make your first locked backup of everything Diablo knows", why: "It is not backed up anywhere yet. Losing the phone would mean starting again. Data > Everything Diablo knows." });
  else if (s.backupAgeDays > 3) out.push({ kind: "habit", title: "Backups are not reaching your PC or other phone", why: `The last locked copy was ${s.backupAgeDays} days ago. Check that the PC app is on and paired.` });
  if (s.habits > 0 && s.routines === 0) out.push({ kind: "feature", title: "Turn your repeated steps into routines", why: "Diablo has noticed things you do on repeat. Say yes when it offers a routine." });
  if (s.usual?.length) out.push({ kind: "habit", title: "Offer your usual screens at the right time", why: `${s.usual[0]} Diablo could offer it by itself around then.` });
  if (s.practised >= 20 && s.right / Math.max(1, s.practised) < 0.8) out.push({ kind: "fix", title: "Improve everyday command understanding", why: `In practice it understood ${Math.round((s.right / s.practised) * 100)}% of ${s.practised} phrasings.` });
  return out.slice(0, 6);
}

export function ideasNote(ideas: Idea[], extra: string[], s: Signals, now: Date): { title: string; text: string } {
  const lines: string[] = [`Diablo's ideas for the week of ${dayLabel(now)}.`, ""];
  lines.push(`What I measured: ${s.facts} things in my own knowledge, ${s.learned} phrasings learned from practice, ${s.lessons.length} corrections remembered.${s.guess ? ` ${s.guess}` : ""}`, "");
  if (ideas.length) { lines.push("From my own numbers:"); ideas.forEach((i, n) => lines.push(`${n + 1}. ${i.title}`, `   ${i.why}`)); lines.push(""); }
  if (extra.length) { lines.push("Ideas from the AI helpers, to make me better:"); extra.forEach((e, n) => lines.push(`${n + 1}. ${e}`)); lines.push(""); }
  if (!ideas.length && !extra.length) lines.push("Nothing stands out this week. I will keep learning.", "");
  lines.push("To get one of these built, tell Claude which number you want.");
  return { title: `Diablo ideas: week of ${dayLabel(now)}`, text: lines.join("\n").trim() };
}

export const ideasPrompt = (s: Signals): string =>
  "You are helping improve an Android voice assistant app called Diablo AI that sets alarms and reminders, keeps notes, manages files, sends files between a person's phones and PC, and learns from its own mistakes. " +
  `Anonymous measurements: knowledge items ${s.facts}; practice phrasings understood ${s.right} of ${s.practised}; corrections ${s.lessons.length}; screenshot problems found ${s.findings.length}; habits noticed ${s.habits}; routines ${s.routines}. ` +
  "Suggest 3 concrete improvements or new features that would make it smarter, more accurate or more useful, each in one plain sentence, no more than 25 words. Reply with ONLY a JSON array of 3 strings.";

export function parseIdeas(reply: string): string[] {
  const m = /\[[\s\S]*\]/.exec(String(reply ?? "")); if (!m) return [];
  try { const v = JSON.parse(m[0]) as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean).slice(0, 3) : []; } catch { return []; }
}

export function findingsNote(list: Finding[], now: Date): { title: string; text: string } {
  const lines = [`Diablo found ${list.length} thing${list.length === 1 ? "" : "s"} that look wrong in your screenshots of it.`, ""];
  list.forEach((f, i) => lines.push(`${i + 1}. [${f.severity}] ${f.issue}`, `   Where: ${f.where || "unknown"}. Likely cause: ${f.cause || "unknown"}`, `   Suggested fix: ${f.fix || "unknown"}`, ""));
  return { title: `Diablo report: screenshots, ${dayLabel(now)}`, text: lines.join("\n").trim() };
}

export const noteAnnouncement = (title: string): string => `I wrote a note for you: “${title}”. You will find it in Notes, in the “${REPORT_NOTEBOOK}” notebook.`;
