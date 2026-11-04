/** Gentle, rare suggestions. Pure rules; lib/suggest.ts gathers the facts and shows at most one message. */
import { formatBytes } from "./phone-format";

export const SUGGEST_COOLDOWN_DAYS = 3;

export function storageSuggestion(freeBytes: number | undefined, totalBytes: number | undefined): string | null {
  if (!freeBytes || !totalBytes || totalBytes <= 0) return null;
  const pct = (freeBytes / totalBytes) * 100;
  if (pct >= 15 && freeBytes >= 3 * 1024 ** 3) return null;
  return `Your storage is almost full: ${formatBytes(freeBytes)} free of ${formatBytes(totalBytes)}. Want to review the clutter? Say “free up space” and I will show what is using it. Nothing is removed without your approval.`;
}

export function downloadsSuggestion(oldCount: number, oldBytes: number): string | null {
  if (oldCount < 5 || oldBytes < 300 * 1024 * 1024) return null;
  return `Your Downloads folder has ${oldCount} files (${formatBytes(oldBytes)}) you have not touched in 90 days. Say “remove old downloads” to review them first. They go to the recycle folder for 30 days.`;
}

export function canShow(last: Record<string, string>, key: string, now: number, days = SUGGEST_COOLDOWN_DAYS): boolean {
  const t = Date.parse(last[key] ?? "");
  return Number.isNaN(t) || now - t >= days * 86400000;
}
