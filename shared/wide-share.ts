/**
 * Wider sharing between every Diablo (pioneering stage, no limits on how much): learned phrasings and skills.
 * Only knowledge is shared, never a person's data: a phrasing is a plain way of asking for something Diablo already does,
 * a skill is a list of things Diablo already does. Everything a Diablo receives is checked again here before it is used.
 * Pure logic. The GitHub side of this is shared-lessons/validate.js (a test keeps the two in step).
 */
import { goodPhrase, plausible, SKILL_IDS, understand, type Extra } from "./intent";
import { routeOf } from "./routes";
import { doTexts, parseSkill, riskOf, trial, type Op, type Skill } from "./taught-skills";

/** Words that keep a phrasing or a skill out of sharing. */
export const PRIVATE = /\b(password|passwords|passcode|pin|card|account|bank|code|otp|secret|token|cvv|ssn|key|keys|login|private|address|phone number)\b/i;

export const MAX_PHRASES_PER_REPORT = 150;
export const MAX_SKILLS_PER_REPORT = 15;
export const MAX_REPORT_CHARS = 60_000;
export const MAX_REPORTS_PER_RUN = 6;

/** The same key the GitHub side (shared-lessons/validate.js) uses, so the kill switch and the "nothing twice" rule agree. */
export const phraseKey = (x: Extra): string => `${x.id}|${x.say.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim()}`;

/** A learned phrasing that is safe to give to everyone: plain words, no private words, and it really belongs to that skill. */
export function shareablePhrase(x: Extra): boolean {
  return !!x && goodPhrase(x.say) && SKILL_IDS.includes(x.id) && !PRIVATE.test(x.say) && plausible(x.id, x.say) && understand(x.say, [x])?.id === x.id;
}

/** A step sentence is general when Diablo itself understands it as a command, with no name or detail of a person. */
export const doKnown = (text: string): boolean => understand(text) !== null || routeOf(text) !== null;

/** A message step must be plain and general: no capital letters inside (names), no long numbers. */
export function sayOK(text: string): boolean {
  if (typeof text !== "string" || text.length < 2 || text.length > 120) return false;
  if (PRIVATE.test(text) || /\d{3,}/.test(text) || /[@/\\]/.test(text)) return false;
  return !/[a-z,;:] [A-HJ-Z][a-z]|[a-z][A-Z]/.test(text.replace(/([.!?]) [A-Z]/g, "$1 a"));
}

function stepsOK(ops: readonly Op[]): boolean {
  for (const o of ops) {
    if ("web" in o) return false; // a place name would reveal where the person is
    if ("say" in o && !sayOK(o.say)) return false;
    if ("if" in o && (!stepsOK(o.then) || !stepsOK(o.else ?? []))) return false;
    if ("repeat" in o && !stepsOK(o.do)) return false;
  }
  return true;
}

/** A skill that is safe to give to everyone: nothing that sends, deletes or calls, passes its trial, every step is a general command. */
export function shareableSkill(s: Skill): boolean {
  if (!s || s.off || riskOf(s) !== "free" || trial(s)) return false;
  if (PRIVATE.test(s.name) || s.say.some((p) => PRIVATE.test(p))) return false;
  if (!stepsOK(s.steps)) return false;
  const dos = doTexts(s.steps);
  return dos.length > 0 && dos.every(doKnown);
}

export type WireSkill = { name: string; say: string[]; steps: Op[]; for?: string };
export const toWire = (s: Skill): WireSkill => ({ name: s.name, say: s.say, steps: s.steps, ...(s.for ? { for: s.for } : {}) });

export type Chunk = { title: string; body: string };
/** The reports to send: as many as needed, each small enough for one GitHub issue. */
export function reportsV2(id: string, items: { lessons: string[]; phrases: Extra[]; skills: Skill[] }): Chunk[] {
  const out: Chunk[] = [];
  let cur = { lessons: [] as string[], phrases: [] as Array<{ id: string; say: string }>, skills: [] as WireSkill[] };
  const size = () => JSON.stringify({ v: 2, id, ...cur }).length;
  const flush = () => { if (cur.lessons.length || cur.phrases.length || cur.skills.length) out.push({ title: "lesson report", body: JSON.stringify({ v: 2, id, ...cur }) }); cur = { lessons: [], phrases: [], skills: [] }; };
  for (const t of items.lessons) { cur.lessons.push(t); if (cur.lessons.length >= 200 || size() > MAX_REPORT_CHARS) flush(); }
  for (const p of items.phrases.filter(shareablePhrase)) { cur.phrases.push({ id: p.id, say: p.say }); if (cur.phrases.length >= MAX_PHRASES_PER_REPORT || size() > MAX_REPORT_CHARS) flush(); }
  for (const s of items.skills.filter(shareableSkill)) { cur.skills.push(toWire(s)); if (cur.skills.length >= MAX_SKILLS_PER_REPORT || size() > MAX_REPORT_CHARS) flush(); }
  flush();
  return out;
}

/** Phrasings from others that this phone accepts: real, plain, understood by the engine once added, and new to this phone. */
export function takePhrases(incoming: unknown, mine: Extra[], blocked: string[]): Extra[] {
  if (!Array.isArray(incoming)) return [];
  const out: Extra[] = [];
  for (const raw of incoming as Array<Partial<Extra>>) {
    if (!raw || typeof raw.id !== "string" || typeof raw.say !== "string") continue;
    const x: Extra = { id: raw.id, say: raw.say.trim() };
    if (!shareablePhrase(x)) continue;
    const key = phraseKey(x);
    if (blocked.includes(`phrase:${key}`)) continue;
    if (understand(x.say, [...mine, ...out])?.id === x.id) continue; // already understood here
    out.push(x);
  }
  return out;
}

/** Skills from others that this phone accepts. Each passes the full skill rules, its trial and the general-command check. */
export function takeSkills(incoming: unknown, mine: Skill[], gone: string[], blocked: string[]): Skill[] {
  if (!Array.isArray(incoming)) return [];
  const out: Skill[] = [];
  for (const raw of incoming) {
    const s = parseSkill(raw, "device", "other Diablos");
    if (!s || !shareableSkill(s)) continue;
    if (blocked.includes(`skill:${s.id}`) || gone.includes(s.id) || mine.some((m) => m.id === s.id) || out.some((m) => m.id === s.id)) continue;
    out.push(s);
  }
  return out;
}
