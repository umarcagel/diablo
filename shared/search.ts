/**
 * Forgiving text search for memories and notes: ignores case and plurals/endings, understands
 * word beginnings, tolerates a small typo, and favours exact phrases. Pure, no dependencies.
 */

const STOP = new Set([
  "the", "and", "for", "are", "but", "not", "you", "your", "with", "what", "did", "was", "were", "have", "has",
  "about", "that", "this", "from", "tell", "say", "said", "who", "when", "where", "how", "can", "could", "would",
  "do", "does", "is", "it", "me", "my", "of", "to", "in", "on", "at", "an", "or", "if", "so", "be", "i",
]);

export function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.length > 4 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`;
  else if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith("es")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  return w;
}

export function searchTokens(s: string, dropStop = true): string[] {
  return s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && (!dropStop || !STOP.has(w)))
    .map(stem);
}

/** True when a and b differ by at most one inserted, deleted, replaced or swapped letter. */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
}

/** Relevance of `text` to `query`: 0 means no match. */
export function relevance(text: string, query: string): number {
  const q = searchTokens(query);
  if (!q.length) return 0;
  const t = searchTokens(text, false);
  if (!t.length) return 0;
  let score = 0;
  for (const w of q) {
    if (t.includes(w)) score += 3;
    else if (w.length >= 3 && t.some((x) => x.startsWith(w) || (x.length >= 4 && w.startsWith(x)))) score += 2;
    else if (w.length >= 5 && t.some((x) => x.length >= 5 && withinOneEdit(w, x))) score += 1.5;
  }
  if (score > 0 && q.length > 1 && text.toLowerCase().includes(query.trim().toLowerCase())) score += 3;
  return score;
}
