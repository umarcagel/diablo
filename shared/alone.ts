/**
 * How much Diablo handles alone: every request you make counts as one turn; a turn that needed an AI model counts once as
 * an AI turn. Per day, kept for good, tiny. "Alone" = turns - AI turns. Pure code, unit tested.
 */
export type AloneDay = { day: string; turns: number; ai: number };
export const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const bump = (list: AloneDay[], day: string, f: (d: AloneDay) => AloneDay): AloneDay[] => {
  const i = list.findIndex((x) => x.day === day);
  if (i < 0) return [...list, f({ day, turns: 0, ai: 0 })];
  return list.map((x, j) => (j === i ? f(x) : x));
};
export const addTurn = (list: AloneDay[], day: string): AloneDay[] => bump(list, day, (d) => ({ ...d, turns: d.turns + 1 }));
export const addAI = (list: AloneDay[], day: string): AloneDay[] => bump(list, day, (d) => ({ ...d, ai: Math.min(d.turns || d.ai + 1, d.ai + 1) }));
export const parseAlone = (raw: unknown): AloneDay[] =>
  Array.isArray(raw) ? raw.filter((d): d is AloneDay => !!d && typeof d.day === "string" && Number.isFinite(d.turns) && Number.isFinite(d.ai)) : [];

type Sum = { turns: number; alone: number; pct: number };
export function sum(list: AloneDay[], fromDay = ""): Sum {
  const l = list.filter((d) => d.day >= fromDay);
  const turns = l.reduce((n, d) => n + d.turns, 0);
  const ai = l.reduce((n, d) => n + Math.min(d.ai, d.turns), 0);
  return { turns, alone: turns - ai, pct: turns ? Math.round(((turns - ai) / turns) * 100) : 0 };
}

export const isAloneQuestion = (text: string): boolean =>
  /\b(how much|how many|what (?:percent|percentage|share)).{0,40}\b(alone|by yourself|on your own|without (?:the )?ai|independent|yourself)\b/i.test(text) ||
  /\b(how independent are you|are you independent|independence (?:score|meter))\b/i.test(text);

export function aloneText(list: AloneDay[], now = new Date()): string {
  const all = sum(list);
  if (all.turns < 5) return "I have not counted enough requests yet to say. Ask me again after a few days of use.";
  const week = sum(list, dayKey(new Date(now.getTime() - 6 * 86_400_000)));
  const today = sum(list, dayKey(now));
  return `I handled ${all.pct}% of your requests by myself, with no AI (${all.alone} of ${all.turns} so far).\nThe last 7 days: ${week.pct}% (${week.alone} of ${week.turns}).${today.turns ? `\nToday: ${today.alone} of ${today.turns}.` : ""}`;
}
