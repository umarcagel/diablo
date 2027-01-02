/**
 * The issues report: what went wrong on one day, counted from the activity log and written so it can be pasted straight to Claude.
 * Made by code, not by an AI. Nothing private goes in: quoted names and paths are blanked, and only tool names, counts and times are kept.
 */
import type { Act } from "./activity-log";

export type IssueContext = { version: string; android: string; phone: string; dayLabel: string };
export type Issue = { line: string; count: number; first: string; last: string; before: string; screen: string; version: string };

const BAD = /\b(failed|fail|error|could not|couldn't|cannot|can't|crash|crashed|timed out|time out|cut off|not ready|refused|denied|unreadable|corrupt|no app|stuck)\b/i;
const norm = (s: string): string => String(s ?? "").toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();

/** One problem line with anything private blanked: quoted text, paths, long numbers. */
export function cleanLine(summary: string): string {
  return String(summary ?? "")
    .replace(/[“"][^”"]*[”"]/g, "“…”")
    .replace(/\b(key|token|bearer|secret|password)[=:\s]+\S+/gi, "$1 …")
    .replace(/(?:\/[\w .()-]+){2,}/g, "/…")
    .replace(/\b\d{6,}\b/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

const hhmm = (at: string): string => { const d = new Date(at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const isPerf = (e: Act): boolean => e.tool === "smoothness";
export const isProblem = (e: Act): boolean => !isPerf(e) && (e.ok === false || (BAD.test(e.summary) && e.tool !== "video-fit"));

const CUT = /^(Receiving|Sending) (.+?) (?:from|to) .+ stopped after /;

/** Transfers that were cut off but finished later (the same file shows up as received or sent afterwards): a pause, not a problem. */
export function resumedTransfers(entries: readonly Act[]): Set<Act> {
  const out = new Set<Act>();
  const sorted = [...entries].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  sorted.forEach((e, i) => {
    const m = CUT.exec(e.summary);
    if (!m) return;
    const done = `${m[1] === "Receiving" ? "Received" : "Sent"} ${m[2]} (`;
    if (sorted.slice(i + 1).some((x) => x.tool === e.tool && x.ok !== false && x.summary.startsWith(done))) out.add(e);
  });
  return out;
}

/** Problems grouped by tool and wording (digits ignored), most repeated first. */
export function groupIssues(entries: readonly Act[]): Issue[] {
  const paused = resumedTransfers(entries);
  const sorted = [...entries].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const map = new Map<string, Issue & { key: string }>();
  sorted.forEach((e, i) => {
    if (!isProblem(e) || paused.has(e)) return;
    const line = cleanLine(e.summary);
    const key = `${e.tool}|${norm(line).replace(/\d+/g, "#")}`;
    const g = map.get(key);
    if (g) { g.count++; g.last = hhmm(e.at); if (e.v && e.v !== g.version && !g.version.includes(e.v)) g.version += `, ${e.v}`; return; }
    const prev = sorted.slice(0, i).reverse().find((x) => x.tool !== e.tool && !isProblem(x));
    map.set(key, { key, line: `${e.tool}: ${line}`, count: 1, first: hhmm(e.at), last: hhmm(e.at), before: prev ? prev.tool : "", screen: e.screen ?? "", version: e.v ?? "" });
  });
  return [...map.values()].sort((a, b) => b.count - a.count).map(({ key: _k, ...rest }) => rest);
}

const WRONG = /\b(marked wrong|you changed|that was wrong|not what i asked|corrected)\b/i;

/** Starts, slowest start and unclean endings, counted from the log. "" when there is nothing to say. */
export function stabilityLine(entries: readonly Act[]): string {
  const starts = entries.filter((e) => e.tool === "startup").map((e) => Number(/^Ready in (\d+) ms/.exec(e.summary)?.[1])).filter((n) => n > 0).sort((a, b) => a - b);
  const unclean = entries.filter((e) => e.tool === "stability").length;
  const crashes = entries.filter((e) => e.tool === "crash").length;
  if (!starts.length && !unclean && !crashes) return "";
  const parts: string[] = [];
  if (starts.length) parts.push(`${starts.length} start${starts.length === 1 ? "" : "s"}, usual ${starts[Math.floor(starts.length / 2)]} ms, slowest ${starts[starts.length - 1]} ms`);
  parts.push(`${crashes} error${crashes === 1 ? "" : "s"} caught`);
  if (unclean) parts.push(`${unclean} time${unclean === 1 ? "" : "s"} it did not close cleanly`);
  return `SPEED AND STABILITY: ${parts.join(" · ")}.`;
}

export function buildIssues(entries: readonly Act[], ctx: IssueContext): { text: string; problems: number } {
  const issues = groupIssues(entries);
  const total = issues.reduce((n, i) => n + i.count, 0);
  const perf = entries.filter(isPerf).map((e) => cleanLine(e.summary));
  const wrong = entries.filter((e) => !isPerf(e) && WRONG.test(e.summary)).length;
  const fine = entries.filter((e) => !isProblem(e) && !isPerf(e)).length;
  const head = `Diablo issues report · ${ctx.dayLabel}\nDiablo ${ctx.version} · Android ${ctx.android} · ${ctx.phone}`;
  const stab = stabilityLine(entries);
  if (!total && !perf.length && !wrong) return { text: `${head}\n\nNo problems. ${fine} things ran fine.${stab ? `\n\n${stab}` : ""}`, problems: 0 };
  const resumed = resumedTransfers(entries).size;
  const lines: string[] = [head, "", `${total} problem${total === 1 ? "" : "s"}${issues.length ? `, ${issues.length} different` : ""}${issues[0] && issues[0].count > 1 ? `; the most repeated happened ${issues[0].count} times` : ""}.`];
  if (issues.length) {
    lines.push("", "PROBLEMS (most repeated first)");
    issues.forEach((i, n) => lines.push(`${n + 1}. ${i.line} — ${i.count}×, ${i.first}${i.last !== i.first ? `–${i.last}` : ""}${i.screen ? `, screen: ${i.screen}` : ""}${i.version ? `, version ${i.version}` : ""}${i.before ? `, just after: ${i.before}` : ""}`));
  }
  if (stab) lines.push("", stab);
  if (perf.length) { lines.push("", "SLOW MOMENTS"); perf.forEach((p) => lines.push(`- ${p}`)); }
  if (wrong) lines.push("", `TOLD WRONG: ${wrong} time${wrong === 1 ? "" : "s"} you said Diablo got something wrong.`);
  if (resumed) lines.push("", `Not problems: ${resumed} file transfer${resumed === 1 ? " was" : "s were"} cut off, carried on and finished.`);
  lines.push("", `What worked: ${fine} things ran fine.`, "", "For Claude: fix the problems above, most repeated first. Do not change anything else.");
  return { text: lines.join("\n"), problems: total + perf.length + wrong };
}

export type IssuesCommand = { daysAgo: number };
/** "issues report", "problems report for today", "report of yesterday's issues". Not "daily summary". */
export function parseIssuesCommand(text: string): IssuesCommand | null {
  const t = norm(text);
  if (!t || t.split(" ").length > 10) return null;
  if (!/\b(issue|issues|problem|problems|bug|bugs|error|errors)\b/.test(t)) return null;
  if (!/\b(report|list|summary)\b/.test(t)) return null;
  const n = /\b(\d{1,2}) days? ago\b/.exec(t)?.[1];
  return { daysAgo: n ? Math.min(60, Number(n)) : /\btoday/.test(t) ? 0 : /\bday before\b/.test(t) ? 2 : 1 };
}
