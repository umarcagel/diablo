/**
 * Diablo double-checks an AI answer before showing it. Two plain checks, no AI, nothing leaves the phone:
 *  1. Sums: every simple "a + b = c" or "x% of y is z" in the answer is worked out again; a wrong one gets a correction line.
 *  2. Claims of doing: if the answer says "I set the alarm / saved the note / sent it" but no action actually ran this turn,
 *     a line says plainly that nothing was done. (The AI sometimes says it did something it did not.)
 * It only ever ADDS a short line; it never deletes or rewrites what the AI said. Pure logic.
 */
export type Finding = { kind: "sum" | "claim"; note: string };

const NUM = String.raw`-?\d[\d,]*(?:\.\d+)?`;
const OP = String.raw`[+\-−–×x*/÷]`;
const toNum = (s: string): number => Number(s.replace(/,/g, ""));
const fmt = (n: number): string => (Number.isInteger(n) ? n.toLocaleString("en-US") : String(Math.round(n * 1e6) / 1e6));
const same = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(0.01, Math.abs(b) * 1e-9) || Math.abs(a - b) < 0.0051;

/** Left to right with the usual order (× ÷ before + −). Only digits and the five signs ever reach here. */
export function calc(terms: number[], ops: string[]): number | null {
  const nums = [...terms]; const o = ops.map((x) => (x === "−" || x === "–" ? "-" : x === "×" || x === "x" ? "*" : x === "÷" ? "/" : x));
  for (let i = 0; i < o.length;) {
    if (o[i] === "*" || o[i] === "/") {
      if (o[i] === "/" && nums[i + 1] === 0) return null;
      nums.splice(i, 2, o[i] === "*" ? nums[i] * nums[i + 1] : nums[i] / nums[i + 1]); o.splice(i, 1);
    } else i++;
  }
  let r = nums[0];
  for (let i = 0; i < o.length; i++) r = o[i] === "+" ? r + nums[i + 1] : r - nums[i + 1];
  return Number.isFinite(r) ? r : null;
}

export function checkSums(text: string): Finding[] {
  const out: Finding[] = [];
  const t = String(text ?? "").slice(0, 4000);
  const expr = new RegExp(String.raw`(?<![\w.,/$%-])(${NUM}(?:\s*${OP}\s*${NUM}){1,4})\s*=\s*(${NUM})(?![\d.]*\s*(?:[+\-−–×x*/÷]\s*\d))`, "g");
  for (const m of t.matchAll(expr)) {
    const left = m[1]; const said = toNum(m[2]);
    const terms = left.match(new RegExp(NUM, "g"))!.map(toNum);
    const ops = left.replace(new RegExp(NUM, "g"), "|").split("|").map((s) => s.trim()).filter(Boolean);
    if (ops.length !== terms.length - 1) continue; // a minus sign that belongs to a negative number: not a plain sum, leave it
    const real = calc(terms, ops);
    if (real !== null && !same(real, said)) out.push({ kind: "sum", note: `${left.replace(/\s+/g, " ").trim()} = ${fmt(real)}, not ${fmt(said)}` });
  }
  const pct = new RegExp(String.raw`(${NUM})\s*%\s*of\s*(${NUM})\s*(?:is|=|equals|comes to)\s*(${NUM})(?![\d.]*\s*%)`, "gi");
  for (const m of t.matchAll(pct)) {
    const real = (toNum(m[1]) / 100) * toNum(m[2]);
    if (!same(real, toNum(m[3]))) out.push({ kind: "sum", note: `${m[1]}% of ${m[2]} is ${fmt(real)}, not ${fmt(toNum(m[3]))}` });
  }
  return out.slice(0, 3);
}

const THINGS = String.raw`(?:alarms?|reminders?|timers?|notes?|tasks?|messages?|texts?|emails?|files?|folders?|contacts?|events?|appointments?|meetings?|lists?|it)`;
const DONE = new RegExp(String.raw`\b(?:i(?:'ve|’ve| have| just| already)?|done[,.!:—-]*(?: i)?)\s+(?:successfully\s+)?(set|created|added|saved|sent|deleted|removed|scheduled|cancell?ed|booked|called|renamed|moved|copied)\s+(?:(?:an?|the|your|that|this|those|these|all|every|some|\d+)\s+)?(?:\w+\s+){0,2}${THINGS}\b|\byour\s+(?:alarm|reminder|timer|note|task|message|event)\s+(?:is|has been|was)\s+(?:now\s+)?(set|created|added|saved|sent|deleted|scheduled|cancell?ed)\b`, "i");

/** An action was claimed done while none ran. `executed` is the list of actions Diablo really carried out this turn. */
export function checkClaims(text: string, executed: readonly unknown[]): Finding[] {
  if (executed.length > 0) return [];
  const t = String(text ?? "");
  if (t.length > 1500 || /\?\s*$/.test(t.trim())) return []; // long essays and questions back to you are not reports of an action
  const m = DONE.exec(t);
  return m ? [{ kind: "claim", note: "I said I did that, but no action actually ran, so nothing was done" }] : [];
}

/** The lines to add under an answer (empty when it checks out). */
export function selfCheck(text: string, executed: readonly unknown[]): { lines: string[]; findings: Finding[] } {
  const findings = [...checkClaims(text, executed), ...checkSums(text)];
  const lines = findings.map((f) => (f.kind === "sum" ? `Correction: ${f.note}.` : `Careful: ${f.note}. Tell me again and I will really do it.`));
  return { lines, findings };
}

/** The answer with the checking lines under it (unchanged when it checks out). */
export function withChecks(text: string, executed: readonly unknown[]): { text: string; findings: Finding[] } {
  const { lines, findings } = selfCheck(text, executed);
  return { text: lines.length ? `${text}\n\n${lines.join("\n")}` : text, findings };
}
