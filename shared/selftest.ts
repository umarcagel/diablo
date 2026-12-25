/** The self-test's report: what passed, what did not, and when to run it again. Pure. */
export type Check = { id: string; name: string; ok: boolean; detail: string; fix?: string };
export const WEEK = 7 * 86_400_000;
export const DAY = 86_400_000;

export const isSelfTestCommand = (text: string): boolean => {
  const t = String(text ?? "").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  // Any short sentence about the self-test (daily, automatic, run it, set it up...) goes to the real test, never to the AI; plain questions about it do not.
  if (t.length <= 80 && /\bself ?(?:test|tests|check|checks)\b/.test(t) && !/^(?:what|how|why|when|who|explain|tell me about|describe)\b/.test(t)) return true;
  if (t.length <= 60 && /^(?:please )?(?:run|do|start|make)(?: your| the| a| an)?(?: daily| regular| automatic| full| quick)? (?:checks|diagnostics?|health ?check)(?: now| please)?$/.test(t)) return true;
  return /^(?:please )?(?:run (?:a |the )?self ?test|self ?test|test yourself|check yourself|test your skills|run a self check|do a self ?test|are you working(?: properly| fine)?|is everything working|is everything ok(?:ay)?|check that everything works|test everything)$/.test(t);
};

/** The automatic self-test runs once a day. */
export const selfTestDue = (last: number, now: number): boolean => !last || now - last >= DAY;

/** One message: all good in one line, otherwise only what needs attention (with what to do about it). */
export function report(checks: Check[]): string {
  const bad = checks.filter((c) => !c.ok);
  if (!checks.length) return "I could not run any checks just now.";
  if (!bad.length) return `Self-test: all ${checks.length} checks passed. ${checks.map((c) => c.name).join(", ")}.`;
  return `Self-test: ${checks.length - bad.length} of ${checks.length} checks passed. Needs attention:\n${bad.map((c) => `• ${c.name}: ${c.detail}${c.fix ? ` ${c.fix}` : ""}`).join("\n")}`;
}

/** Runs one check; a crash or a hang counts as a failure with a plain reason. */
export async function guarded(id: string, name: string, fn: () => Promise<{ ok: boolean; detail: string; fix?: string }>, ms = 8000): Promise<Check> {
  try {
    const r = await Promise.race([fn(), new Promise<{ ok: boolean; detail: string }>((res) => setTimeout(() => res({ ok: false, detail: "it took too long to answer." }), ms))]);
    return { id, name, ...r };
  } catch (e) {
    return { id, name, ok: false, detail: `it failed (${e instanceof Error ? e.message.slice(0, 80) : "unknown reason"}).` };
  }
}
