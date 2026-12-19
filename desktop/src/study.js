'use strict';
// The PC studies for Diablo: every 6 hours it re-checks single-source answers with a different AI provider and learns
// general topics, then shares the result with the phones. Only general questions are ever sent.
const fs = require('fs');
const path = require('path');
const { planStudy } = require('./brain');
const curriculum = require('./curriculum.json');

const EVERY = 6 * 60 * 60 * 1000;
const BUDGET = 12;
const prompt = (q) => 'Answer in two to four plain sentences, factual and general, no greeting and no questions back: ' + q;

function createStudy({ file, brain, getKeys, ask, share, now }) {
  now = now || Date.now;
  let st = { last: 0, runs: 0, learned: 0, verified: 0, asked: 0, cursor: 0 };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (e) { /* first run */ }
  const save = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(st)); } catch (e) { /* best effort */ } };
  let running = false;
  async function run(force) {
    if (running || (!force && now() - st.last < EVERY)) return { ran: false };
    const keys = getKeys();
    if (!keys.length) return { ran: false };
    running = true;
    try {
      const ids = keys.map((k) => k.id);
      const jobs = planStudy(brain.facts(), st.cursor, ids, curriculum, BUDGET);
      let learned = 0; let verified = 0; let asked = 0;
      for (const j of jobs) {
        const pool = j.kind === 'verify' ? keys.filter((k) => !j.avoid.includes(k.id)) : [keys[(st.runs + asked) % keys.length]];
        if (!pool.length) continue;
        const r = await ask(pool, [{ role: 'user', content: prompt(j.q) }]);
        asked++;
        if (!r || !r.ok) break; // a limit or an outage: try again next session
        if (brain.learnFrom(j.q, r.text, String(r.provider || '').toLowerCase())) { if (j.kind === 'verify') verified++; else learned++; }
      }
      st = { ...st, last: now(), runs: st.runs + 1, learned: st.learned + learned, verified: st.verified + verified, asked: st.asked + asked, cursor: (st.cursor + jobs.filter((x) => x.kind === 'learn').length + 3) % curriculum.length };
      save();
      if (share) { try { await share(); } catch (e) { /* the phones get it next time */ } }
      return { ran: true, learned, verified };
    } finally { running = false; }
  }
  return { run, state: () => st };
}
module.exports = { createStudy, EVERY };
