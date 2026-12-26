/**
 * Learning from outcomes: when you answer Diablo with "thanks, perfect" or "that's wrong", it notes whether the last thing
 * it did worked. Every mark goes into a ledger that is kept for good. Three marks that the same skill was wrong (and more
 * wrong than right) pause that skill; everything else shows up in "my score" and the daily summary, so you can see what
 * Diablo gets wrong most. Plain words only, no AI. Pure logic.
 */
export type Mark = "good" | "bad";
export type Tally = { ok: number; bad: number; at: number };
export type Ledger = Record<string, Tally>;
export const OUTCOME_WINDOW_MS = 3 * 60_000;
export const PAUSE_AFTER = 3;

const clean = (s: string): string => String(s ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();

const GOOD = /^(?:(?:oh |ok |okay |yes |yeah |great |nice |wow )*(?:thanks|thank you|thankyou|thx|cheers)(?: a lot| so much| very much| diablo| man| mate)*|perfect|excellent|great|good job|well done|nice one|nice|brilliant|exactly|that is right|thats right|thats correct|that is correct|correct|spot on|that worked|it worked|works|that is what i wanted|thats what i wanted|just what i needed|you got it|good answer|great answer|love it)(?: thanks| thank you| diablo)?$/;
const BAD = /^(?:(?:no |oh no |hmm |ugh |wow )*(?:that is|thats|its|it is|this is)? ?(?:wrong|not right|incorrect|not correct|not what i asked(?: for)?|not what i wanted|not what i meant|not true|useless|rubbish|nonsense|a wrong answer|a bad answer)|you are wrong|youre wrong|you got it wrong|you got that wrong|wrong answer|bad answer|that did not work|that didnt work|it did not work|it didnt work|that is not what i said|thats not what i said|i did not ask for that|i didnt ask for that|why did you do that|you misunderstood|you did not understand|you didnt understand)(?: diablo)?$/;

/** "good", "bad", or null when the message is neither. Only short, clear sentences count. */
export function signal(text: string): Mark | null {
  const t = clean(text);
  if (!t || t.length > 50) return null;
  if (GOOD.test(t)) return "good";
  if (BAD.test(t)) return "bad";
  return null;
}

export const keyKind = (key: string): string => key.split(":")[0];
export const keyName = (key: string): string => key.split(":").slice(1).join(":") || key;

/** A new ledger with the mark added (the old one is never changed). */
export function note(ledger: Ledger, key: string, mark: Mark, at = Date.now()): Ledger {
  const cur = ledger[key] ?? { ok: 0, bad: 0, at };
  return { ...ledger, [key]: { ok: cur.ok + (mark === "good" ? 1 : 0), bad: cur.bad + (mark === "bad" ? 1 : 0), at } };
}

/** The things marked wrong most, worst first (at least two marks, and more wrong than right). */
export function weakest(ledger: Ledger, limit = 3): Array<{ key: string; bad: number; ok: number }> {
  return Object.entries(ledger).filter(([, t]) => t.bad >= 2 && t.bad > t.ok).sort((a, b) => b[1].bad - b[1].ok - (a[1].bad - a[1].ok)).slice(0, limit).map(([key, t]) => ({ key, bad: t.bad, ok: t.ok }));
}

/** True when a skill has earned a pause. */
export const shouldPause = (t: Tally | undefined): boolean => !!t && t.bad >= PAUSE_AFTER && t.bad > t.ok;

export const cleanLedger = (raw: unknown): Ledger => {
  const out: Ledger = {};
  if (raw && typeof raw === "object") for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const t = v as Partial<Tally>;
    if (typeof t?.ok === "number" && typeof t?.bad === "number") out[k] = { ok: t.ok, bad: t.bad, at: Number(t.at) || 0 };
  }
  return out;
};

const FRIENDLY = (key: string): string => (keyKind(key) === "intent" ? `“${keyName(key).replace(/_/g, " ")}” requests` : keyKind(key) === "skill" ? `the skill “${keyName(key)}”` : keyKind(key) === "ai" ? "AI answers" : keyName(key));

/** One line for the score and the daily summary, or null when nothing is marked wrong often. */
export function weakLine(ledger: Ledger): string | null {
  const w = weakest(ledger, 2);
  return w.length ? `Marked wrong most: ${w.map((x) => `${FRIENDLY(x.key)} (${x.bad} wrong, ${x.ok} right)`).join(", ")}.` : null;
}
