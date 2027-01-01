/**
 * Diablo's talking alarm: data model, timing, personalities and voice commands.
 * Pure logic (no React Native), so it is unit tested in Node.
 */

export type Persona = "gentle" | "butler" | "coach" | "sarcastic" | "dramatic";
export const PERSONAS: readonly Persona[] = ["gentle", "butler", "coach", "sarcastic", "dramatic"];

import { greetingFor } from "./daypart";
import { describeRule, nextMonthly, repeatToRule, shortDate } from "./repeat-rules";

/** "none", "daily", "weekdays", or a monthly rule such as "monthly-last-6" (see repeat-rules.ts). */
export type Repeat = "none" | "daily" | "weekdays" | `monthly-${string}`;

export type AlarmItem = {
  id: string;
  /** Local wall-clock time. */
  hour: number;
  minute: number;
  /** For one-off alarms: the exact moment (ISO). Repeating alarms ignore it. */
  at?: string;
  repeat: Repeat;
  label?: string;
  enabled: boolean;
  createdAt: string;
  /** Notification ids currently scheduled for this alarm (so they can be cancelled). */
  notificationIds: string[];
};

export const MAX_ALARMS = 1_000_000_000;

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function formatTime(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${pad2(minute)} ${hour < 12 ? "AM" : "PM"}`;
}

/** Parse "07:30", "7:30", "7.30pm", "7pm", "19:05". Returns null if not a valid time. */
export function parseClock(input: string): { hour: number; minute: number } | null {
  const m = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)?\s*$/i.exec(input);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] === undefined ? 0 : Number(m[2]);
  const mer = m[3]?.toLowerCase().replace(/\./g, "");
  if (minute > 59) return null;
  if (mer) {
    if (hour < 1 || hour > 12) return null;
    if (mer === "pm" && hour < 12) hour += 12;
    if (mer === "am" && hour === 12) hour = 0;
  } else if (hour > 23) return null;
  return { hour, minute };
}

/** Next moment (after `now`) a one-off alarm at hour:minute should ring, optionally on a given YYYY-MM-DD. */
export function nextOneOff(
  hour: number,
  minute: number,
  now: Date,
  date?: string,
): Date | null {
  if (date) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour, minute, 0, 0);
    return d.getTime() > now.getTime() ? d : null;
  }
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d;
}

/** Human description such as "7:30 AM tomorrow" or "6:00 AM every weekday". */
export function describeAlarm(a: Pick<AlarmItem, "hour" | "minute" | "repeat" | "at">, now = new Date()): string {
  const t = formatTime(a.hour, a.minute);
  if (a.repeat === "daily") return `${t} every day`;
  if (a.repeat === "weekdays") return `${t} every weekday`;
  const rule = repeatToRule(a.repeat);
  if (rule) {
    const next = nextMonthly(rule, a.hour, a.minute, now);
    return `${t} on ${describeRule(rule)} (next: ${shortDate(next)})`;
  }
  if (a.at) {
    const d = new Date(a.at);
    const sameDay = d.toDateString() === now.toDateString();
    const tomorrow = new Date(now);
    tomorrow.setDate(now.getDate() + 1);
    if (sameDay) return `${t} today`;
    if (d.toDateString() === tomorrow.toDateString()) return `${t} tomorrow`;
    return `${t} on ${d.toDateString()}`;
  }
  return t;
}

// ---------------------------------------------------------------------------
// Personalities. Lines escalate: stage 0 first ring, 1 still ringing, 2 insistent.

export type Ctx = {
  time: string;
  label?: string;
  tasks?: string[];
  /** Hour of the day (0-23) the line is for; picks "good morning/afternoon/evening". */
  hour?: number;
  /** True for a reminder (not a wake-up alarm): no "wake up" wording. */
  reminder?: boolean;
};

/** Lines for reminders: they greet by the real hour and never talk about waking up. */
const REMINDER_LINES: Record<Persona, [string[], string[], string[]]> = {
  gentle: [
    ["{greeting}. It's {time}. A gentle reminder{for}.", "{greeting}. Just a quiet nudge at {time}{for}."],
    ["Still here, softly reminding you{for}. It's {time}."],
    ["I don't want to nag, but this really is important{for}. It's {time}."],
  ],
  butler: [
    ["{greeting}. If I may, it is {time}, and a reminder awaits{for}.", "{greeting}, my lord. The hour of {time} has arrived{for}."],
    ["Pardon the persistence. A matter still awaits your attention{for}."],
    ["With the greatest respect, I must insist you attend to this{for}."],
  ],
  coach: [
    ["{greeting}! It's {time}. Time to take action{for}.", "{greeting}. {time} on the dot. Let's get it done{for}."],
    ["Come on, no excuses. This is still waiting{for}."],
    ["Final call. Do it now{for}, and then you can relax."],
  ],
  sarcastic: [
    ["{greeting}. It's {time}. I'm told this was important{for}.", "{greeting}. Yes, it's {time}, and yes, this is your reminder{for}."],
    ["Still ignoring me? Bold choice{for}."],
    ["I'll keep going all day if I have to{for}."],
  ],
  dramatic: [
    ["{greeting}. The hour of {time} is upon us{for}.", "{greeting}. Destiny calls at {time}{for}."],
    ["Time slips away, and the matter remains{for}."],
    ["The fate of this task rests in your hands{for}."],
  ],
};

const LINES: Record<Persona, [string[], string[], string[]]> = {
  gentle: [
    [
      "{greeting}. It's {time}. Take a slow breath, and when you're ready, let's begin the day.",
      "Hello there. It's {time}. No rush, but the day is waiting for you.",
      "Time to wake up softly. It's {time}.",
    ],
    [
      "Still with me? It's past {time}. A stretch might help.",
      "Gentle reminder: it's {time}, and you asked me to wake you.",
    ],
    [
      "I'm sorry to insist, but it really is time to get up now.",
      "Up we go. I'll keep asking nicely, but I will keep asking.",
    ],
  ],
  butler: [
    [
      "Good day. It is {time}. Your schedule awaits at your convenience, though preferably now.",
      "Pardon the interruption. It is {time}, as requested.",
      "It is {time}. I took the liberty of waking you.",
    ],
    [
      "Forgive my persistence. It is past {time}, and the day is not getting any younger.",
      "I regret to say that it is still {time} and you are still horizontal.",
    ],
    [
      "I must insist. Rise, if you would be so kind.",
      "With the greatest respect: up, please. Now.",
    ],
  ],
  coach: [
    [
      "{greeting}, champion. It's {time}. Feet on the floor, one big breath, we are doing this.",
      "Rise and shine. It's {time}. Today is yours to win.",
      "It's {time}. Champions rise gently, and then they move.",
    ],
    [
      "Come on, you set this alarm for a reason. Up on three. One, two, three.",
      "Still lying there? The day is patient, but your goals are waiting. Up you come.",
    ],
    [
      "Easy now. Sit up, roll your shoulders, and say one good thing about today out loud.",
      "I believe in you, and I'll be right here until you're up.",
    ],
  ],
  sarcastic: [
    [
      "Oh good, you're alive. It's {time}. I'd say the day is young, but we both know it isn't.",
      "It's {time}. Your bed called. It said it's fine to leave now.",
      "{greeting}. Or whatever this is. It's {time}.",
    ],
    [
      "Still asleep? Bold strategy. It's past {time}.",
      "I'll wait. Actually no, I won't. Wake up.",
    ],
    [
      "Fine, I'll just keep talking. Calmly. Forever. Get up.",
      "At this point the alarm and I are having a better morning than you are.",
    ],
  ],
  dramatic: [
    [
      "Hear me, mortal. The hour of {time} is upon us, and destiny is waiting.",
      "The sun has risen, and so must you. It is {time}!",
      "Awaken. {time} has come, and the world holds its breath.",
    ],
    [
      "Lo, the hour grows late, and still you slumber! It is past {time}!",
      "The prophecy said you would rise. It did not say when. Let it be now!",
    ],
    [
      "Your empire quietly crumbles while you sleep. Rise, I beg you.",
      "I have summoned thunder for lesser tasks. Please, get up.",
    ],
  ],
};

export function stageFor(ringCount: number): 0 | 1 | 2 {
  return ringCount <= 0 ? 0 : ringCount <= 2 ? 1 : 2;
}

function fill(template: string, ctx: Ctx): string {
  const hour = ctx.hour ?? new Date().getHours();
  const forWhat = ctx.label ? `: ${ctx.label}` : "";
  return template.replace("{time}", ctx.time).replace("{greeting}", greetingFor(hour)).replace("{for}", forWhat);
}

/** Pick the persona for this ring: a mix, rotating by alarm id so each alarm has its own voice. */
export function personaFor(seed: string, ringCount: number): Persona {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PERSONAS[(h + ringCount) % PERSONAS.length];
}

/** A built-in line (also the offline fallback when the AI can't be reached). */
export function pickLine(persona: Persona, ringCount: number, ctx: Ctx, rand: () => number = Math.random): string {
  const pool = (ctx.reminder ? REMINDER_LINES : LINES)[persona][stageFor(ringCount)];
  let line = fill(pool[Math.floor(rand() * pool.length)], ctx);
  if (ringCount === 0 && !ctx.reminder) {
    if (ctx.label) line += ` Reminder: ${ctx.label}.`;
    if (ctx.tasks?.length) line += ` You have ${ctx.tasks.length} open ${ctx.tasks.length === 1 ? "task" : "tasks"}, starting with ${ctx.tasks[0]}.`;
  }
  return line;
}

/** Prompt that asks the AI for one fresh spoken line. */
export function aiLinePrompt(persona: Persona, ringCount: number, ctx: Ctx & { memories?: string[] }): string {
  const stage = stageFor(ringCount);
  const mood = ctx.reminder
    ? ["a first reminder", "a firmer second reminder", "an insistent final reminder"][stage]
    : ["a first wake-up", "a firmer second attempt", "an insistent final push"][stage];
  const lines = [
    `Write ONE spoken alarm message of 2 to 4 sentences (about 40 to 60 words, long enough to be heard by someone half asleep) for ${mood}.`,
    `Personality: ${persona}. It is ${ctx.time}.`,
  ];
  if (ctx.hour !== undefined) lines.push(`If you greet, use "${greetingFor(ctx.hour)}" (never say good morning unless that is the greeting).`);
  if (ctx.reminder) lines.push("This is a reminder, not a wake-up call: do not mention waking up, sleeping or getting out of bed.");
  if (ctx.label) lines.push(`The alarm is for: ${ctx.label}.`);
  if (ctx.tasks?.length) lines.push(`Open tasks: ${ctx.tasks.slice(0, 3).join("; ")}.`);
  if (ctx.memories?.length) lines.push(`Things you know about the user: ${ctx.memories.slice(0, 3).join("; ")}.`);
  lines.push("Delivery must be calm, warm and soothing, like a kind friend waking you, never loud, harsh or shouty (no exclamation marks). Be original, gently witty if the personality fits. No emojis, no markdown, no quotation marks. Output only the line itself.");
  return lines.join(" ");
}

/** Clean an AI reply into something safe to speak. */
export function cleanSpokenLine(text: string): string {
  const t = text.replace(/[*_`#>"“”]/g, "").replace(/\s+/g, " ").trim();
  return t.length > 700 ? `${t.slice(0, 697).replace(/\s+\S*$/, "")}…` : t;
}

