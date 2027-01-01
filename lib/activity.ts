/**
 * Activity log: everything Diablo did, kept on the phone until the person clears it (the last 30 days are never trimmed).
 * One storage value per day plus a small index, so the size is known without reading it all and old days load only when asked for.
 * Never stores keys, audio, or the text of private notes.
 */
import type { TraceEntry } from "../shared/agent-tools";
import { bytesOf, cleanEntry, dayOf, daysNewestFirst, daysToClear, parseIndex, totalBytes, totalEntries, DAY_MS, type Act, type Cat, type ClearMode, type DayIndex } from "../shared/activity-log";
import type { KV } from "./storage/store";
import { getScreen, getVersion } from "./screen";

export type ActivityEntry = Act;

const OLD = "diablo.activity.v1";
const INDEX = "diablo.act2.index";
const dayKey = (d: string): string => `diablo.act2.${d}`;

// Writes go one after another so two actions at the same moment never overwrite each other.
let chain: Promise<unknown> = Promise.resolve();
const queued = <T>(fn: () => Promise<T>): Promise<T> => { const run = chain.then(fn, fn); chain = run.catch(() => undefined); return run; };

async function loadIndex(kv: KV): Promise<DayIndex> {
  try { return parseIndex(JSON.parse((await kv.getItem(INDEX)) ?? "{}")); } catch { return {}; }
}
const saveIndex = (kv: KV, idx: DayIndex): Promise<void> => kv.setItem(INDEX, JSON.stringify(idx));

async function readDay(kv: KV, day: string): Promise<Act[]> {
  try {
    const list = JSON.parse((await kv.getItem(dayKey(day))) ?? "[]") as unknown;
    return Array.isArray(list) ? (list as Act[]).filter((e) => e && typeof e.summary === "string") : [];
  } catch { return []; }
}

/** The one old list (up to 200 entries from before this version) is moved into days, once. */
async function migrate(kv: KV): Promise<void> {
  const raw = await kv.getItem(OLD).catch(() => null);
  if (!raw) return;
  try {
    const list = JSON.parse(raw) as Partial<Act>[];
    const idx = await loadIndex(kv);
    const byDay = new Map<string, Act[]>();
    for (const e of Array.isArray(list) ? list : []) { const c = cleanEntry(e); if (c) byDay.set(dayOf(c.at), [...(byDay.get(dayOf(c.at)) ?? []), c]); }
    for (const [d, add] of byDay) { const all = [...add, ...(await readDay(kv, d))].sort((a, b) => a.at.localeCompare(b.at)); await kv.setItem(dayKey(d), JSON.stringify(all)); idx[d] = { n: all.length, b: bytesOf(all) }; }
    await saveIndex(kv, idx);
    await kv.removeItem(OLD);
  } catch { /* leave the old list where it is; try again next time */ }
}
const migrated = new WeakSet<object>();
const ready = async (kv: KV): Promise<void> => { if (!migrated.has(kv)) { migrated.add(kv); await migrate(kv); } };

/** Adds entries to the log. Logging must never break whatever is being logged, so every failure is swallowed. */
export function addEntries(kv: KV, entries: Array<Partial<Act>>, now = new Date()): Promise<void> {
  const clean = entries.map((e) => cleanEntry(e, now)).filter((e): e is Act => !!e);
  if (!clean.length) return Promise.resolve();
  return queued(async () => {
    try {
      await ready(kv);
      const idx = await loadIndex(kv);
      const byDay = new Map<string, Act[]>();
      for (const e of clean) byDay.set(dayOf(e.at), [...(byDay.get(dayOf(e.at)) ?? []), e]);
      for (const [d, add] of byDay) { const all = [...(await readDay(kv, d)), ...add]; await kv.setItem(dayKey(d), JSON.stringify(all)); idx[d] = { n: all.length, b: bytesOf(all) }; }
      await saveIndex(kv, idx);
    } catch { /* never break a turn */ }
  });
}

/** What Diablo did with its tools in one chat turn. */
export const recordActivity = (kv: KV, entries: TraceEntry[], now = new Date()): Promise<void> =>
  addEntries(kv, entries.map((t) => ({ at: now.toISOString(), tool: t.tool, where: t.where, ok: t.ok, summary: t.summary, cat: catOfTool(t.tool) })), now);

