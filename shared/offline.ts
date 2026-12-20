/**
 * Offline understanding: simple, predictable commands Diablo can handle on the phone with no
 * internet and no AI key (alarms, timers, time, tasks, notes, memories, arithmetic).
 * Pure text in, a small command out.
 */
import { parseClock, type Repeat } from "./alarms";
import { parseMonthlyPhrase, ruleToRepeat } from "./repeat-rules";
import { UNIT_WORD } from "./convert";
import { CURRENCY_WORDS, currencyCode } from "./currency";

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
  | { kind: "convert"; value: number; from: string; to: string }
  | { kind: "currency"; value: number; from: string; to: string }
  | { kind: "days_until"; target: string }
  | { kind: "what_day"; target: string }
  | { kind: "future_day"; n: number; unit: "day" | "week" }
  | { kind: "none" };

/** Commands safe to run locally even when AI is available (no judgement needed). */
export const LOCAL_FIRST: ReadonlyArray<OfflineCommand["kind"]> = ["set_alarm", "list_alarms", "cancel_alarms", "time", "date", "days_until", "what_day", "future_day", "convert", "currency"];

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
  const clock = parseClock(candidate.replace(/\s+/g, ""));
  if (!clock || /[ap]\.?m/i.test(candidate)) return clock;
  // "6:30 in the morning", "7 in the evening", "at 9 at night": the part of the day says am or pm.
  const part = /\b(?:in the |at |this )?(morning|afternoon|evening|night|tonight)\b/.exec(t)?.[1];
  if (!part || clock.hour > 12) return clock;
  if (part === "morning") return { hour: clock.hour === 12 ? 0 : clock.hour, minute: clock.minute };
  return { hour: clock.hour === 12 ? (part === "night" || part === "tonight" ? 0 : 12) : clock.hour + 12, minute: clock.minute };
}

const WHEN = "(?:(?:at|by|around|for|on)\\s+)?(?:\\d{1,2}(?:[:.]\\d{2})?\\s*(?:[ap]\\.?m\\.?)?(?:\\s+(?:in the |at )?(?:morning|afternoon|evening|night))?|noon|midnight)";

/** What the reminder is about, without the time words ("call Musa tomorrow by 10 p.m." -> "call Musa"). */
export function tidyLabel(raw: string): string | undefined {
  let l = ` ${raw} `;
  l = l.replace(new RegExp(`\\s${WHEN}(?=\\s|$)`, "gi"), " ")
    .replace(/\s(?:tomorrow|today|tonight|this (?:morning|afternoon|evening)|(?:every ?day|daily|on weekdays|every weekday))(?=\s|$)/gi, " ")
    .replace(/\s(?:in the )?(?:morning|afternoon|evening)(?=\s|$)/gi, " ");
  l = l.replace(/\s+/g, " ").trim().replace(/^(?:to|me to|for me to)\s+/i, "").replace(/\s+(?:by|at|on|for|to|in)$/i, "").replace(/^(?:by|at|on|for)\s+/i, "").trim();
  if (!l || l.length > 80 || /^(?:ring|wake me|wake up|ring me|go off|alert me|call me|notify me|remind me)$/i.test(l) || /^ring\b/i.test(l)) return undefined;
  return l;
}

