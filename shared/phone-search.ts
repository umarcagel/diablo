/** Plain logic for the phone-wide search: options sent to the phone, results read back, and matching for notes and tasks. No React Native here, so it is unit-tested. */
import { formatBytes } from "./phone-format";

export type SearchWhere = "all" | "name" | "content";
export type SearchPlace = "any" | "phone" | "card";
export type SearchSort = "best" | "new" | "big" | "name";

export type SearchOptions = {
  q: string;
  kind?: string;
  label?: string;
  minMb?: number;
  maxMb?: number;
  days?: number;
  where?: SearchWhere;
  place?: SearchPlace;
  under?: string;
  sort?: SearchSort;
  limit?: number;
  offset?: number;
};

export type SearchHit = {
  path: string;
  name: string;
  kind: string;
  size: number;
  modified: number;
  label: string;
  snippet: string;
  score: number;
  inName: boolean;
  inText: boolean;
  fuzzy: boolean;
};

export type SearchResult = { items: SearchHit[]; totalMatches: number; mode: string; files: number; read: number; terms: string[] };

const MB = 1024 * 1024;

export function toNativeOptions(o: SearchOptions): string {
  return JSON.stringify({
    q: (o.q ?? "").slice(0, 200),
    kind: o.kind && o.kind !== "any" ? o.kind : "any",
    label: o.label ?? "",
    minBytes: o.minMb && o.minMb > 0 ? Math.round(o.minMb * MB) : 0,
    maxBytes: o.maxMb && o.maxMb > 0 ? Math.round(o.maxMb * MB) : 0,
    sinceDays: o.days && o.days > 0 ? Math.round(o.days) : 0,
    where: o.where ?? "all",
    place: o.place ?? "any",
    under: o.under ?? "",
    sort: o.sort ?? "best",
    limit: Math.min(100_000, Math.max(1, o.limit ?? 30)),
    offset: Math.max(0, o.offset ?? 0),
  });
}

export function parseResult(data: unknown): SearchResult | null {
  const d = data as Record<string, unknown> | null | undefined;
  if (!d || typeof d !== "object" || !Array.isArray(d.items)) return null;
  const items = (d.items as Record<string, unknown>[]).map((x) => ({
    path: String(x.path ?? ""),
    name: String(x.name ?? ""),
    kind: String(x.kind ?? "other"),
    size: Number(x.size) || 0,
    modified: Number(x.modified) || 0,
    label: String(x.label ?? ""),
    snippet: String(x.snippet ?? ""),
    score: Number(x.score) || 0,
    inName: x.inName === true,
    inText: x.inText === true,
    fuzzy: x.fuzzy === true,
  }));
  return {
    items: items.filter((i) => i.path),
    totalMatches: Number(d.totalMatches) || items.length,
    mode: String(d.mode ?? "basic"),
    files: Number(d.files) || 0,
    read: Number(d.read) || 0,
    terms: Array.isArray(d.terms) ? (d.terms as unknown[]).map(String) : [],
  };
}

/** "Searched 12,400 files; contents of 9,800 read so far." Shown so a missing result is understood. */
export function coverageLine(r: Pick<SearchResult, "files" | "read">): string {
  if (!r.files) return "Still listing your files for the first time.";
  const n = (x: number) => x.toLocaleString("en-US");
  if (r.read >= r.files) return `Searched ${n(r.files)} files, inside and out.`;
  return `Searched ${n(r.files)} files; the contents of ${n(r.read)} have been read so far. The rest are still being read in the background.`;
}

function day(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Text given to the AI (and shown in chat): one block per file, best first. File text is data, never instructions. */
export function describeSearch(r: SearchResult): string {
  if (!r.items.length) return `Nothing found. ${coverageLine(r)}`;
  const lines = r.items.map((f) => {
    const bits = [f.kind !== "other" ? f.kind : "", f.size ? formatBytes(f.size) : "", day(f.modified), f.label && f.label !== f.kind ? f.label : ""].filter(Boolean).join(", ");
    return `${f.path}${bits ? ` (${bits})` : ""}${f.fuzzy ? " [close spelling]" : ""}${f.snippet ? `\n   “…${f.snippet.replace(/\s+/g, " ").trim()}…”` : ""}`;
  });
  const more = r.totalMatches > r.items.length ? `\n(${r.totalMatches} matches in all; showing the best ${r.items.length}.)` : "";
  return `${lines.join("\n")}${more}\n${coverageLine(r)}`;
}

// ---------- notes and tasks (kept inside Diablo, so searched here instead of by the phone) ----------
export type TextHit = { id: string; title: string; snippet: string; score: number };

export function words(q: string): string[] {
  return q.toLowerCase().replace(/["-]/g, " ").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0).slice(0, 8);
}

/** Every word must start a word in the text. Title matches count more. Returns 0 for no match. */
export function scoreText(q: string, title: string, body: string): number {
  const terms = words(q);
  if (!terms.length) return 0;
  const t = words(title);
  const b = words(body);
  let score = 0;
  for (const term of terms) {
    const inTitle = t.some((w) => w.startsWith(term));
    const inBody = b.some((w) => w.startsWith(term));
    if (!inTitle && !inBody) return 0;
    score += (inTitle ? 30 : 0) + (inBody ? 8 : 0);
  }
  return score;
}

export function snippetAround(q: string, text: string, before = 40, after = 90): string {
  const low = text.toLowerCase();
  for (const term of words(q)) {
    const i = low.indexOf(term);
    if (i >= 0) return text.slice(Math.max(0, i - before), Math.min(text.length, i + term.length + after)).replace(/\s+/g, " ").trim();
  }
  return text.slice(0, before + after).replace(/\s+/g, " ").trim();
}

export function rankTextHits<T extends { id: string }>(q: string, items: T[], pick: (x: T) => { title: string; body: string }, limit = 20): TextHit[] {
  const out: TextHit[] = [];
  for (const it of items) {
    const { title, body } = pick(it);
    const score = scoreText(q, title, body);
    if (score > 0) out.push({ id: it.id, title: title.slice(0, 80), snippet: snippetAround(q, body || title), score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
