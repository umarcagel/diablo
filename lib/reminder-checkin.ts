import { appAlert } from "./app-alert";
import { dayKey, tomorrowKey } from "../shared/reminders";
import { briefingText } from "../shared/reminders";
import { completeTask, listTasks, loadNotes, updateTaskState, type KV } from "./storage/store";
import { noteTitle, oldNotes } from "../shared/notes";
import { scanNotesForTasks } from "./inbox";
import { reminderSelfCheck, rescheduleReminders } from "./reminders";

/** Shown when the user taps a reminder: Done / Tomorrow / Drop. Diablo never marks done by itself. */
export async function reminderCheckIn(kv: KV, taskId: string, say: (text: string) => void): Promise<void> {
  const open = await listTasks(kv, "open");
  const task = taskId ? open.find((t) => t.id === taskId) : undefined;
  if (!task) {
    const text = briefingText(open, new Date());
    const old = oldNotes((await loadNotes(kv)).filter((n) => !n.private), new Date(), 2);
    const resurfaced = old.length ? `\n\nOld notes worth another look:\n${old.map((n) => `• ${noteTitle(n)}`).join("\n")}` : "";
    const suggestions = await scanNotesForTasks(kv).catch(() => 0);
    const ask = suggestions ? `\n\nI also found ${suggestions} possible task${suggestions === 1 ? "" : "s"} in your notes. Open Tasks & inbox to answer.` : "";
    say(text ? text + resurfaced + ask : `Nothing open. ${resurfaced || "Good week."}${ask}`.trim());
    return;
  }
  const finish = async (msg: string) => {
    say(msg);
    await rescheduleReminders(kv);
  };
  appAlert(task.title, "Have you done this?", [
    {
      text: "Yes, it's done",
      onPress: () => void completeTask(kv, task.id).then(() => finish(`Marked done: “${task.title}”. I'll stop reminding you.`)),
    },
    {
      text: "Not yet, remind me tomorrow",
      onPress: () =>
        void updateTaskState(kv, task.id, { snoozeUntil: tomorrowKey(new Date()) }).then((t) =>
          finish(
            (t?.snoozeCount ?? 0) >= 3
              ? `“${task.title}” keeps slipping. Shall we do it, split it, hand it off, or drop it? Tell me.`
              : `Okay, I'll ask again tomorrow about “${task.title}”.`,
          ),
        ),
    },
    {
      text: "Drop it",
      style: "destructive",
      onPress: () => void updateTaskState(kv, task.id, { drop: true }).then(() => finish(`Dropped “${task.title}”. It's no longer reminding you.`)),
    },
  ]);
}

/** On app start: rebuild the plan, then report anything that would stop reminders arriving. */
export async function reminderStartup(kv: KV): Promise<string | null> {
  const count = await rescheduleReminders(kv);
  const open = await listTasks(kv, "open");
  if (!open.length) return null;
  const health = await reminderSelfCheck();
  const key = "diablo.reminders.healthWarned";
  const today = dayKey(new Date());
  if (!health.ok && (await kv.getItem(key)) !== today) {
    await kv.setItem(key, today);
    return `I have ${open.length} open task${open.length === 1 ? "" : "s"} to remind you about, but I may not be able to: ${health.problems.join(" ")}`;
  }
  void count;
  return null;
}
