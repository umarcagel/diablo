/**
 * The conductor: for a question that looks hard, picks how much effort to spend (answer normally, think hard, or think hard
 * and ask a second AI) using what Diablo has measured about itself: the thinking test per kind of question, and which
 * method earned trusted answers before. Cheap when cheap is as good, careful when careful pays. Pure code.
 */
import { HARD_TASKS, type HardRun } from "./hard-bench";
import { bestMethod, kindOf, type Solved, type SolvedKind } from "./solved";

export type Level = "normal" | "think" | "second";
export type Choice = { level: Level; why: string };

const GROUPS: Record<SolvedKind, string[]> = { maths: ["maths"], logic: ["logic"], reading: ["reading", "find"], other: ["maths", "logic", "reading", "find"] };

/** Pass rate (0 to 1) of one strategy on a kind of question in a test run, or null when the run has no such strategy. */
export function rateFor(run: HardRun | undefined, strategy: string, kind: SolvedKind): number | null {
  const r = run?.results.find((x) => x.id === strategy);
  if (!run || !r) return null;
  const ids = HARD_TASKS.filter((t) => GROUPS[kind].includes(t.group)).map((t) => t.id);
  if (!ids.length) return null;
  const missed = ids.filter((id) => r.misses.includes(id)).length;
  return (ids.length - missed) / ids.length;
}

export function chooseEffort(o: { question: string; hard: boolean; providers: number; autoThink: boolean; autoSecond: boolean; history: HardRun[]; solved: Solved[] }): Choice {
  if (!o.hard) return { level: "normal", why: "not a hard question" };
  if (!o.autoThink) return { level: "normal", why: "thinking hard by itself is off" };
  const canSecond = o.autoSecond && o.providers >= 2;
  const kind = kindOf(o.question);
  const run = o.history[o.history.length - 1];
  if (run) {
    const plain = Math.max(rateFor(run, "plain", kind) ?? 0, rateFor(run, "careful", kind) ?? 0);
    const think = rateFor(run, "think", kind);
    const second = rateFor(run, "second", kind);
    if (think !== null && plain >= 0.9 && plain >= think) return { level: "normal", why: `a plain answer scored ${Math.round(plain * 100)}% on ${kind} questions in my test, as good as thinking hard` };
    if (canSecond && second !== null && think !== null && second >= think + 0.1) return { level: "second", why: `a second AI lifted ${kind} questions from ${Math.round(think * 100)}% to ${Math.round(second * 100)}% in my test` };
    if (think !== null && (!canSecond || second === null || second < think + 0.1)) return { level: "think", why: `thinking hard scored ${Math.round(think * 100)}% on ${kind} questions in my test` };
  }
  const m = bestMethod(o.solved, kind);
  if (m === "think" ) return { level: "think", why: `thinking hard has given checked answers on ${kind} questions before` };
  if (m === "think+second" && canSecond) return { level: "second", why: `a second AI has agreed on ${kind} questions before` };
  return canSecond ? { level: "second", why: "no test results yet, so the careful way" } : { level: "think", why: "no test results yet" };
}
