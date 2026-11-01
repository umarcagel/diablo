/**
 * Offline understanding: simple, predictable commands Diablo can handle on the phone with no
 * internet and no AI key (alarms, timers, time, tasks, notes, memories, arithmetic).
 * Pure text in, a small command out.
 */
import { parseClock, type Repeat } from "./alarms";

export type OfflineCommand =
  | { kind: "set_alarm"; hour?: number; minute?: number; date?: string; minutesFromNow?: number; repeat: Repeat; label?: string }
  | { kind: "list_alarms" }
  | { kind: "cancel_alarms"; which: "all" | string }
  | { kind: "time" }
  | { kind: "date" }
  | { kind: "add_task"; title: string }
  | { kind: "add_note"; text: string }
  | { kind: "remember"; text: string }
  | { kind: "calculate"; expression: string }
  | { kind: "none" };

/** Commands safe to run locally even when AI is available (no judgement needed). */
export const LOCAL_FIRST: ReadonlyArray<OfflineCommand["kind"]> = ["set_alarm", "list_alarms", "cancel_alarms", "time", "date"];

const NUM_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60,
};

function ymd(d: Date): string {
  const p = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function clean(raw: string, lower = true): string {
  return (lower ? raw.toLowerCase() : raw)
    .replace(/[“”"]/g, "")
    .replace(/[!?]+/g, "")
    .replace(/\s+/g, " ")
    .replace(/^(hey |ok |okay )?diablo( ai)?[, ]+/i, "")
    .replace(/^(please|can you|could you|would you)\s+/i, "")
    .replace(/\s+please\.?$/i, "")
    .trim();
}

function durationMinutes(t: string): number | null {
  const m = /\b(?:in|for|after)\s+(?:(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|sixty)(?:\s+and a half)?|half an?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?)?\b/.exec(t);
  if (!m) return null;
  if (m[0].includes("half a")) return 30;
  const n = /^\d/.test(m[1]) ? Number(m[1]) : NUM_WORDS[m[1]];
  if (!n || !Number.isFinite(n)) return null;
  const unit = m[2] ?? (/\bhour/.test(t) ? "hour" : "min");
  let mins = /^h/.test(unit) ? n * 60 : /^s/.test(unit) ? Math.max(1, Math.round(n / 60)) : n;
  if (/and a half/.test(m[0])) mins += /^h/.test(unit) ? 30 : 0.5;
  if (mins < 1 || mins > 24 * 60) return null;
  return Math.round(mins);
}

const UNIT = "(?:minutes?|mins?|hours?|hrs?|seconds?|secs?|h|m)";

function clockFrom(t: string): { hour: number; minute: number } | null {
  if (/\bnoon\b/.test(t)) return { hour: 12, minute: 0 };
  if (/\bmidnight\b/.test(t)) return { hour: 0, minute: 0 };
  const at = new RegExp(`\\b(?:at|by|around)\\s+(\\d{1,2}(?:[:.]\\d{2})?\\s*(?:[ap]\\.?m\\.?)?)(?![\\d:.])(?!\\s*${UNIT}\\b)`).exec(t);
  const bare = new RegExp(`\\bfor\\s+(\\d{1,2}(?:[:.]\\d{2})?\\s*(?:[ap]\\.?m\\.?)?)(?![\\d:.])(?!\\s*${UNIT}\\b)`).exec(t);
  const loose = /\b(\d{1,2}[:.]\d{2}\s*(?:[ap]\.?m\.?)?|\d{1,2}\s*[ap]\.?m\.?)(?=\s|$)/.exec(t);
  const candidate = at?.[1] ?? bare?.[1] ?? loose?.[1];
  if (!candidate) return null;
  return parseClock(candidate.replace(/\s+/g, ""));
}

function labelFrom(t: string): string | undefined {
  const m = /\b(?:to|called|named|labell?ed|about)\s+(?!wake\b)(.+)$/.exec(t);
  if (!m) return undefined;
  const label = m[1].replace(/^to\s+/, "").replace(/\b(tomorrow|every ?day|daily|on weekdays|every weekday)\b/g, "").replace(/\s+/g, " ").trim();
  return label && label.length <= 80 && !/^\d/.test(label) ? label : undefined;
}

export function parseOffline(input: string, now: Date = new Date()): OfflineCommand {
  const t = clean(input);
  if (!t) return { kind: "none" };

  // --- time and date ---
  if (/^(what('?s| is) (the )?time( is it)?( now| right now)?|what time is it( now| right now)?|tell me the time|current time|time now)$/.test(t)) return { kind: "time" };
  if (/^(what('?s| is) (the )?(date|day)( is it)?( today)?|what day is (it|today)|what('?s| is) today'?s date|today'?s date|current date)$/.test(t)) return { kind: "date" };

  // --- alarms ---
  if (/^(list|show|what are|what('?s| is)|check|read)( me)?( all)?( of)?( my| the)? (alarms|timers|alarms and timers)( i have| i've set)?( set)?$/.test(t) || /^do i have (any )?alarms( set)?$/.test(t)) {
    return { kind: "list_alarms" };
  }
  const cancel = /^(?:cancel|delete|remove|clear|stop|turn off)\s+(.+)$/.exec(t);
  if (cancel && /\b(alarms?|timers?)\b/.test(cancel[1])) {
    const rest = cancel[1];
    const named = /(?:called|named|for)\s+(.+?)(?:\s+(?:alarm|timer)s?)?$/.exec(rest)?.[1] ?? /^(?:the |my )?(.+?)\s+(?:alarm|timer)s?$/.exec(rest)?.[1];
    const generic = !named || /^(all|all of|all of my|all my|my|the|every|any|these|those)$/.test(named.trim());
    return { kind: "cancel_alarms", which: generic ? "all" : named!.trim() };
  }

  const alarmish = /\b(alarm|wake me|wake up|timer|remind me|reminder)\b/.test(t);
  if (alarmish) {
    const repeat: Repeat = /\b(every ?day|daily|each day)\b/.test(t) ? "daily" : /\b(weekdays?|every weekday|monday to friday)\b/.test(t) ? "weekdays" : "none";
    const label = labelFrom(t.replace(/^remind me (?:in [^ ]+(?: [^ ]+)? |at [^ ]+(?: [ap]m)? )?/, "to ").replace(/^(set |make |create )?(an? )?(alarm|timer)( for| at| in)?/, ""));
    const reminderOnly = /\bremind me\b/.test(t);
    const mins = durationMinutes(t);
    const clock = clockFrom(t);
    if (mins !== null && !clock && repeat === "none") {
      return { kind: "set_alarm", minutesFromNow: mins, repeat, label: reminderOnly ? labelFrom(t) : undefined };
    }
    if (clock) {
      const tomorrow = /\btomorrow\b/.test(t);
      const d = new Date(now);
      d.setDate(d.getDate() + 1);
      return { kind: "set_alarm", hour: clock.hour, minute: clock.minute, repeat, date: tomorrow && repeat === "none" ? ymd(d) : undefined, label };
    }
    // "wake me at 6" style without 'at' keyword is rare; "remind me to X" with no time is a task
    if (reminderOnly) {
      const m = /^remind me to (.+)$/i.exec(clean(input, false));
      if (m) return { kind: "add_task", title: m[1] };
    }
    return { kind: "none" };
  }

  // --- tasks, notes, memory ---
  const o = clean(input, false);
  let m = /^(?:add|create|put)\s+(?:a\s+)?(?:new\s+)?(?:task|to-?do|todo)(?:\s+to|\s*:)?\s+(.+)$/i.exec(o) ?? /^(?:add)\s+(.+?)\s+to\s+(?:my\s+)?(?:tasks?|to-?do(?: list)?)$/i.exec(o);
  if (m) return { kind: "add_task", title: m[1].trim() };
  m = /^(?:take|make|write(?: down)?|save|add)\s+(?:a\s+)?note(?:\s+that|\s+to myself)?[:,]?\s+(.+)$/i.exec(o) ?? /^note (?:that|down)[:,]?\s+(.+)$/i.exec(o);
  if (m) return { kind: "add_note", text: m[1].trim() };
  m = /^remember(?: that)?[:,]?\s+(.+)$/i.exec(o);
  if (m) return { kind: "remember", text: m[1].trim() };

  // --- arithmetic ---
  m = /^(?:calculate|compute|what('?s| is)|how much is|work out)\s+([0-9(][0-9+\-*/x×÷^%(). ]*)$/.exec(t);
  if (m) {
    const expr = m[2].replace(/[x×]/g, "*").replace(/÷/g, "/").trim();
    if (/[0-9]/.test(expr) && /[+\-*/^%]/.test(expr)) return { kind: "calculate", expression: expr };
  }
  return { kind: "none" };
}
