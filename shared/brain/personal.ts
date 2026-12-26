/**
 * Personal knowledge: things the user says about their own life ("my sister is Amina", "I live in Lagos").
 * Diablo keeps them on this phone only (never shared with other devices, never sent for study), updates them when
 * the user says something new, and answers questions about them without any AI. Pure logic, unit tested.
 */
import { isPrivate } from "./private";

/** One thing Diablo knows about you. An older value is never thrown away: it moves into `before` with the date it was replaced. */
export type Personal = { k: string; v: string; at: number; before?: Array<{ v: string; at: number }> };

const WHO = "name|full name|nickname|birthday|age|wife|husband|partner|girlfriend|boyfriend|fiancee|fiance|mother|mom|mum|father|dad|sister|brother|son|daughter|uncle|aunt|cousin|boss|manager|colleague|friend|best friend|teacher|pastor|doctor|car|job|company|business|school|church|hometown|city|town|country|language|pet|dog|cat|hobby|team|favorite [a-z]+|favourite [a-z]+";
const MY = new RegExp(`\\bmy (${WHO})(?:'s name)? (?:is|are|was) (?:called |named )?([^.!?\\n]{2,60})`, "i");
const LIVE = /\bi (?:live|stay|am living) in ([^.!?\n,]{2,40})/i;
const WORK = /\bi work (?:at|for) ([^.!?\n,]{2,40})/i;
const AS = /\bi work as (?:a |an )?([^.!?\n,]{2,40})/i;
const FROM = /\bi(?:'m| am) from ([^.!?\n,]{2,40})/i;
const LIKE = /\bi (?:really |absolutely )?(?:like|love|enjoy|prefer) ([^.!?\n,]{3,40})/i;
/** Keys that can hold several values at once (each kept). */
export const MULTI = new Set(["likes"]);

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
  const l = LIKE.exec(t); if (l) { const v = clean(l[1]); if (v.split(" ").length <= 5 && !/^(?:it|that|this|you|to be|when|how|the way)\b/i.test(v) && !isPrivate(v)) return { k: "likes", v }; }
  return null;
}

/** Remember it. A new value for the same thing replaces the current one, and the old one is kept in its history. Things you like add up. */
export function remember(list: Personal[], fact: { k: string; v: string }, now = Date.now()): Personal[] {
  if (MULTI.has(fact.k)) {
    if (list.some((p) => p.k === fact.k && p.v.toLowerCase() === fact.v.toLowerCase())) return list;
    return [...list, { k: fact.k, v: fact.v, at: now }].slice(-5000);
  }
  const same = list.find((p) => p.k === fact.k);
  if (same && same.v.toLowerCase() === fact.v.toLowerCase()) return list;
  const next: Personal = { k: fact.k, v: fact.v, at: now, ...(same ? { before: [...(same.before ?? []), { v: same.v, at: same.at }] } : {}) };
  return [...list.filter((p) => p.k !== fact.k), next].slice(-5000);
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

const CORE = new Set(["name", "home", "employer", "job", "from", "creator"]);
const words = (t: string): string[] => String(t ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !/^(?:the|and|for|you|are|was|what|who|when|where|how|does|did|can|will|with|about|have|has|this|that|from|tell|know|your|his|her|she|him|they|them|any|not|all)$/.test(w));
const stem = (w: string): string => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w);

const describe = (p: Personal): string => `${p.k === "home" ? "Lives in" : p.k === "employer" ? "Works at" : p.k === "job" ? "Works as" : p.k === "from" ? "Is from" : p.k === "creator" ? "Is your creator, the one who made you:" : p.k === "likes" ? "Likes" : "Their " + label(p.k) + " is"} ${p.v}`;

/**
 * Lines the AI can be given as context about the person. The list can grow without limit, so only the lines that matter for
 * this question go in: who they are (name, home, work), then whatever shares words with the question, then the most recent.
 */
export function lines(list: Personal[], max = 12, question = ""): string[] {
  const q = new Set(words(question).map(stem));
  const score = (p: Personal): number => {
    const hay = new Set(words(`${p.k} ${p.v} ${(p.before ?? []).map((b) => b.v).join(" ")}`).map(stem));
    let n = 0; for (const w of q) if (hay.has(w)) n += 2;
    return n + (CORE.has(p.k) ? 1 : 0);
  };
  const core = list.map((p, i) => ({ p, i })).filter(({ p }) => CORE.has(p.k)).slice(-4);
  const taken = new Set(core.map((c) => c.i));
  const rest = list.map((p, i) => ({ p, i, s: score(p) })).filter((x) => !taken.has(x.i)).sort((a, b) => b.s - a.s || b.i - a.i).slice(0, Math.max(0, max - core.length));
  return [...core, ...rest].sort((a, b) => a.i - b.i).map(({ p }) => `[personal] ${describe(p)}`);
}

const when = (t: number): string => new Date(t).toISOString().slice(0, 10);

/** "what do you know about me", "what do you remember about my sister". Returns the subject ("" for everything), or null when it is not that question. */
export function recallAsk(text: string): string | null {
  const t = String(text ?? "").toLowerCase().replace(/[’']/g, "'").replace(/[?!.]+$/g, "").replace(/\s+/g, " ").trim();
  if (t.length > 80) return null;
  if (/^(?:what|tell me what) (?:do you|did you|can you) (?:know|remember|recall) about me$|^what do you (?:know|remember) of me$|^what have i told you(?: about me)?$|^(?:show|list) (?:everything|all|what) you (?:know|remember) about me$/.test(t)) return "";
  const m = /^what (?:do you|did you) (?:know|remember|recall) about (?:my )?([a-z' ]{2,30})$/.exec(t);
  return m ? m[1].trim() : null;
}

/** Everything known about the subject (or about the person when the subject is empty), with dates and the old values. No AI. */
export function recallReply(list: Personal[], subject: string): string {
  const s = new Set(words(subject).map(stem));
  const pick = subject ? list.filter((p) => { const hay = new Set(words(`${p.k} ${p.v} ${(p.before ?? []).map((b) => b.v).join(" ")}`).map(stem)); return [...s].some((w) => hay.has(w)); }) : list;
  if (!pick.length) return subject ? `I do not remember anything about your ${subject} yet. Just tell me, for example “my ${subject} is …”.` : "I do not know anything about you yet. Tell me things like “my sister is Amina” or “I live in Lagos” and I will remember them.";
  const likes = pick.filter((p) => p.k === "likes");
  const rest = pick.filter((p) => p.k !== "likes");
  const out = rest.map((p) => `• ${describe(p)} (told me ${when(p.at)})${p.before?.length ? `; before that: ${p.before.map((b) => `${b.v} until ${when(p.at)}`).join(", ")}` : ""}`);
  if (likes.length) out.push(`• Likes: ${likes.map((p) => p.v).join(", ")}`);
  return `Here is what I remember${subject ? ` about your ${subject}` : " about you"}:\n${out.join("\n")}\nNothing leaves this phone. Say “forget what you learned” in Settings > Data to wipe it.`;
}

export function parse(raw: string | null | undefined): Personal[] {
  try {
    const v = JSON.parse(String(raw ?? "[]")) as unknown;
    return Array.isArray(v) ? v.filter((p): p is Personal => !!p && typeof (p as Personal).k === "string" && typeof (p as Personal).v === "string") : [];
  } catch { return []; }
}