// ---------------------------------------------------------------------------
// Voice commands while the alarm is ringing.

export type AlarmCommand = { kind: "dismiss" } | { kind: "snooze"; minutes: number } | { kind: "none" };

const DISMISS = [
  "im up", "i'm up", "i am up", "i am awake", "im awake", "i'm awake", "awake", "stop", "dismiss", "off",
  "turn off", "stop alarm", "stop the alarm", "turn it off", "okay", "ok", "good morning", "got it", "enough",
];

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, thirty: 30, "forty five": 45, sixty: 60, "an hour": 60,
};

export function parseAlarmCommand(raw: string): AlarmCommand {
  const t = raw.toLowerCase().replace(/[.!?,]/g, "").replace(/^(hey |ok |okay )?diablo\s+/, "").trim();
  if (!t) return { kind: "none" };
  if (/\b(snooze|five more|more minutes|later|sleep)\b/.test(t)) {
    const digits = /(\d{1,3})\s*(min|minute|minutes)?/.exec(t);
    let minutes = digits ? Number(digits[1]) : 0;
    if (!minutes) {
      for (const [w, n] of Object.entries(WORD_NUMBERS)) if (t.includes(w)) minutes = n;
    }
    if (!minutes) minutes = 10;
    return { kind: "snooze", minutes: Math.min(120, Math.max(1, minutes)) };
  }
  if (DISMISS.includes(t) || /^(i'?m|i am) (up|awake)\b/.test(t)) return { kind: "dismiss" };
  return { kind: "none" };
}

/** Next ring time of a repeating alarm (daily, or weekdays only), after `now`. */
export function nextRepeatTime(hour: number, minute: number, repeat: Repeat, now: Date): Date {
  const rule = repeatToRule(repeat);
  if (rule) return nextMonthly(rule, hour, minute, now);
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  if (repeat === "weekdays") while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d;
}
