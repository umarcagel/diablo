import { relevance } from "./search";

/** One open task by exact id or by best unambiguous title match; null if none or several tie. */
export function findOpenTask<T extends { id: string; title: string }>(open: T[], idOrWords: string): T | null {
  const q = idOrWords.trim();
  const byId = open.find((t) => t.id === q);
  if (byId) return byId;
  const scored = open.map((t) => ({ t, s: relevance(t.title, q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  if (!scored.length) return null;
  const best = scored.filter((x) => x.s === scored[0].s);
  return best.length === 1 ? best[0].t : null;
}
