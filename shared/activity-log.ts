/**
 * The activity log's rules, pure and unit tested: what an entry is, how entries are grouped by day, how to search them,
 * what each way of clearing keeps, and when Diablo should tell the person the log has grown too big.
 * Nothing is ever deleted except by an explicit clear.
 */
export type Cat = "file" | "note" | "task" | "alarm" | "backup" | "sync" | "device" | "ai" | "phone" | "other";
export type Act = { at: string; tool: string; where: "server" | "device"; ok: boolean; summary: string; cat?: Cat; who?: string; size?: number; v?: string; screen?: string };

export const DAY_MS = 86_400_000;
export const dayOf = (at: string | number | Date): string => new Date(at).toISOString().slice(0, 10);
export const isDay = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Cleans one entry (also bounds its text) so the log cannot grow from one huge line. */
export function cleanEntry(e: Partial<Act>, now = new Date()): Act | null {
  const summary = String(e.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!summary) return null;
  const at = e.at && !Number.isNaN(Date.parse(e.at)) ? new Date(e.at).toISOString() : now.toISOString();
  const out: Act = { at, tool: String(e.tool ?? "").slice(0, 60) || "diablo", where: e.where === "server" ? "server" : "device", ok: e.ok !== false, summary };
  if (e.cat) out.cat = e.cat;
  if (e.who) out.who = String(e.who).slice(0, 60);
  if (typeof e.size === "number" && e.size >= 0) out.size = Math.round(e.size);
  if (e.v) out.v = String(e.v).slice(0, 20);
  if (e.screen) out.screen = String(e.screen).slice(0, 40);
  return out;
}

// ---------------------------------------------------------------- the day index (so the size is known without reading everything)
export type DayInfo = { n: number; b: number };
export type DayIndex = Record<string, DayInfo>;
export const parseIndex = (raw: unknown): DayIndex => {
  const out: DayIndex = {};
  if (raw && typeof raw === "object") for (const [k, v] of Object.entries(raw as Record<string, DayInfo>)) if (isDay(k) && v && Number.isFinite(v.n) && Number.isFinite(v.b)) out[k] = { n: Math.max(0, v.n), b: Math.max(0, v.b) };
  return out;
};
export const daysNewestFirst = (idx: DayIndex): string[] => Object.keys(idx).sort().reverse();
export const totalBytes = (idx: DayIndex): number => Object.values(idx).reduce((a, d) => a + d.b, 0);
export const totalEntries = (idx: DayIndex): number => Object.values(idx).reduce((a, d) => a + d.n, 0);
/** Rough stored size of a day's entries. */
export const bytesOf = (list: Act[]): number => JSON.stringify(list).length;

// ---------------------------------------------------------------- search and filters
export const FILTERS = ["All", "Files", "Notes", "Alarms", "Failed"] as const;
export type Filter = (typeof FILTERS)[number];
export function matches(e: Act, query: string, filter: Filter): boolean {
  if (filter === "Failed" && e.ok) return false;
  if (filter === "Files" && e.cat !== "file") return false;
  if (filter === "Notes" && e.cat !== "note" && e.cat !== "task") return false;
  if (filter === "Alarms" && e.cat !== "alarm") return false;
  const q = query.trim().toLowerCase();
  return !q || `${e.summary} ${e.tool} ${e.who ?? ""}`.toLowerCase().includes(q);
}

