import { ASK_SECONDS, buildReport, dayStart, entriesOn, parseDailyCommand, parseReadAnswer, summaryDue, titled } from "../shared/daily-report";
import { parseActivityQuestion } from "../shared/material";
import { routeOf } from "../shared/routes";
import type { Act } from "../shared/activity-log";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

const now = new Date(2026, 11, 25, 13, 0, 0); // 25 Dec 2026, 1 PM local
const y = dayStart(now, 1); // 24 Dec local midnight
const at = (h: number, m = 0) => new Date(y.getFullYear(), y.getMonth(), y.getDate(), h, m).toISOString();
const e = (o: Partial<Act> & { summary: string }): Act => ({ at: at(10), tool: "x", where: "device", ok: true, ...o });

// When it is due
ok(!summaryDue(null, new Date(2026, 11, 25, 11, 59)), "not before 12 noon");
ok(summaryDue(null, new Date(2026, 11, 25, 12, 0)), "due at 12 noon");
ok(summaryDue("2026-12-24", new Date(2026, 11, 25, 18, 0)), "due in the evening if only yesterday's was made");
ok(!summaryDue("2026-12-25", new Date(2026, 11, 25, 18, 0)), "once a day");

// Which entries belong to the day (local time, not UTC)
const log: Act[] = [
  e({ summary: "before", at: new Date(y.getFullYear(), y.getMonth(), y.getDate() - 1, 23, 59).toISOString() }),
  e({ summary: "first", at: at(0, 0) }),
  e({ summary: "last", at: at(23, 59) }),
  e({ summary: "after", at: new Date(y.getFullYear(), y.getMonth(), y.getDate() + 1, 0, 0).toISOString() }),
];
ok(entriesOn(log, y).map((x) => x.summary).join() === "first,last", "a day runs from local midnight to local midnight");

// Counting
const day: Act[] = [
  e({ tool: "send", cat: "file", summary: "Sent a.mp4 to the PC", size: 300_000_000, who: "DESKTOP-4VN4RGO" }),
  e({ tool: "send", cat: "file", summary: "Sent b.jpg", size: 40_000_000, who: "DESKTOP-4VN4RGO" }),
  e({ tool: "receive", cat: "file", summary: "Received c.pdf", size: 2_000_000, who: "Galaxy A13" }),
  e({ tool: "Backup", cat: "backup", summary: "The background backup service finished." }),
  e({ tool: "Backup", cat: "backup", ok: false, summary: "The background backup could not be scheduled: no space" }),
  e({ tool: "Alarm", cat: "alarm", summary: "An alarm started ringing." }),
  e({ tool: "Alarm", cat: "alarm", summary: "The alarm was snoozed." }),
  e({ tool: "Alarm", cat: "alarm", summary: "The alarm was stopped." }),
  e({ tool: "add_note", cat: "note", summary: "Saved note “Secret plan for Ada”" }),
  e({ tool: "add_note", cat: "note", ok: false, summary: "Could not save note “Private diary”" }),
  e({ tool: "switch", cat: "ai", summary: "Gemini hit its rate limit, so I switched to OpenRouter." }),
  e({ tool: "switch", cat: "ai", summary: "Gemini hit its rate limit, so I switched to OpenRouter." }),
  e({ tool: "boot", cat: "phone", summary: "The phone restarted." }),
  e({ tool: "Study", cat: "ai", summary: "Diablo's background learning ran." }),
  e({ tool: "selftest", cat: "other", summary: "Daily self-test: all 12 checks passed." }),
];
const meter = { "2026-12-24": [300e6, 40e6, 10e6, 1e6] as [number, number, number, number], "2026-12-23": [10e6, 0, 0, 0] as [number, number, number, number] };
const r = buildReport(day, y, [30, 40], meter);
ok(r.total === 15 && r.failed === 2, "counts all entries and failures");
ok(/2 files sent \(340 MB\)/.test(r.text) && /1 file received \(2\.0 MB\)/.test(r.text), "files sent and received with sizes");
ok(/DESKTOP-4VN4RGO/.test(r.text) && /Galaxy A13/.test(r.text), "devices are named");
ok(/Backups: 2 entries, 1 failed/.test(r.text), "backups counted");
ok(/Alarms: 1 rang, 1 stopped, 1 snoozed/.test(r.text), "alarms counted");
ok(/Notes and tasks: 2 note actions/.test(r.text), "notes are counted only");
ok(!/Secret plan|Private diary|Ada/.test(r.text), "no note text is ever quoted");
ok(/2 model switches because of limits \(mostly to OpenRouter\)/.test(r.text), "model switches counted");
ok(/the phone restarted 1 time/.test(r.text), "restart counted");
ok(/self-test passed/.test(r.text), "self-test noted");
ok(/Data: 351 MB in total, 340 MB on Wi-Fi and 11 MB on mobile data\./.test(r.text) && /more than usual/.test(r.text), "data use from the meter, compared with usual");
ok(/Problems: .*Backup 1 \(The background backup could not be scheduled: no space\)/.test(r.text) && /add_note 1(;|\.)/.test(r.text), "problems grouped; reasons only for Diablo's own system messages");
ok(/quieter than usual/.test(r.text), "compares with earlier days (15 vs about 35)");
ok(r.text.split("\n").length <= 14, "stays short");
ok(/^Yesterday, in short\.\nThursday 24 December:/.test(titled(r, 1)), "titled for the chat");

const empty = buildReport([], y, [], null);
ok(/nothing was logged/.test(empty.text), "an empty day is said plainly");
const calm = buildReport([e({ summary: "x", tool: "add_note", cat: "note" })], y, [], null);
ok(/nothing went wrong/.test(calm.text) && !/Problems/.test(calm.text), "a calm day says nothing went wrong");

// What the person can say
const c = (t: string) => JSON.stringify(parseDailyCommand(t));
ok(c("daily summary") === '{"kind":"show","daysAgo":1,"read":false}', "daily summary");
ok(c("read yesterday's summary") === '{"kind":"show","daysAgo":1,"read":true}', "read yesterday's summary");
ok(c("summary of today") === '{"kind":"show","daysAgo":0,"read":false}', "summary of today");
ok(c("give me the summary for 3 days ago") === '{"kind":"show","daysAgo":3,"read":false}', "N days ago");
ok(c("always read my daily summary") === '{"kind":"mode","mode":"always"}', "always read");
ok(c("never ask me to read the daily summary") === '{"kind":"mode","mode":"never"}', "never ask");
ok(c("ask me again about the daily summary") === '{"kind":"mode","mode":"ask"}', "ask again");
ok(c("what is the weather") === "null" && c("summarize this article") === "null" && c("my report card") === "null", "other sentences are left alone");
ok(parseActivityQuestion("what did you do yesterday", Date.now()) !== null && parseDailyCommand("what did you do yesterday") === null, "the detailed 'what did you do yesterday' still works");
ok(routeOf("daily summary") === "daily-summary" && routeOf("read yesterday's summary") === "daily-summary", "routes reach the summary");

// The answer to the question
const a = (t: string) => parseReadAnswer(t);
ok(a("yes") === "yes" && a("Yes please") === "yes" && a("go ahead") === "yes" && a("read it") === "yes", "yes");
ok(a("no") === "no" && a("not now") === "no" && a("no thanks") === "no", "no");
ok(a("always") === "always" && a("yes always") === "always", "always");
ok(a("never") === "never" && a("never ask again") === "never" && a("don't ask me again") === "never", "never");
ok(a("what is the time in Lagos") === null && a("set an alarm for 7") === null, "other messages are not answers");
ok(ASK_SECONDS === 60, "waits 60 seconds");
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
