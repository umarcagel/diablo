/** Practice with the AI keys: Diablo learns more ways people ask for alarms and reminders, and notes what it still misses. */
import { addGaps, agreed, grade, parseGaps, parsePractice, parseVerify, phrasePrompt, PHRASE_EVERY_MS, verifyPrompt } from "../shared/phrase-study";
import { chatWithFailover } from "./failover";
import { learnVerified } from "./learned";
import { loadRuntimes } from "./providers-store";
import { loadSettings } from "./settings";
import { kv } from "./storage";

const LAST = "diablo.phrasestudy.last.v1";
const GAPS = "diablo.phrasegaps.v1";
const STATS = "diablo.phrasestats.v1";
let running = false;

export type PhraseStats = { runs: number; practised: number; right: number; learned: number };
export const loadPhraseGaps = async (): Promise<string[]> => { try { return parseGaps(await kv.getItem(GAPS)); } catch { return []; } };
export const loadPhraseStats = async (): Promise<PhraseStats> => { try { const v = JSON.parse((await kv.getItem(STATS)) ?? "{}") as Partial<PhraseStats>; return { runs: v.runs ?? 0, practised: v.practised ?? 0, right: v.right ?? 0, learned: v.learned ?? 0 }; } catch { return { runs: 0, practised: 0, right: 0, learned: 0 }; } };

/** At most one session every six hours, two AI calls. Safe to call often. */
export async function runPhraseStudy(force = false): Promise<{ ran: boolean; practised: number; right: number; learned: number }> {
  const none = { ran: false, practised: 0, right: 0, learned: 0 };
  if (running) return none;
  running = true;
  try {
    const last = Number(await kv.getItem(LAST)) || 0;
    if (!force && last && Date.now() - last < PHRASE_EVERY_MS) return none;
    const runtimes = await loadRuntimes(await loadSettings(kv));
    if (!runtimes.length) return none;
    const stats = await loadPhraseStats();
    const askOne = async (r: (typeof runtimes)[number], prompt: string): Promise<string> => {
      const { result } = await chatWithFailover({ messages: [{ role: "user", content: prompt }], context: { timezone: undefined, allowedTools: [] } }, { providers: [r], defaultId: r.id, autoSwitch: false });
      return result.type === "final" ? result.text : "";
    };
    const teacher = runtimes[stats.runs % runtimes.length];
    const practice = parsePractice(await askOne(teacher, phrasePrompt(Date.now() % 9973)));
    if (!practice.length) return none;
    const { right, wrong } = grade(practice);
    let learned = 0;
    if (wrong.length) {
      const second = runtimes.find((r) => r.id !== teacher.id);
      if (second) {
        const keep = agreed(wrong, parseVerify(await askOne(second, verifyPrompt(wrong.map((w) => w.say)))));
        learned = await learnVerified(keep.filter((k) => !k.label && !k.tomorrow));
        await kv.setItem(GAPS, JSON.stringify(addGaps(await loadPhraseGaps(), keep.map((k) => k.say))));
      }
    }
    await kv.setItem(LAST, String(Date.now()));
    await kv.setItem(STATS, JSON.stringify({ runs: stats.runs + 1, practised: stats.practised + practice.length, right: stats.right + right.length, learned: stats.learned + learned }));
    return { ran: true, practised: practice.length, right: right.length, learned };
  } catch {
    return none;
  } finally {
    running = false;
  }
}
