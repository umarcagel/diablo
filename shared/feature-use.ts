/** Which screens of Diablo have not been opened for a long time, so a monthly note can remind you they exist. Pure. */
import type { UseEvent } from "./usage";

export const MONTH = 30 * 86_400_000;
type Feat = { title: string; covers: string[] };

/** Titles of features with a menu screen that was not opened in the last 30 days. Empty until the app has been used for 30 days. */
export function unusedFeatures(events: UseEvent[], list: readonly Feat[], now: number, max = 6): string[] {
  if (!events.length || now - Math.min(...events.map((e) => e.at)) < MONTH) return [];
  const recent = new Set(events.filter((e) => now - e.at < MONTH).map((e) => e.k));
  const out: string[] = [];
  for (const f of list) {
    const menus = f.covers.filter((c) => c.startsWith("menu:")).map((c) => c.slice(5));
    if (menus.length && !menus.some((m) => recent.has(m)) && !out.includes(f.title)) out.push(f.title);
  }
  return out.slice(0, max);
}

export const useNoteText = (titles: string[]): string => `A gentle reminder: you have not opened ${titles.join(", ")} for a month. They are all still there if you need them.`;
