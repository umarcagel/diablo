/** Turns an AI refusal about something Diablo can do into a pointer to the real feature, and notes it in the activity log. */
import { isRefusal, refusalFix } from "../shared/refusal";
import { FEATURES } from "../shared/features";
import { logActivity } from "./activity";

export function fixRefusal(request: string, reply: string): string | null {
  try {
    if (!isRefusal(reply)) return null;
    const fix = refusalFix(request, reply, FEATURES);
    // Only the feature name is written, never what was asked.
    void logActivity({ tool: "AI", cat: "ai", ok: !!fix, summary: fix ? `The AI said it could not do something that Diablo can do (${fix.feature.title}); the real feature was pointed out instead.` : "The AI said it could not do something and no Diablo feature matched." });
    return fix ? fix.text : null;
  } catch { return null; }
}