// ---------------------------------------------------------------- clearing
export type ClearMode = { keepDays: number }; // keepDays 0 = clear everything
/** The days to remove: every day older than the newest `keepDays` calendar days (today counts as day one). */
export function daysToClear(days: string[], mode: ClearMode, now: number): string[] {
  if (mode.keepDays <= 0) return days.slice();
  const first = dayOf(now - (mode.keepDays - 1) * DAY_MS);
  return days.filter((d) => d < first);
}
/** "clear my activity", "clear activity except the last 7 days", "keep only the last 30 days of activity". */
export function parseClearCommand(text: string): ClearMode | null {
  const t = String(text ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  if (t.split(" ").length > 14 || !/\b(?:activity|activities)\b/.test(t)) return null;
  const n = /\b(\d{1,3}) days?\b/.exec(t)?.[1];
  const keep = n ? Math.min(365, Math.max(1, Number(n))) : /\bweek\b/.test(t) ? 7 : /\bmonth\b/.test(t) ? 30 : 0;
  if (/\b(?:keep|only)\b.*\blast\b/.test(t) || /\b(?:except|but)\b/.test(t) || /\bolder than\b/.test(t) || /\bleave\b.*\blast\b/.test(t)) return keep ? { keepDays: keep } : null;
  if (/^(?:please )?(?:clear|delete|erase|wipe|empty|remove)\b/.test(t) && /\b(?:all|everything|my|the)\b/.test(t) && !keep) return { keepDays: 0 };
  return null;
}
export const clearWords = (m: ClearMode): string => (m.keepDays <= 0 ? "all your activity" : `all activity except the last ${m.keepDays === 1 ? "day" : m.keepDays + " days"}`);

// ---------------------------------------------------------------- the size alert
export const BIG_BYTES = 20 * 1024 * 1024;
export const SLOW_MS = 1200;
export type AlertState = { at: number; bytes: number };
export type Alert = { reason: "big" | "slow"; text: string };
export const sizeText = (b: number): string => (b >= 1048576 ? `${(b / 1048576).toFixed(b >= 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** Should Diablo speak up now? Once when it first gets big, again after 3 days if still big, sooner if it keeps growing. Never twice in a day. */
export function alertFor(input: { bytes: number; loadMs: number; entries: number; last: AlertState | null; now: number }): Alert | null {
  const { bytes, loadMs, entries, last, now } = input;
  const reason = bytes >= BIG_BYTES ? "big" : loadMs >= SLOW_MS ? "slow" : null;
  if (!reason) return null;
  if (last) {
    const gap = now - last.at;
    if (gap < DAY_MS) return null;
    if (gap < 3 * DAY_MS && bytes < last.bytes * 1.5) return null;
  }
  const text = reason === "big"
    ? `My activity log has grown to ${sizeText(bytes)} (${entries.toLocaleString("en-US")} entries). It is safe, but it takes space on your phone.`
    : `My activity log is getting slow to open (${sizeText(bytes)}, ${entries.toLocaleString("en-US")} entries), and it can slow me down.`;
  return { reason, text: `${text} Do you want me to clear the old part? Say "clear activity except the last 7 days", "clear activity except the last 30 days", or "clear all activity". Nothing is removed unless you say so.` };
}

// ---------------------------------------------------------------- the send list: what changed since last look
export type QSeen = Record<string, { title: string; pid: string; size: number; state: string; tries: number }>;
export type QNow = { id: string; pid: string; title: string; size: number; state: string; tries: number };
export type QEvent = { kind: "sent" | "failed" | "gone"; title: string; pid: string; size: number };

/** Compares the send list with what was seen last time. An item that left the list without being cancelled by the person was delivered. */
export function diffQueue(prev: QSeen, now: QNow[], cancelled: string[] = []): { events: QEvent[]; next: QSeen } {
  const events: QEvent[] = [];
  const next: QSeen = {};
  const here = new Set(now.map((q) => q.id));
  for (const q of now) {
    const was = prev[q.id];
    if (q.state === "failed" && (!was || was.state !== "failed" || q.tries > was.tries)) events.push({ kind: "failed", title: q.title, pid: q.pid, size: q.size });
    next[q.id] = { title: q.title, pid: q.pid, size: q.size, state: q.state, tries: q.tries };
  }
  for (const [id, w] of Object.entries(prev)) if (!here.has(id)) events.push({ kind: cancelled.includes(id) ? "gone" : "sent", title: w.title, pid: w.pid, size: w.size });
  return { events, next };
}

export const sizeWords = (n: number): string => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 0 ? `${Math.max(1, Math.round(n / 1024))} KB` : "");
export const withSize = (name: string, size: number): string => (size > 0 ? `${name} (${sizeWords(size)})` : name);
