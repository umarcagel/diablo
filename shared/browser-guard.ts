/**
 * Loop guard for browser tasks: stops Diablo going round in circles.
 * Pure state, unit tested.
 */
export type GuardState = { recent: string[]; failures: number };
export const newGuard = (): GuardState => ({ recent: [], failures: 0 });

const MAX_FAILURES_IN_A_ROW = 3;
const MAX_REPEATS = 3;

/** Records one action. Returns a plain-words message when Diablo should stop, otherwise null. */
export function guardCheck(g: GuardState, signature: string, ok: boolean): string | null {
  g.failures = ok ? 0 : g.failures + 1;
  g.recent.push(signature);
  if (g.recent.length > 6) g.recent.shift();
  if (g.failures >= MAX_FAILURES_IN_A_ROW) {
    g.failures = 0;
    return "That has failed three times in a row. Stop now and tell the user in plain words what went wrong and what they could do.";
  }
  if (g.recent.filter((x) => x === signature).length >= MAX_REPEATS) {
    g.recent = [];
    return "You are repeating the same action. Stop now and tell the user in plain words what you tried and why it is not working.";
  }
  return null;
}
