/**
 * How sure Diablo is of an answer it gives by itself. High: just answer. Medium: answer, and say where it came from and how to
 * have it checked. "Check that" / "are you sure" asks the same question again from scratch (an AI, not memory).
 * Pure code, unit tested.
 */
export type Level = "high" | "medium";
export const HIGH = 0.9;
export const levelOf = (confidence: number): Level => (confidence >= HIGH ? "high" : "medium");
export const CHECK_HINT = 'I answered this from what I learned earlier. Say "check that" and I will ask an AI again.';
/** The line added under a remembered answer, or null when Diablo is sure enough not to need one. */
export const noteFor = (confidence: number): string | null => (levelOf(confidence) === "high" ? null : `(${CHECK_HINT})`);
export const parseCheckThat = (text: string): boolean =>
  /^(?:please )?(?:check (?:that|it|this)(?: again)?|are you sure(?: about (?:that|it))?|really\??|double[- ]check (?:that|it)|ask (?:an )?ai (?:again|instead)|that (?:might|may) be (?:wrong|outdated)|not sure that'?s right)[?.! ]*$/i.test(String(text ?? "").trim());
