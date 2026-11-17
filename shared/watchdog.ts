/**
 * Diablo speaking up: short, rare notices when something is wrong. At most 2 a day, and the same
 * problem is raised again only after 3 days. Pure decision logic; the phone checks live in lib/watchdog.ts.
 */
export type WatchState = {
  /** An enabled alarm is waiting to ring. */
  alarmsWaiting: number;
  /** false when Android would delay or block exact alarms. */
  exactAlarmOk: boolean;
  /** Message of the last failed Drive notes sync, or null when fine/off. */
  syncError: string | null;
  /** Open tasks past their due date. */
  overdue: number;
};

export type WatchMemory = { day: string; count: number; last: Record<string, string> };
export type Notice = { kind: string; text: string };

export const MAX_PER_DAY = 2;
export const REPEAT_DAYS = 3;
const DAY = 86_400_000;

export function emptyMemory(): WatchMemory {
  return { day: "", count: 0, last: {} };
}

export function decideNotices(state: WatchState, now: Date, mem: WatchMemory): { notices: Notice[]; memory: WatchMemory } {
  const today = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  const memory: WatchMemory = { day: mem.day === today ? mem.day : today, count: mem.day === today ? mem.count : 0, last: { ...mem.last } };
  const candidates: Notice[] = [];
  if (state.alarmsWaiting > 0 && !state.exactAlarmOk)
    candidates.push({ kind: "alarm-exact", text: `You have ${state.alarmsWaiting === 1 ? "an alarm" : `${state.alarmsWaiting} alarms`} set, but Android isn't allowing exact alarms for Diablo, so ${state.alarmsWaiting === 1 ? "it" : "they"} may ring late or not at all. Open Menu > Alarms to fix it.` });
  if (state.syncError)
    candidates.push({ kind: "sync-failing", text: `Your notes haven't synced to Google Drive: ${state.syncError.slice(0, 120)} Your notes are safe on the phone. Check Menu > Notes.` });
  if (state.overdue >= 3)
    candidates.push({ kind: "overdue", text: `${state.overdue} of your tasks are overdue. Want to go through them? Say “let's triage”.` });
  const notices: Notice[] = [];
  for (const c of candidates) {
    if (memory.count >= MAX_PER_DAY) break;
    const last = memory.last[c.kind] ? new Date(memory.last[c.kind]).getTime() : 0;
    if (now.getTime() - last < REPEAT_DAYS * DAY) continue;
    notices.push(c);
    memory.last[c.kind] = now.toISOString();
    memory.count++;
  }
  return { notices, memory };
}
