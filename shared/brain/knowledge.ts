/**
 * Diablo's own knowledge: general questions and answers it has learned (from AI providers, from its own
 * study, from other paired devices). Nothing here needs the internet or an AI key. Learned answers start as
 * "tentative" and become "confirmed" once two different sources agree, or they keep working well for the user.
 * Private or time-sensitive things are never kept. Pure logic, unit tested.
 */
import { isGeneral, isPrivate } from "./private";

export type Status = "tentative" | "confirmed" | "disputed";
export type Fact = {
  id: string;
  q: string;
  a: string;
  /** Who gave this answer: provider ids, "user", or device names. Distinct entries count as independent sources. */
  by: string[];
  status: Status;
  good: number;
  bad: number;
  uses: number;
  /** Other sources that gave a similar answer. */
  agree: number;
  /** Other sources that gave a different answer. */
  conflict: number;
  created: number;
  updated: number;
  lastUsed: number;
};

export const MAX_FACTS = 3000;
export const MAX_ANSWER = 1500;
const DAY = 86_400_000;

const STOP = new Set(("a an the is are was were be been am do does did can could would should will shall may might must to of in on at for from with by about as into than then so if or and but not no yes it its this that these those there here what whats which who whom whose how why when where please tell me us you your yours diablo hey ok okay explain give show need want know like just also very really some any more most much many one ones thing things way ways").split(" "));

const stem = (w: string): string => {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  return w;
};

export function tokens(text: string): string[] {
  const words = String(text ?? "").toLowerCase().replace(/[^a-z0-9\s.]/g, " ").replace(/(\d)\.(?=\d)/g, "$1#").replace(/\./g, " ").replace(/#/g, ".").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const w of words) {
    if (STOP.has(w)) continue;
    out.push(/^\d/.test(w) ? w : stem(w));
  }
  return Array.from(new Set(out)).sort();
}

export function normalize(q: string): string {
  return String(q ?? "").toLowerCase().replace(/\s+/g, " ").replace(/[?!.]+$/g, "").trim();
}

export function factId(q: string): string {
  const t = tokens(q).join(" ");
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return "f" + (h >>> 0).toString(36) + t.length.toString(36);
}

/** 0..1 closeness of two questions. Numbers must match exactly. */
export function similarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  const nums = (t: string[]) => t.filter((x) => /^\d/.test(x)).join(",");
  if (nums(ta) !== nums(tb)) return 0;
  const sb = new Set(tb);
  const inter = ta.filter((x) => sb.has(x)).length;
  const union = ta.length + tb.length - inter;
  return union ? inter / union : 0;
}

/** Closeness of two answers (looser than for questions). */
export function agreeScore(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  const sa = new Set(ta);
  const sb = new Set(tb);
  const inter = ta.filter((x) => sb.has(x)).length;
  return inter / Math.min(sa.size, sb.size);
}

const REFUSAL = /\b(?:i (?:can't|cannot|can not|don't|do not|am unable|'m unable|'m not able|am not able)|as an ai|i do not have access|i don't have access|unable to (?:browse|access)|my knowledge cutoff|i'm sorry|i apologi[sz]e|error|try again|rate limit)\b/i;

export function goodAnswer(a: string): boolean {
  const t = String(a ?? "").trim();
  return t.length >= 20 && t.length <= MAX_ANSWER && !REFUSAL.test(t.slice(0, 160)) && !isPrivate(t);
}

export function statusOf(f: Pick<Fact, "by" | "good" | "bad" | "agree" | "conflict">): Status {
  if (f.bad >= 2 && f.bad > f.good) return "disputed";
  if (f.conflict > f.agree + 1) return "disputed";
  if (f.by.includes("user")) return "confirmed";
  if (new Set(f.by).size >= 2 && f.agree >= 1 && f.conflict <= f.agree) return "confirmed";
  if (f.good >= 3 && f.bad === 0) return "confirmed";
  return "tentative";
}

/** How much Diablo trusts a fact, 0..1. */
export function trust(f: Fact): number {
  if (f.status === "disputed") return 0;
  const base = f.status === "confirmed" ? 0.95 : 0.55 + Math.min(0.2, f.good * 0.07);
  return Math.max(0, base - f.bad * 0.2);
}

export type Recall = { fact: Fact; similarity: number; confidence: number };

/** Best match for a question, or null. Confidence is similarity times trust. */
export function recall(facts: Fact[], question: string): Recall | null {
  if (!isGeneral(question)) return null;
  const qt = tokens(question);
  if (qt.length < 2) return null;
  let best: Recall | null = null;
  for (const f of facts) {
    const s = similarity(question, f.q);
    if (s < 0.6) continue;
    const c = s * trust(f);
    if (!best || c > best.confidence) best = { fact: f, similarity: s, confidence: c };
  }
  return best;
}

export const ANSWER_THRESHOLD = 0.8;
/** Diablo answers by itself only when it is this sure. */
export const sureEnough = (r: Recall | null): r is Recall => !!r && r.confidence >= ANSWER_THRESHOLD;

