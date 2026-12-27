/**
 * "Think hard": for a hard question Diablo does not answer in one shot. It plans, works every sum out exactly with its own
 * calculator (not the AI's mental arithmetic), solves, has the answer checked for mistakes, and corrects it if needed.
 * That is 3 to 4 AI calls, so it is only used for hard questions (or when asked). Pure code: the asker comes from outside.
 */
import type { Asker } from "./ask";

/** An exact calculator for + - * / ^ % and brackets. Returns null for anything else (never evaluates code). */
export function calc(expr: string): number | null {
  const src = String(expr ?? "").replace(/[x×]/g, "*").replace(/÷/g, "/").replace(/,(?=\d{3}\b)/g, "").replace(/\s+/g, "");
  if (!src || src.length > 200 || /[^0-9+\-*/^%().]/.test(src)) return null;
  let i = 0;
  const peek = () => src[i];
  const num = (): number => {
    if (peek() === "(") { i++; const v = add(); if (peek() !== ")") throw new Error("paren"); i++; return v; }
    const m = /^\d+(?:\.\d+)?|^\.\d+/.exec(src.slice(i));
    if (!m) throw new Error("num");
    i += m[0].length;
    return Number(m[0]);
  };
  const unary = (): number => {
    if (peek() === "-") { i++; return -unary(); }
    if (peek() === "+") { i++; return unary(); }
    let v = num();
    while (peek() === "%") { i++; v /= 100; }
    return v;
  };
  const pow = (): number => { const b = unary(); if (peek() === "^") { i++; return Math.pow(b, pow()); } return b; };
  const mul = (): number => {
    let v = pow();
    while (peek() === "*" || peek() === "/") { const op = src[i++]; const r = pow(); v = op === "*" ? v * r : v / r; }
    return v;
  };
  function add(): number {
    let v = mul();
    while (peek() === "+" || peek() === "-") { const op = src[i++]; const r = mul(); v = op === "+" ? v + r : v - r; }
    return v;
  }
  try {
    const v = add();
    if (i !== src.length || !Number.isFinite(v)) return null;
    return Math.round(v * 1e9) / 1e9;
  } catch { return null; }
}

