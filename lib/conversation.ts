import { logActivity } from "./activity";
import { rememberable, resolveFollowUp, type Last } from "../shared/followup";

/** What the last request was, kept in memory only for a few minutes so "and tomorrow?" makes sense. */
let last: Last | null = null;

/** Rewrites a follow-up into a full sentence (or returns the text unchanged), then remembers the result as the new last request. */
export function followUp(text: string, now = Date.now()): string {
  const full = resolveFollowUp(text, last, now);
  if (full) void logActivity({ tool: "conversation", cat: "other", summary: "Understood a follow-up from the request before it" });
  const out = full ?? text;
  if (rememberable(out)) last = { text: out, at: now };
  return out;
}
