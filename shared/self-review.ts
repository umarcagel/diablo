/**
 * Screenshot self-review: Diablo looks at screenshots the person took of Diablo itself, works out what looks wrong
 * and writes a short bug report (with a suggested fix) that can be handed to whoever maintains the app. Pure logic.
 */
export type Finding = { id: string; at: number; file: string; issue: string; where: string; severity: "low" | "medium" | "high"; cause: string; fix: string };

export const REVIEW_EVERY_MS = 20 * 3600_000;
export const MAX_PER_RUN = 3;
export const MAX_FINDINGS = 30;
export const MAX_IMAGE_BYTES = 4_000_000;

const base = (p: string) => String(p ?? "").split("/").pop() ?? "";

/** Samsung and most phones put the app's name in the file name: "Screenshot_20261219_120102_Diablo AI.jpg". */
export const isOwnShot = (path: string): boolean => /diablo/i.test(base(path)) && /\.(?:jpe?g|png|webp)$/i.test(base(path));

export const reviewDue = (last: number, now: number): boolean => !last || now - last >= REVIEW_EVERY_MS;

export const reviewPrompt = (): string =>
  "This is a screenshot of the Android app Diablo AI, taken by its owner, probably because something looks wrong. " +
  "Look at it carefully: error messages, cut-off or overlapping text, buttons that look broken, wrong or missing words, empty screens, odd spacing, or an answer from the app that looks mistaken. " +
  "Reply with ONLY a JSON object: {\"issue\":\"one plain sentence describing the problem, or none if nothing looks wrong\",\"where\":\"which screen or feature\",\"severity\":\"low|medium|high\",\"cause\":\"the most likely cause in one sentence\",\"fix\":\"what to change, in one or two sentences\"}. " +
  "Do not repeat any personal text, numbers or names visible in the picture.";

/** The finding in the AI's reply, or null when it found nothing or the reply was not usable. */
export function parseReview(reply: string, file: string, now: number): Finding | null {
  const m = /\{[\s\S]*\}/.exec(String(reply ?? ""));
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]) as Record<string, unknown>;
    const s = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
    const issue = s(o.issue, 300);
    if (!issue || /^(?:none|no issue|nothing)\b/i.test(issue)) return null;
    const sev = s(o.severity, 10).toLowerCase();
    return { id: base(file), at: now, file: base(file), issue, where: s(o.where, 80), severity: sev === "high" || sev === "low" ? sev : "medium", cause: s(o.cause, 300), fix: s(o.fix, 400) };
  } catch { return null; }
}

export const addFinding = (list: Finding[], f: Finding): Finding[] => [f, ...list.filter((x) => x.id !== f.id)].slice(0, MAX_FINDINGS);

export function parseFindings(raw: string | null | undefined): Finding[] {
  try { const v = JSON.parse(String(raw ?? "[]")) as unknown; return Array.isArray(v) ? v.filter((x): x is Finding => !!x && typeof (x as Finding).id === "string" && typeof (x as Finding).issue === "string") : []; } catch { return []; }
}

/** A bug report to copy and hand over, newest first. */
export function reportText(list: Finding[], version = ""): string {
  if (!list.length) return "I have not found anything wrong in your screenshots of Diablo.";
  const lines = [`Diablo bug report${version ? ` (app ${version})` : ""}: ${list.length} thing${list.length === 1 ? "" : "s"} found in the owner's screenshots.`, ""];
  list.forEach((f, i) => lines.push(`${i + 1}. [${f.severity}] ${f.issue}`, `   Where: ${f.where || "unknown"}. Screenshot: ${f.file}`, `   Likely cause: ${f.cause || "unknown"}`, `   Suggested fix: ${f.fix || "unknown"}`, ""));
  return lines.join("\n").trim();
}

/** Spoken commands. Returns what to do, or null. */
export function reviewCommand(text: string): "report" | "run" | "clear" | null {
  const t = String(text ?? "").trim().toLowerCase().replace(/[.!?]+$/, "");
  if (/^(?:show|give|send) me (?:my |the )?bug report$|^what did you find in my screenshots$|^(?:show )?(?:my |the )?(?:bug report|screenshot findings)$/.test(t)) return "report";
  if (/^(?:review|check|look at) my screenshots(?: now)?$|^review my screenshots of (?:yourself|diablo)$/.test(t)) return "run";
  if (/^(?:clear|delete|forget) (?:my |the )?(?:bug report|screenshot findings)$/.test(t)) return "clear";
  return null;
}
