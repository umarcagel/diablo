import { dropLesson, type Lesson } from "./lessons";

/** Chat commands about lessons: show them, and forget one after a yes. Pure text logic, unit tested. */
export type LessonCmd = { kind: "show"; all: boolean } | { kind: "forget"; index: number } | null;

export function parseLessonCmd(text: string): LessonCmd {
  const t = text.trim().toLowerCase();
  const f = /\b(?:forget|remove|delete|drop)\s+(?:the\s+)?lesson\s*(?:number\s*|no\.?\s*|#\s*)?(\d{1,6})\b/.exec(t);
  if (f) return { kind: "forget", index: Number(f[1]) };
  if (/\b(show|list|see|view|open)\b.{0,25}\blessons?\b/.test(t) || /\bwhat (have|did) you (learn|learned|learnt)\b.{0,40}\b(correction|mistake|lesson)s?\b/.test(t) || /^\s*(my )?lessons\s*[?.!]?$/.test(t))
    return { kind: "show", all: /\ball\b/.test(t) };
  return null;
}

export const SHOW_FIRST = 25;

/** Newest first, numbered. Nothing here is cut from the brain; only the length of one message is. */
export function lessonsText(list: Lesson[], all = false): string {
  if (!list.length) return "I have not learned any lessons from your corrections yet. When you correct me, I keep it for good.";
  const sorted = [...list].sort((a, b) => b.at - a.at);
  const shown = all ? sorted : sorted.slice(0, SHOW_FIRST);
  const lines = shown.map((l, i) => `${i + 1}. After "${l.said.slice(0, 60)}" you changed ${l.wrong} to ${l.right}${l.n > 1 ? ` (${l.n} times)` : ""}`);
  const more = sorted.length > shown.length ? `\n\n${sorted.length - shown.length} older ones are kept too. Say "show all my lessons" to see them.` : "";
  return `I have ${list.length} lesson${list.length === 1 ? "" : "s"} from your corrections, and I keep them all:\n\n${lines.join("\n")}${more}\n\nTo remove a wrong one, say "forget lesson 3".`;
}

/** The lesson at a number from the list as it was shown (newest first). */
export const lessonAt = (list: Lesson[], index: number): Lesson | null => [...list].sort((a, b) => b.at - a.at)[index - 1] ?? null;
export { dropLesson };
