'use strict';
// The PC is the always-on hub for what the phones learn (phrasings, corrections, routines). It keeps one merged copy and
// hands it back; the phones check everything again (shared/learn-pack.ts) before they accept it. Plain short words only.
const fs = require('fs');

const plain = (s, min, max) => typeof s === 'string' && s.length >= min && s.length <= max && /^[A-Za-z' ,?]+$/.test(s);
const routineKey = (name) => 'r-' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 26);

function clean(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const phrases = (Array.isArray(o.phrases) ? o.phrases.slice(0, 300) : []).filter((x) => x && typeof x.id === 'string' && x.id.length < 40 && plain(x.say, 4, 80) && x.say.trim().split(/\s+/).length >= 2).map((x) => ({ id: x.id, say: x.say.trim() }));
  const blocked = (Array.isArray(o.blocked) ? o.blocked.slice(0, 100) : []).filter((k) => typeof k === 'string' && k.length > 0 && k.length < 200);
  const routines = (Array.isArray(o.routines) ? o.routines.slice(0, 30) : []).filter((r) => r && typeof r.name === 'string' && /^[A-Za-z0-9' ]{3,60}$/.test(r.name) && Array.isArray(r.steps) && r.steps.length >= 2 && r.steps.length <= 10 && r.steps.every((s) => plain(s, 3, 120)))
    .map((r) => ({ name: r.name.trim(), steps: r.steps.slice(), keys: Array.isArray(r.keys) ? r.keys.filter((k) => typeof k === 'string' && k.length < 40).slice(0, 10) : [], at: Number(r.at) || 0, ...(typeof r.minute === 'number' ? { minute: r.minute } : {}) }));
  const gone = (Array.isArray(o.gone) ? o.gone.slice(0, 60) : []).filter((g) => typeof g === 'string' && g.length > 0 && g.length < 40);
  return { v: 1, at: Number(o.at) || 0, phrases, blocked, routines, gone };
}

function merge(mine, inc) {
  const per = {};
  const key = (s) => s.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  const seen = new Set(mine.phrases.map((p) => p.id + '|' + key(p.say)));
  const phrases = mine.phrases.slice();
  for (const p of mine.phrases) per[p.id] = (per[p.id] || 0) + 1;
  for (const p of inc.phrases) { const k = p.id + '|' + key(p.say); if (seen.has(k) || (per[p.id] || 0) >= 10) continue; seen.add(k); per[p.id] = (per[p.id] || 0) + 1; phrases.push(p); }
  const blocked = mine.blocked.slice();
  for (const b of inc.blocked) if (!blocked.includes(b)) blocked.push(b);
  const gone = Array.from(new Set(mine.gone.concat(inc.gone))).slice(-60);
  const routines = mine.routines.filter((r) => !inc.gone.includes(routineKey(r.name)));
  const names = new Set(routines.map((r) => routineKey(r.name)));
  const steps = new Set(routines.map((r) => r.keys.join('>')).filter(Boolean));
  for (const r of inc.routines) {
    const k = routineKey(r.name); const sk = r.keys.join('>');
    if (names.has(k) || (sk && steps.has(sk)) || gone.includes(k)) continue;
    names.add(k); if (sk) steps.add(sk); routines.push(r);
  }
  return { v: 1, at: Math.max(mine.at, inc.at), phrases: phrases.slice(-300), blocked: blocked.slice(-100), routines: routines.slice(-20), gone };
}

function createPack(file) {
  let pack = clean({});
  try { pack = clean(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) { /* first run */ }
  const save = () => { try { fs.writeFileSync(file, JSON.stringify(pack)); } catch (e) { /* best effort */ } };
  return {
    /** Merge what a phone sent; true when the PC's copy grew. */
    receive(raw) {
      const inc = clean(raw);
      const next = merge(pack, inc);
      const changed = JSON.stringify([next.phrases, next.blocked, next.routines, next.gone]) !== JSON.stringify([pack.phrases, pack.blocked, pack.routines, pack.gone]);
      pack = next;
      if (changed) save();
      return changed;
    },
    get: () => pack,
    has: () => pack.phrases.length + pack.blocked.length + pack.routines.length + pack.gone.length > 0,
  };
}

module.exports = { createPack, clean, merge, routineKey };