/** The calculations the plan asked for ("CALC: 0.17*2340"), worked out. Lines that cannot be worked out are dropped. */
export function runCalcs(plan: string): Array<{ expr: string; value: number }> {
  const out: Array<{ expr: string; value: number }> = [];
  for (const m of String(plan ?? "").matchAll(/^\s*[-*\d.)]*\s*CALC:\s*(.+)$/gim)) {
    const expr = m[1].trim().replace(/[`]/g, "").replace(/=.*$/, "").trim();
    const value = calc(expr);
    if (value !== null && out.length < 12) out.push({ expr, value });
  }
  return out;
}

const ENDING = "End your reply with one line of the form 'ANSWER: <your answer>'.";

export type ThinkOut = { text: string; calls: number; corrected: boolean; calcs: number; provider: string };

/** The four-step method. Throws only when the AI cannot be reached at all; a later step failing keeps the best answer so far. */
export async function thinkHard(ask: Asker, question: string, o: { provider?: string; onStatus?: (t: string) => void; evidence?: string } = {}): Promise<ThinkOut> {
  const opt = { provider: o.provider, maxTokens: 3000 };
  let calls = 0;
  o.onStatus?.("Planning…");
  const plan = (await ask(
    `Question:\n${question}\n\n${o.evidence ? o.evidence + "\n\n" : ""}Do NOT solve it yet. Write a short numbered plan (under 120 words). Note what the question really asks and any trap in it. If arithmetic is needed, list every exact calculation on its own line as "CALC: <expression>" using only numbers, + - * / ^ and brackets (write 17% of 2340 as 0.17*2340).`,
    { ...opt, temperature: 0.3, system: "You are a careful problem solver who plans before solving." },
  )).text; calls++;
  const calcs = runCalcs(plan);
  o.onStatus?.("Working it out…");
  const solvedAsked = (await ask(
    `Question:\n${question}\n\n${o.evidence ? o.evidence + "\n\n" : ""}Plan:\n${plan}\n\n${calcs.length ? `Exact results from a calculator (trust these, do not redo the arithmetic):\n${calcs.map((c) => `${c.expr} = ${c.value}`).join("\n")}\n\n` : ""}Now solve it step by step. Re-read the question first so you answer exactly what is asked. ${ENDING}`,
    { ...opt, temperature: 0.2, system: "You are a careful problem solver. Never guess; justify each step." },
  )); calls++;
  const solved = solvedAsked.text;
  let provider = solvedAsked.provider;
  let best = solved;
  let corrected = false;
  try {
    o.onStatus?.("Checking for mistakes…");
    const review = (await ask(
      `Question:\n${question}\n\nA proposed solution:\n${solved}\n\nCheck it like a strict examiner: was the question misread, is any step or number wrong, is the final answer in the form asked? Reply with exactly "OK" if it is fully correct. Otherwise reply "PROBLEM: <what is wrong>".`,
      { ...opt, maxTokens: 800, temperature: 0.1, system: "You are a strict examiner who finds real mistakes and never invents them." },
    )).text; calls++;
    if (/^\s*PROBLEM\b/i.test(review)) {
      o.onStatus?.("Correcting…");
      const fixedAsked = (await ask(
        `Question:\n${question}\n\nA solution:\n${solved}\n\nAn examiner found this problem:\n${review}\n\nGive the corrected solution (briefly). If the examiner is wrong, say so and keep the original answer. ${ENDING}`,
        { ...opt, temperature: 0.1 },
      )); calls++;
      best = fixedAsked.text; provider = fixedAsked.provider; corrected = true;
    }
  } catch { /* the checking step is a bonus: keep the solved answer */ }
  return { text: best, calls, corrected, calcs: calcs.length, provider };
}

// ---- when to think hard -------------------------------------------------------------------------------------------

const norm = (s: string) => String(s ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9%.:? ]+/g, " ").replace(/\s+/g, " ").trim();

export type ThinkCmd = { kind: "now"; question: string } | { kind: "off" } | { kind: "on" } | { kind: "status" };

export function thinkCommand(text: string): ThinkCmd | null {
  const raw = String(text ?? "").trim();
  const t = norm(raw);
  if (/^(?:please )?(?:turn off|stop|disable|switch off) (?:automatic |auto )?(?:think(?:ing)? hard|hard thinking)(?: (?:automatically|by itself))?$/.test(t)) return { kind: "off" };
  if (/^(?:please )?(?:turn on|start|enable|switch on) (?:automatic |auto )?(?:think(?:ing)? hard|hard thinking)(?: (?:automatically|by itself))?$/.test(t)) return { kind: "on" };
  if (/^(?:do you )?think(?:ing)? hard(?: mode)?(?: on| off)?\?*$/.test(t) && /\b(?:is|status|mode|do you)\b/.test(t)) return { kind: "status" };
  const m = /^(?:please )?(?:think|work) (?:hard|carefully|it through|this through)(?: about| on| over)?\s*[:,-]?\s+(.{8,})$/i.exec(raw.replace(/\s+/g, " "));
  if (m) return { kind: "now", question: m[1].trim() };
  return null;
}

const MARKERS = /\b(calculate|work out|how many|how much|prove|derive|solve|puzzle|riddle|probability|percent|percentage|compound|average|per cent|ratio|optimi[sz]e|step by step|figure out|what is the (?:total|sum|difference|remainder)|remainder|if .{3,80} then|which is (?:cheaper|better|bigger|larger)|rate of|interest)\b/i;
const NOT_HARD = /^(?:what(?:s| is) the (?:weather|time|date|battery)|how many (?:steps|messages|notes|alarms|contacts|photos)|call |text |send |open |play |set |remind|tell me a joke|who is |what(?:s| is) my )/i;

/** Does this look like a hard question (maths, logic, long careful reading)? Cheap checks only, no AI. */
export function isHardQuestion(text: string): boolean {
  const raw = String(text ?? "").trim();
  const t = norm(raw);
  if (t.length < 30 || NOT_HARD.test(t)) return false;
  const words = t.split(" ").length;
  const numbers = (raw.match(/\d+(?:[.,]\d+)?/g) ?? []).length;
  const asks = /\?\s*$/.test(raw) || /\b(how many|how much|what is|find|work out|calculate|solve|which)\b/.test(t);
  if (!asks) return false;
  if (MARKERS.test(t) && (numbers >= 1 || words >= 25)) return true;
  if (numbers >= 3 && words >= 12) return true;
  if (words >= 70 && /\?/.test(raw)) return true;
  return false;
}

/** Strips the machine marker so the person reads "Answer: 42". */
export function forReader(text: string): string {
  return String(text ?? "").replace(/^\s*\**answer\**\s*[:=]\s*/gim, "Answer: ").trim();
}
