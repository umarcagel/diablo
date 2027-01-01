/** The issues report on the phone: once a day after noon, writes yesterday's problems from the activity log into a note. */
import Constants from "expo-constants";
import { Platform } from "react-native";
import { ymd } from "../shared/data-meter";
import { dayLabel, dayStart, entriesOn, NOON } from "../shared/daily-report";
import { buildIssues } from "../shared/issues-report";
import { loadActivity } from "./activity";
import { drainNativeLog } from "./native-log";
import { kv } from "./storage";
import { addNote } from "./storage/store";

const LAST = "diablo.issues.last.v1";

function context(day: Date) {
  const c = (Platform.constants ?? {}) as { Model?: string; Release?: string; Brand?: string };
  return { version: Constants.expoConfig?.version ?? "?", android: c.Release ?? String(Platform.Version), phone: [c.Brand, c.Model].filter(Boolean).join(" ") || "phone", dayLabel: dayLabel(day) };
}

/** Builds the report for a day (1 = yesterday) and saves it as a note when something went wrong (or when asked for). */
export async function issuesFor(daysAgo: number, force: boolean, now = new Date()): Promise<{ text: string; saved: boolean; problems: number }> {
  await drainNativeLog().catch(() => 0);
  const log = await loadActivity(kv, daysAgo + 2, now.getTime());
  const day = dayStart(now, daysAgo);
  const r = buildIssues(entriesOn(log, day), context(day));
  let saved = false;
  if (r.problems > 0 || force) {
    try { await addNote(kv, r.text, `Issues report ${ymd(day)}`, { tags: ["issues report"] }); saved = true; } catch { /* the report is also shown in the chat */ }
  }
  return { text: r.text, saved, problems: r.problems };
}

/** After noon, once a day: saves yesterday's report as a note if there were problems. Returns one short line for the chat, or null. */
export async function dueIssues(now = new Date()): Promise<string | null> {
  if (now.getHours() < NOON) return null;
  if ((await kv.getItem(LAST).catch(() => null)) === ymd(now)) return null;
  const r = await issuesFor(1, false, now);
  await kv.setItem(LAST, ymd(now)).catch(() => undefined);
  return r.saved ? `Yesterday had ${r.problems} thing${r.problems === 1 ? "" : "s"} to look at. I saved the issues report as a note called “Issues report ${ymd(dayStart(now, 1))}”. Open it, copy it, and paste it to Claude.` : null;
}
