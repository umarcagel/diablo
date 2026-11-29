/** The words Diablo uses for the same thing everywhere, so every screen and voice reply sounds alike. */
export const WORDS = {
  /** Button that hands a file to another installed app. */
  otherApp: "Other app",
  /** Fallback when something fails and there is no more specific reason. */
  failed: "That did not work.",
  noText: "There is no text in that file.",
} as const;

/** One kind of failure message: the reason if there is one, otherwise the standard words. Always a full sentence. */
export function failText(reason?: string | null): string {
  const r = (reason ?? "").trim();
  if (!r) return WORDS.failed;
  return /[.!?…]$/.test(r) ? r : `${r}.`;
}
