'use strict';
// Rules for a shared lesson. Used by the GitHub Action that collects lessons and (as a mirror in shared/lesson-share.ts)
// by the app. A lesson is only ever a way of SAYING "set an alarm for {time}"; it can carry no data of any person.
// Pioneering stage: no waiting for agreement and no volume limits. A lesson is shared as soon as one valid report arrives.
// Every Diablo still re-tests each lesson itself before using it, and blocked.json is the kill switch.
const QUORUM = 1; // separate Diablos needed before a lesson is shared (raise it when Diablo leaves testing)
const MAX_PER_REPORT = 200;
const MAX_PER_INSTALL = 1000000;
const MAX_LESSONS = 1000000;

function validTemplate(t) {
  if (typeof t !== 'string' || t.length < 6 || t.length > 90) return false;
  if (!/^[a-z' {}]+$/.test(t)) return false;
  if ((t.match(/\{time\}/g) || []).length !== 1) return false;
  if (t.replace('{time}', '').includes('{') || t.replace('{time}', '').includes('}')) return false;
  const words = t.replace('{time}', ' ').split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 14) return false;
  if (!/\b(alarm|wake|ring|buzz)\b/.test(t)) return false;
  if (/\b(password|pin|card|account|bank|code|otp|secret|token|cvv|ssn)\b/.test(t)) return false;
  return true;
}

function parseReport(body) {
  let j;
  try { j = JSON.parse(String(body || '').trim()); } catch (e) { return null; }
  if (!j || j.v !== 1 || typeof j.id !== 'string' || !/^[a-z0-9]{12,32}$/.test(j.id)) return null;
  if (!Array.isArray(j.lessons) || !j.lessons.length || j.lessons.length > MAX_PER_REPORT) return null;
  const lessons = [...new Set(j.lessons)].filter(validTemplate);
  return lessons.length ? { id: j.id, lessons } : null;
}

// votes: { _by: {installId: count}, lessons: {template: [installIds]} }. Returns the new state and any newly shared lessons.
function tally(state, shared, blocked, report) {
  const votes = state && state.lessons ? state : { _by: {}, lessons: {} };
  votes._by = votes._by || {};
  const out = { votes, shared: shared.slice(), added: [] };
  for (const t of report.lessons) {
    if ((votes._by[report.id] || 0) >= MAX_PER_INSTALL) break;
    const ids = votes.lessons[t] || [];
    if (ids.includes(report.id)) continue;
    ids.push(report.id);
    votes.lessons[t] = ids.slice(0, 30);
    votes._by[report.id] = (votes._by[report.id] || 0) + 1;
    if (ids.length >= QUORUM && !blocked.includes(t) && !out.shared.some((s) => s.t === t) && out.shared.length < MAX_LESSONS) {
      const item = { t, n: ids.length };
      out.shared.push(item); out.added.push(item);
    }
  }
  return out;
}

module.exports = { QUORUM, MAX_PER_REPORT, MAX_PER_INSTALL, MAX_LESSONS, validTemplate, parseReport, tally };
