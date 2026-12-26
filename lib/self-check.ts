/** Double-checks an AI answer before it is shown, and notes in the activity log (only the kind of slip, never the text) when it caught one. */
import { withChecks } from "../shared/self-check";
import { logActivity } from "./activity";

export function checkedAnswer(text: string, executed: readonly unknown[]): string {
  try {
    const r = withChecks(text, executed);
    for (const f of r.findings) void logActivity({ tool: "AI", cat: "ai", ok: false, summary: f.kind === "sum" ? "Self-check: the AI's answer had a wrong sum; a correction was added." : "Self-check: the AI said it did something but no action ran; a warning was added." });
    return r.text;
  } catch { return text; }
}
