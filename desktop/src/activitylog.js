'use strict';
// The PC's activity log: every transfer and action, one small file per day, kept until the person clears it.
// Pure file work, no Electron, so it can be tested on its own.
const fs = require('fs');
const path = require('path');

const DAY_MS = 86400000;
const BIG_BYTES = 20 * 1024 * 1024;
const SLOW_MS = 1200;
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
const isDayFile = (f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f);

function createLog(dir, now = () => Date.now()) {
  const ensure = () => fs.mkdirSync(dir, { recursive: true });
  const files = () => { try { return fs.readdirSync(dir).filter(isDayFile).sort(); } catch (e) { return []; } };
  const readFile = (f) => {
    let text = ''; try { text = fs.readFileSync(path.join(dir, f), 'utf8'); } catch (e) { return []; }
    const out = []; for (const line of text.split('\n')) { if (!line) continue; try { out.push(JSON.parse(line)); } catch (e) { /* a torn last line is skipped, never fatal */ } }
    return out;
  };
  return {
    /** Adds one entry. Never throws: logging must not break what is being logged. */
    append(entry) {
      try {
        ensure();
        const at = Number(entry && entry.at) || now();
        const clean = { ...entry, at };
        if (typeof clean.summary === 'string') clean.summary = clean.summary.replace(/\s+/g, ' ').slice(0, 300);
        fs.appendFileSync(path.join(dir, dayOf(at) + '.jsonl'), '\n' + JSON.stringify(clean));
        return true;
      } catch (e) { return false; }
    },
    days: () => files().map((f) => f.slice(0, 10)).reverse(),
    day: (d) => readFile(d + '.jsonl'),
    /** The newest `n` entries, newest first. */
    recent(n) {
      const out = [];
      for (const f of files().reverse()) { const list = readFile(f).reverse(); out.push(...list); if (out.length >= n) break; }
      return out.slice(0, n);
    },
    /** Entries from the last `days` calendar days (today counts as one), newest first. */
    since(days, limit = 60) {
      const first = dayOf(now() - (days - 1) * DAY_MS);
      const out = [];
      for (const f of files().reverse()) { if (f.slice(0, 10) < first) break; out.push(...readFile(f).reverse()); }
      return { total: out.length, list: out.slice(0, limit) };
    },
    size() {
      let bytes = 0; let entries = 0; const fl = files();
      for (const f of fl) { try { bytes += fs.statSync(path.join(dir, f)).size; } catch (e) { /* gone */ } }
      for (const f of fl) { try { const t = fs.readFileSync(path.join(dir, f), 'utf8'); for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) === 10) entries++; } catch (e) { /* gone */ } }
      return { bytes, entries, days: fl.length };
    },
    /** How long the last 30 days take to read. */
    loadMs() { const t0 = Date.now(); const first = dayOf(now() - 29 * DAY_MS); for (const f of files()) if (f.slice(0, 10) >= first) readFile(f); return Date.now() - t0; },
    /** Removes every day older than the newest `keepDays` days (0 = all). Returns the number of entries removed. */
    clear(keepDays) {
      const first = keepDays > 0 ? dayOf(now() - (keepDays - 1) * DAY_MS) : '9999-99-99';
      let removed = 0;
      for (const f of files()) {
        if (f.slice(0, 10) >= first) continue;
        removed += readFile(f).length;
        try { fs.unlinkSync(path.join(dir, f)); } catch (e) { /* ignore */ }
      }
      return removed;
    },
  };
}

/** "clear activity except the last 7 days", "keep only the last 30 days of activity", "clear all activity". Returns { keep } or null. */
function parseClear(text) {
  const t = String(text || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.split(' ').length > 14 || !/\b(activity|activities)\b/.test(t)) return null;
  const n = /\b(\d{1,3}) days?\b/.exec(t); const keep = n ? Math.min(365, Math.max(1, Number(n[1]))) : /\bweek\b/.test(t) ? 7 : /\bmonth\b/.test(t) ? 30 : 0;
  if (/\b(keep|only)\b.*\blast\b/.test(t) || /\b(except|but)\b/.test(t) || /\bolder than\b/.test(t) || /\bleave\b.*\blast\b/.test(t)) return keep ? { keep } : null;
  if (/^(please )?(clear|delete|erase|wipe|empty|remove)\b/.test(t) && /\b(all|everything|my|the)\b/.test(t) && !keep) return { keep: 0 };
  return null;
}
/** "show activity", "show activity from yesterday", "show my activity for the last 3 days". Returns { days } or null. */
function parseShow(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/^(show|list|what is|whats)( me)?( my| the)? (activity|activity log)\b/.test(t) && !/^activity( log)?$/.test(t)) return null;
  if (/\byesterday\b/.test(t)) return { days: 2, from: 'yesterday' };
  const n = /\b(\d{1,3}) days?\b/.exec(t); if (n) return { days: Math.min(365, Math.max(1, Number(n[1]))) };
  if (/\bweek\b/.test(t)) return { days: 7 };
  return { days: 1 };
}
const words = (keep) => (keep <= 0 ? 'all your activity' : 'all activity except the last ' + (keep === 1 ? 'day' : keep + ' days'));
const sizeText = (b) => (b >= 1048576 ? (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

/** Same rule as the phone: once when it first gets big or slow, again after 3 days, sooner if it keeps growing, never twice in a day. */
function alertFor({ bytes, loadMs, entries, last, now }) {
  const reason = bytes >= BIG_BYTES ? 'big' : loadMs >= SLOW_MS ? 'slow' : null;
  if (!reason) return null;
  if (last) { const gap = now - last.at; if (gap < DAY_MS) return null; if (gap < 3 * DAY_MS && bytes < last.bytes * 1.5) return null; }
  const text = reason === 'big'
    ? 'The activity log on this PC has grown to ' + sizeText(bytes) + ' (' + entries.toLocaleString('en-US') + ' entries). It is safe, but it takes space.'
    : 'The activity log on this PC is getting slow to open (' + sizeText(bytes) + ', ' + entries.toLocaleString('en-US') + ' entries).';
  return { reason, text };
}

module.exports = { createLog, parseClear, parseShow, alertFor, words, sizeText, dayOf, BIG_BYTES, SLOW_MS, DAY_MS };