/** Remember an answer. `source` is who gave it (a provider id, "user" or a device name). */
export function learn(facts: Fact[], q: string, a: string, source: string, now = Date.now()): Fact[] {
  const question = normalize(q);
  const answer = String(a ?? "").trim();
  if (question.length < 8 || question.length > 200) return facts;
  if (!isGeneral(question, answer) || !goodAnswer(answer)) return facts;
  if (tokens(question).length < 2) return facts;
  const id = factId(question);
  const i = facts.findIndex((f) => f.id === id);
  if (i < 0) {
    const f: Fact = { id, q: question, a: answer, by: [source], status: "tentative", good: 0, bad: 0, uses: 0, agree: 0, conflict: 0, created: now, updated: now, lastUsed: 0 };
    f.status = statusOf(f);
    return prune([...facts, f], now);
  }
  const cur = facts[i];
  const same = agreeScore(cur.a, answer) >= 0.5;
  const next: Fact = { ...cur, updated: now };
  if (cur.by.includes(source)) {
    // The same source said it again: only refresh a tentative answer.
    if (cur.status === "tentative" && !same) next.a = answer;
  } else if (same) {
    next.agree = cur.agree + 1;
    next.by = [...cur.by, source].slice(-4);
  } else {
    next.conflict = cur.conflict + 1;
    if (source === "user") { next.a = answer; next.by = ["user"]; next.bad = 0; }
  }
  next.status = statusOf(next);
  const out = facts.slice();
  out[i] = next;
  return out;
}

export function feedback(facts: Fact[], id: string, good: boolean, now = Date.now()): Fact[] {
  return facts.map((f) => {
    if (f.id !== id) return f;
    const n = { ...f, good: f.good + (good ? 1 : 0), bad: f.bad + (good ? 0 : 1), updated: now };
    n.status = statusOf(n);
    return n;
  });
}

export function used(facts: Fact[], id: string, now = Date.now()): Fact[] {
  return facts.map((f) => (f.id === id ? { ...f, uses: f.uses + 1, lastUsed: now } : f));
}

export function prune(facts: Fact[], now = Date.now(), cap = MAX_FACTS): Fact[] {
  let out = facts.filter((f) => {
    if (f.status === "disputed" && now - f.updated > 14 * DAY) return false;
    if (f.status === "tentative" && f.uses === 0 && now - f.updated > 60 * DAY) return false;
    return true;
  });
  if (out.length > cap) {
    const value = (f: Fact) => (f.status === "confirmed" ? 100 : f.status === "tentative" ? 10 : 0) + f.uses * 2 + f.good - f.bad * 3 + (now - f.updated < 7 * DAY ? 5 : 0);
    out = out.slice().sort((a, b) => value(b) - value(a)).slice(0, cap);
  }
  return out;
}

/** Combine knowledge from another device. Safe to repeat; counts only ever grow. */
export function mergeFacts(local: Fact[], incoming: Fact[], now = Date.now()): { facts: Fact[]; added: number; changed: number } {
  const byId = new Map(local.map((f) => [f.id, f] as const));
  let added = 0;
  let changed = 0;
  for (const raw of incoming) {
    if (!raw || typeof raw.id !== "string" || typeof raw.q !== "string" || typeof raw.a !== "string") continue;
    if (!isGeneral(raw.q, raw.a) || !goodAnswer(raw.a)) continue;
    const have = byId.get(raw.id);
    const inc: Fact = {
      id: raw.id, q: normalize(raw.q), a: raw.a.trim(), by: Array.isArray(raw.by) ? raw.by.map(String).slice(0, 4) : [], status: "tentative",
      good: Math.max(0, Number(raw.good) || 0), bad: Math.max(0, Number(raw.bad) || 0), uses: Math.max(0, Number(raw.uses) || 0), agree: Math.max(0, Number(raw.agree) || 0), conflict: Math.max(0, Number(raw.conflict) || 0),
      created: Number(raw.created) || now, updated: Number(raw.updated) || now, lastUsed: Number(raw.lastUsed) || 0,
    };
    if (factId(inc.q) !== inc.id) continue;
    if (!have) {
      // A fact that arrives from another device starts one step more cautious: it is confirmed again only by its own counts.
      inc.status = statusOf(inc);
      byId.set(inc.id, inc);
      added++;
      continue;
    }
    const same = agreeScore(have.a, inc.a) >= 0.5;
    const by = Array.from(new Set([...have.by, ...inc.by])).slice(0, 4);
    const m: Fact = {
      ...have, by,
      good: Math.max(have.good, inc.good), bad: Math.max(have.bad, inc.bad), uses: Math.max(have.uses, inc.uses),
      agree: Math.max(have.agree, inc.agree), conflict: Math.max(have.conflict, inc.conflict),
      created: Math.min(have.created, inc.created), updated: Math.max(have.updated, inc.updated), lastUsed: Math.max(have.lastUsed, inc.lastUsed),
    };
    // A new independent source that says the same thing is a confirmation; a different answer is a conflict.
    if (same && by.length > have.by.length) m.agree = Math.max(m.agree, by.length - 1);
    if (!same && by.length > have.by.length) m.conflict = m.conflict + 1;
    if (!same && inc.status === "confirmed" && have.status !== "confirmed") m.a = inc.a;
    m.status = statusOf(m);
    if (JSON.stringify(m) !== JSON.stringify(have)) changed++;
    byId.set(m.id, m);
  }
  return { facts: prune(Array.from(byId.values()), now), added, changed };
}

/** What is worth sending to another device: general, not disputed, changed since `since`. */
export function shareable(facts: Fact[], since = 0, limit = 150): Fact[] {
  return facts.filter((f) => f.status !== "disputed" && f.updated > since && isGeneral(f.q, f.a)).sort((a, b) => b.updated - a.updated).slice(0, limit);
}

export function parseFacts(raw: string | null | undefined): Fact[] {
  try {
    const v = JSON.parse(String(raw ?? "[]")) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((f): f is Fact => !!f && typeof (f as Fact).id === "string" && typeof (f as Fact).q === "string" && typeof (f as Fact).a === "string");
  } catch {
    return [];
  }
}

export function stats(facts: Fact[]): { total: number; confirmed: number; tentative: number; disputed: number } {
  return { total: facts.length, confirmed: facts.filter((f) => f.status === "confirmed").length, tentative: facts.filter((f) => f.status === "tentative").length, disputed: facts.filter((f) => f.status === "disputed").length };
}
