/**
 * Smoothness meter: while you scroll, scroll events arrive every few milliseconds. A long gap between two of them means the
 * app was busy and the screen froze for a moment. A burst of scrolling is one "session"; when it ends, a few long pauses are
 * worth one plain line in the activity log (numbers only, never file names). Pure code, unit tested.
 */
export const STALL_MS = 120;
export const SESSION_GAP_MS = 1500;
export const MIN_STALLS = 3;

export type Session = { last: number; start: number; events: number; stalls: number; worst: number };
export const fresh = (now: number): Session => ({ last: now, start: now, events: 1, stalls: 0, worst: 0 });

/** Adds one scroll event. Returns the session to keep, and a finished session when a new burst began. */
export function tick(s: Session | null, now: number): { s: Session; done: Session | null } {
  if (!s) return { s: fresh(now), done: null };
  const gap = now - s.last;
  if (gap > SESSION_GAP_MS || gap < 0) return { s: fresh(now), done: s };
  return { s: { ...s, last: now, events: s.events + 1, stalls: s.stalls + (gap > STALL_MS ? 1 : 0), worst: Math.max(s.worst, gap > STALL_MS ? gap : 0) }, done: null };
}

/** The log line for a finished session, or null when it was smooth enough (or too short to judge). */
export function lineFor(s: Session, where: string): string | null {
  if (s.events < 20 || s.stalls < MIN_STALLS) return null;
  return `Scrolling in ${where} stuttered: ${s.stalls} pauses over ${STALL_MS} ms in ${((s.last - s.start) / 1000).toFixed(1)} s, the longest ${Math.round(s.worst)} ms`;
}

/** A slow open of a picture or video, or null when it was quick. */
export const openLine = (kind: "picture" | "video", ms: number): string | null =>
  ms > 800 ? `Slow open: a ${kind} took ${(ms / 1000).toFixed(1)} s to show` : null;

/** A tap that had to wait because the app was busy, or null when it was answered quickly. */
export const SLOW_TAP_MS = 250;
export const tapLine = (ms: number, screen: string): string | null =>
  ms >= SLOW_TAP_MS ? `Slow tap: the app took ${Math.round(ms)} ms to answer a tap on ${screen}` : null;
