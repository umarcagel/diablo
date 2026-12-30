/**
 * Follow-ups: "and tomorrow?", "what about Abuja?", "the same for 7", "again". Diablo keeps the last request for a few
 * minutes and rewrites a short follow-up into a full sentence, which then goes through the normal chain. Nothing is
 * stored: the last request lives in memory only. Pure code, unit tested.
 */
export type Last = { text: string; at: number };
export const FOLLOW_MINUTES = 15;

const DAY_RE = /\b(?:tomorrow|today|tonight|yesterday|this (?:morning|afternoon|evening)|next week|this week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
const CLOCK_RE = /\b(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2}|noon|midnight|in \d+ (?:seconds?|minutes?|hours?|days?))\b/i;
const PREP_TAIL = /\b(?:in|for|at|to|with|about|from|of)\s+[^]*$/i;
const NOT_REQUEST = /^(?:yes|no|yeah|yep|nope|ok|okay|thanks|thank you|sure|cancel|stop|undo|please|hello|hi)\b/i;

const clean = (s: string): string => String(s ?? "").trim().replace(/[?!.,]+$/g, "").replace(/\s+/g, " ");
const kindOfPart = (x: string): "day" | "clock" | "clocknum" | "other" =>
  new RegExp(`^(?:${DAY_RE.source})$`, "i").test(x) ? "day"
  : new RegExp(`^(?:${CLOCK_RE.source})$`, "i").test(x) ? "clock"
  : /^\d{1,2}(?::\d{2})?$/.test(x) ? "clocknum"
  : "other";

/** Put `x` into the earlier request `prev`: replace the same kind of thing (a day, a clock time, a place or name) or add it. */
export function swap(prev: string, x: string): string {
  const p = clean(prev);
  const k = kindOfPart(x);
  if (k === "day") return DAY_RE.test(p) ? p.replace(DAY_RE, x) : `${p} ${x}`;
  if (k === "clock") return CLOCK_RE.test(p) ? p.replace(CLOCK_RE, x) : `${p} ${x}`;
  if (k === "clocknum") {
    const m = /(\d{1,2}(?::\d{2})?)(\s*(?:am|pm))?/i.exec(p);
    if (m && CLOCK_RE.test(p)) return p.replace(/(\d{1,2}(?::\d{2})?)(\s*(?:am|pm))?/i, `${x}${m[2] ?? ""}`);
    return `${p} at ${x}`;
  }
  if (/^(?:in|for|at|to|with|about|from|of)\s/i.test(x)) return PREP_TAIL.test(p) ? p.replace(PREP_TAIL, x) : `${p} ${x}`;
  return PREP_TAIL.test(p) ? p.replace(PREP_TAIL, (m) => `${/^\w+/.exec(m)![0]} ${x}`) : `${p} ${x}`;
}

/** The full sentence a follow-up stands for, or null when it is not a follow-up (or there is nothing to follow). */
export function resolveFollowUp(text: string, last: Last | null, now = Date.now()): string | null {
  if (!last || now - last.at > FOLLOW_MINUTES * 60_000 || now < last.at) return null;
  const t = clean(text);
  if (!t || t.split(" ").length > 7) return null;
  if (/^(?:again|do (?:it|that) again|same again|once more|one more time|repeat that|do that once more)$/i.test(t)) return last.text;
  const same = /^(?:(?:do|try) )?(?:the )?same (?:thing )?(?:but )?((?:for|with|to|about|at|in|on)\s+.+|.+)$/i.exec(t);
  if (same) return swap(last.text, PREP_TAIL.test(last.text) ? same[1].replace(/^(?:for|with|to|about|at|in|on)\s+/i, "") : same[1]);
  const more = /^(?:and|what about|how about|and what about|or)\s+(.+)$/i.exec(t);
  if (more) return swap(last.text, more[1]);
  return null;
}

/** Only real requests are remembered as the thing a follow-up refers to (not "yes", "thanks", or a follow-up itself). */
export function rememberable(text: string): boolean {
  const t = clean(text);
  return t.split(" ").length >= 2 && t.length <= 240 && !NOT_REQUEST.test(t);
}
