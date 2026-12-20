/**
 * Personal knowledge: things the user says about their own life ("my sister is Amina", "I live in Lagos").
 * Diablo keeps them on this phone only (never shared with other devices, never sent for study), updates them when
 * the user says something new, and answers questions about them without any AI. Pure logic, unit tested.
 */
import { isPrivate } from "./private";

export type Personal = { k: string; v: string; at: number };

const WHO = "name|full name|nickname|birthday|age|wife|husband|partner|girlfriend|boyfriend|fiancee|fiance|mother|mom|mum|father|dad|sister|brother|son|daughter|uncle|aunt|cousin|boss|manager|colleague|friend|best friend|teacher|pastor|doctor|car|job|company|business|school|church|hometown|city|town|country|language|pet|dog|cat|hobby|team|favorite [a-z]+|favourite [a-z]+";
const MY = new RegExp(`\\bmy (${WHO})(?:'s name)? (?:is|are|was) (?:called |named )?([^.!?\\n]{2,60})`, "i");
const LIVE = /\bi (?:live|stay|am living) in ([^.!?\n,]{2,40})/i;
const WORK = /\bi work (?:at|for) ([^.!?\n,]{2,40})/i;
const AS = /\bi work as (?:a |an )?([^.!?\n,]{2,40})/i;
const FROM = /\bi(?:'m| am) from ([^.!?\n,]{2,40})/i;

const clean = (s: string): string => s.replace(/\s+/g, " ").replace(/[\s,;:]+$/g, "").trim();
const key = (s: string): string => s.toLowerCase().replace(/\bmom\b|\bmum\b/, "mother").replace(/\bdad\b/, "father").replace(/\bfull name\b/, "name").replace(/favourite/, "favorite");

/** What a statement tells Diablo about the person, or null. Questions, private details and wishes are ignored. */
export function extract(text: string): { k: string; v: string } | null {
  const t = String(text ?? "").trim();
  if (t.length < 8 || t.length > 200 || /\?\s*$/.test(t) || isPrivate(t)) return null;
  if (/^(?:if|when|what if|suppose|maybe|should|can|could|do you|does)\b/i.test(t)) return null;
  const m = MY.exec(t);
  if (m) { const v = clean(m[2]); if (v && !/^(?:not|going|about|still|now)\b/i.test(v) && v.split(" ").length <= 8) return { k: key(m[1]), v }; }
  const a = LIVE.exec(t); if (a) return { k: "home", v: clean(a[1]) };
  const w = WORK.exec(t); if (w) return { k: "employer", v: clean(w[1]) };
  const j = AS.exec(t); if (j) return { k: "job", v: clean(j[1]) };
  const f = FROM.exec(t); if (f) return { k: "from", v: clean(f[1]) };
  return null;
}

/** Remember it; a new value for the same thing replaces the old one. */
export function remember(list: Personal[], fact: { k: string; v: string }, now = Date.now()): Personal[] {
  const same = list.find((p) => p.k === fact.k);
  if (same && same.v.toLowerCase() === fact.v.toLowerCase()) return list;
  return [...list.filter((p) => p.k !== fact.k), { k: fact.k, v: fact.v, at: now }].slice(-300);
}

const Q = new RegExp(`^(?:what(?:'s| is| was)|who(?:'s| is| was)|when(?:'s| is)|tell me) (?:my|the name of my) (${WHO})(?:'s name)?\\s*\\??$`, "i");

const label = (k: string): string => (k === "home" ? "home" : k === "employer" ? "employer" : k);

/** A direct answer to a question about the person, or null when Diablo does not know it. */
export function answer(list: Personal[], question: string): string | null {
  const q = String(question ?? "").trim().replace(/[.!]+$/, "");
  const m = Q.exec(q);
  if (m) {
    const p = list.find((x) => x.k === key(m[1]));
    return p ? `Your ${m[1].toLowerCase().replace(/'s name$/, "")}${/name/i.test(q) && !/^name$/i.test(m[1]) ? "'s name" : ""} is ${p.v}.` : null;
  }
  if (/^where (?:do|did) i live\??$/i.test(q)) { const p = list.find((x) => x.k === "home"); return p ? `You live in ${p.v}.` : null; }
  if (/^where (?:do|did) i work\??$/i.test(q)) { const p = list.find((x) => x.k === "employer"); return p ? `You work at ${p.v}.` : null; }
  if (/^what (?:do|did) i do (?:for (?:a )?(?:living|work)|for a job)\??$/i.test(q)) { const p = list.find((x) => x.k === "job"); return p ? `You work as ${p.v}.` : null; }
  if (/^(?:who (?:is|was) your (?:creator|maker)|who (?:made|created|built) you|am i your creator)\??$/i.test(q)) { const p = list.find((x) => x.k === "creator"); return p ? "You are. You are the one who made me." : null; }
  if (/^where am i from\??$/i.test(q)) { const p = list.find((x) => x.k === "from"); return p ? `You are from ${p.v}.` : null; }
  return null;
}

/** Lines the AI can be given as context about the person. */
export function lines(list: Personal[], max = 12): string[] {
  return list.slice(-max).map((p) => `[personal] ${p.k === "home" ? "Lives in" : p.k === "employer" ? "Works at" : p.k === "job" ? "Works as" : p.k === "from" ? "Is from" : p.k === "creator" ? "Is your creator, the one who made you:" : "Their " + label(p.k) + " is"} ${p.v}`);
}

export function parse(raw: string | null | undefined): Personal[] {
  try {
    const v = JSON.parse(String(raw ?? "[]")) as unknown;
    return Array.isArray(v) ? v.filter((p): p is Personal => !!p && typeof (p as Personal).k === "string" && typeof (p as Personal).v === "string") : [];
  } catch { return []; }
}
