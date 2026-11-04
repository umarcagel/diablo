/** Daily monitoring of websites, YouTube channels and public Telegram channels. Runs on the phone; the report is kept in the app. */
import {
  buildExtractionPrompt,
  buildReport,
  dueForRun,
  feedUrlFor,
  hasPrice,
  htmlToText,
  localExtract,
  mergeSeen,
  newItems,
  newLines,
  normalizeTarget,
  parseAiEntries,
  parseTelegram,
  parseYoutubeFeed,
  priceLines,
  type Entry,
  type FeedItem,
  type Section,
  type Watch,
  type WatchKind,
  type WatchState,
} from "../shared/monitor";
import { newId } from "../shared/backup";
import { directStep } from "./direct";
import { googleCall, getGoogleConfig } from "./google";
import { loadSettings } from "./settings";
import { kv } from "./storage";

const WATCHES = "diablo.monitor.watches.v1";
const STATE = "diablo.monitor.state.v1";
const REPORTS = "diablo.monitor.reports.v1";
const LAST = "diablo.monitor.last.v1";
const AUTO = "diablo.monitor.auto.v1";
const TODRIVE = "diablo.monitor.todrive.v1";
const DOC = "diablo.monitor.doc.v1";
const MAX_WATCHES = 30;

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await kv.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const writeJson = (key: string, v: unknown) => kv.setItem(key, JSON.stringify(v)).catch(() => undefined);

export const loadWatches = () => readJson<Watch[]>(WATCHES, []);
export const lastRunAt = async () => (await kv.getItem(LAST).catch(() => null)) || null;
export const autoOn = async () => (await kv.getItem(AUTO).catch(() => null)) !== "0";
export const toDriveOn = async () => (await kv.getItem(TODRIVE).catch(() => null)) === "1";
export async function setAuto(on: boolean) {
  await kv.setItem(AUTO, on ? "1" : "0").catch(() => undefined);
  await scheduleReminder(on && (await loadWatches()).length > 0);
}
export const setToDrive = (on: boolean) => kv.setItem(TODRIVE, on ? "1" : "0").catch(() => undefined);

export async function latestReports(): Promise<{ date: string; text: string }[]> {
  return readJson(REPORTS, []);
}

export async function addWatch(source: WatchKind, input: string, label?: string): Promise<{ ok: true; watch: Watch } | { ok: false; error: string }> {
  const t = normalizeTarget(source, input);
  if (!t.ok) return t;
  const list = await loadWatches();
  const dup = list.find((w) => w.kind === source && w.target.toLowerCase() === t.target.toLowerCase());
  if (dup) return { ok: true, watch: dup };
  if (list.length >= MAX_WATCHES) return { ok: false, error: `You can watch up to ${MAX_WATCHES} things. Remove one first.` };
  const watch: Watch = { id: newId("watch"), kind: source, target: t.target, label: (label?.trim() || t.label).slice(0, 60), createdAt: new Date().toISOString() };
  await writeJson(WATCHES, [...list, watch]);
  if (await autoOn()) await scheduleReminder(true);
  return { ok: true, watch };
}

export async function removeWatch(which: string): Promise<{ ok: true; removed: Watch } | { ok: false; error: string }> {
  const list = await loadWatches();
  const q = which.trim().toLowerCase();
  const hits = list.filter((w) => w.id === which || w.label.toLowerCase().includes(q) || w.target.toLowerCase().includes(q));
  if (hits.length === 0) return { ok: false, error: `Nothing on the watch list matches “${which}”.` };
  if (hits.length > 1) return { ok: false, error: `More than one matches: ${hits.map((h) => h.label).join(", ")}. Be more specific.` };
  await writeJson(WATCHES, list.filter((w) => w.id !== hits[0].id));
  const st = await readJson<Record<string, WatchState>>(STATE, {});
  delete st[hits[0].id];
  await writeJson(STATE, st);
  if ((list.length - 1) === 0) await scheduleReminder(false);
  return { ok: true, removed: hits[0] };
}

async function fetchText(url: string, timeoutMs = 25000): Promise<string> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 14) DiabloAI/1.0", "Accept-Language": "en" } });
    if (!res.ok) throw new Error(`The site answered with error ${res.status}.`);
    return (await res.text()).slice(0, 1_500_000);
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw new Error("The site took too long to answer.");
    if (e instanceof Error && e.message.startsWith("The site")) throw e;
    throw new Error("Could not reach the site.");
  } finally {
    clearTimeout(timer);
  }
}

async function channelId(handle: string): Promise<string> {
  if (/^UC[A-Za-z0-9_-]{22}$/.test(handle)) return handle;
  const html = await fetchText(`https://www.youtube.com/${handle}`);
  const id = /"(?:externalId|channelId)":"(UC[A-Za-z0-9_-]{22})"/.exec(html)?.[1] ?? /channel_id=(UC[A-Za-z0-9_-]{22})/.exec(html)?.[1];
  if (!id) throw new Error("Could not find that YouTube channel.");
  return id;
}

