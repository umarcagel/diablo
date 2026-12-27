/** Big jobs on the phone: the job being done (so it can be carried on after the app closes) and every finished job, kept for good. */
import type { JobState } from "../shared/planner";
import { logActivity } from "./activity";
import { kv } from "./storage";

const KEY = "diablo.jobs.v1";
type Store = { current: JobState | null; history: JobState[] };

async function load(): Promise<Store> {
  try { const v = JSON.parse((await kv.getItem(KEY)) ?? "{}") as Partial<Store>; return { current: v.current ?? null, history: Array.isArray(v.history) ? v.history : [] }; } catch { return { current: null, history: [] }; }
}
const save = (s: Store) => kv.setItem(KEY, JSON.stringify(s)).catch(() => undefined);

export const currentJob = async (): Promise<JobState | null> => (await load()).current;

export async function startJob(steps: string[]): Promise<JobState> {
  const s = await load();
  const job: JobState = { id: `job-${Date.now().toString(36)}`, at: Date.now(), steps, done: 0, status: "running" };
  await save({ current: job, history: s.history });
  void logActivity({ tool: "job", cat: "other", summary: `Started a ${steps.length}-step job` });
  return job;
}

/** One more step is done. */
export async function stepDone(done: number): Promise<void> {
  const s = await load();
  if (s.current) await save({ ...s, current: { ...s.current, done, at: Date.now() } });
}

/** The job is over: finished or stopped. It moves into the permanent history. */
export async function endJob(status: "finished" | "stopped", done: number): Promise<JobState | null> {
  const s = await load();
  if (!s.current) return null;
  const job: JobState = { ...s.current, done, status, at: Date.now() };
  await save({ current: status === "stopped" ? job : null, history: [...s.history.filter((h) => h.id !== job.id), job] });
  void logActivity({ tool: "job", cat: "other", ok: status === "finished", summary: status === "finished" ? `Finished a ${job.steps.length}-step job` : `Stopped a ${job.steps.length}-step job after step ${done}` });
  return job;
}

/** A stopped job stays here (marked "running" again) so it can be carried on; this is what is left of it. */
export async function reopenJob(): Promise<JobState | null> {
  const s = await load();
  if (!s.current || s.current.status === "finished") return null;
  const job: JobState = { ...s.current, status: "running" };
  await save({ ...s, current: job });
  return job;
}

let offered = false;
/** Once per app start: a job that was left half-done (stopped, or the app closed) can be carried on. */
export async function jobOffer(): Promise<string | null> {
  if (offered) return null;
  offered = true;
  const job = (await load()).current;
  if (!job || job.status === "finished" || job.done >= job.steps.length || Date.now() - job.at > 6 * 3_600_000) return null;
  return `You were in the middle of a ${job.steps.length}-step job (${job.done} done). Say “carry on with the job” and I will do the rest: ${job.steps.slice(job.done).join(", then ")}.`;
}
