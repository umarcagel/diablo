/** Think hard on the phone: the setting, the command answers, and running the method on a hard question. */
import { forReader, isHardQuestion, thinkCommand, thinkHard } from "../shared/think";
import { logActivity } from "./activity";
import { ask, askProviders } from "./asker";
import { kv } from "./storage";

const OFF_KEY = "diablo.thinkhard.off";

export async function thinkAutoOn(): Promise<boolean> {
  try { return (await kv.getItem(OFF_KEY)) !== "1"; } catch { return true; }
}

/** Answers "turn off think hard" and the like. Returns null for any other sentence. */
export async function thinkSettingAnswer(text: string): Promise<string | null> {
  const c = thinkCommand(text);
  if (!c || c.kind === "now") return null;
  if (c.kind === "off") { await kv.setItem(OFF_KEY, "1"); return "Okay. I will not think hard by myself any more. You can still say 'think hard about ...' whenever you want."; }
  if (c.kind === "on") { await kv.setItem(OFF_KEY, "0"); return "Okay. I will think hard by myself on hard questions (it takes a little longer and uses a bit more AI)."; }
  return (await thinkAutoOn()) ? "Yes, I think hard by myself on hard questions. Say 'turn off think hard' to stop that." : "It is off. Say 'turn on think hard' and I will do it by myself again.";
}

/** The question to think hard about, or null when this turn should be answered the normal way. */
export async function thinkWanted(text: string): Promise<string | null> {
  const c = thinkCommand(text);
  if (c?.kind === "now") return c.question;
  if (!c && isHardQuestion(text) && (await thinkAutoOn())) return text.trim();
  return null;
}

/** Runs the method. Returns the answer, or null when it could not (the normal path then answers). */
export async function runThink(question: string, onStatus: (t: string) => void): Promise<string | null> {
  try {
    if (!(await askProviders()).length) return null;
    const out = await thinkHard(ask, question, { onStatus });
    void logActivity({ tool: "think", cat: "ai", ok: true, summary: `Thought hard (${out.calls} AI calls${out.calcs ? `, ${out.calcs} exact sums` : ""}${out.corrected ? ", corrected after a check" : ""})` });
    return forReader(out.text);
  } catch { return null; }
}
