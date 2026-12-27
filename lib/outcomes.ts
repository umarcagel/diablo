/** Learning from outcomes on the phone: remembers what Diablo last did and whether your next words said it worked. */
import { cleanLedger, keyKind, keyName, note, OUTCOME_WINDOW_MS, shouldPause, signal, type Ledger } from "../shared/outcomes";
import { solvedFeedback } from "./solved";
import { logActivity } from "./activity";
import { loadSkills, saveSkills } from "./taught-skills";
import { kv } from "./storage";

const KEY = "diablo.outcomes.v1";
let last: { key: string; at: number } | null = null;

export async function loadLedger(): Promise<Ledger> {
  try { const raw = await kv.getItem(KEY); return cleanLedger(raw ? JSON.parse(raw) : {}); } catch { return {}; }
}

/** Remember what Diablo has just done, so "thanks" or "that's wrong" can be matched to it. key: intent:<id>, skill:<id>, shortcut or ai. */
export function markTurn(key: string): void { last = { key, at: Date.now() }; }

/**
 * Call at the start of each turn with what you said. When it is "thanks" or "that's wrong" about the last thing Diablo did,
 * the ledger is updated. Returns a line to show when a skill has just been paused, otherwise null. Never blocks the turn.
 */
export async function noteFeedback(text: string): Promise<string | null> {
  try {
    const mark = signal(text);
    const l = last;
    if (!mark || !l || Date.now() - l.at > OUTCOME_WINDOW_MS) return null;
    last = null;
    if (keyKind(l.key) === "solved") void solvedFeedback(keyName(l.key), mark);
    const ledger = note(await loadLedger(), l.key, mark);
    await kv.setItem(KEY, JSON.stringify(ledger));
    void logActivity({ tool: "learning", cat: "ai", ok: mark === "good", summary: `Marked ${mark === "good" ? "right" : "wrong"}: ${keyKind(l.key) === "intent" ? `a “${keyName(l.key).replace(/_/g, " ")}” request` : keyKind(l.key) === "skill" ? `the skill “${keyName(l.key)}”` : keyKind(l.key) === "ai" ? "an AI answer" : "a learned shortcut"}` });
    if (mark === "bad" && keyKind(l.key) === "skill" && shouldPause(ledger[l.key])) {
      const list = await loadSkills();
      const s = list.find((x) => x.id === keyName(l.key));
      if (s && !s.off) {
        await saveSkills(list.map((x) => (x.id === s.id ? { ...x, off: true } : x)));
        void logActivity({ tool: "skill", cat: "other", ok: false, summary: `Paused the skill “${s.name}” after you marked it wrong ${ledger[l.key].bad} times` });
        return `I paused the skill “${s.name}” because you have marked it wrong ${ledger[l.key].bad} times. You can switch it back on in Menu > Skills.`;
      }
    }
    return null;
  } catch { return null; }
}
