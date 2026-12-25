/** The daily summary on the phone: reads the activity log and the data meter, keeps every summary for good. */
import { buildReport, dayStart, entriesOn, summaryDue, titled, type ReadMode } from "../shared/daily-report";
import { ymd } from "../shared/data-meter";
import { loadActivity } from "./activity";
import { loadMeter } from "./data-meter";
import { drainNativeLog } from "./native-log";
import { kv } from "./storage";

const LAST = "diablo.daily.last.v1";
const MODE = "diablo.daily.mode.v1";
const STORE = "diablo.daily.reports.v1";

export async function dailyMode(): Promise<ReadMode> {
  const v = await kv.getItem(MODE).catch(() => null);
  return v === "always" || v === "never" ? v : "ask";
}
export const setDailyMode = (m: ReadMode): Promise<void> => kv.setItem(MODE, m).catch(() => undefined) as Promise<void>;

/** Every summary ever made, by day. Nothing here is deleted by Diablo. */
async function saveText(day: string, text: string): Promise<void> {
  try {
    const raw = await kv.getItem(STORE);
    const all = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    all[day] = text;
    await kv.setItem(STORE, JSON.stringify(all));
  } catch { /* the summary is also in the chat */ }
}

/** The summary for a day (1 = yesterday). Counted fresh from the log each time. */
export async function summaryFor(daysAgo: number, now = new Date()): Promise<string> {
  await drainNativeLog().catch(() => 0);
  const log = await loadActivity(kv, daysAgo + 10, now.getTime());
  const day = dayStart(now, daysAgo);
  const earlier: number[] = [];
  for (let i = daysAgo + 1; i <= daysAgo + 7; i++) { const n = entriesOn(log, dayStart(now, i)).length; if (n) earlier.push(n); }
  const meter = (await loadMeter()).days;
  const r = buildReport(entriesOn(log, day), day, earlier, meter);
  const text = titled(r, daysAgo);
  await saveText(r.day, text);
  return text;
}

/** If it is past noon and today's summary has not been made, makes it (once a day) and returns it. */
export async function dueSummary(now = new Date()): Promise<string | null> {
  const last = await kv.getItem(LAST).catch(() => null);
  if (!summaryDue(last, now)) return null;
  const text = await summaryFor(1, now);
  await kv.setItem(LAST, ymd(now)).catch(() => undefined);
  return text;
}
