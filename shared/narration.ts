/** Short spoken updates while Diablo works on something slow, so a request never meets silence. Pure logic. */
export const TOOL_WAIT_MS = 2500;
export const THINK_WAIT_MS = 7000;
export const MAX_NARRATIONS = 2;

export type NarrationPlan = { delayMs: number; line: string };

/**
 * What to say if a step is still running after a short wait, or null for nothing.
 * A tool that is still running after 2.5 seconds gets "One moment. <what it is doing>."; the model thinking for 7 seconds gets
 * "One moment." / "Still on it.". At most two updates per request, and never for the generic "Working" label.
 */
export function narrationPlan(phase: "thinking" | "tool", label: string | undefined, spokenSoFar: number): NarrationPlan | null {
  if (spokenSoFar >= MAX_NARRATIONS) return null;
  const lead = spokenSoFar === 0 ? "One moment." : "Still on it.";
  if (phase === "thinking") return { delayMs: THINK_WAIT_MS, line: lead };
  const what = (label ?? "").replace(/[….\s]+$/g, "").trim();
  if (!what || /^working$/i.test(what)) return null;
  return { delayMs: TOOL_WAIT_MS, line: `${lead} ${what}.` };
}
