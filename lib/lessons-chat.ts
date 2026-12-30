import { logActivity } from "./activity";
import { loadLessons } from "./corrections";
import { reportError } from "./report-error";
import { kv } from "./storage";
import { isYes } from "../shared/backup-tidy";
import { dropLesson } from "../shared/lessons";
import { lessonAt, lessonsText, parseLessonCmd } from "../shared/lessons-chat";

const LESSONS = "diablo.lessons.v1";
const REMOVED = "diablo.lessons.removed.v1";
let waiting: { id: string; said: string } | null = null;

/** Handles "show my lessons" and "forget lesson N" (asks first, keeps a copy of what was removed). Returns the reply, or null when the message is about something else. */
export async function lessonsReply(text: string): Promise<string | null> {
  if (waiting) {
    const w = waiting;
    waiting = null;
    if (isYes(text)) {
      try {
        const list = await loadLessons(kv);
        const gone = list.find((l) => l.id === w.id);
        if (!gone) return "That lesson is already gone.";
        let old: unknown[] = [];
        try { old = JSON.parse((await kv.getItem(REMOVED)) ?? "[]") as unknown[]; } catch { /* first one */ }
        await kv.setItem(REMOVED, JSON.stringify([...old, { ...gone, removedAt: Date.now() }]));
        await kv.setItem(LESSONS, JSON.stringify(dropLesson(list, w.id)));
        void logActivity({ tool: "lessons", cat: "other", summary: "Removed one lesson at the user's request (a copy is kept)" });
        return "Done. I removed that lesson. A copy is kept in my archive, so it is not lost.";
      } catch (e) {
        reportError("lessons", e);
        return "I could not remove it just now. Nothing was changed.";
      }
    }
    return "Okay, I kept the lesson.";
  }
  const cmd = parseLessonCmd(text);
  if (!cmd) return null;
  const list = await loadLessons(kv);
  if (cmd.kind === "show") return lessonsText(list, cmd.all);
  const l = lessonAt(list, cmd.index);
  if (!l) return `There is no lesson ${cmd.index}. Say "show my lessons" to see the numbers.`;
  waiting = { id: l.id, said: l.said };
  return `Remove lesson ${cmd.index}: after "${l.said.slice(0, 60)}" you changed ${l.wrong} to ${l.right}? Say yes to remove it. I keep a copy either way.`;
}
