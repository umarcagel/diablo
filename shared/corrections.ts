/**
 * Corrections: "no, make it 3:41", "change it to 7 pm", "cancel that", "undo". They change the alarm or reminder
 * Diablo has just made instead of being ignored or making a second one. Pure text in, a small command out.
 */
import { parseClock } from "./alarms";

export type Correction =
  | { kind: "time"; hour: number; minute: number; date?: string }
  | { kind: "cancel" }
  | { kind: "undo" };

export const CORRECTION_WINDOW_MS = 30 * 60_000;

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const TIME = "(\\d{1,2}(?:[:.]\\d{2})?\\s*(?:[ap]\\.?m\\.?)?)";
const LEAD = "(?:(?:no|nope|oh no|oh|actually|sorry|wait|hmm|um|please|ok|okay|hey diablo|diablo)[,.! ]+)*";

/** prevHour: the hour (0-23) of the alarm being corrected, used to guess am or pm when none is said. */
export function parseCorrection(input: string, prevHour?: number, now: Date = new Date()): Correction | null {
  const t = String(input ?? "").toLowerCase().replace(/[“”"!?]/g, "").replace(/\s+/g, " ").trim().replace(/[.,]+$/, "");
  if (!t) return null;
  if (new RegExp(`^${LEAD}(?:undo|change it back|put it back|revert)(?: that| it| the change)?$`).test(t)) return { kind: "undo" };
  if (new RegExp(`^${LEAD}(?:never ?mind|cancel|delete|remove|forget|scrap)(?: that| it| the last one| the last alarm| the last reminder| that alarm| that reminder| the alarm| the reminder)?$`).test(t)) return { kind: "cancel" };
  const verbs = "(?:can you |could you |please )?(?:make (?:it|that|the alarm|the reminder|the time)|change (?:it|that|the alarm|the reminder|the time)|set (?:it|that)|move (?:it|that)|put (?:it|that)|i meant|i mean|let it be|let's say|lets say|it should be|it is|it's|rather|instead)";
  const m = new RegExp(`^${LEAD}${verbs}\\s*(?:to|for|at|by|be)?\\s*${TIME}(?:\\s+(?:in the |at |this )?(morning|afternoon|evening|night))?(?:\\s+(?:instead|rather)(?: of .+)?)?(?:\\s+(tomorrow|today))?$`).exec(t)
    ?? new RegExp(`^${LEAD}${TIME}(?:\\s+(?:in the |at |this )?(morning|afternoon|evening|night))?\\s+(?:instead|rather)(?: of .+)?(?:\\s+(tomorrow|today))?$`).exec(t)
    ?? new RegExp(`^(?:no|nope|actually|wait)[,. ]+${TIME}(?:\\s+(?:in the |at |this )?(morning|afternoon|evening|night))?(?:\\s+(tomorrow|today))?$`).exec(t);
  if (!m) return null;
  const clock = parseClock(m[1].replace(/\s+/g, ""));
  if (!clock) return null;
  let { hour } = clock;
  const said = /[ap]\.?m/.test(m[1]);
  if (!said && hour <= 12) {
    const part = m[2];
    if (part) hour = part === "morning" ? (hour === 12 ? 0 : hour) : hour === 12 ? 12 : hour + 12;
    else if (prevHour !== undefined && prevHour >= 12 && hour < 12 && hour >= 1) hour += 12; // same half of the day as the alarm being corrected
  }
  const d = new Date(now); d.setDate(d.getDate() + 1);
  return { kind: "time", hour, minute: clock.minute, date: m[3] === "tomorrow" ? ymd(d) : undefined };
}