const catOfTool = (tool: string): Cat => (/note/.test(tool) ? "note" : /task|remind/.test(tool) ? "task" : /alarm|timer/.test(tool) ? "alarm" : /file|pdf|zip|folder|recycle|duplicate|download|tidy/.test(tool) ? "file" : /backup|drive/.test(tool) ? "backup" : "ai");

// ---------------------------------------------------------------- the central entry point
let quiet = 0;
/** While a tool runs for the AI, it already logs itself; the low-level hooks stay silent so nothing is written twice. */
export async function quietly<T>(fn: () => Promise<T>): Promise<T> { quiet++; try { return await fn(); } finally { quiet--; } }

/** Every part of the app logs through this. Works without being handed a store. */
export async function logActivity(e: { tool: string; summary: string; cat: Cat; ok?: boolean; who?: string; size?: number; at?: string; v?: string; screen?: string }): Promise<void> {
  if (quiet > 0) return;
  try {
    const { kv } = await import("./storage");
    // A failure also says which version of Diablo and which screen it happened on, so a report is complete without questions.
    const more = e.ok === false ? { v: e.v ?? getVersion(), screen: e.screen ?? getScreen() } : {};
    await addEntries(kv, [{ ...e, ...more, where: "device", ok: e.ok !== false }]);
  } catch { /* ignore */ }
}

// ---------------------------------------------------------------- reading
/** Entries oldest first. By default the last 30 days (what Diablo itself reads); pass a number of days, or "all". */
export async function loadActivity(kv: KV, days: number | "all" = 30, now = Date.now()): Promise<Act[]> {
  await queued(() => ready(kv));
  const idx = await loadIndex(kv);
  const first = days === "all" ? "" : dayOf(now - (days - 1) * DAY_MS);
  const chosen = Object.keys(idx).filter((d) => d >= first).sort();
  const out: Act[] = [];
  for (const d of chosen) out.push(...(await readDay(kv, d)));
  return out;
}
/** Days that have entries, newest first, and a loader for one of them (so the page reads only what is on screen). */
export async function activityDays(kv: KV): Promise<string[]> { await queued(() => ready(kv)); return daysNewestFirst(await loadIndex(kv)); }
export const activityDay = (kv: KV, day: string): Promise<Act[]> => readDay(kv, day);

export type LogSize = { bytes: number; entries: number; days: number };
export async function activitySize(kv: KV): Promise<LogSize> {
  await queued(() => ready(kv));
  const idx = await loadIndex(kv);
  return { bytes: totalBytes(idx), entries: totalEntries(idx), days: Object.keys(idx).length };
}

// ---------------------------------------------------------------- clearing
/** Removes every day older than the newest `keepDays` days (0 = everything). Returns how many entries went. */
export function clearActivityBefore(kv: KV, mode: ClearMode, now = Date.now()): Promise<number> {
  return queued(async () => {
    await ready(kv);
    const idx = await loadIndex(kv);
    const gone = daysToClear(Object.keys(idx), mode, now);
    let removed = 0;
    for (const d of gone) { removed += idx[d].n; await kv.removeItem(dayKey(d)); delete idx[d]; }
    await saveIndex(kv, idx);
    return removed;
  });
}
export const clearActivity = (kv: KV): Promise<number> => clearActivityBefore(kv, { keepDays: 0 });

// ---------------------------------------------------------------- inside the locked backup
/** All days as one text (for the locked backup) and back. Restoring merges: days already here are kept, missing ones are added. */
export async function exportActivity(kv: KV): Promise<string> {
  const days = await activityDays(kv);
  const all: Record<string, Act[]> = {};
  for (const d of days) all[d] = await readDay(kv, d);
  return JSON.stringify(all);
}
export function importActivity(kv: KV, text: string): Promise<number> {
  return queued(async () => {
    try {
      await ready(kv);
      const all = JSON.parse(text) as Record<string, Act[]>;
      const idx = await loadIndex(kv);
      let added = 0;
      for (const [d, list] of Object.entries(all)) {
        if (idx[d] || !Array.isArray(list)) continue;
        const clean = list.map((e) => cleanEntry(e)).filter((e): e is Act => !!e);
        if (!clean.length) continue;
        await kv.setItem(dayKey(d), JSON.stringify(clean)); idx[d] = { n: clean.length, b: bytesOf(clean) }; added += clean.length;
      }
      await saveIndex(kv, idx);
      return added;
    } catch { return 0; }
  });
}
