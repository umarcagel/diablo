/**
 * Learning from solved problems: a hard answer that was CHECKED (a second AI agreed) or that you were happy with ("thanks")
 * is kept with the method that produced it, and reused the next time the same question comes. An answer you mark wrong is
 * never reused (it stays in the list, marked, because nothing is ever thrown away). Answers that depended on your own notes,
 * or on today's date, are not kept. Pure code, unit tested.
 */
import { terms } from "./evidence";

export type SolvedKind = "maths" | "logic" | "reading" | "other";
export type Solved = {
  id: string; at: string; question: string; answer: string; kind: SolvedKind;
  method: string; // "think" or "think+second"
  /** 1 = examined by the method, 2 = a second AI agreed, 3 = you were happy too. Reused from 2 up. */
  trust: number;
  bad?: boolean; uses?: number; lastUsed?: string;
};

export const REUSE_TRUST = 2;
const TIME_WORDS = /\b(today|tonight|now|currently|current|latest|right now|this week|this month|this year|tomorrow|yesterday|price of|weather|news)\b/i;

export const numbersOf = (q: string): string => (String(q ?? "").replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).sort().join(",");
const bag = (q: string) => new Set(terms(q));

/** Same question, asked again? Same numbers exactly, and nearly the same words. */
export function similar(a: string, b: string): boolean {
  if (numbersOf(a) !== numbersOf(b)) return false;
  const x = bag(a), y = bag(b);
  if (!x.size || !y.size) return false;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both) >= 0.8;
}

export function kindOf(q: string): SolvedKind {
  const t = String(q ?? "").toLowerCase();
  if (/\d/.test(t) && /\b(calculate|work out|how many|how much|percent|%|interest|average|sum|total|remainder|solve|cost|price|speed)\b/.test(t)) return "maths";
  if (/\b(puzzle|riddle|who is|which is|if .{3,60} then|taller|shorter|older|younger|liar|knight|sequence|next number)\b/.test(t)) return "logic";
  if (t.split(/\s+/).length >= 60) return "reading";
  return "other";
}

export const cleanSolved = (raw: unknown): Solved[] =>
  Array.isArray(raw) ? raw.filter((r): r is Solved => !!r && typeof r === "object" && typeof (r as Solved).question === "string" && typeof (r as Solved).answer === "string" && typeof (r as Solved).id === "string") : [];

export type Learned = { question: string; answer: string; agreed: boolean; unsure: boolean; usedOwnFiles: boolean; method: string };

/** Adds what was just solved (or does nothing when it should not be kept). Returns the new list and the entry's id. */
export function addSolved(list: Solved[], l: Learned, now = new Date()): { list: Solved[]; id: string | null } {
  if (l.unsure || l.usedOwnFiles || TIME_WORDS.test(l.question) || !l.answer.trim() || l.question.trim().length < 20) return { list, id: null };
  const hit = list.find((s) => !s.bad && similar(s.question, l.question));
  if (hit) {
    const trust = Math.max(hit.trust, l.agreed ? 2 : 1);
    return { list: list.map((s) => (s === hit ? { ...s, trust } : s)), id: hit.id };
  }
  const id = `${now.getTime().toString(36)}${list.length.toString(36)}`;
  return { list: [...list, { id, at: now.toISOString(), question: l.question.trim().slice(0, 1200), answer: l.answer.trim().slice(0, 1500), kind: kindOf(l.question), method: l.method, trust: l.agreed ? 2 : 1 }], id };
}

export function feedback(list: Solved[], id: string, mark: "good" | "bad"): Solved[] {
  return list.map((s) => (s.id !== id ? s : mark === "bad" ? { ...s, bad: true, trust: 0 } : { ...s, trust: Math.min(3, s.trust + 1) }));
}

/** A trusted earlier answer to this same question, or null. */
export function reuse(list: Solved[], question: string): Solved | null {
  const ok = list.filter((s) => !s.bad && s.trust >= REUSE_TRUST && similar(s.question, question));
  return ok.sort((a, b) => b.trust - a.trust || Date.parse(b.at) - Date.parse(a.at))[0] ?? null;
}

export function reuseReply(s: Solved): string {
  const why = s.trust >= 3 ? "you were happy with it" : "a second AI agreed with it";
  return `${s.answer}\n\n(I solved this exact question before and ${why}, so I reused it without asking the AI. To work it out fresh, say "get a second opinion on" followed by the question.)`;
}

/** Which method has earned the most trust for a kind of question; null when nothing has been learned yet. */
export function bestMethod(list: Solved[], kind: SolvedKind): string | null {
  const n = new Map<string, number>();
  for (const s of list) if (!s.bad && s.kind === kind && s.trust >= REUSE_TRUST) n.set(s.method, (n.get(s.method) ?? 0) + 1);
  let best: string | null = null, bn = 0;
  for (const [m, c] of n) if (c > bn) { best = m; bn = c; }
  return best;
}

export function solvedLine(list: Solved[]): string {
  const ok = list.filter((s) => !s.bad && s.trust >= REUSE_TRUST).length;
  const bad = list.filter((s) => s.bad).length;
  return ok || bad ? `Solved problems I keep: ${ok} checked answers I can reuse${bad ? `, ${bad} you marked wrong (never reused)` : ""}.` : "";
}
