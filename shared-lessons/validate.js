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

const PRIVATE = /\b(password|passwords|passcode|pin|card|account|bank|code|otp|secret|token|cvv|ssn|key|keys|login|private|address|phone number)\b/i;

// Learned phrasings: {id, say}. The app checks the id against its own list and re-tests the phrasing; here only the shape is checked.
function phraseOK(x) {
  return !!x && typeof x.id === 'string' && /^[a-z_]{2,30}$/.test(x.id) && typeof x.say === 'string' && x.say.length >= 4 && x.say.length <= 80
    && /^[A-Za-z' ,?]+$/.test(x.say) && x.say.trim().split(/\s+/).length >= 2 && !PRIVATE.test(x.say);
}
const phraseKey = (x) => x.id + '|' + x.say.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Skills: {name, say[], steps[]}. Shape and privacy only here; every phone runs the full skill rules and a trial before using one.
function skillOK(s) {
  if (!s || typeof s.name !== 'string' || !/^[A-Za-z0-9' ]{3,40}$/.test(s.name) || PRIVATE.test(s.name)) return false;
  if (!Array.isArray(s.say) || !s.say.length || s.say.length > 6 || !s.say.every(phraseTextOK)) return false;
  if (!Array.isArray(s.steps) || !s.steps.length || s.steps.length > 20) return false;
  const text = JSON.stringify(s);
  if (text.length > 4000 || /"web"|https?:|@|\\\\/.test(text) || PRIVATE.test(text.replace(/"(name|say|steps|do|if|then|else|var|op|value|repeat|set|to|add|by|stop|for)"/g, ''))) return false;
  return true;
}
function phraseTextOK(t) { return typeof t === 'string' && t.length >= 4 && t.length <= 80 && /^[A-Za-z' ,?]+$/.test(t) && !PRIVATE.test(t); }
const skillKey = (s) => s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 26);

function parseReport(body) {
  let j;
  try { j = JSON.parse(String(body || '').trim()); } catch (e) { return null; }
  if (!j || (j.v !== 1 && j.v !== 2) || typeof j.id !== 'string' || !/^[a-z0-9]{12,32}$/.test(j.id)) return null;
  const list = (a, max) => (Array.isArray(a) ? a.slice(0, max) : []);
  const lessons = [...new Set(list(j.lessons, MAX_PER_REPORT))].filter(validTemplate);
  const phrases = j.v === 2 ? list(j.phrases, 200).filter(phraseOK).map((x) => ({ id: x.id, say: x.say.trim() })) : [];
  const skills = j.v === 2 ? list(j.skills, 30).filter(skillOK).map((x) => ({ name: x.name.trim(), say: x.say, steps: x.steps, ...(typeof x.for === 'string' && /^[a-z]{2,20}$/.test(x.for) ? { for: x.for } : {}) })) : [];
  if (!lessons.length && !phrases.length && !skills.length) return null;
  return { id: j.id, lessons, phrases, skills };
}

// Adds new phrasings and skills to the shared lists (nothing blocked, nothing twice). Returns the new lists and what was added.
function collect(files, blocked, report) {
  const phrases = (files && files.phrases ? files.phrases : []).slice();
  const skills = (files && files.skills ? files.skills : []).slice();
  const addedP = []; const addedS = [];
  for (const x of report.phrases || []) {
    const k = phraseKey(x);
    if (blocked.includes('phrase:' + k) || phrases.some((p) => phraseKey(p) === k)) continue;
    phrases.push(x); addedP.push(x);
  }
  for (const x of report.skills || []) {
    const k = skillKey(x);
    if (blocked.includes('skill:s-' + k) || skills.some((p) => skillKey(p) === k)) continue;
    skills.push(x); addedS.push(x);
  }
  return { phrases, skills, addedP, addedS };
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

module.exports = { QUORUM, MAX_PER_REPORT, MAX_PER_INSTALL, MAX_LESSONS, validTemplate, parseReport, tally, collect, phraseOK, skillOK, phraseKey, skillKey };
