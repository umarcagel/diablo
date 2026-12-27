/**
 * Second opinion: a DIFFERENT AI answers the same hard question. If both agree, Diablo says so. If they differ, a third
 * pass compares the two solutions and picks the one that holds up, or says plainly that it is unsure. Pure code.
 */
import type { Asker } from "./ask";
import { extractAnswer } from "./hard-bench";

const num = (s: string): number | null => { const m = String(s).replace(/(\d),(?=\d{3}\b)/g, "$1").match(/-?\d+(?:\.\d+)?/); return m ? Number(m[0]) : null; };
const words = (s: string) => String(s).toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/[^a-z0-9.\- ]+/g, " ").replace(/\s+/g, " ").trim();

/** Do two final answers say the same thing? Numbers by value, words by their text. */
export function sameAnswer(a: string, b: string): boolean {
  const x = words(a), y = words(b);
  if (!x || !y) return false;
  const nx = num(x), ny = num(y);
  if (nx !== null && ny !== null) return Math.abs(nx - ny) < 0.005 * Math.max(1, Math.abs(nx));
  return x === y || x.includes(y) || y.includes(x);
}

export type SecondOut = { text: string; agree: boolean; unsure: boolean; calls: number; otherProvider: string };

const ENDING = "End your reply with one line of the form 'ANSWER: <your answer>'.";

/** Needs the first answer's text and which provider gave it. Throws when no other AI is available (the caller then keeps the first answer). */
export async function secondOpinion(ask: Asker, question: string, first: { text: string; provider: string }, o: { onStatus?: (t: string) => void } = {}): Promise<SecondOut> {
  o.onStatus?.("Asking a second AI…");
  const other = await ask(`${question}\n\nWork through it step by step, check your working once, then answer. ${ENDING}`, { not: first.provider, maxTokens: 3000, temperature: 0.2, system: "You are a careful problem solver. Never guess: do each calculation explicitly and verify it." });
  let calls = 1;
  const a1 = extractAnswer(first.text), a2 = extractAnswer(other.text);
  if (sameAnswer(a1, a2)) return { text: `${first.text.trim()}\n\nA second AI (${other.name}) worked it out separately and got the same answer.`, agree: true, unsure: false, calls, otherProvider: other.provider };

  o.onStatus?.("They differ, comparing…");
  let verdict = "";
  try {
    verdict = (await ask(
      `Question:\n${question}\n\nSolution A:\n${first.text}\n\nSolution B:\n${other.text}\n\nThe two solutions give different final answers. Check each step yourself and decide which is right. Reply with a line "VERDICT: A", "VERDICT: B" or "VERDICT: UNSURE" (only if you truly cannot tell), then one or two sentences of reason.`,
      { provider: first.provider, maxTokens: 1500, temperature: 0.1, system: "You are a strict examiner. Decide by checking the working, not by which looks more confident." },
    )).text; calls++;
  } catch { /* no verdict: say it is unsure */ }
  const v = /VERDICT:\s*(A|B|UNSURE)/i.exec(verdict)?.[1]?.toUpperCase();
  const why = verdict.replace(/^.*VERDICT:\s*\w+\s*/is, "").trim().split(/\n/)[0]?.slice(0, 240) ?? "";
  if (v === "A" || v === "B") {
    const chosen = v === "A" ? first.text : other.text;
    return { text: `${chosen.trim()}\n\nTwo AIs first gave different answers (${a1.slice(0, 60)} and ${a2.slice(0, 60)}). I compared them and this one holds up${why ? `: ${why}` : "."}`, agree: false, unsure: false, calls, otherProvider: other.provider };
  }
  return { text: `I am not sure about this one. Two AIs gave different answers:\n• ${a1.slice(0, 120)}\n• ${a2.slice(0, 120)}\nTreat both with care and check it yourself before relying on it.`, agree: false, unsure: true, calls, otherProvider: other.provider };
}

const norm = (s: string) => String(s ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

export type SecondCmd = { kind: "now"; question: string } | { kind: "off" } | { kind: "on" };
export function secondCommand(text: string): SecondCmd | null {
  const t = norm(text);
  if (/^(?:please )?(?:turn off|stop|disable|switch off) (?:the )?(?:automatic |auto )?second opinions?$/.test(t)) return { kind: "off" };
  if (/^(?:please )?(?:turn on|start|enable|switch on) (?:the )?(?:automatic |auto )?second opinions?$/.test(t)) return { kind: "on" };
  const m = /^(?:please )?(?:get|give|ask for|i want|can i have|can you get) (?:me )?(?:a )?(?:second opinion|another opinion)(?: from another ai)? (?:on|about|for|of)\s+(.{8,})$/i.exec(String(text ?? "").replace(/\s+/g, " ").trim());
  return m ? { kind: "now", question: m[1].trim() } : null;
}
