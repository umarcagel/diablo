/** Asking before you ask (see shared/anticipate.ts). Stored locally; part of the locked backup. */
import { record, resolve, score, scoreLine, suggest, type Prediction } from "../shared/anticipate";
import { cleanEvents, type UseEvent } from "../shared/usage";
import { brainOn } from "./brain";
import { USAGE_KEY } from "./screen-use";
import { loadRoutines } from "./brain-routines";
import { routineKey } from "../shared/brain/routines";
import { kv, loadNotes, loadTasks } from "./storage";

export const PREDICT_KEY = "diablo.predict.v1";

const arr = async <T,>(key: string): Promise<T[]> => {
  try { const v = JSON.parse((await kv.getItem(key)) ?? "[]") as unknown; return Array.isArray(v) ? (v as T[]) : []; } catch { return []; }
};

async function context() {
  const events = cleanEvents(await arr<UseEvent>(USAGE_KEY));
  const tasks = (await loadTasks(kv).catch(() => [])).map((t) => ({ id: t.id, title: t.title, done: t.done, dropped: t.dropped, dueDate: t.dueDate }));
  const notes = (await loadNotes(kv).catch(() => [])).filter((n) => !n.private).map((n) => ({
    id: n.id, title: (n.title?.trim() || n.text.split("\n")[0] || "Untitled").slice(0, 60),
    updatedAt: Date.parse(n.updatedAt ?? n.createdAt) || 0, locked: Boolean((n as { locked?: boolean }).locked), deleted: Boolean(n.deletedAt),
  }));
  const routines = (await loadRoutines().catch(() => [])).filter((r) => typeof r.minute === "number").map((r) => ({ key: routineKey(r.name), name: r.name, minute: r.minute as number, steps: r.steps, off: r.off }));
  return { events, tasks, notes, routines };
}

/** Checks old guesses, then returns one gentle suggestion if the moment is right. Never changes anything itself. */
export async function anticipate(): Promise<string | null> {
  try {
    if (!(await brainOn())) return null;
    const ctx = await context();
    const old = await arr<Prediction>(PREDICT_KEY);
    const log = resolve(old, ctx, Date.now());
    const s = suggest(ctx, log, new Date());
    const next = s ? record(log, s, Date.now()) : log;
    if (next !== old) await kv.setItem(PREDICT_KEY, JSON.stringify(next));
    return s ? s.text : null;
  } catch { return null; }
}

/** "Guesses I made before you asked came true N times out of M this week." or null. */
export async function guessLine(): Promise<string | null> {
  try {
    const ctx = await context();
    const log = resolve(await arr<Prediction>(PREDICT_KEY), ctx, Date.now());
    return scoreLine(score(log, Date.now()));
  } catch { return null; }
}