async function askAi(items: FeedItem[]): Promise<Entry[] | null> {
  try {
    const settings = await loadSettings(kv);
    const res = await directStep({ messages: [{ role: "user", content: buildExtractionPrompt(items) }], context: { allowedTools: [] } }, settings);
    if (!res || res.type !== "final") return null;
    return parseAiEntries(res.text, items.map((i) => i.url));
  } catch {
    return null;
  }
}

/** Keeps only items that mention a price, then asks the AI (if a key is saved) or falls back to simple rules. */
async function extract(items: FeedItem[]): Promise<Entry[]> {
  const withPrice = items.filter((i) => hasPrice(i.text)).slice(0, 12);
  if (!withPrice.length) return [];
  const ai = await askAi(withPrice);
  return ai ?? withPrice.flatMap(localExtract).slice(0, 25);
}

async function checkOne(w: Watch, st: WatchState): Promise<{ section: Section; state: WatchState }> {
  const first = !st.lastCheck;
  if (w.kind === "web") {
    const text = htmlToText(await fetchText(w.target));
    const lines = priceLines(text);
    const fresh = first ? lines.slice(0, 15) : newLines(lines, st.snapshot);
    const items: FeedItem[] = fresh.map((l) => ({ id: l, text: l, url: w.target, date: "" }));
    const entries = await extract(items);
    return { section: { label: w.label, entries, checked: first ? 0 : fresh.length }, state: { ...st, snapshot: lines, lastCheck: new Date().toISOString(), lastError: undefined } };
  }
  let items: FeedItem[];
  if (w.kind === "telegram") items = parseTelegram(await fetchText(feedUrlFor("telegram", w.target)), w.target).reverse();
  else items = parseYoutubeFeed(await fetchText(feedUrlFor("youtube", await channelId(w.target))));
  const fresh = first ? items.slice(0, 10) : newItems(items, st.seen);
  const entries = await extract(fresh);
  return { section: { label: w.label, entries, checked: fresh.length }, state: { ...st, seen: mergeSeen(st.seen, items), lastCheck: new Date().toISOString(), lastError: undefined } };
}

let running = false;

export async function runMonitors(): Promise<{ ok: true; report: string } | { ok: false; error: string }> {
  if (running) return { ok: false, error: "A check is already running." };
  const watches = await loadWatches();
  if (!watches.length) return { ok: false, error: "The watch list is empty. Add a website, YouTube channel or Telegram channel first." };
  running = true;
  try {
    const states = await readJson<Record<string, WatchState>>(STATE, {});
    const sections: Section[] = [];
    for (const w of watches) {
      const st = states[w.id] ?? { seen: [], snapshot: [] };
      try {
        const r = await checkOne(w, st);
        sections.push(r.section);
        states[w.id] = r.state;
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Something went wrong.";
        sections.push({ label: w.label, entries: [], checked: 0, error: msg });
        states[w.id] = { ...st, lastError: msg };
      }
    }
    await writeJson(STATE, states);
    const day = new Date().toISOString().slice(0, 10);
    const report = buildReport(day, sections);
    const reports = await latestReports();
    await writeJson(REPORTS, [{ date: new Date().toISOString(), text: report }, ...reports].slice(0, 30));
    await kv.setItem(LAST, new Date().toISOString()).catch(() => undefined);
    void sendToDrive(report, day);
    return { ok: true, report };
  } finally {
    running = false;
  }
}

async function sendToDrive(report: string, day: string): Promise<void> {
  try {
    if (!(await toDriveOn()) || !(await getGoogleConfig())) return;
    const id = await kv.getItem(DOC).catch(() => null);
    if (id) {
      const r = await googleCall("docs.append", { id, text: `\n${report}\n` });
      if (r.ok) return;
    }
    const created = await googleCall("docs.create", { title: "Diablo daily price reports", text: report });
    if (created.ok && typeof created.data.id === "string") await kv.setItem(DOC, created.data.id).catch(() => undefined);
    void day;
  } catch {
    /* the report is still in the app */
  }
}

/** Runs the daily check when it is due (called when the app opens). Returns the report text when one was made. */
export async function maybeDailyRun(): Promise<string | null> {
  try {
    if (!(await autoOn()) || !(await loadWatches()).length || !dueForRun(await lastRunAt(), Date.now())) return null;
    const r = await runMonitors();
    return r.ok ? r.report : null;
  } catch {
    return null;
  }
}

/** A gentle 8:00 reminder so the daily report is made (the app has to be opened for the check to run). */
export async function scheduleReminder(on: boolean): Promise<void> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const N = require("expo-notifications");
    await N.cancelScheduledNotificationAsync("diablo-monitor-daily").catch(() => undefined);
    if (!on) return;
    await N.scheduleNotificationAsync({
      identifier: "diablo-monitor-daily",
      content: { title: "Diablo daily report", body: "Open Diablo to see today's price report." },
      trigger: { type: N.SchedulableTriggerInputTypes.DAILY, hour: 8, minute: 0 },
    });
  } catch {
    /* reminders are a convenience */
  }
}
