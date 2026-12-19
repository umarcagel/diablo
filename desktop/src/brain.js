'use strict';
// Diablo's knowledge on the PC: it keeps and relays what the phones have learned (the phones check everything again
// before they accept it). Mirrors shared/brain/knowledge.ts; test/brain.check.js pins the two together.
const fs = require('fs');
const path = require('path');

const STOP = new Set(('a an the is are was were be been am do does did can could would should will shall may might must to of in on at for from with by about as into than then so if or and but not no yes it its this that these those there here what whats which who whom whose how why when where please tell me us you your yours diablo hey ok okay explain give show need want know like just also very really some any more most much many one ones thing things way ways').split(' '));
const stem = (w) => {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && w.endsWith('es')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  return w;
};
function tokens(text) {
  const words = String(text == null ? '' : text).toLowerCase().replace(/[^a-z0-9\s.]/g, ' ').replace(/(\d)\.(?=\d)/g, '$1#').replace(/\./g, ' ').replace(/#/g, '.').split(/\s+/).filter(Boolean);
  const out = [];
  for (const w of words) { if (STOP.has(w)) continue; out.push(/^\d/.test(w) ? w : stem(w)); }
  return Array.from(new Set(out)).sort();
}
const normalize = (q) => String(q == null ? '' : q).toLowerCase().replace(/\s+/g, ' ').replace(/[?!.]+$/g, '').trim();
function factId(q) {
  const t = tokens(q).join(' ');
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return 'f' + (h >>> 0).toString(36) + t.length.toString(36);
}
function agreeScore(a, b) {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  const sb = new Set(tb);
  return ta.filter((x) => sb.has(x)).length / Math.min(ta.length, tb.length);
}
function luhn(d) { let s = 0, dbl = false; for (let i = d.length - 1; i >= 0; i--) { let n = d.charCodeAt(i) - 48; if (dbl) { n *= 2; if (n > 9) n -= 9; } s += n; dbl = !dbl; } return s % 10 === 0; }
function hasCard(t) { for (const m of t.matchAll(/(?:\d[ -]?){13,19}/g)) { const d = m[0].replace(/\D/g, ''); if (d.length >= 13 && d.length <= 19 && luhn(d)) return true; } return false; }
const SECRET_WORD = /\b(?:pin|passcode|password|passwd|pwd|cvv|cvc|otp|one[- ]time (?:code|password)|verification code|security code|login code|2fa|token|api[- ]?key|secret|bvn|nin|ssn|iban|account number|routing number|card number|sort code)\b/i;
const KEY_SHAPES = [/\b(?:sk|pk|rk|gsk|ghp|gho|xox[abp])[-_][A-Za-z0-9_-]{16,}\b/, /\bAIza[0-9A-Za-z_-]{30,}\b/, /\bAKIA[0-9A-Z]{12,}\b/, /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/, /\b[A-Fa-f0-9]{32,}\b/, /\b[A-Za-z0-9+/]{40,}={0,2}\b/, /\b0x[a-fA-F0-9]{40}\b/, /\b(?:bc1|tb1)[a-z0-9]{25,62}\b/i];
const CONTACT = [/[\w.+-]+@[\w-]+\.[\w.-]+/, /(?:\+|\b00)\d[\d ()-]{8,}\d/, /\b0\d{9,10}\b/, /\b\d{9,}\b/];
function isPrivate(text) {
  const t = String(text == null ? '' : text);
  if (!t) return false;
  if (hasCard(t) || /https?:\/\/\S*[?&](?:token|key|secret|auth|sig|password)=\S+/i.test(t) || /\b(?:seed phrase|secret phrase|recovery phrase|mnemonic|private key|wallet address)\b/i.test(t)) return true;
  if (KEY_SHAPES.some((r) => r.test(t)) || CONTACT.some((r) => r.test(t))) return true;
  return SECRET_WORD.test(t) && /(?:\b(?:is|are|was|=|:)\s*|\s)[^\s]*\d[^\s]*/i.test(t) && /\b(?:is|are|was|=|:)/i.test(t);
}
const PERSONAL = /\b(?:i|i'm|i've|i'll|i'd|me|my|mine|myself|we|our|ours|us)\b/i;
const STALE = /\b(?:today|tonight|tomorrow|yesterday|now|right now|currently|current|latest|newest|recent|recently|breaking|news|forecast|price|prices|cost of|score|scores|stock|stocks|exchange rate|rate of|who is the (?:president|prime minister|ceo|governor|leader)|this (?:week|month|year|morning|evening)|next (?:week|month|year)|last (?:week|month|year)|20[2-9]\d)\b/i;
function isGeneral(q, a) {
  q = String(q == null ? '' : q);
  if (isPrivate(q) || isPrivate(a || '')) return false;
  const asked = q.replace(/\b(?:how|what|where|when|why)\s+(?:do|can|should|could|would|will)\s+(?:i|we)\b/gi, 'how to').replace(/\bhow\s+(?:i|we)\s+(?:can|could|should)\b/gi, 'how to');
  if (PERSONAL.test(asked) || STALE.test(asked)) return false;
  return !/\b(?:alarm|reminder|remind me|note|task|notes|tasks|file|files|folder|photo|photos|contact|contacts|message|messages|sms|call|battery|storage)\b.*\b(?:set|add|delete|remove|open|send|read|show|find|move|copy|rename|create|cancel)\b/i.test(q);
}
const REFUSAL = /\b(?:i (?:can't|cannot|can not|don't|do not|am unable|'m unable|'m not able|am not able)|as an ai|i do not have access|i don't have access|unable to (?:browse|access)|my knowledge cutoff|i'm sorry|i apologi[sz]e|error|try again|rate limit)\b/i;
const goodAnswer = (a) => { const t = String(a == null ? '' : a).trim(); return t.length >= 20 && t.length <= 1500 && !REFUSAL.test(t.slice(0, 160)) && !isPrivate(t); };
function statusOf(f) {
  if (f.bad >= 2 && f.bad > f.good) return 'disputed';
  if (f.conflict > f.agree + 1) return 'disputed';
  if (f.by.includes('user')) return 'confirmed';
  if (new Set(f.by).size >= 2 && f.agree >= 1 && f.conflict <= f.agree) return 'confirmed';
  if (f.good >= 3 && f.bad === 0) return 'confirmed';
  return 'tentative';
}
const DAY = 86400000;
function prune(facts, now, cap) {
  now = now || Date.now(); cap = cap || 3000;
  let out = facts.filter((f) => !(f.status === 'disputed' && now - f.updated > 14 * DAY) && !(f.status === 'tentative' && f.uses === 0 && now - f.updated > 60 * DAY));
  if (out.length > cap) {
    const v = (f) => (f.status === 'confirmed' ? 100 : f.status === 'tentative' ? 10 : 0) + f.uses * 2 + f.good - f.bad * 3 + (now - f.updated < 7 * DAY ? 5 : 0);
    out = out.slice().sort((a, b) => v(b) - v(a)).slice(0, cap);
  }
  return out;
}
function mergeFacts(local, incoming, now) {
  now = now || Date.now();
  const byId = new Map(local.map((f) => [f.id, f]));
  let added = 0, changed = 0;
  for (const raw of incoming) {
    if (!raw || typeof raw.id !== 'string' || typeof raw.q !== 'string' || typeof raw.a !== 'string') continue;
    if (!isGeneral(raw.q, raw.a) || !goodAnswer(raw.a)) continue;
    const have = byId.get(raw.id);
    const n = (x) => Math.max(0, Number(x) || 0);
    const inc = { id: raw.id, q: normalize(raw.q), a: raw.a.trim(), by: Array.isArray(raw.by) ? raw.by.map(String).slice(0, 4) : [], status: 'tentative', good: n(raw.good), bad: n(raw.bad), uses: n(raw.uses), agree: n(raw.agree), conflict: n(raw.conflict), created: Number(raw.created) || now, updated: Number(raw.updated) || now, lastUsed: Number(raw.lastUsed) || 0 };
    if (factId(inc.q) !== inc.id) continue;
    if (!have) { inc.status = statusOf(inc); byId.set(inc.id, inc); added++; continue; }
    const same = agreeScore(have.a, inc.a) >= 0.5;
    const by = Array.from(new Set([...have.by, ...inc.by])).slice(0, 4);
    const m = { ...have, by, good: Math.max(have.good, inc.good), bad: Math.max(have.bad, inc.bad), uses: Math.max(have.uses, inc.uses), agree: Math.max(have.agree, inc.agree), conflict: Math.max(have.conflict, inc.conflict), created: Math.min(have.created, inc.created), updated: Math.max(have.updated, inc.updated), lastUsed: Math.max(have.lastUsed, inc.lastUsed) };
    if (same && by.length > have.by.length) m.agree = Math.max(m.agree, by.length - 1);
    if (!same && by.length > have.by.length) m.conflict += 1;
    if (!same && inc.status === 'confirmed' && have.status !== 'confirmed') m.a = inc.a;
    m.status = statusOf(m);
    if (JSON.stringify(m) !== JSON.stringify(have)) changed++;
    byId.set(m.id, m);
  }
  return { facts: prune(Array.from(byId.values()), now), added, changed };
}
const shareable = (facts, limit) => facts.filter((f) => f.status !== 'disputed' && isGeneral(f.q, f.a)).sort((a, b) => b.updated - a.updated).slice(0, limit || 80);

function createBrain(file) {
  let facts = [];
  try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(v)) facts = v; } catch (e) { /* first run */ }
  const save = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(facts)); fs.renameSync(file + '.tmp', file); } catch (e) { /* best effort */ } };
  return {
    /** A message from a phone. Returns the facts to send back (when it asked for a reply). */
    receive(text) {
      let msg; try { msg = JSON.parse(String(text || '')); } catch (e) { return null; }
      if (!msg || !Array.isArray(msg.facts)) return null;
      const m = mergeFacts(facts, msg.facts.slice(0, 200));
      if (m.added || m.changed) { facts = m.facts; save(); }
      return msg.reply ? JSON.stringify({ reply: false, facts: shareable(facts, 80) }) : null;
    },
    count() { return facts.length; },
    confirmed() { return facts.filter((f) => f.status === 'confirmed').length; },
    all() { return facts; },
  };
}
module.exports = { createBrain, mergeFacts, shareable, factId, tokens, isGeneral, isPrivate };
