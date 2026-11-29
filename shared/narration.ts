/** Short spoken updates while Diablo works on something slow, so a voice request never meets silence. Pure logic. */
export const NARRATE_AFTER_MS = 5000;
export const MAX_NARRATIONS = 2;

/**
 * What to say when a step with this label begins, or null to stay quiet.
 * Quiet for fast answers (under five seconds), for the generic "Working" label, and after two updates in one turn.
 */
export function narrationLine(label: string, elapsedMs: number, spokenSoFar: number): string | null {
  if (spokenSoFar >= MAX_NARRATIONS || elapsedMs < NARRATE_AFTER_MS) return null;
  const what = label.replace(/[….\s]+$/g, "").trim();
  if (!what || /^working$/i.test(what)) return null;
  const lead = spokenSoFar === 0 ? "One moment." : "Still on it.";
  return `${lead} ${what}.`;
}
