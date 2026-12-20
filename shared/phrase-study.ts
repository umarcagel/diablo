/**
 * Phrase study: Diablo practises the many ways people ask for alarms and reminders. A provider writes varied phrasings
 * with the right answer, Diablo tries its own understanding on them, a second provider independently reads the ones
 * Diablo got wrong, and only phrasings both agree on are learned. Pure logic, unit tested.
 */
import { parseOffline } from "./offline";

export type Practice = { say: string; time: string; label: string | null; tomorrow: boolean };
export const PHRASE_EVERY_MS = 6 * 3600_000;
export const MAX_GAPS = 40;

export const phrasePrompt = (seed: number): string =>
  "Write 12 different ways a person might ask a phone assistant to set an alarm or a reminder. Mix wording a lot: polite and blunt, short and long, " +
  "'please', 'can you', 'help me', 'ring me', 'wake me', 'remind me', 'set a reminder', with and without a task, am/pm written as 6:30 a.m., 6.30am or 6:30 in the morning. " +
  `Variety seed ${seed}. Reply with ONLY a JSON array of objects: {"say":"the exact words","time":"24-hour HH:MM","label":"what to be reminded of, or null for a plain alarm","tomorrow":true or false}. Use made-up tasks and names only.`;

export const verifyPrompt = (phrases: string[]): string =>
  "For each phrase, give the time it asks for. Reply with ONLY a JSON array of objects: {\"say\":\"the phrase unchanged\",\"time\":\"24-hour HH:MM\"}. Phrases: " + JSON.stringify(phrases);

const jsonArray = (t: string): unknown[] => { const m = /\[[\s\S]*\]/.exec(String(t ?? "")); if (!m) return []; try { const v = JSON.parse(m[0]) as unknown; return Array.isArray(v) ? v : []; } catch { return []; } };
const hhmm = (v: unknown): string | null => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? "").trim()); if (!m) return null; const h = Number(m[1]); const mi = Number(m[2]); return h < 24 && mi < 60 ? `${h < 10 ? "0" : ""}${h}:${m[2]}` : null; };

export function parsePractice(reply: string): Practice[] {
  const out: Practice[] = [];
  for (const o of jsonArray(reply) as Array<Record<string, unknown>>) {
    const say = String(o?.say ?? "").trim(); const time = hhmm(o?.time);
    if (!say || say.length > 140 || !time) continue;
    out.push({ say, time, label: typeof o.label === "string" && o.label.trim() ? o.label.trim().slice(0, 80) : null, tomorrow: o.tomorrow === true });
  }
  return out.slice(0, 15);
}
export const parseVerify = (reply: string): Map<string, string> => {
  const m = new Map<string, string>();
  for (const o of jsonArray(reply) as Array<Record<string, unknown>>) { const t = hhmm(o?.time); if (t && typeof o?.say === "string") m.set(o.say.trim(), t); }
  return m;
};

/** Which practice phrasings Diablo's own understanding gets right, and which it misses or gets wrong. */
export function grade(items: Practice[], now: Date = new Date()): { right: Practice[]; wrong: Practice[] } {
  const right: Practice[] = []; const wrong: Practice[] = [];
  for (const p of items) {
    const c = parseOffline(p.say, now);
    const good = c.kind === "set_alarm" && c.hour !== undefined && `${c.hour < 10 ? "0" : ""}${c.hour}:${c.minute! < 10 ? "0" : ""}${c.minute}` === p.time && (!p.tomorrow || !!c.date);
    (good ? right : wrong).push(p);
  }
  return { right, wrong };
}

/** Keep only the missed phrasings a second provider reads the same way. */
export const agreed = (wrong: Practice[], second: Map<string, string>): Practice[] => wrong.filter((p) => second.get(p.say) === p.time);

export const addGaps = (list: string[], phrases: string[]): string[] => [...new Set([...phrases, ...list])].slice(0, MAX_GAPS);
export const parseGaps = (raw: string | null | undefined): string[] => { try { const v = JSON.parse(String(raw ?? "[]")) as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; } };
