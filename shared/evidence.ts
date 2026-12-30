/**
 * Your own evidence: Diablo searches your notes, saved chats and files ON THE PHONE (no AI, no model) and hands only the best
 * few passages to the AI as evidence. Private notes never get here (the caller passes open notes only), and any passage that
 * looks like a card, password, code or key is dropped. Pure code, unit tested.
 */
import { isPrivate } from "./brain/private";

export type Doc = { source: "note" | "chat" | "file" | "task" | "memory"; title: string; text: string };
export type Passage = { source: Doc["source"]; title: string; text: string; score: number };

const STOP = new Set("the and for are was were with that this from have has had not but you your what when where which who whom how why did does can could would should about into than then them they their there here been being also just like some any all out our its his her she him will more most other over such only own same too very".split(" "));
const stem = (w: string) => w.replace(/(?:ing|ed|es|s)$/, (m, off: number, all: string) => (all.length - m.length >= 3 ? "" : m));
export const terms = (s: string): string[] => (String(s ?? "").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter((w) => !STOP.has(w)).map(stem);

/** Cuts a long text into passages of about `size` characters at paragraph or sentence breaks. */
export function splitPassages(text: string, size = 420): string[] {
  const parts = String(text ?? "").split(/\n{2,}|(?<=[.!?])\s+(?=[A-Z0-9])/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const p of parts) {
    if ((cur + " " + p).trim().length > size && cur) { out.push(cur); cur = p; } else cur = (cur + " " + p).trim();
    while (cur.length > size * 1.6) { out.push(cur.slice(0, size)); cur = cur.slice(size); }
  }
  if (cur) out.push(cur);
  return out;
}

/** Does the question ask about the person's own material? */
export const wantsEvidence = (q: string): boolean =>
  /\b(?:my|mine|our|i|i've|i'd|we|did i|last time|earlier|remind|note|notes|chat|chats|file|files|document|documents|pdf|saved|wrote|written|told you|said|mentioned)\b/i.test(q) && terms(q).length >= 2;

/**
 * The best passages for a question (BM25-style: rarer words count more, short passages are not punished too hard).
 * A passage needs at least two different question words (or one, when the question has only one), so chance matches stay out.
 */
export function rankPassages(question: string, docs: Doc[], max = 5): Passage[] {
  if (isPrivate(question)) return [];
  const q = [...new Set(terms(question))];
  if (!q.length) return [];
  const pieces: { d: Doc; text: string; tf: Map<string, number>; len: number }[] = [];
  for (const d of docs) {
    for (const p of splitPassages(d.text)) {
      const ts = terms(`${d.title} ${p}`);
      const tf = new Map<string, number>();
      for (const t of ts) tf.set(t, (tf.get(t) ?? 0) + 1);
      pieces.push({ d, text: p, tf, len: ts.length || 1 });
    }
  }
  if (!pieces.length) return [];
  const N = pieces.length;
  const df = new Map<string, number>();
  for (const w of q) df.set(w, pieces.filter((p) => p.tf.has(w)).length);
  const avg = pieces.reduce((a, p) => a + p.len, 0) / N;
  const need = q.length === 1 ? 1 : 2;
  const scored: Passage[] = [];
  for (const p of pieces) {
    const hit = q.filter((w) => p.tf.has(w));
    if (hit.length < need) continue;
    let s = 0;
    for (const w of hit) {
      const f = p.tf.get(w) ?? 0;
      const idf = Math.log(1 + (N - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
      s += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (p.len / avg))));
    }
    if (terms(p.d.title).some((t) => q.includes(t))) s *= 1.25;
    if (isPrivate(`${p.d.title} ${p.text}`)) continue;
    scored.push({ source: p.d.source, title: p.d.title, text: p.text, score: s });
  }
  const seen = new Set<string>();
  return scored.sort((a, b) => b.score - a.score).filter((p) => { const k = p.text.slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, max);
}

const label = (p: Passage) => (p.source === "note" ? `your note “${p.title.slice(0, 50)}”` : p.source === "chat" ? `an earlier chat “${p.title.slice(0, 50)}”` : p.source === "file" ? `your file ${p.title.slice(0, 60)}` : p.source === "memory" ? `something you asked me to remember` : `your task`);

/** The block handed to the AI with a hard question. Says plainly that it may be incomplete. */
export function evidenceBlock(ps: Passage[]): string {
  if (!ps.length) return "";
  return `Evidence from the person's own notes, chats and files (found by a local search; it may be incomplete, so say so if it does not answer the question):\n${ps.map((p, i) => `[${i + 1}] From ${label(p)}: ${p.text}`).join("\n")}`;
}

/** Short lines for the normal AI path (they join the other memory lines). */
export const evidenceLines = (ps: Passage[], max = 3): string[] => ps.slice(0, max).map((p) => `From ${label(p)}: ${p.text.slice(0, 320)}`);
