/** Find, replace and undo for the text editor: pure logic, tested in Node. */

/** Where `query` appears in `text`: the start of each match. Empty query or no match gives an empty list. */
export function findAll(text: string, query: string, matchCase = false): number[] {
  if (!query) return [];
  const hay = matchCase ? text : text.toLowerCase();
  const needle = matchCase ? query : query.toLowerCase();
  const out: number[] = [];
  let i = hay.indexOf(needle);
  while (i !== -1 && out.length < 5000) {
    out.push(i);
    i = hay.indexOf(needle, i + Math.max(1, needle.length));
  }
  return out;
}

/** The next match at or after `from`, wrapping round to the first. Null when there is none. */
export function nextMatch(matches: number[], from: number): number | null {
  if (!matches.length) return null;
  return matches.find((m) => m >= from) ?? matches[0];
}

export function replaceAt(text: string, at: number, length: number, withText: string): string {
  return text.slice(0, at) + withText + text.slice(at + length);
}

export function replaceAll(text: string, query: string, withText: string, matchCase = false): { text: string; count: number } {
  const matches = findAll(text, query, matchCase);
  if (!matches.length) return { text, count: 0 };
  let out = "";
  let last = 0;
  for (const m of matches) {
    out += text.slice(last, m) + withText;
    last = m + query.length;
  }
  return { text: out + text.slice(last), count: matches.length };
}

// ---- undo and redo ----

export type History = { past: string[]; future: string[] };
export const MAX_HISTORY = 1_000_000_000;
export const emptyHistory = (): History => ({ past: [], future: [] });

/** Remembers `previous` before it is replaced by a new text. A new edit clears what could have been redone. */
export function remember(h: History, previous: string, next: string): History {
  if (previous === next) return h;
  return { past: [...h.past, previous].slice(-MAX_HISTORY), future: [] };
}

export function undo(h: History, current: string): { history: History; text: string } | null {
  if (!h.past.length) return null;
  const text = h.past[h.past.length - 1];
  return { text, history: { past: h.past.slice(0, -1), future: [current, ...h.future].slice(0, MAX_HISTORY) } };
}

export function redo(h: History, current: string): { history: History; text: string } | null {
  if (!h.future.length) return null;
  const [text, ...rest] = h.future;
  return { text, history: { past: [...h.past, current].slice(-MAX_HISTORY), future: rest } };
}
