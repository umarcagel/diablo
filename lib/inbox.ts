import { mergeSuggestions, scanNote, simpleHash, type Suggestion } from "../shared/inbox";
import { isSensitive, parseShots, shotTitle } from "../shared/screenshots";
import { nativeBool, nativeJson } from "./phone-control";
import { openNotes, visibleNotes } from "../shared/notes";
import { addTask, loadNotes, removeTask, type KV } from "./storage/store";
import { rescheduleReminders } from "./reminders";

const KEY = "diablo.inbox.v1";

export async function loadInbox(kv: KV): Promise<Suggestion[]> {
  try {
    const v = JSON.parse((await kv.getItem(KEY)) ?? "[]");
    return Array.isArray(v) ? (v as Suggestion[]) : [];
  } catch {
    return [];
  }
}
const save = (kv: KV, l: Suggestion[]) => kv.setItem(KEY, JSON.stringify(l));

const SHOTS_ON = "diablo.shots.on";
const SHOTS_SINCE = "diablo.shots.since";
export async function shotsEnabled(kv: KV): Promise<boolean> {
  return (await kv.getItem(SHOTS_ON).catch(() => null)) !== "0";
}
export async function setShotsEnabled(kv: KV, on: boolean): Promise<void> {
  await kv.setItem(SHOTS_ON, on ? "1" : "0");
}

/** New screenshots since the last look (max 30 days back). Read-only: screenshots are never changed or deleted. */
async function screenshotSuggestions(kv: KV, now: Date): Promise<Suggestion[]> {
  if (!(await shotsEnabled(kv))) return [];
  try {
    if (!nativeBool("hasAllFiles")) return [];
  } catch {
    return [];
  }
  const floor = now.getTime() - 30 * 86_400_000;
  const since = Math.max(floor, Number(await kv.getItem(SHOTS_SINCE).catch(() => null)) || 0);
  const r = nativeJson("indexRecentText", "screenshot", since, 40);
  if (!r.ok) return [];
  const shots = parseShots(JSON.stringify(r.data ?? {}));
  const out: Suggestion[] = [];
  let newest = since;
  for (const sh of shots) {
    newest = Math.max(newest, sh.modified);
    if (isSensitive(sh.text)) continue; // skip anything that looks like it holds secrets
    out.push(...scanNote({ id: `shot-${simpleHash(sh.path)}`, title: shotTitle(sh.modified), text: sh.text }, now, "screenshot"));
  }
  if (newest > since) await kv.setItem(SHOTS_SINCE, String(newest)).catch(() => undefined);
  return out;
}

/** Look through notes and new screenshots for dates. Only creates suggestions, never tasks. */
export async function scanNotesForTasks(kv: KV): Promise<number> {
  const now = new Date();
  const notes = openNotes(visibleNotes(await loadNotes(kv)));
  const fresh = [...notes.flatMap((n) => scanNote(n, now)), ...(await screenshotSuggestions(kv, now)), ...(await (await import("./devnotes")).deviceNoteSuggestions(kv, now).catch(() => []))];
  const before = await loadInbox(kv);
  const merged = mergeSuggestions(before, fresh, now);
  await save(kv, merged);
  return merged.filter((s) => s.status === "pending").length;
}

export async function acceptSuggestion(kv: KV, id: string): Promise<boolean> {
  const list = await loadInbox(kv);
  const s = list.find((x) => x.id === id);
  if (!s || s.status !== "pending") return false;
  const task = await addTask(kv, s.snippet.replace(/\s+/g, " ").slice(0, 200), undefined, { dueDate: s.dueDate, source: `note: ${s.noteTitle}`.slice(0, 40) });
  await save(kv, list.map((x) => (x.id === id ? { ...x, status: "accepted", taskId: task.id } : x)));
  void rescheduleReminders(kv);
  return true;
}
export async function dismissSuggestion(kv: KV, id: string): Promise<void> {
  const list = await loadInbox(kv);
  await save(kv, list.map((x) => (x.id === id && x.status === "pending" ? { ...x, status: "dismissed" } : x)));
}
/** Undo an accept or a dismiss: the suggestion returns to the inbox and its task is removed. */
export async function undoSuggestion(kv: KV, id: string): Promise<void> {
  const list = await loadInbox(kv);
  const s = list.find((x) => x.id === id);
  if (!s) return;
  if (s.taskId) {
    await removeTask(kv, s.taskId);
  }
  await save(kv, list.map((x) => (x.id === id ? { ...x, status: "pending", taskId: undefined } : x)));
  void rescheduleReminders(kv);
}
