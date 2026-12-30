/** Notes on this phone: reads the private file index (text, Markdown and Word files from any app). Originals are never changed. */
import { applyOverrides, classify, parseOverrides, recentForTasks, tidyPlan, TIDY_ROOT, type Classified, type DeviceNote, type TidyMode, type TopicId } from "../shared/devnotes";
import { scanNote, simpleHash, type Suggestion } from "../shared/inbox";
import { isSensitive } from "../shared/screenshots";
import { hasModule, nativeBool, nativeJson } from "./phone-control";
import { transfer } from "./files-api";
import { notesChanged } from "./notes-events";
import { addNote, type KV } from "./storage/store";

export type Loaded = { notes: Classified[]; total: number; read: number };

const PAGE = 300;
const MAX = 3000; // first pass only; the loop keeps going until every note the phone reported is read

export function canReadDeviceNotes(): boolean {
  try {
    return hasModule() && nativeBool("hasAllFiles");
  } catch {
    return false;
  }
}

/** Starts or continues the background reading, then returns what has been read so far. */
export function loadDeviceNotes(): { ok: true; data: Loaded } | { ok: false; error: string } {
  try {
    if (!canReadDeviceNotes()) return { ok: false, error: "needs_access" };
    const st = nativeJson("indexStatus");
    if (!st.ok || !Number((st.data as { files?: number }).files)) nativeJson("indexRefresh", true);
    const all: DeviceNote[] = [];
    let total = 0;
    let read = 0;
    for (let offset = 0; offset < Math.max(MAX, total); offset += PAGE) {
      const r = nativeJson("indexNotes", offset, PAGE, 1500);
      if (!r.ok) return { ok: false, error: r.error ?? "The notes could not be listed." };
      const items = (r.data?.items ?? []) as DeviceNote[];
      total = Number(r.data?.total ?? 0);
      read = Number(r.data?.read ?? 0);
      all.push(...items);
      if (items.length < PAGE) break;
    }
    return { ok: true, data: { notes: classify(all), total, read } };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The notes could not be listed." };
  }
}

export function refreshIndex(): void {
  try {
    nativeJson("indexRefresh", true);
  } catch {
    /* best effort */
  }
}

export function readDeviceNote(path: string): { ok: boolean; text: string; truncated?: boolean; error?: string } {
  try {
    const r = nativeJson("indexNoteText", path);
    if (!r.ok) return { ok: false, text: "", error: r.error ?? "That file could not be read." };
    return { ok: true, text: String(r.data?.text ?? ""), truncated: Boolean(r.data?.truncated) };
  } catch (e) {
    return { ok: false, text: "", error: e instanceof Error ? e.message : "That file could not be read." };
  }
}

/** Saves a copy of the file's text as one of Diablo's own notes (it then syncs to Drive like any note). The original stays as it is. */
export async function importAsNote(kv: KV, n: Pick<Classified, "path" | "title">): Promise<{ ok: boolean; error?: string }> {
  const r = readDeviceNote(n.path);
  if (!r.ok || !r.text.trim()) return { ok: false, error: r.error ?? "There is no text in that file." };
  await addNote(kv, r.text.slice(0, 20000), n.title.slice(0, 80));
  notesChanged();
  return { ok: true };
}

/** A tidy copy of every note, in a folder per topic. Instant, never overwrites, originals untouched. */
export async function makeTidyCopy(list: Classified[], mode: TidyMode = "topic"): Promise<{ ok: boolean; text: string }> {
  const plan = tidyPlan(list, mode);
  if (!plan.length) return { ok: false, text: "There is nothing to copy." };
  let done = 0;
  let failed = 0;
  for (const g of plan) {
    const r = await transfer("copy", g.paths, g.folder);
    done += r.done;
    failed += r.failed + (r.ok ? 0 : g.paths.length);
  }
  return { ok: done > 0, text: `Copied ${done} note${done === 1 ? "" : "s"} into ${TIDY_ROOT}, in folders by topic.${failed ? ` ${failed} could not be copied.` : ""} Your originals were not touched.` };
}

const SINCE_KEY = "diablo.devnotes.since";
const ON_KEY = "diablo.devnotes.on";
export const deviceNotesScanOn = async (kv: KV): Promise<boolean> => (await kv.getItem(ON_KEY).catch(() => null)) !== "0";
export const setDeviceNotesScan = (kv: KV, on: boolean): Promise<void> => kv.setItem(ON_KEY, on ? "1" : "0");

/** Dates in recently changed files (last 30 days, never chats, never anything that looks secret). Only creates suggestions. */
export async function deviceNoteSuggestions(kv: KV, now: Date): Promise<Suggestion[]> {
  if (!(await deviceNotesScanOn(kv)) || !canReadDeviceNotes()) return [];
  const loaded = loadDeviceNotes();
  if (!loaded.ok) return [];
  const floor = now.getTime() - 30 * 86_400_000;
  const since = Math.max(floor, Number(await kv.getItem(SINCE_KEY).catch(() => null)) || 0);
  const out: Suggestion[] = [];
  let newest = since;
  for (const n of recentForTasks(loaded.data.notes, since)) {
    newest = Math.max(newest, n.modified);
    const r = readDeviceNote(n.path);
    if (!r.ok || isSensitive(r.text)) continue;
    out.push(...scanNote({ id: `file-${simpleHash(n.path)}`, title: n.title, text: r.text }, now, "file"));
  }
  if (newest > since) await kv.setItem(SINCE_KEY, String(newest)).catch(() => undefined);
  return out;
}

/** Looks for dates in one file now and puts them in the Tasks & inbox list as questions. Returns how many were new. */
export async function suggestFromFile(kv: KV, n: Pick<Classified, "path" | "title">): Promise<{ ok: boolean; found: number; error?: string }> {
  const r = readDeviceNote(n.path);
  if (!r.ok) return { ok: false, found: 0, error: r.error };
  return suggestFromText(kv, n.path, n.title, r.text);
}

/** Looks for dates and to-dos in any text that came from a file and adds them to Tasks & inbox as questions. */
export async function suggestFromText(kv: KV, key: string, title: string, text: string): Promise<{ ok: boolean; found: number; error?: string }> {
  if (isSensitive(text)) return { ok: true, found: 0, error: "That file looks like it holds passwords or card numbers, so Diablo skipped it." };
  const now = new Date();
  const fresh = scanNote({ id: `file-${simpleHash(key)}`, title, text }, now, "file");
  const inbox = await import("./inbox");
  const before = await inbox.loadInbox(kv);
  const known = new Set(before.map((s) => s.id));
  const { mergeSuggestions } = await import("../shared/inbox");
  await kv.setItem("diablo.inbox.v1", JSON.stringify(mergeSuggestions(before, fresh, now)));
  return { ok: true, found: fresh.filter((s) => !known.has(s.id)).length };
}

const OVERRIDE_KEY = "diablo.devnotes.topics.v1";
export async function loadTopicOverrides(kv: KV): Promise<Record<string, TopicId>> {
  return parseOverrides(await kv.getItem(OVERRIDE_KEY).catch(() => null));
}
export async function moveToTopic(kv: KV, path: string, topic: TopicId): Promise<void> {
  const m = await loadTopicOverrides(kv);
  m[path] = topic;
  await kv.setItem(OVERRIDE_KEY, JSON.stringify(m)).catch(() => undefined);
}
export const withOverrides = applyOverrides;
