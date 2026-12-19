/** What Diablo knows about the person: kept on this phone only. Never shared with other devices or used for study. */
import { answer, extract, lines, parse, remember, type Personal } from "../shared/brain/personal";
import { brainOn } from "./brain";
import { kv } from "./storage";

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

export async function personalLines(): Promise<string[]> {
  try { return (await brainOn()) ? lines(await loadPersonal()) : []; } catch { return []; }
}

export async function forgetPersonal(): Promise<void> { try { await kv.setItem(KEY, "[]"); } catch { /* ignore */ } }