function labelFrom(t: string): string | undefined {
  const m = /\b(?:called|named|labell?ed|about)\s+(?!wake\b)(.+)$/i.exec(t) ?? /\bremind me\b.*?\bto\s+(.+)$/i.exec(t) ?? /\b(?:to)\s+(?!wake\b|ring\b)(.+)$/i.exec(t);
  if (!m) return undefined;
  return tidyLabel(m[1]);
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

  const alarmish = /\b(alarm|wake me|wake up|timer|remind me|reminder|ring me)\b/.test(t) || /\bset (?:it |one )?to ring\b/.test(t);
  if (alarmish) {
    const monthly = monthlyFrom(t);
    const repeat: Repeat = monthly ? ruleToRepeat(monthly) : /\b(every ?day|daily|each day)\b/.test(t) ? "daily" : /\b(weekdays?|every weekday|monday to friday)\b/.test(t) ? "weekdays" : "none";
    const label = labelFrom(clean(input, false).replace(/\b(?:on )?(?:the )?(?:(?:last|first|second|third|fourth|\d{1,2}(?:st|nd|rd|th)?)(?: [a-z]+day)? of )?(?:every|each) month(?: on the \d{1,2}(?:st|nd|rd|th)?)?\b/gi, ""));
    const reminderOnly = /\bremind me\b/.test(t);
    const mins = durationMinutes(t);
    const clock = clockFrom(t);
    if (mins !== null && !clock && repeat === "none") {
      return { kind: "set_alarm", minutesFromNow: mins, repeat, label: reminderOnly ? labelFrom(clean(input, false)) : undefined };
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

  // --- dates ---
  let d = /^(?:how many days|how long)(?: is it| are there| do i have)? (?:until|till|to|before)\s+(.+)$/.exec(t) ?? /^days (?:until|till|to|before)\s+(.+)$/.exec(t);
  if (d) return { kind: "days_until", target: d[1].replace(/^(the|my)\s+/, "").trim() };
  d = /^what(?:'s| is)? (?:the )?(?:date|day) (?:will it be |is it )?in (\d{1,3}) (days?|weeks?)$/.exec(t) ?? /^what day (?:will it be |is it )?in (\d{1,3}) (days?|weeks?)$/.exec(t);
  if (d) return { kind: "future_day", n: Number(d[1]), unit: d[2].startsWith("week") ? "week" : "day" };
  d = /^what day (?:of the week )?(?:is|was|will be) (?!it$|today$)(.+)$/.exec(t);
  if (d) return { kind: "what_day", target: d[1].replace(/^(on|the)\s+/, "").trim() };

  // --- currency ---
  const C = CURRENCY_WORDS.map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const cur = new RegExp(`^(?:convert\\s+|what(?:'s| is)\\s+|how much is\\s+)?(\\d+(?:[.,]\\d+)*)\\s*(${C})\\s+(?:to|in|into|as)\\s+(${C})$`).exec(t);
  if (cur) {
    const from = currencyCode(cur[2]);
    const to = currencyCode(cur[3]);
    if (from && to) return { kind: "currency", value: Number(cur[1].replace(/,/g, "")), from, to };
  }
  const curPounds = /^(?:convert\s+|what(?:'s| is)\s+|how much is\s+)?(\d+(?:[.,]\d+)*)\s*pounds?\s+(?:to|in|into|as)\s+(naira|dollars?|euros?|cedis?|rand|usd|ngn|eur)$/.exec(t);
  if (curPounds) {
    const to = currencyCode(curPounds[2]);
    if (to) return { kind: "currency", value: Number(curPounds[1].replace(/,/g, "")), from: "GBP", to };
  }

  // --- unit conversion ---
  const U = UNIT_WORD.map((u) => u.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|");
  const conv =
    new RegExp(`^(?:convert\\s+|what(?:'s| is)\\s+|how (?:much|many) is\\s+)?(-?\\d+(?:\\.\\d+)?)\\s*(${U})\\s+(?:to|in|into|as)\\s+(${U})$`).exec(t) ??
    null;
  if (conv) return { kind: "convert", value: Number(conv[1]), from: conv[2], to: conv[3] };
  const conv2 = new RegExp(`^how (?:many|much) (${U}) (?:is|are|in) (-?\\d+(?:\\.\\d+)?)\\s*(${U})$`).exec(t);
  if (conv2) return { kind: "convert", value: Number(conv2[2]), from: conv2[3], to: conv2[1] };

  // --- arithmetic ---
  m = /^(?:calculate|compute|what('?s| is)|how much is|work out)\s+([0-9(][0-9+\-*/x×÷^%(). ]*)$/.exec(t);
  if (m) {
    const expr = m[2].replace(/[x×]/g, "*").replace(/÷/g, "/").trim();
    if (/[0-9]/.test(expr) && /[+\-*/^%]/.test(expr)) return { kind: "calculate", expression: expr };
  }
  return { kind: "none" };
}

import { labelFromWord, screenFromWords } from "./phone-format";

export type PhoneCommand =
  | { kind: "phone_call"; to: string }
  | { kind: "phone_text"; to: string; message: string }
  | { kind: "open_app"; app: string }
  | { kind: "navigate_to"; place: string }
  | { kind: "phone_status" }
  | { kind: "set_brightness"; percent: number }
  | { kind: "set_volume"; stream: "media" | "ring" | "alarm"; percent: number }
  | { kind: "set_do_not_disturb"; on: boolean }
  | { kind: "set_flashlight"; on: boolean }
  | { kind: "open_settings_screen"; screen: string }
  | { kind: "find_files"; query?: string; min_mb?: number }
  | { kind: "find_duplicates" }
  | { kind: "list_recycle" }
  | { kind: "space_report" }
  | { kind: "cleanup_group"; group: "duplicates" | "installers" | "old_downloads" }
  | { kind: "tidy_downloads" }
  | { kind: "undo_tidy" }
  | { kind: "search_inside_files"; query: string }
  | { kind: "share_best_match"; query: string }
  | { kind: "smart_find"; query?: string; label?: string; filetype?: "image" | "document" }
  | { kind: "file_index"; action: "refresh" | "status" }
  | { kind: "pdf_add_page_numbers"; path: string }
  | { kind: "pdf_to_images"; path: string }
  | { kind: "images_to_pdf"; latest_images: number }
  | { kind: "google_backup_now" }
  | { kind: "google_search"; query: string }
  | { kind: "guardian_scan_apps" }
  | { kind: "guardian_check_app"; app: string }
  | { kind: "guardian_watch_status" }
  | { kind: "guardian_phone_health" }
  | { kind: "guardian_heavy_apps"; days?: number }
  | { kind: "guardian_storage_apps" }
  | { kind: "guardian_history"; days?: number }
  | { kind: "guardian_setup"; action: "start" | "stop" | "usage_access" }
  | { kind: "guardian_data_usage"; days?: number }
  | { kind: "browser_open"; url: string }
  | { kind: "browser_search"; query: string }
  | { kind: "browser_close" }
  | { kind: "guardian_vpn"; action: "status" | "start" | "stop" | "block_on" | "block_off" }
  | { kind: "guardian_anomalies" }
  | { kind: "guardian_routines_list" }
  | { kind: "guardian_routine_set"; type: "battery_below" | "storage_below" | "memory_below" | "temp_above"; value: number; enabled: boolean }
  | { kind: "guardian_device_report" };

/** Phone actions spoken plainly: "call mum", "text Ada I'm late", "open WhatsApp", "navigate to the airport". */
export function parsePhone(input: string): PhoneCommand | null {
  const t = clean(input, false);
  const ctrl = parsePhoneControl(t);
  if (ctrl) return ctrl;
  let m = /^(?:call|phone|ring|dial)\s+(.+)$/i.exec(t);
  if (m && !/\b(back|later|me)\b$/i.test(m[1])) return { kind: "phone_call", to: m[1].trim() };
  m = /^(?:text|sms|message)\s+(.+?)\s+(?:saying|that says|and say|to say|telling (?:him|her|them) that|that)\s+(.+)$/i.exec(t) ?? /^(?:text|sms|message)\s+([^:]+?)\s*:\s*(.+)$/i.exec(t);
  if (m) return { kind: "phone_text", to: m[1].trim(), message: m[2].trim() };
  m = /^(?:send (?:a )?(?:text|message|sms) to)\s+(.+?)\s*(?:\s(?:saying|that says|and say|to say)\s|:\s*)(.+)$/i.exec(t);
  if (m) return { kind: "phone_text", to: m[1].trim(), message: m[2].trim() };
  m = /^(?:open|launch|start)\s+(?:the\s+)?(.+?)(?:\s+app)?$/i.exec(t);
  if (m && m[1].split(/\s+/).length <= 3) return { kind: "open_app", app: m[1].trim() };
  m = /^(?:navigate|take me|directions?|drive me|get me directions?)\s+(?:to|home to)?\s*(.+)$/i.exec(t);
  if (m) return { kind: "navigate_to", place: m[1].replace(/^to\s+/i, "").trim() };
  return null;
}

const clampPct = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Settings, status and file commands in plain words. Returns null when the sentence is not one of these. */
export function parsePhoneControl(raw: string): PhoneCommand | null {
  const orig = raw.trim().replace(/[?.!]+$/, "");
  const t = orig.toLowerCase();
  if (/^(?:phone status|status of (?:my )?phone|how(?:'s| is) my phone|battery(?: level| status)?|how much battery(?: do i have| is left)?(?: left)?|what(?:'s| is) my battery(?: level)?|storage(?: left| space)?|how much (?:storage|space)(?: do i have)?(?: left| free)?)$/.test(t)) return { kind: "phone_status" };
  let m = /^(?:set |change |turn )?(?:the )?(?:screen )?brightness(?: up| down)?(?: to| at)?\s*(\d{1,3})\s*(?:%|percent)?$/.exec(t);
  if (m) return { kind: "set_brightness", percent: Math.max(1, clampPct(Number(m[1]))) };
  m = /^(?:set |change |turn )?(?:the )?(media |ring |ringer |alarm )?volume(?: up| down)?(?: to| at)?\s*(\d{1,3})\s*(?:%|percent)?$/.exec(t);
  if (m) {
    const w = (m[1] ?? "media").trim();
    return { kind: "set_volume", stream: w.startsWith("ring") ? "ring" : w === "alarm" ? "alarm" : "media", percent: clampPct(Number(m[2])) };
  }
  m = /^(?:turn |switch )?(on|off)(?: the)? (?:flashlight|torch)$/.exec(t) ?? /^(?:flashlight|torch)\s+(on|off)$/.exec(t);
  if (m) return { kind: "set_flashlight", on: m[1] === "on" };
  m = /^(?:turn |switch )?(on|off)(?: the)? (?:do not disturb|dnd)$/.exec(t) ?? /^(?:do not disturb|dnd)\s+(on|off)$/.exec(t);
  if (m) return { kind: "set_do_not_disturb", on: m[1] === "on" };
  m = /^(?:open|show|go to)\s+(?:the\s+)?(.+?)\s+settings$/.exec(t);
  if (m) {
    const screen = screenFromWords(m[1]);
    if (screen) return { kind: "open_settings_screen", screen };
  }
  if (/^(?:find|show|list)\s+(?:me\s+)?(?:my\s+)?(?:the\s+)?(?:large|big|biggest|largest)\s+files$/.test(t)) return { kind: "find_files", min_mb: 100 };
  if (/^(?:find|show|list)\s+(?:me\s+)?(?:my\s+)?(?:the\s+)?duplicate(?:s| files)$/.test(t)) return { kind: "find_duplicates" };
  if (/^(?:show|list|open)\s+(?:the\s+)?(?:recycle(?: folder| bin)?|diablo recycle)$/.test(t)) return { kind: "list_recycle" };
  if (/^(?:free up (?:some )?(?:space|storage)|what(?:'s| is) (?:using|taking) (?:up )?(?:my )?(?:space|storage)|storage report|space report|clean up my (?:phone|storage))$/.test(t)) return { kind: "space_report" };
  if (/^(?:remove|delete|clear|clean up) (?:my |the )?(?:duplicates?|duplicate files)$/.test(t)) return { kind: "cleanup_group", group: "duplicates" };
  if (/^(?:remove|delete|clear|clean up) (?:my |the )?(?:old )?(?:installers?|apks?|apk files)$/.test(t)) return { kind: "cleanup_group", group: "installers" };
  if (/^(?:remove|delete|clear|clean up) (?:my |the )?old downloads$/.test(t)) return { kind: "cleanup_group", group: "old_downloads" };
  if (/^(?:tidy|sort|organi[sz]e|clean up)(?: up)? (?:my |the )?downloads(?: folder)?$/.test(t)) return { kind: "tidy_downloads" };
  if (/^undo (?:the )?(?:tidy|sort)(?:ing)?$/.test(t)) return { kind: "undo_tidy" };
  m = /^(?:search (?:my )?files for|find files (?:containing|mentioning|that mention)|search inside (?:my )?files for)\s+(.{2,80})$/.exec(t);
  if (m) return { kind: "search_inside_files", query: m[1].trim() };
  m = /^(?:share|send)\s+(?:me\s+)?(?:my |the )?(?:latest |newest |last )?(.{2,60}?)\s+(?:file|document|pdf|photo|picture)$/.exec(t);
  if (m && !/\b(text|message|sms)\b/.test(m[1])) return { kind: "share_best_match", query: m[1].trim() };
  if (/^(?:back ?up|save)(?: my)?(?: chats?| everything| data)?(?: now)? to (?:google )?drive$|^back ?up now$/.test(t)) return { kind: "google_backup_now" };
  m = /^(?:search|find|look)(?: for)?(?: files?| something)? (?:in|on) (?:my )?(?:google )?drive(?: for)? ?(.{0,60})$/.exec(t) ?? /^search (?:my )?(?:google )?drive for (.{1,60})$/.exec(t);
  if (m) return { kind: "google_search", query: (m[1] ?? "").trim() };
  if (/^(?:scan|check) (?:my )?(?:apps|installed apps)(?: for (?:risk|safety|malware|viruses))?$|^(?:are|is) (?:any of )?my apps (?:safe|risky)$|^which apps (?:are|look) (?:risky|dangerous|suspicious)$/.test(t)) return { kind: "guardian_scan_apps" };
  m = /^is (.{2,50}?) (?:safe|risky|dangerous|a virus|malware)$/.exec(t);
  if (m && !/\b(it|this|that|my phone)\b/.test(m[1])) return { kind: "guardian_check_app", app: m[1].replace(/^the /, "").replace(/ app$/, "").trim() };
  if (/^(?:which|what) apps (?:have|has) accessibility(?: access| services?)?(?: on)?$|^(?:what|which) (?:accessibility|device admin)(?: services?| apps?)?(?: are on| are enabled)?$|^who has accessibility(?: access)?$/.test(t)) return { kind: "guardian_watch_status" };
  if (/^phone health$|^(?:check|show) (?:my )?(?:phone'?s? )?health$|^(?:memory|ram) (?:status|usage)$|^how(?:'s| is) my (?:memory|ram|battery health)$|^is my phone (?:hot|overheating)$/.test(t)) return { kind: "guardian_phone_health" };
  if (/^(?:which|what) apps (?:use|used|are using|drain|drains)(?: the)? most (?:battery|time|screen time)$|^screen time$|^(?:which|what) apps (?:drain|are draining) (?:my )?battery$/.test(t)) return { kind: "guardian_heavy_apps", days: 1 };
  if (/^(?:which|what) apps (?:use|used|are using|take|takes)(?: up)?(?: the)? most (?:storage|space)$|^biggest apps$|^(?:which|what) apps are (?:the )?biggest$/.test(t)) return { kind: "guardian_storage_apps" };
  if (/^(?:show )?(?:my )?phone history$|^phone health history$/.test(t)) return { kind: "guardian_history", days: 7 };
  if (/^(?:open|launch|start|show)(?: me)?(?: diablo\'?s?| the| my)? (?:web )?browser$/.test(t)) return { kind: "browser_open", url: "duckduckgo.com" };
  m = /^(?:open|go to|visit|browse to|take me to)\s+(?:the )?(?:website |site |page )?((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?)$/i.exec(orig);
  if (m) return { kind: "browser_open", url: m[1] };
  m = /^(?:search|browse|look up|google)\s+(?:for\s+)?(.{2,200}?)\s+(?:in|on|using) (?:the |diablo\'?s? )?browser$/i.exec(orig) ?? /^(?:browser search|browse for)\s+(.{2,200})$/i.exec(orig);
  if (m) return { kind: "browser_search", query: m[1].trim() };
  if (/^(?:close|hide|exit|leave)(?: the| my| diablo\'?s?)? browser$/.test(t)) return { kind: "browser_close" };
  if (/^(?:which|what) apps (?:use|used|are using|eat|eats)(?: up)?(?: the)? most (?:data|internet|mobile data|wifi|wi-fi)$|^data usage$|^(?:show )?(?:my )?data (?:use|usage) per app$/.test(t)) return { kind: "guardian_data_usage", days: 7 };
  if (/^(?:start|turn on|switch on|enable) (?:the )?(?:network|privacy) monitor$|^monitor my network$/.test(t)) return { kind: "guardian_vpn", action: "start" };
  if (/^(?:stop|turn off|switch off|disable) (?:the )?(?:network|privacy) monitor$/.test(t)) return { kind: "guardian_vpn", action: "stop" };
  if (/^(?:network|privacy) monitor(?: status)?$|^(?:which|what) (?:sites|websites|hosts) (?:are|do) my apps (?:contacting|contact|connecting to|connect to|using)$|^which app connects to what$/.test(t)) return { kind: "guardian_vpn", action: "status" };
  if (/^(?:turn on|switch on|enable|start) (?:the )?tracker blocking$|^block trackers(?: on)?$/.test(t)) return { kind: "guardian_vpn", action: "block_on" };
  if (/^(?:turn off|switch off|disable|stop) (?:the )?tracker blocking$|^block trackers off$/.test(t)) return { kind: "guardian_vpn", action: "block_off" };
  if (/^(?:what'?s|what is|anything) (?:unusual|odd|strange|abnormal)(?: on my phone| today)?\??$|^(?:any )?(?:unusual|abnormal) (?:app )?(?:activity|usage)$|^check for anomalies$/.test(t)) return { kind: "guardian_anomalies" };
  if (/^(?:list|show) (?:my )?routines$|^my routines$/.test(t)) return { kind: "guardian_routines_list" };
  m = /^(?:alert|tell|notify|warn) me (?:when|if) (?:my )?(battery|storage|memory|ram|temperature|temp|phone temperature) (?:is |gets |goes )?(below|under|less than|above|over|hotter than|more than)(?: than)? (\d{1,4})(?: ?(?:%|percent|mb|°c|c|degrees))?$/.exec(t);
  if (m) {
    const w = m[1];
    const low = /below|under|less/.test(m[2]);
    const type = w === "battery" && low ? "battery_below" : w === "storage" && low ? "storage_below" : (w === "memory" || w === "ram") && low ? "memory_below" : /temp/.test(w) && !low ? "temp_above" : null;
    if (type) return { kind: "guardian_routine_set", type, value: Number(m[3]), enabled: true };
  }
  m = /^(?:remove|delete|stop) (?:my )?(battery|storage|memory|temperature) routine$/.exec(t);
  if (m) return { kind: "guardian_routine_set", type: m[1] === "battery" ? "battery_below" : m[1] === "storage" ? "storage_below" : m[1] === "memory" ? "memory_below" : "temp_above", value: m[1] === "battery" ? 20 : m[1] === "storage" ? 10 : m[1] === "memory" ? 300 : 42, enabled: false };
  if (/^(?:device|phone) report$|^(?:give me |show me |make )?(?:a |my )?(?:full )?(?:device|phone) (?:report|checkup|check-up)$|^full (?:phone )?checkup$/.test(t)) return { kind: "guardian_device_report" };
  if (/^(?:start|turn on|switch on|enable) (?:the )?(?:device )?guardian$|^(?:start|turn on|switch on) phone monitoring$/.test(t)) return { kind: "guardian_setup", action: "start" };
  if (/^(?:stop|turn off|switch off|disable) (?:the )?(?:device )?guardian$/.test(t)) return { kind: "guardian_setup", action: "stop" };
  m = /^add page numbers to (?:the |my )?(.{2,80}?)$/.exec(t);
  if (m) return { kind: "pdf_add_page_numbers", path: m[1].trim() };
  m = /^(?:convert|turn|export|save) (?:the |my )?(.{2,80}?) (?:pdf )?(?:into|to|as) (?:images?|pictures?|photos?|pngs?|jpe?gs?)$/.exec(t);
  if (m) return { kind: "pdf_to_images", path: m[1].trim() };
  m = /^(?:make|create|turn) (?:a )?pdf (?:from|of|out of) (?:my |the )?(?:last|latest|newest) (\d{1,2}) (?:photos?|pictures?|images?|screenshots?)$/.exec(t);
  if (m) return { kind: "images_to_pdf", latest_images: Math.max(1, Math.min(30, Number(m[1]))) };
  if (/^(?:update|refresh|rebuild) (?:the |my )?file index$|^index my files$/.test(t)) return { kind: "file_index", action: "refresh" };
  if (/^(?:file )?index status$|^how many files are indexed$/.test(t)) return { kind: "file_index", action: "status" };
  m = /^(?:find|show|list|where are)\s+(?:me\s+)?(?:all\s+)?(?:my|the)\s+(receipts?|invoices?|ids?|cvs?|resumes?|statements?|tickets?|screenshots?|installers?)$/.exec(t);
  if (m) {
    const label = labelFromWord(m[1]);
    if (label) return { kind: "smart_find", label };
  }
  m = /^(?:find|search for|show me)\s+(?:my |the |a )?(.{2,50}?)\s+(?:photos?|pictures?|images?)$/.exec(t);
  if (m) return { kind: "smart_find", query: m[1].trim(), filetype: "image" };
  m = /^(?:find|search for|show me)\s+(?:my |the |a )?(.{2,50}?)\s+(?:pdfs?|documents?)$/.exec(t);
  if (m) return { kind: "smart_find", query: m[1].trim(), filetype: "document" };
  m = /^(?:find|search for)\s+files?\s+(?:named|called|with)\s+(.{1,60})$/.exec(t);
  if (m) return { kind: "find_files", query: m[1].trim() };
  return null;
}



/** "on the last Saturday of every month", "every month on the 15th", "on the last day of each month". */
export function monthlyFrom(t: string) {
  const m =
    /\b((?:last|first|second|third|fourth|1st|2nd|3rd|4th) (?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)[a-z]*)\b.{0,12}\b(?:every|each) month\b/.exec(t) ??
    /\b(?:every|each) month\b.{0,12}\b((?:last|first|second|third|fourth|1st|2nd|3rd|4th) (?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)[a-z]*)\b/.exec(t);
  if (m) return parseMonthlyPhrase(m[1]);
  const d = /\b(?:on )?the (\d{1,2})(?:st|nd|rd|th)? of (?:every|each) month\b/.exec(t) ?? /\b(?:every|each) month on the (\d{1,2})(?:st|nd|rd|th)?\b/.exec(t);
  if (d) return parseMonthlyPhrase(d[1]);
  if (/\b(last day of (?:every|each) month|end of (?:every|each) month)\b/.test(t)) return parseMonthlyPhrase("last day");
  return null;
}
