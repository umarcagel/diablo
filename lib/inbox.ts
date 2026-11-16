import { mergeSuggestions, scanNote, type Suggestion } from "../shared/inbox";
import { visibleNotes } from "../shared/notes";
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

/** Look through notes for dates. Only creates suggestions, never tasks. */
export async function scanNotesForTasks(kv: KV): Promise<number> {
  const now = new Date();
  const notes = visibleNotes(await loadNotes(kv));
  const fresh = notes.flatMap((n) => scanNote(n, now));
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
