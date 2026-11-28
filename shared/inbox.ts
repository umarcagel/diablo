/**
 * Inbox of suggestions: Diablo spots dates in notes and ASKS "Is this a task?".
 * It never creates a task on its own. Note text is untrusted data: we only look for dates.
 */
export type Suggestion = {
  id: string;
  noteId: string;
  noteTitle: string;
  snippet: string; // the line that contained the date
  dueDate: string; // YYYY-MM-DD
  why: string; // shown to the user
  status: "pending" | "accepted" | "dismissed";
  /** Where it was spotted. Missing means a note. */
  source?: "note" | "screenshot" | "file";
  taskId?: string; // set once accepted, so it can be undone
  createdAt: string;
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const p2 = (n: number) => String(n).padStart(2, "0");
const key = (y: number, m: number, d: number) => `${y}-${p2(m + 1)}-${p2(d)}`;

function valid(y: number, m: number, d: number): boolean {
  const x = new Date(y, m, d);
  return x.getFullYear() === y && x.getMonth() === m && x.getDate() === d;
}

/** Dates found in one line, as YYYY-MM-DD, never in the past (a year is guessed forward). */
export function datesInLine(line: string, now: Date): string[] {
  const out = new Set<string>();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const add = (y: number | null, m: number, d: number) => {
    let year = y ?? today.getFullYear();
    if (!valid(year, m, d)) return;
    if (y === null && new Date(year, m, d) < today) year += 1;
    if (!valid(year, m, d)) return;
    if (new Date(year, m, d) < today) return;
    out.add(key(year, m, d));
  };
  const t = line.toLowerCase();
  for (const m of t.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) add(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const names = MONTHS.map((x) => x.slice(0, 3)).join("|");
  const full = `(${MONTHS.join("|")}|${names})`;
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${full}\\b(?:,?\\s+(\\d{4}))?`, "g")))
    add(m[3] ? Number(m[3]) : null, MONTHS.findIndex((x) => x.startsWith(m[2].slice(0, 3))), Number(m[1]));
  for (const m of t.matchAll(new RegExp(`\\b${full}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, "g")))
    add(m[3] ? Number(m[3]) : null, MONTHS.findIndex((x) => x.startsWith(m[1].slice(0, 3))), Number(m[2]));
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) add(Number(m[3]), Number(m[2]) - 1, Number(m[1])); // day/month/year
  if (/\btomorrow\b/.test(t)) {
    const d = new Date(today.getTime() + 86_400_000);
    add(d.getFullYear(), d.getMonth(), d.getDate());
  }
  for (const m of t.matchAll(new RegExp(`\\b(?:on|by|before|this|next)?\\s*(${WEEKDAYS.join("|")})\\b`, "g"))) {
    const wd = WEEKDAYS.indexOf(m[1]);
    let diff = (wd - today.getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + diff);
    add(d.getFullYear(), d.getMonth(), d.getDate());
  }
  return [...out];
}

/** Does the line read like something to do rather than a history note? */
const ACTION = /\b(by|before|due|deadline|submit|pay|call|send|book|renew|meet|meeting|appointment|buy|finish|deliver|attend|return|collect|visit|remind)\b/i;

export function simpleHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function scanNote(note: { id: string; title?: string; text: string }, now: Date, source: "note" | "screenshot" | "file" = "note"): Suggestion[] {
  const out: Suggestion[] = [];
  const title = (note.title || note.text.split("\n")[0] || "Untitled").slice(0, 80);
  const lines = `${note.title ?? ""}\n${note.text}`.split("\n").map((l) => l.trim()).filter(Boolean);
  for (const line of lines.slice(0, 200)) {
    if (!ACTION.test(line)) continue;
    const dates = datesInLine(line, now);
    if (!dates.length) continue;
    const snippet = line.slice(0, 160);
    out.push({
      id: `sg-${simpleHash(note.id + "|" + snippet + "|" + dates[0])}`,
      noteId: note.id,
      noteTitle: title,
      snippet,
      dueDate: dates[0],
      why:
        source === "screenshot"
          ? `Found in a screenshot (${title}): it mentions ${dates[0]}.`
          : source === "file"
            ? `Found in the file “${title}” on your phone: it mentions ${dates[0]}.`
            : `Found in your note “${title}”: it mentions ${dates[0]}.`,
      source,
      status: "pending",
      createdAt: now.toISOString(),
    });
  }
  return out.slice(0, 5);
}

/** Merge fresh scan results into the stored list: nothing already seen is shown again. Drops stale pending ones. */
export function mergeSuggestions(stored: Suggestion[], fresh: Suggestion[], now: Date): Suggestion[] {
  const seen = new Set(stored.map((s) => s.id));
  const keep = stored.filter((s) => s.status !== "pending" || s.dueDate >= key(now.getFullYear(), now.getMonth(), now.getDate()));
  return [...keep, ...fresh.filter((f) => !seen.has(f.id))].slice(-200);
}
