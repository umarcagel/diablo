/**
 * What Diablo's own devices teach each other: learned phrasings, corrections and routines.
 * Pure logic (no storage): parse what arrives with strict limits, merge it, and describe it in plain words.
 * Only plain short words travel; anything that looks personal (digits, symbols, long text) is dropped on both ends.
 */
import { addBlocked, addExtras, goodPhrase, parseBlocked, parseExtras, type Extra } from "./intent";
import { routineKey, type Routine } from "./brain/routines";
import { arrivalLine, mergeSkills, parseSkills, type Merge as SkillMerge, type Skill } from "./taught-skills";

export type Pack = { v: 1; at: number; phrases: Extra[]; blocked: string[]; routines: Routine[]; gone: string[]; skills: Skill[] };

export const emptyPack = (): Pack => ({ v: 1, at: 0, phrases: [], blocked: [], routines: [], gone: [], skills: [] });
const plainStep = (s: unknown): s is string => typeof s === "string" && s.length >= 3 && s.length <= 120 && /^[A-Za-z' ,?]+$/.test(s);
const plainName = (s: unknown): s is string => typeof s === "string" && s.length >= 3 && s.length <= 60 && /^[A-Za-z0-9' ]+$/.test(s);

/** One routine reduced to what is safe to share, or null. */
export function cleanRoutine(r: unknown): Routine | null {
  const x = r as Routine;
  if (!x || !plainName(x.name) || !Array.isArray(x.steps)) return null;
  const steps = x.steps.slice(0, 10);
  if (steps.length < 2 || !steps.every(plainStep)) return null;
  const keys = Array.isArray(x.keys) ? x.keys.filter((k): k is string => typeof k === "string" && k.length < 40).slice(0, 10) : [];
  return { name: x.name.trim(), steps, keys, at: Number(x.at) || 0, ...(typeof x.minute === "number" ? { minute: x.minute } : {}) };
}

/** Whatever arrived, cut down to something safe. Never throws. */
export function parsePack(raw: unknown): Pack {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const phrases = parseExtras(Array.isArray(o.phrases) ? o.phrases.slice(0, 300) : []);
  const blocked = parseBlocked(Array.isArray(o.blocked) ? o.blocked.slice(0, 100) : []);
  const routines = (Array.isArray(o.routines) ? o.routines.slice(0, 30) : []).map(cleanRoutine).filter((r): r is Routine => !!r);
  const gone = (Array.isArray(o.gone) ? o.gone.slice(0, 60) : []).filter((g): g is string => typeof g === "string" && g.length > 0 && g.length < 40);
  return { v: 1, at: Number(o.at) || 0, phrases, blocked, routines, gone, skills: parseSkills(o.skills) };
}

/** Build the pack to send from what this device holds. */
export function makePack(phrases: Extra[], blocked: string[], routines: Routine[], gone: string[], now: number, skills: Skill[] = []): Pack {
  return parsePack({ at: now, phrases, blocked, routines, gone, skills });
}

export type Merged = { pack: Pack; newPhrases: number; newBlocked: number; newRoutines: Routine[]; removed: string[]; skills: SkillMerge };

/** Fold an incoming pack into what we hold. Our own settings (paused, minute) always win; deletions travel as `gone`. */
export function mergePack(mine: Pack, incoming: Pack): Merged {
  // Phrasings, minus anything we or they have blocked.
  let phrases = addExtras(mine.phrases, incoming.phrases);
  const blocked = incoming.blocked.reduce((b, k) => addBlocked(b, k), mine.blocked);
  const newBlocked = blocked.length - mine.blocked.length;
  const newPhrases = phrases.length - mine.phrases.length;
  const gone = [...new Set([...mine.gone, ...incoming.gone])].slice(-60);
  const removed = mine.routines.filter((r) => incoming.gone.includes(routineKey(r.name))).map((r) => r.name);
  const have = new Set(mine.routines.map((r) => r.keys.join(">") || routineKey(r.name)));
  const names = new Set(mine.routines.map((r) => routineKey(r.name)));
  const kept = mine.routines.filter((r) => !removed.includes(r.name));
  const newRoutines: Routine[] = [];
  for (const r of incoming.routines) {
    const k = r.keys.join(">") || routineKey(r.name);
    if (have.has(k) || names.has(routineKey(r.name)) || gone.includes(routineKey(r.name))) continue;
    have.add(k); names.add(routineKey(r.name)); newRoutines.push({ ...r, off: false });
  }
  phrases = phrases.slice();
  const sk = mergeSkills(mine.skills, incoming.skills, gone);
  return { pack: { v: 1, at: Math.max(mine.at, incoming.at), phrases, blocked, routines: [...kept, ...newRoutines].slice(-20), gone, skills: sk.list }, newPhrases, newBlocked, newRoutines, removed, skills: sk };
}

/** A short line for the chat: what was learned and from whom, or null when nothing changed. */
export function learnedLine(m: Merged, from: string): string | null {
  const parts: string[] = [];
  if (m.newPhrases > 0) parts.push(`${m.newPhrases} new way${m.newPhrases === 1 ? "" : "s"} of saying things`);
  if (m.newBlocked > 0) parts.push(`${m.newBlocked} correction${m.newBlocked === 1 ? "" : "s"}`);
  if (m.newRoutines.length) parts.push(m.newRoutines.length === 1 ? `a routine, “${m.newRoutines[0].name}”` : `${m.newRoutines.length} routines`);
  if (m.removed.length) parts.push(`dropped ${m.removed.length === 1 ? `“${m.removed[0]}”` : `${m.removed.length} routines`} you removed there`);
  const first = parts.length ? `I learned from ${from || "your other device"}: ${parts.join(", ")}.` : null;
  const sk = arrivalLine(m.skills, from);
  return first && sk ? `${first} ${sk}` : first ?? sk;
}

/** True when there is anything worth sending. */
export const hasContent = (p: Pack): boolean => p.phrases.length + p.blocked.length + p.routines.length + p.gone.length + p.skills.length > 0;
export const packKey = (p: Pack): string => JSON.stringify([p.phrases, p.blocked, p.routines.map((r) => [r.name, r.steps]), p.gone, p.skills.map((k) => [k.id, JSON.stringify(k.steps), k.say])]);
export { goodPhrase };
