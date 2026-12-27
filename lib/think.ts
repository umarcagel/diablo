/** Think hard on the phone: the setting, the command answers, and running the method on a hard question. */
import { forReader, isHardQuestion, thinkCommand, thinkHard } from "../shared/think";
import { secondCommand, secondOpinion } from "../shared/second";
import { evidenceFor } from "./evidence";
import { logActivity } from "./activity";
import { ask, askProviders } from "./asker";
import { kv } from "./storage";

const OFF_KEY = "diablo.thinkhard.off";
const SECOND_OFF = "diablo.secondopinion.off";

export async function secondAutoOn(): Promise<boolean> {
  try { return (await kv.getItem(SECOND_OFF)) !== "1"; } catch { return true; }
}

export async function thinkAutoOn(): Promise<boolean> {
  try { return (await kv.getItem(OFF_KEY)) !== "1"; } catch { return true; }
}

/** Answers "turn off think hard" and the like. Returns null for any other sentence. */
export async function thinkSettingAnswer(text: string): Promise<string | null> {
  const sc = secondCommand(text);
  if (sc?.kind === "off") { await kv.setItem(SECOND_OFF, "1"); return "Okay. I will not ask a second AI by myself any more. You can still say 'get a second opinion on ...'."; }
  if (sc?.kind === "on") { await kv.setItem(SECOND_OFF, "0"); return "Okay. On hard questions I will ask a second AI too, when you have two AI keys, and tell you if they disagree."; }
  const c = thinkCommand(text);
  if (!c || c.kind === "now") return null;
  if (c.kind === "off") { await kv.setItem(OFF_KEY, "1"); return "Okay. I will not think hard by myself any more. You can still say 'think hard about ...' whenever you want."; }
  if (c.kind === "on") { await kv.setItem(OFF_KEY, "0"); return "Okay. I will think hard by myself on hard questions (it takes a little longer and uses a bit more AI)."; }
  return (await thinkAutoOn()) ? "Yes, I think hard by myself on hard questions. Say 'turn off think hard' to stop that." : "It is off. Say 'turn on think hard' and I will do it by myself again.";
}

/** The question to think hard about, or null when this turn should be answered the normal way. */
export async function thinkWanted(text: string): Promise<{ question: string; second: boolean } | null> {
  const sc = secondCommand(text);
  if (sc?.kind === "now") return { question: sc.question, second: true };
  const c = thinkCommand(text);
  if (c?.kind === "now") return { question: c.question, second: await secondAutoOn() };
  if (!c && !sc && isHardQuestion(text) && (await thinkAutoOn())) return { question: text.trim(), second: await secondAutoOn() };
  return null;
}

/** Runs the method. Returns the answer, or null when it could not (the normal path then answers). */
export async function runThink(question: string, onStatus: (t: string) => void, second = false): Promise<string | null> {
  try {
    if (!(await askProviders()).length) return null;
    const evidence = await evidenceFor(question);
    const out = await thinkHard(ask, question, { onStatus, evidence });
    void logActivity({ tool: "think", cat: "ai", ok: true, summary: `Thought hard (${out.calls} AI calls${out.calcs ? `, ${out.calcs} exact sums` : ""}${out.corrected ? ", corrected after a check" : ""}${evidence ? ", used your own notes/files" : ""})` });
    if (second) {
      try {
        const so = await secondOpinion(ask, question, { text: out.text, provider: out.provider }, { onStatus });
        void logActivity({ tool: "think", cat: "ai", ok: !so.unsure, summary: so.agree ? "Second opinion agreed" : so.unsure ? "Second opinion: the AIs disagreed and it stayed unsure" : "Second opinion: the AIs disagreed, a third check chose one" });
        return forReader(so.text);
      } catch { /* only one AI key, or the second AI is down: keep the first answer */ }
    }
    return forReader(out.text);
  } catch { return null; }
}
