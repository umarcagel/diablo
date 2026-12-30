/** What Diablo knows about the person: kept on this phone only. Never shared with other devices or used for study. */
import { answer, extract, lines, parse, recallAsk, recallReply, remember, type Personal } from "../shared/brain/personal";
import { brainOn } from "./brain";
import { kv } from "./storage";
import { reportError } from "./report-error";

const KEY = "diablo.personal.v1";

export const loadPersonal = async (): Promise<Personal[]> => { try { return parse(await kv.getItem(KEY)); } catch { return []; } };

export async function learnPersonal(text: string): Promise<void> {
  try {
    if (!(await brainOn())) return;
    const f = extract(text);
    if (!f) return;
    const list = await loadPersonal();
    const next = remember(list, f);
    if (next !== list) await kv.setItem(KEY, JSON.stringify(next));
  } catch { /* never breaks a turn */ }
}

export async function personalAnswer(question: string): Promise<string | null> {
  try { return (await brainOn()) ? answer(await loadPersonal(), question) : null; } catch { return null; }
}

export async function personalLines(question = ""): Promise<string[]> {
  try { return (await brainOn()) ? lines(await loadPersonal(), 12, question) : []; } catch { return []; }
}

/** "what do you know about me": everything remembered, with dates and old values. */
export async function recallPersonal(question: string): Promise<string | null> {
  try {
    const subject = recallAsk(question);
    if (subject === null || !(await brainOn())) return null;
    return recallReply(await loadPersonal(), subject);
  } catch { return null; }
}

export async function forgetPersonal(): Promise<void> { try { await kv.setItem(KEY, "[]"); } catch (e) { reportError("brain-personal", e); /* ignore */ } }
