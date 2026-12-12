/** One fresh spoken alarm line from the AI, with a built-in line as the offline fallback. */
import { aiLinePrompt, cleanSpokenLine, formatTime, personaFor, pickLine, type AlarmItem } from "../shared/alarms";
import { isWakeUp } from "../shared/daypart";
import { directStep } from "./direct";
import type { DiabloSettings } from "./settings";
import { kv, listTasks, selectMemoryLines } from "./storage";

const AI_TIMEOUT_MS = 7000;

export async function nextAlarmLine(
  alarm: AlarmItem,
  ringCount: number,
  settings: DiabloSettings,
  /** Use the alarm's own time (when generating lines ahead of time) instead of "now". */
  atAlarmTime = false,
): Promise<{ text: string; source: "ai" | "builtin" }> {
  const persona = personaFor(alarm.id, ringCount);
  const time = atAlarmTime ? formatTime(alarm.hour, alarm.minute) : formatTime(new Date().getHours(), new Date().getMinutes());
  let tasks: string[] = [];
  let memories: string[] = [];
  try {
    tasks = (await listTasks(kv, "open")).slice(0, 3).map((t) => t.title);
    memories = await selectMemoryLines(kv, "morning wake up routine", 3);
  } catch {
    /* context is optional */
  }
  const hour = atAlarmTime ? alarm.hour : new Date().getHours();
  const reminder = !isWakeUp({ hour: alarm.hour, label: alarm.label });
  const ctx = { time, label: alarm.label, tasks: reminder ? [] : tasks, hour, reminder };
  try {
    const result = await Promise.race([
      directStep(
        { messages: [{ role: "user", content: aiLinePrompt(persona, ringCount, { ...ctx, memories }) }], context: { allowedTools: [] } },
        settings,
      ),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), AI_TIMEOUT_MS)),
    ]);
    if (result && result.type === "final") {
      const text = cleanSpokenLine(result.text);
      if (text.length >= 8) return { text, source: "ai" };
    }
  } catch {
    /* fall through to the built-in line */
  }
  return { text: pickLine(persona, ringCount, ctx), source: "builtin" };
}
