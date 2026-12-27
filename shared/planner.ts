/**
 * Planning big jobs: a request with several things to do in order ("set an alarm for 7, then remind me to call Sam, then
 * tell me the weather") is split into its steps, shown as a plan, and done one at a time, each exactly as if you had said it
 * alone. Splitting is by plain markers (numbered lines, "then", "after that", "finally"), never by an AI, so the same words
 * always give the same plan. Anything unclear stays ONE step and goes the normal way. Pure logic.
 */
export const MAX_STEPS = 8;

const clean = (s: string): string => s.replace(/^[\s,;:.\-–—]+|[\s,;:.\-–—]+$/g, "").replace(/^(?:and|then|first(?:ly)?|next|finally|lastly|please)\b[\s,]*/i, "").replace(/^(?:and|then|please)\b[\s,]*/i, "").trim();

/** Numbered or bulleted lines, or "then / after that / afterwards / next / finally" between clauses. */
export function splitSteps(text: string): string[] {
  const t = String(text ?? "").trim();
  if (!t || t.length > 700) return [];
  const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const listed = lines.filter((l) => /^(?:\d{1,2}[.)]|[-•*])\s+\S/.test(l));
  if (listed.length >= 2 && listed.length >= lines.length - 1) return listed.map((l) => clean(l.replace(/^(?:\d{1,2}[.)]|[-•*])\s+/, ""))).filter((s) => s.split(/\s+/).length >= 2);
  if (/["“”‘’`]/.test(t.replace(/\b\w+['’]\w+\b/g, ""))) return []; // quoted words may contain "then": never split inside them
  if (/\b(?:if|when|whenever|unless|until|since|even)\b[^.;]{0,60}\bthen\b/i.test(t)) return []; // "if x then y" is one condition, not two jobs
  const parts = t.split(/(?:\s*[,;.]\s*|\s+)(?:and\s+)?(?:then|after that|afterwards|afterward|next|finally|lastly)\b[\s,:]*/i).map(clean).filter(Boolean);
  return parts.filter((s) => s.split(/\s+/).length >= 2);
}

export type Plan = { steps: string[] };

/** The plan when the request really has 2 to MAX_STEPS ordered things to do; otherwise null (a normal single request). */
export function planJob(text: string): Plan | null {
  const steps = splitSteps(text);
  if (steps.length < 2 || steps.length > MAX_STEPS) return null;
  if (steps.some((s) => s.length < 4 || /^(?:yes|no|ok|okay|thanks?)\b/i.test(s))) return null;
  return { steps };
}

export const planText = (steps: readonly string[]): string => `I will do this in ${steps.length} steps, one after the other:\n${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\nTap Stop any time to stop the plan.`;

export const isResumeJob = (text: string): boolean => /^(?:please )?(?:carry on|continue|resume|finish|go on with|keep going with)(?: with)?(?: the| my| that)?(?: unfinished)? (?:job|plan|steps?)[.!]*$/i.test(String(text ?? "").trim());
export const isStopJob = (text: string): boolean => /^(?:please )?(?:stop|cancel|forget|drop)(?: the| my| that)? (?:job|plan|steps?)[.!]*$/i.test(String(text ?? "").trim());

export type JobState = { id: string; at: number; steps: string[]; done: number; status: "running" | "finished" | "stopped" };
export const JOB_RESUME_MS = 6 * 3_600_000;

/** An unfinished job that may still be carried on (within six hours of its last step). */
export function resumable(job: JobState | null | undefined, now = Date.now()): job is JobState {
  return !!job && job.status === "running" && job.done < job.steps.length && now - job.at <= JOB_RESUME_MS;
}

export const finishText = (job: JobState): string =>
  job.status === "finished" ? `Finished all ${job.steps.length} steps.` : `Stopped after step ${job.done} of ${job.steps.length}. Say “carry on with the job” to do the rest.`;
