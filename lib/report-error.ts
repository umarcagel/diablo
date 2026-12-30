import { errorLine, makeLimiter } from "../shared/error-report";
import { logActivity } from "./activity";

const allow = makeLimiter();

/** For a place that used to ignore an error. The error goes to the activity log (once per few minutes), and never breaks anything. */
export function reportError(where: string, e: unknown): void {
  try {
    const line = errorLine(where, e);
    if (!allow(line)) return;
    void logActivity({ tool: "error", summary: line, cat: "other", ok: false }).catch(() => undefined);
  } catch { /* the report itself must never break the app */ }
}
