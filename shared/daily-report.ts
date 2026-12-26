/**
 * The daily summary: one short, plain look at yesterday, counted from the activity log and the data meter.
 * The numbers are counted here, not written by an AI, so they are exact and nothing leaves the phone.
 * Private text is never quoted: failures are named by tool and count, and only Diablo's own system messages give a reason.
 */
import type { Act } from "./activity-log";
import { bytes, ymd, type Days } from "./data-meter";

export const NOON = 12;
export type ReadMode = "ask" | "always" | "never";

const DAY = 86_400_000;
const startOf = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const dayStart = (now: Date, daysAgo: number): Date => { const x = startOf(now); x.setDate(x.getDate() - daysAgo); return x; };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const dayLabel = (d: Date): string => `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;

/** True when today's summary (about yesterday) has not been made yet and it is past noon. */
export function summaryDue(lastDone: string | null, now: Date): boolean {
  if (now.getHours() < NOON) return false;
  return lastDone !== ymd(now);
}

/** Entries that happened on one local calendar day. */
export function entriesOn(all: readonly Act[], day: Date): Act[] {
  const a = startOf(day).getTime();
  const b = startOf(new Date(a + DAY + 12 * 3_600_000)).getTime(); // the next midnight, also on 23 or 25 hour days
  return all.filter((e) => { const t = Date.parse(e.at); return t >= a && t < b; });
}

const plural = (n: number, one: string, many = one + "s"): string => `${n} ${n === 1 ? one : many}`;
const SYSTEM_TOOLS = /^(Backup|Study|Scout|Guardian|Briefing|Alarm|Files|boot|send|receive|share|wifi-scan|connection|data-plan|selftest|switch|builder|backup|night)/;

type Bucket = { n: number; bad: number };
const bucket = (): Bucket => ({ n: 0, bad: 0 });
const add = (b: Bucket, e: Act) => { b.n++; if (!e.ok) b.bad++; };

export type Report = { day: string; label: string; total: number; failed: number; lines: string[]; text: string };

/**
 * @param entries every entry of that day (already filtered)
 * @param earlier the entry count of up to 7 earlier days that had entries (to say "busier than usual")
 * @param meter the data meter's days (or null) to add the day's data use
 */
export function buildReport(entries: readonly Act[], day: Date, earlier: readonly number[] = [], meter: Days | null = null): Report {
  const label = dayLabel(day);
  const total = entries.length;
  const failed = entries.filter((e) => !e.ok).length;
  const lines: string[] = [];

  // Files and transfers
  const sent = entries.filter((e) => /^send$/i.test(e.tool));
  const got = entries.filter((e) => /^receive$/i.test(e.tool));
  const fileJobs = entries.filter((e) => /^files$/i.test(e.tool) && /finished|did not finish|cancel/.test(e.summary));
  const sum = (l: Act[]) => l.reduce((a, e) => a + (e.size ?? 0), 0);
  const names = (l: Act[]) => [...new Set(l.map((e) => e.who).filter((x): x is string => !!x))].slice(0, 3);
  const fileBits: string[] = [];
  if (sent.length) fileBits.push(`${plural(sent.length, "file")} sent${sum(sent) ? ` (${bytes(sum(sent))})` : ""}`);
  if (got.length) fileBits.push(`${plural(got.length, "file")} received${sum(got) ? ` (${bytes(sum(got))})` : ""}`);
  if (fileJobs.length) fileBits.push(`${plural(fileJobs.length, "file job")} done${fileJobs.some((e) => !e.ok) ? `, ${fileJobs.filter((e) => !e.ok).length} did not finish` : ""}`);
  const who = names([...sent, ...got]);
  if (fileBits.length) lines.push(`Files: ${fileBits.join(", ")}${who.length ? `. Devices: ${who.join(", ")}` : ""}.`);
  const pcWatch = entries.filter((e) => /the PC/.test(e.who ?? "") && !/^(send|receive)$/i.test(e.tool));
  if (pcWatch.length) lines.push(`The PC streamed or opened files from this phone ${plural(pcWatch.length, "time")}.`);

  // Backups
  const backups = bucket();
  for (const e of entries) if (e.cat === "backup" || /backup/i.test(e.tool)) add(backups, e);
  if (backups.n) lines.push(`Backups: ${plural(backups.n, "entry", "entries")}, ${backups.bad ? `${backups.bad} failed` : "all fine"}.`);

  // Alarms
  const alarms = entries.filter((e) => e.cat === "alarm" && /^Alarm$/i.test(e.tool));
  if (alarms.length) {
    const rang = alarms.filter((e) => /started ringing/.test(e.summary)).length;
    const stopped = alarms.filter((e) => /stopped/.test(e.summary)).length;
    const snoozed = alarms.filter((e) => /snoozed/.test(e.summary)).length;
    lines.push(`Alarms: ${rang} rang, ${stopped} stopped, ${snoozed} snoozed.`);
  }
  const briefs = entries.filter((e) => /^Briefing$/i.test(e.tool)).length;
  if (briefs) lines.push(`Briefings read out: ${briefs}.`);

  // Notes and tasks (counts only)
  const notes = entries.filter((e) => e.cat === "note").length;
  const tasks = entries.filter((e) => e.cat === "task").length;
  if (notes || tasks) lines.push(`Notes and tasks: ${[notes ? plural(notes, "note action") : "", tasks ? plural(tasks, "task or reminder action") : ""].filter(Boolean).join(", ")}.`);

  // AI use and switches
  const switches = entries.filter((e) => e.tool === "switch");
  const aiWork = entries.filter((e) => e.cat === "ai" && !/^(switch|builder|selftest|Study|Scout)$/i.test(e.tool));
  const aiBits: string[] = [];
  if (aiWork.length) aiBits.push(`${plural(aiWork.length, "action")} done for you`);
  if (switches.length) {
    const to: Record<string, number> = {};
    for (const e of switches) { const m = /switched to ([A-Za-z]+)/.exec(e.summary)?.[1]; if (m) to[m] = (to[m] ?? 0) + 1; }
    const top = Object.entries(to).sort((a, b) => b[1] - a[1])[0];
    aiBits.push(`${plural(switches.length, "model switch", "model switches")} because of limits${top ? ` (mostly to ${top[0]})` : ""}`);
  }
  if (aiBits.length) lines.push(`AI: ${aiBits.join(", ")}.`);
  const build = entries.filter((e) => e.tool === "builder");
  if (build.length) lines.push(`Builder: ${plural(build.length, "step")}${build.some((e) => !e.ok) ? `, ${build.filter((e) => !e.ok).length} failed` : ""}.`);

  const marks = entries.filter((e) => e.tool === "learning");
  if (marks.length) { const g = marks.filter((e) => e.ok).length; lines.push(`You marked ${g} answer${g === 1 ? "" : "s"} right and ${marks.length - g} wrong.`); }
  const caught = entries.filter((e) => /^Self-check:/.test(e.summary)).length;
  if (caught) lines.push(`Diablo caught ${plural(caught, "slip")} in AI answers before you saw them.`);

  // Background work
  const bg = entries.filter((e) => /^(Study|Scout|Guardian)$/i.test(e.tool) || (/^Files$/i.test(e.tool) && /refreshed/.test(e.summary)));
  const tests = entries.filter((e) => e.tool === "selftest");
  const bgBits: string[] = [];
  if (bg.length) bgBits.push(`${plural(bg.length, "background run")}`);
  if (tests.length) bgBits.push(tests.every((e) => e.ok) ? "self-test passed" : "self-test needs attention");
  if (bgBits.length) lines.push(`Background: ${bgBits.join(", ")}.`);

  // Phone and devices
  const boots = entries.filter((e) => e.tool === "boot").length;
  const devices = entries.filter((e) => (e.cat === "device" || e.cat === "sync") && !/^(send|receive)$/i.test(e.tool) && !pcWatch.includes(e)).length;
  const phoneBits: string[] = [];
  if (boots) phoneBits.push(`the phone restarted ${plural(boots, "time")}`);
  if (devices) phoneBits.push(`${plural(devices, "device or Wi-Fi event")}`);
  if (phoneBits.length) lines.push(`Phone: ${phoneBits.join(", ")}.`);

  // Data use (from the meter)
  const mine = meter?.[ymd(day)];
  if (mine) {
    const wifi = mine[0] + mine[1];
    const mob = mine[2] + mine[3];
    const prev: number[] = [];
    for (let i = 1; i <= 7; i++) { const d = dayStart(day, i); const v = meter?.[ymd(d)]; if (v) prev.push(v[0] + v[1] + v[2] + v[3]); }
    const avg = prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : 0;
    const all = wifi + mob;
    const vs = avg > 0 && all > avg * 1.5 ? ` That is more than usual (usually about ${bytes(avg)}).` : avg > 0 && all < avg * 0.5 ? ` That is less than usual (usually about ${bytes(avg)}).` : "";
    lines.push(`Data: ${bytes(all)} in total, ${bytes(wifi)} on Wi-Fi and ${bytes(mob)} on mobile data.${vs}`);
  }

  // Problems, grouped
  const bad = entries.filter((e) => !e.ok);
  const problems: string[] = [];
  if (bad.length) {
    const groups = new Map<string, Act[]>();
    for (const e of bad) { const k = e.tool || "Diablo"; groups.set(k, [...(groups.get(k) ?? []), e]); }
    for (const [tool, list] of [...groups].sort((a, b) => b[1].length - a[1].length).slice(0, 5)) {
      const reason = SYSTEM_TOOLS.test(tool) ? ` (${list[list.length - 1].summary.replace(/\.$/, "").slice(0, 90)})` : "";
      problems.push(`${tool} ${list.length}${reason}`);
    }
  }

  // Compared with a usual day
  const usual = earlier.length ? earlier.reduce((a, b) => a + b, 0) / earlier.length : 0;
  const busy = usual >= 10 && total > usual * 1.5 ? ` That is busier than usual (about ${Math.round(usual)} on a normal day).` : usual >= 10 && total < usual * 0.5 ? ` That is quieter than usual (about ${Math.round(usual)} on a normal day).` : "";

  const head = total ? `${label}: ${plural(total, "thing")} logged, ${failed ? `${failed} did not work` : "nothing went wrong"}.${busy}` : `${label}: nothing was logged. The phone may have been off, or Diablo was not running.`;
  const text = [head, ...lines, ...(problems.length ? [`Problems: ${problems.join("; ")}.`] : [])].join("\n");
  return { day: ymd(day), label, total, failed, lines, text };
}

/** "Yesterday's summary" for the chat: a short title above the numbers. */
export const titled = (r: Report, daysAgo: number): string => `${daysAgo === 1 ? "Yesterday" : daysAgo === 0 ? "Today so far" : `${daysAgo} days ago`}, in short.\n${r.text}`;

// ---------------------------------------------------------------- what the person can say
export type DailyCommand =
  | { kind: "show"; daysAgo: number; read: boolean }
  | { kind: "mode"; mode: ReadMode };

const norm = (s: string) => String(s ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

export function parseDailyCommand(text: string): DailyCommand | null {
  const t = norm(text);
  if (!t || t.split(" ").length > 14) return null;
  const summary = /\b(summary|summaries|recap|report)\b/.test(t);
  if (!summary) return null;
  if (/\b(daily|yesterdays|todays|day)\b/.test(t) || /\b(of|for) (yesterday|today|the day before)\b/.test(t) || /\b\d+ days? ago\b/.test(t)) {
    if (/\b(never|dont|do not|stop)\b.*\b(ask|asking)\b/.test(t) || /\bnever (read|ask)\b/.test(t)) return { kind: "mode", mode: "never" };
    if (/\balways read\b/.test(t) || /\bread (it |them )?(out )?automatically\b/.test(t)) return { kind: "mode", mode: "always" };
    if (/\bask me\b.*\b(again|before|first|every)\b/.test(t) || /\bask (before|first|again)\b/.test(t)) return { kind: "mode", mode: "ask" };
    const read = /\b(read|say|speak)\b/.test(t);
    const n = /\b(\d{1,2}) days? ago\b/.exec(t)?.[1];
    const daysAgo = n ? Math.min(60, Number(n)) : /\btoday/.test(t) ? 0 : /\bday before\b/.test(t) ? 2 : 1;
    return { kind: "show", daysAgo, read };
  }
  return null;
}

export type ReadAnswer = "yes" | "always" | "no" | "never";
/** The reply to "Do you want me to read it aloud?". Anything else is an ordinary message, and the question is dropped. */
export function parseReadAnswer(text: string): ReadAnswer | null {
  const t = norm(text);
  if (!t || t.split(" ").length > 8) return null;
  if (/^(yes )?always( read)?( it)?( please)?$/.test(t) || /^yes (and )?always$/.test(t)) return "always";
  if (/^(no )?never( ask)?( again)?$/.test(t) || /^(no|dont) ask( me)? again$/.test(t) || /^no (and )?never$/.test(t)) return "never";
  if (/^(yes|yeah|yep|yup|sure|ok|okay|please|go ahead|read it|read it out|read it please|yes please|do it)$/.test(t)) return "yes";
  if (/^(no|nope|nah|not now|skip|skip it|no thanks|no thank you|dont|dont read it|later)$/.test(t)) return "no";
  return null;
}

export const ASK_SECONDS = 60;
export const ASK_LINE = "Do you want me to read it aloud?";
export const modeConfirmation = (m: ReadMode): string =>
  m === "always" ? "Okay, I will read the daily summary aloud every time." : m === "never" ? "Okay, I will not ask about reading the daily summary again. You can still say “read yesterday's summary”." : "Okay, I will ask each day whether to read the daily summary aloud.";
