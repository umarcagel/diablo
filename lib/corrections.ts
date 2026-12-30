/** Applies a correction to the alarm or reminder Diablo made last. Returns the reply, or null when there is nothing to correct. */
import { describeAlarm, type AlarmItem } from "../shared/alarms";
import { CORRECTION_WINDOW_MS, type Correction } from "../shared/corrections";
import { addLesson, dropLesson, parseLessons } from "../shared/lessons";
import { createAlarm, loadAlarms, saveAlarms, type Scheduler } from "./alarm-store";
import { loadLast, saveLast, snapOf, type Snap } from "./last-alarm";
import type { KV } from "./storage/store";
import { reportError } from "./report-error";

const LESSONS = "diablo.lessons.v1";
const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
const dayOf = (iso?: string) => { if (!iso) return undefined; const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const labelOf = (a: { label?: string }) => (a.label ? ` for “${a.label}”` : "");

export const loadLessons = async (kv: KV) => { try { return parseLessons(await kv.getItem(LESSONS)); } catch { return []; } };
const saveLessons = async (kv: KV, l: ReturnType<typeof parseLessons>) => { try { await kv.setItem(LESSONS, JSON.stringify(l)); } catch (e) { reportError("corrections", e); /* ignore */ } };

async function remove(kv: KV, sched: Scheduler, id: string): Promise<void> {
  const all = await loadAlarms(kv); const a = all.find((x) => x.id === id);
  if (!a) return;
  await sched.cancel(a.notificationIds).catch(() => undefined);
  await saveAlarms(kv, all.filter((x) => x.id !== id));
}
const make = (kv: KV, sched: Scheduler, s: Snap, over: { hour?: number; minute?: number; date?: string } | undefined, now: Date) =>
  createAlarm(kv, sched, { hour: over?.hour ?? s.hour, minute: over?.minute ?? s.minute, date: over?.date ?? dayOf(s.at), repeat: s.repeat, label: s.label, allowDuplicate: true }, now);

export async function applyCorrection(cmd: Correction, kv: KV, sched: Scheduler, now: Date = new Date()): Promise<string | null> {
  const last = await loadLast(kv);
  if (!last || now.getTime() - last.at > CORRECTION_WINDOW_MS) return null;
  const cur = (await loadAlarms(kv)).find((a) => a.id === last.id);

  if (cmd.kind === "time") {
    if (!cur) return null;
    const res = await make(kv, sched, snapOf(cur), { hour: cmd.hour, minute: cmd.minute, date: cmd.date }, now);
    if (!res.ok) return res.duplicate ? null : res.error;
    await remove(kv, sched, cur.id);
    const id = `ls_${now.getTime().toString(36)}`;
    await saveLessons(kv, addLesson(await loadLessons(kv), { id, at: now.getTime(), said: last.said || "an alarm request", wrong: describeAlarm(cur, now), right: describeAlarm(res.alarm, now) }));
    await saveLast(kv, { id: res.alarm.id, at: now.getTime(), said: last.said, snap: snapOf(res.alarm), before: snapOf(cur), lessonId: id });
    return `Changed to ${describeAlarm(res.alarm, now)}${labelOf(res.alarm)}. Say "undo" to put it back.`;
  }
  if (cmd.kind === "cancel") {
    if (!cur) return null;
    await remove(kv, sched, cur.id);
    await saveLast(kv, { id: "", at: now.getTime(), said: last.said, before: snapOf(cur) });
    return `Cancelled the ${describeAlarm(cur, now)} alarm. Say "undo" to bring it back.`;
  }
  // undo
  if (!last.before) return null;
  const res = await make(kv, sched, last.before, undefined, now);
  if (!res.ok) return res.duplicate ? null : `I could not put it back: ${res.error}`;
  if (cur) await remove(kv, sched, cur.id);
  if (last.lessonId) await saveLessons(kv, dropLesson(await loadLessons(kv), last.lessonId));
  await saveLast(kv, { id: res.alarm.id, at: now.getTime(), said: last.said, snap: snapOf(res.alarm) });
  return `Put it back to ${describeAlarm(res.alarm, now)}${labelOf(res.alarm)}.`;
}
export type { AlarmItem };
