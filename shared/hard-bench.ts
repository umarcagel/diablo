/**
 * The hard-problem test: a FIXED list of questions whose answers can be checked automatically (maths, logic, careful reading,
 * finding a fact in a long text). It measures how well each way of answering does, so Diablo can choose the best way and
 * every change to "think hard" is judged by a number. Add new questions at the END only; never edit or remove old ones,
 * so scores stay comparable. Costs a few cents of AI use per run. Nothing here touches the network: the asker comes in from outside.
 */
import type { Asker } from "./ask";
import { thinkHard } from "./think";
import { secondOpinion } from "./second";

export type HardGroup = "maths" | "logic" | "reading" | "find";
export type HardTask = { id: string; group: HardGroup; q: string; expect: string | number };

const FILLER = [
  "The quarterly newsletter reminded everyone that the kitchen is cleaned on Fridays.",
  "Parking permits are renewed each January and cost the same as last year.",
  "The garden committee met twice and agreed to plant more lavender near the gate.",
  "A supplier called about delayed packaging and promised an update next week.",
  "The old printer on the second floor was replaced with a faster model.",
  "Visitors must sign in at the front desk and wear a badge at all times.",
  "The library moved its quiet hours to the afternoon after a survey of members.",
  "Staff lunch orders close at ten and late orders are not accepted.",
];
/** A long, dull text with one real fact hidden at a fixed place. */
const hide = (fact: string, at: number): string => {
  const lines: string[] = [];
  for (let i = 0; i < 16; i++) { if (i === at) lines.push(fact); lines.push(FILLER[(i * 3 + at) % FILLER.length]); }
  return lines.join(" ");
};

export const HARD_TASKS: readonly HardTask[] = [
  // maths
  { id: "m1", group: "maths", q: "What is 17% of 2340?", expect: 397.8 },
  { id: "m2", group: "maths", q: "Work out 23 x 47 + 19 x 31.", expect: 1670 },
  { id: "m3", group: "maths", q: "A train goes 120 km at 60 km/h, then 90 km at 45 km/h. What is its average speed for the whole trip, in km/h?", expect: 52.5 },
  { id: "m4", group: "maths", q: "What is the sum of all whole numbers from 1 to 100 that are multiples of 3 or of 5 (or both)?", expect: 2418 },
  { id: "m5", group: "maths", q: "Work out 2 to the power 10, minus 3 to the power 5.", expect: 781 },
  { id: "m6", group: "maths", q: "A coat costs 80. The price goes up by 25%, then the new price goes down by 20%. What is the final price?", expect: 80 },
  { id: "m7", group: "maths", q: "Solve for x: 3x + 7 = 2x + 19.", expect: 12 },
  { id: "m8", group: "maths", q: "How many prime numbers are there between 50 and 100?", expect: 10 },
  { id: "m9", group: "maths", q: "1000 is invested at 10% interest a year, added to the money each year (compound). How much is there after 3 years?", expect: 1331 },
  { id: "m10", group: "maths", q: "What is the remainder when 7 to the power 100 is divided by 5?", expect: 1 },
  // logic
  { id: "l1", group: "logic", q: "Alice is taller than Bob. Bob is taller than Carol. Dave is shorter than Carol. Who is the second tallest? Answer with the name only.", expect: "bob" },
  { id: "l2", group: "logic", q: "If 5 machines make 5 widgets in 5 minutes, how many minutes do 100 machines need to make 100 widgets?", expect: 5 },
  { id: "l3", group: "logic", q: "A bat and a ball cost 1.10 together. The bat costs 1.00 more than the ball. How many cents does the ball cost?", expect: 5 },
  { id: "l4", group: "logic", q: "A patch of lily pads doubles in size every day. It covers the whole lake on day 48. On which day did it cover half the lake?", expect: 47 },
  { id: "l5", group: "logic", q: "On an island knights always tell the truth and knaves always lie. A says: 'We are both knaves.' What is B: knight or knave?", expect: "knight" },
  { id: "l6", group: "logic", q: "What number comes next: 2, 6, 12, 20, 30, ?", expect: 42 },
  { id: "l7", group: "logic", q: "If the day after tomorrow is Sunday, what day was yesterday? Answer with the day name only.", expect: "thursday" },
  { id: "l8", group: "logic", q: "8 people each shake hands once with every other person. How many handshakes happen in total?", expect: 28 },
  // careful reading
  { id: "r1", group: "reading", q: "Maria arrived at 9:15, which was 40 minutes after Tom. Sam arrived 25 minutes before Tom. At what time did Sam arrive? (Answer as h:mm.)", expect: "8:10" },
  { id: "r2", group: "reading", q: "Sales were 200 units in the last quarter. They then fell 12%, and in the quarter after that rose 50% from the lower level. How many units were sold in that last quarter? (Round to a whole number.)", expect: 264 },
  { id: "r3", group: "reading", q: "A meeting set for Tuesday was moved to Thursday. Then Thursday was cancelled and it was set for the day before the ORIGINAL day. Which day is the meeting? Answer with the day name only.", expect: "monday" },
  { id: "r4", group: "reading", q: "Anna has 3 brothers. Each brother has exactly 2 sisters. How many sisters does Anna have?", expect: 1 },
  { id: "r5", group: "reading", q: "A farmer has 17 sheep. All but 9 run away. How many sheep does the farmer have left?", expect: 9 },
  { id: "r6", group: "reading", q: "An invoice lists 3 items at 12.50 each and 2 items at 8.75 each, then takes 5 off the total. What is the amount to pay?", expect: 50 },
  // find a fact in a long text
  { id: "f1", group: "find", q: `Read the text and answer the question.\n\nText: ${hide("The cellar door code was changed to 4471 on Monday.", 5)}\n\nQuestion: What is the cellar door code? (Answer with the number only.)`, expect: 4471 },
  { id: "f2", group: "find", q: `Read the text and answer the question.\n\nText: ${hide("The annual fee for the gold plan is 340 pounds, while the silver plan costs 210 pounds.", 11)}\n\nQuestion: How many pounds does the gold plan cost a year? (Number only.)`, expect: 340 },
  { id: "f3", group: "find", q: `Read the text and answer the question.\n\nText: ${hide("The delivery will come on the 23rd, and not on the 21st as first said.", 2)}\n\nQuestion: On which day of the month will the delivery come? (Number only.)`, expect: 23 },
  { id: "f4", group: "find", q: `Read the text and answer the question.\n\nText: ${hide("Please ask for Mrs Okafor at desk nine; Mr Lindqvist handles refunds.", 14)}\n\nQuestion: Who handles refunds? (Surname only.)`, expect: "lindqvist" },
  { id: "f5", group: "find", q: `Read the text and answer the question.\n\nText: ${hide("The meeting room holds 14 people, but the hall holds 120.", 8)}\n\nQuestion: How many people does the hall hold? (Number only.)`, expect: 120 },
  { id: "f6", group: "find", q: `Read the text and answer the question.\n\nText: ${hide("The password for the guest wifi is kestrel, and it changes every month.", 0)}\n\nQuestion: What is the guest wifi password? (One word.)`, expect: "kestrel" },
];

