'use strict';
// The PC's daily summary: a short, plain look at yesterday, counted from the PC's activity log. No AI, nothing leaves the PC.
const NOON = 12;
const DAY_MS = 86400000;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const startOf = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const dayStart = (now, daysAgo) => { const d = startOf(now); d.setDate(d.getDate() - daysAgo); return d; };
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dayLabel = (d) => DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));
const isoDay = (t) => new Date(t).toISOString().slice(0, 10);
function bytes(n) { n = Number(n) || 0; if (n < 1024) return n + ' B'; if (n < 1048576) return Math.round(n / 1024) + ' KB'; if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB'; return (n / 1073741824).toFixed(1) + ' GB'; }

/** True when today's summary (about yesterday) is ready (past noon) and has not been dealt with yet. */
function summaryDue(lastSeen, now) { const d = new Date(now); return d.getHours() >= NOON && lastSeen !== ymd(d); }

/** Every entry of one local calendar day, oldest first. `log` is the activity log from activitylog.js. */
function entriesOn(log, day) {
  const a = startOf(day.getTime()).getTime();
  const b = startOf(a + DAY_MS + 12 * 3600000).getTime(); // next midnight, also on 23 or 25 hour days
  const days = new Set([isoDay(a - DAY_MS), isoDay(a), isoDay(b), isoDay(b + DAY_MS)]);
  const out = [];
  for (const d of days) for (const e of log.day(d)) { const t = Number(e.at); if (t >= a && t < b) out.push(e); }
  return out.sort((x, y) => x.at - y.at);
}

/** @param entries every entry of that day; @param earlier entry counts of earlier days that had entries */
function buildReport(entries, day, earlier = []) {
  const label = dayLabel(day); const total = entries.length; const failed = entries.filter((e) => e.ok === false).length;
  const lines = [];
  const files = entries.filter((e) => e.cat === 'file');
  const got = files.filter((e) => e.dir === 'in' && e.ok); const sent = files.filter((e) => e.dir !== 'in' && e.ok); const lost = files.filter((e) => !e.ok);
  const sum = (l) => l.reduce((a, e) => a + (Number(e.size) || 0), 0);
  const bits = [];
  if (got.length) bits.push(plural(got.length, 'file') + ' received' + (sum(got) ? ' (' + bytes(sum(got)) + ')' : ''));
  if (sent.length) bits.push(plural(sent.length, 'file') + ' sent' + (sum(sent) ? ' (' + bytes(sum(sent)) + ')' : ''));
  if (lost.length) bits.push(lost.length + ' did not finish');
  const who = [...new Set(files.map((e) => e.dir === 'in' ? e.from : e.to).filter(Boolean))].slice(0, 3);
  if (bits.length) lines.push('Files: ' + bits.join(', ') + (who.length ? '. Devices: ' + who.join(', ') : '') + '.');
  const events = entries.filter((e) => e.cat === 'event');
  const night = events.filter((e) => /night shift|videos? on the phone|safely on the PC/i.test(e.summary || ''));
  if (night.length) lines.push('Night shift: ' + night[0].summary.replace(/\.$/, '') + (night.length > 1 ? ' (' + plural(night.length - 1, 'more note') + ' in the log)' : '') + '.');
  const ran = events.filter((e) => /^Ran on this PC/.test(e.summary || '')).length;
  if (ran) lines.push('Things done on this PC for you: ' + ran + '.');
  const pairs = events.filter((e) => /^Paired with a phone/.test(e.summary || '')).length;
  const removed = events.filter((e) => /^Removed /.test(e.summary || '')).length;
  if (pairs || removed) lines.push('Devices: ' + [pairs ? plural(pairs, 'pairing') : '', removed ? plural(removed, 'device removed', 'devices removed') : ''].filter(Boolean).join(', ') + '.');
  const cleared = events.filter((e) => /^Cleared /.test(e.summary || '')).length;
  if (cleared) lines.push('The activity log was cleared ' + plural(cleared, 'time') + '.');
  const bad = entries.filter((e) => e.ok === false);
  const problems = [];
  if (bad.length) {
    const groups = new Map();
    for (const e of bad) { const k = e.cat === 'file' ? 'File transfers' : e.cat === 'event' && /night shift/i.test(e.summary || '') ? 'Night shift' : 'Other'; groups.set(k, (groups.get(k) || 0) + 1); }
    for (const [k, n] of [...groups].sort((a, b) => b[1] - a[1])) problems.push(k + ' ' + n);
  }
  const usual = earlier.length ? earlier.reduce((a, b) => a + b, 0) / earlier.length : 0;
  const busy = usual >= 10 && total > usual * 1.5 ? ' That is busier than usual (about ' + Math.round(usual) + ' on a normal day).' : usual >= 10 && total < usual * 0.5 ? ' That is quieter than usual (about ' + Math.round(usual) + ' on a normal day).' : '';
  const head = total ? label + ': ' + plural(total, 'thing') + ' logged, ' + (failed ? failed + ' did not work' : 'nothing went wrong') + '.' + busy : label + ': nothing was logged. The PC may have been off, or Diablo was not running.';
  return { day: ymd(day), label, total, failed, lines: [head, ...lines, ...(problems.length ? ['Problems: ' + problems.join('; ') + '.'] : [])] };
}

/** Yesterday's summary (or an earlier day with daysAgo), counted from the log. */
function summaryFor(log, now, daysAgo = 1) {
  const day = dayStart(now, daysAgo);
  const earlier = [];
  for (let i = daysAgo + 1; i <= daysAgo + 7; i++) { const n = entriesOn(log, dayStart(now, i)).length; if (n) earlier.push(n); }
  return buildReport(entriesOn(log, day), day, earlier);
}

/** "daily summary", "yesterday's summary", "what happened yesterday". */
function isDailyAsk(text) {
  const t = String(text || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.split(' ').length > 10) return false;
  return /\b(daily|yesterdays?) (summary|report|recap)\b/.test(t) || /^(show |give me |tell me )?(the |my )?(daily )?(summary|recap) of yesterday$/.test(t) || /\bwhat happened yesterday\b/.test(t) || /\bsummary of yesterday\b/.test(t);
}


// ---- the issues report: yesterday's problems from the activity log and the PC's error log, ready to paste to Claude.
const BAD = /\b(failed|fail|error|could not|couldn't|cannot|can't|crash|crashed|timed out|refused|denied|unreadable|corrupt)\b/i;
function cleanLine(s) {
  return String(s || '').replace(/[“"][^”"]*[”"]/g, '“…”').replace(/\b(key|token|bearer|secret|password)[=:\s]+\S+/gi, '$1 …').replace(/(?:[A-Za-z]:)?(?:[\\/][\w .()-]+){2,}/g, '…').replace(/\b\d{6,}\b/g, '#').replace(/\s+/g, ' ').trim().slice(0, 160);
}
const hhmm = (t) => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
/** Lines of diablo-pc.log that belong to one local day: "ISO where: message" (stack lines are skipped). */
function errorsOn(logText, day) {
  const a = startOf(day.getTime()).getTime(); const b = startOf(a + DAY_MS + 12 * 3600000).getTime(); const out = [];
  for (const line of String(logText || '').split(/\r?\n/)) {
    const m = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z) ([^:]{1,60}): (.*)$/.exec(line); if (!m) continue;
    const t = Date.parse(m[1]); if (!(t >= a && t < b)) continue;
    out.push({ at: t, cat: 'error', ok: false, summary: m[2] + ': ' + m[3] });
  }
  return out;
}
/** @param entries activity entries of the day; @param errors errorsOn(...) of the same day; @param ctx { version, os, pc, label } */
function buildIssues(entries, errors, ctx) {
  const all = [...entries.filter((e) => e.ok === false || (BAD.test(e.summary || '') && e.cat !== 'event')), ...errors].sort((x, y) => x.at - y.at);
  const groups = new Map();
  for (const e of all) {
    const line = (e.cat ? e.cat + ': ' : '') + cleanLine(e.summary); const key = line.toLowerCase().replace(/\d+/g, '#');
    const g = groups.get(key); if (g) { g.count++; g.last = hhmm(e.at); } else groups.set(key, { line, count: 1, first: hhmm(e.at), last: hhmm(e.at) });
  }
  const list = [...groups.values()].sort((a, b) => b.count - a.count);
  const fine = entries.length - entries.filter((e) => e.ok === false).length;
  const head = 'Diablo PC issues report · ' + ctx.label + '\nDiablo PC ' + ctx.version + ' · ' + ctx.os + ' · ' + ctx.pc;
  if (!list.length) return { text: head + '\n\nNo problems. ' + fine + ' things ran fine.', problems: 0 };
  const lines = [head, '', all.length + ' problem' + (all.length === 1 ? '' : 's') + ', ' + list.length + ' different.', '', 'PROBLEMS (most repeated first)'];
  list.forEach((g, i) => lines.push((i + 1) + '. ' + g.line + ' — ' + g.count + '×, ' + g.first + (g.last !== g.first ? '–' + g.last : '')));
  lines.push('', 'What worked: ' + fine + ' things ran fine.', '', 'For Claude: fix the problems above, most repeated first. Do not change anything else.');
  return { text: lines.join('\n'), problems: all.length };
}
/** "issues report", "problems report for today", "report of yesterday's issues". Not "daily summary". */
function isIssuesAsk(text) {
  const t = String(text || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.split(' ').length > 10) return null;
  if (!/\b(issue|issues|problem|problems|bug|bugs|error|errors)\b/.test(t) || !/\b(report|list|summary)\b/.test(t)) return null;
  return { daysAgo: /\btoday/.test(t) ? 0 : 1 };
}

module.exports = { dayLabel, buildIssues, errorsOn, isIssuesAsk, cleanLine, NOON, summaryDue, entriesOn, buildReport, summaryFor, isDailyAsk, dayStart, ymd, bytes };
