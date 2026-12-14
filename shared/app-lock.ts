/** App lock rules. Pure helpers, unit tested. */
export const LOCK_GRACE_MS = 30_000;

/** Ask again when the app was away longer than the grace time (or when the time is unknown). */
export function needsLock(enabled: boolean, leftAt: number | null, now: number, grace = LOCK_GRACE_MS): boolean {
  if (!enabled) return false;
  if (leftAt === null) return true;
  return now - leftAt >= grace;
}

export type UnlockResult = "ok" | "cancel" | "none" | "error";
export const parseUnlock = (v: unknown): UnlockResult => (v === "ok" || v === "cancel" || v === "none" ? v : "error");

export function lockMessage(r: UnlockResult): string {
  if (r === "none") return "Set a screen lock, fingerprint or PIN in your phone's settings first.";
  if (r === "error") return "The lock screen could not be shown. Try again.";
  return "";
}