/** The last "ANSWER:" line of a reply, or the reply's last line when the AI forgot the marker. */
export function extractAnswer(reply: string): string {
  const text = String(reply ?? "").replace(/\*\*/g, "").trim();
  const m = [...text.matchAll(/answer\s*[:=]\s*(.+)/gi)];
  if (m.length) return m[m.length - 1][1].trim();
  const lines = text.split(/\n+/).filter(Boolean);
  return (lines[lines.length - 1] ?? "").trim();
}

const nums = (s: string): number[] => (String(s).replace(/(\d),(?=\d{3}\b)/g, "$1").match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

/** Is the extracted answer right? Numbers must match the first number given; words must appear. */
export function isRight(task: Pick<HardTask, "expect">, answer: string): boolean {
  const a = String(answer ?? "").toLowerCase().trim();
  if (!a) return false;
  if (typeof task.expect === "number") {
    const n = nums(a);
    return n.length > 0 && Math.abs(n[0] - task.expect) < 0.01;
  }
  const exp = task.expect.toLowerCase();
  if (/^\d+:\d+$/.test(exp)) return a.replace(/\s+/g, "").includes(exp) || a.replace(/\s+/g, "").includes(exp.replace(":", "."));
  return new RegExp(`\\b${exp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(a);
}

export type Strategy = { id: string; label: string; run(ask: Asker, task: HardTask, opts: { provider?: string }): Promise<string> };

const ENDING = "End your reply with one line of the form 'ANSWER: <your answer>'.";
export const STRATEGIES: Strategy[] = [
  { id: "plain", label: "answer straight away", run: async (ask, t, o) => (await ask(`${t.q}\n\n${ENDING}`, { provider: o.provider, maxTokens: 1500 })).text },
  {
    id: "careful", label: "work it out step by step",
    run: async (ask, t, o) => (await ask(`${t.q}\n\nWork through it step by step, check your working once, then answer. ${ENDING}`, { provider: o.provider, maxTokens: 3000, system: "You are a careful problem solver. Never guess: do each calculation explicitly and verify it." })).text,
  },
  { id: "think", label: "think hard (plan, calculator, check)", run: async (ask, t, o) => (await thinkHard(ask, t.q, { provider: o.provider })).text },
  {
    id: "second", label: "think hard, then ask a second AI",
    run: async (ask, t, o) => {
      const first = await thinkHard(ask, t.q, { provider: o.provider });
      try { return (await secondOpinion(ask, t.q, first)).text; } catch { return first.text; }
    },
  },
];

export type StrategyResult = { id: string; passed: number; total: number; misses: string[]; errors: number };
export type HardRun = { at: string; version: string; provider: string; total: number; results: StrategyResult[] };

/** Runs every strategy over every question (a few at a time). Questions that error out count as missed and are counted in `errors`. */
export async function runHardBench(ask: Asker, opts: { version: string; provider?: string; strategies?: Strategy[]; tasks?: readonly HardTask[]; onProgress?: (done: number, total: number) => void; now?: () => Date; parallel?: number }): Promise<HardRun> {
  const strategies = opts.strategies ?? STRATEGIES;
  const tasks = opts.tasks ?? HARD_TASKS;
  const results: StrategyResult[] = strategies.map((s) => ({ id: s.id, passed: 0, total: tasks.length, misses: [], errors: 0 }));
  const jobs = strategies.flatMap((s, si) => tasks.map((t) => ({ s, si, t })));
  let next = 0, done = 0, provider = opts.provider ?? "";
  const worker = async () => {
    while (next < jobs.length) {
      const j = jobs[next++];
      try {
        const reply = await j.s.run(ask, j.t, { provider: opts.provider });
        if (isRight(j.t, extractAnswer(reply))) results[j.si].passed++; else results[j.si].misses.push(j.t.id);
      } catch { results[j.si].errors++; results[j.si].misses.push(j.t.id); }
      done++; opts.onProgress?.(done, jobs.length);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.parallel ?? 3) }, worker));
  return { at: (opts.now?.() ?? new Date()).toISOString(), version: opts.version, provider, total: tasks.length, results };
}

/** True when the whole run failed to reach the AI (so it must not be kept as a real score). */
export const runUnreachable = (r: HardRun): boolean => r.results.every((x) => x.errors >= x.total);

export function cleanHardHistory(raw: unknown): HardRun[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r): r is HardRun => !!r && typeof r === "object" && typeof (r as HardRun).at === "string" && Array.isArray((r as HardRun).results));
}

const pct = (r: StrategyResult) => Math.round((r.passed / Math.max(1, r.total)) * 100);
const labelOf = (id: string) => STRATEGIES.find((s) => s.id === id)?.label ?? id;

/** The best way of answering so far: highest pass rate in the latest run (ties go to the cheaper, earlier strategy). */
export function bestStrategy(history: HardRun[]): string | null {
  const last = history[history.length - 1];
  if (!last) return null;
  let best = last.results[0];
  for (const r of last.results) if (r.passed > best.passed) best = r;
  return best?.id ?? null;
}

export function hardReply(history: HardRun[]): string {
  const last = history[history.length - 1];
  if (!last) return "I have not tested my thinking yet. Say 'test your thinking' and I will run about 30 hard questions in the background (it uses a few cents of AI) and tell you how I did.";
  const lines = [`My thinking test (${last.total} hard questions, ${last.at.slice(0, 10)}):`];
  const prev = history[history.length - 2];
  for (const r of last.results) {
    const before = prev?.results.find((x) => x.id === r.id);
    const d = before ? pct(r) - pct(before) : 0;
    lines.push(`• ${labelOf(r.id)}: ${r.passed} of ${r.total} right (${pct(r)}%)${before ? (d > 0 ? `, up ${d}` : d < 0 ? `, down ${-d}` : ", same as last time") : ""}`);
  }
  const best = bestStrategy(history);
  if (best) lines.push(`Best way for me so far: ${labelOf(best)}.`);
  const errs = last.results.reduce((a, r) => a + r.errors, 0);
  if (errs) lines.push(`${errs} answers could not be asked (AI busy or out of credit), counted as missed.`);
  return lines.join("\n");
}

export const isHardTestCommand = (text: string): boolean => {
  const t = String(text ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length <= 50 && /^(?:please )?(?:run |do |start |take )?(?:a |the |my )?(?:test (?:your|my) thinking|thinking test|hard test|hard problem test|test how hard you think)$/.test(t);
};
export const isHardScoreCommand = (text: string): boolean => {
  const t = String(text ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length <= 50 && /^(?:please )?(?:show |tell me |give me |what is |whats |check )?(?:my |your |the )?(?:hard score|thinking score|hard problem score|thinking test (?:score|result|results)|hard test (?:score|result|results))$/.test(t);
};
