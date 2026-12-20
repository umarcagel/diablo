'use strict';
// Diablo's own local AI engine, the pure parts: what this PC can run, which model fits, which one to use for a question.
const CATALOG = require('./models.json');

const GB = 1024;
/** Processors that almost never have the AVX instructions local AI engines like (Pentium, Celeron, Atom, before the newest ones). */
function oldCpu(model) {
  const m = String(model || '');
  if (/\bN(?:100|200|300|95|97|305)\b/.test(m)) return false; // the newest Intel N-series have AVX2
  return /pentium|celeron|atom/i.test(m) || /\b(?:core 2|phenom|athlon 64|e-?\d{3}\b)/i.test(m);
}

/** info: { cpuModel, cores, totalRamGB, freeRamGB, freeDiskGB, hdd } */
function pcCheck(info) {
  const i = info || {}; const reasons = []; let slow = 0; let poor = 0;
  const old = oldCpu(i.cpuModel);
  if (old) { reasons.push('The processor (' + (i.cpuModel || 'unknown') + ') is an older low-power type without the fast instructions local AI likes.'); slow++; }
  if (i.cores && i.cores <= 2) { reasons.push('Only ' + i.cores + ' processor cores.'); slow++; }
  if (i.totalRamGB && i.totalRamGB < 8) { reasons.push('Only ' + (Math.round(i.totalRamGB * 10) / 10) + ' GB of memory in total.'); slow++; }
  if (i.totalRamGB && i.totalRamGB < 4) poor++;
  if (i.freeRamGB != null && i.freeRamGB < 3) { reasons.push('Only about ' + (Math.round(i.freeRamGB * 10) / 10) + ' GB of memory is free right now.'); slow++; if (i.freeRamGB < 1.5) poor++; }
  if (i.hdd) { reasons.push('The disk is a hard disk, so models load slowly.'); slow++; }
  if (i.freeDiskGB != null && i.freeDiskGB < 3) { reasons.push('Less than 3 GB of free disk space.'); poor++; }
  if (old && (i.hdd || (i.freeRamGB != null && i.freeRamGB < 3))) poor++;
  const level = poor ? 'poor' : slow ? 'slow' : 'good';
  const headline = level === 'good' ? 'This PC should run a small local AI well.'
    : level === 'slow' ? 'This PC can run a small local AI, but it will be slow.'
    : 'This PC will probably not run a local AI properly, and downloading it will most likely be a waste of time. You can still download it if you want to try.';
  return { level, headline, reasons };
}

const needGB = (m) => Math.round((m.sizeMB / GB * 1.25 + 0.4) * 10) / 10;
/** How a model sits on this PC: good, tight (may be slow or swap), or too big. */
function fit(model, info) {
  const i = info || {}; const need = needGB(model);
  if (i.totalRamGB && need > i.totalRamGB * 0.85) return { level: 'too-big', need, note: 'Needs about ' + need + ' GB of memory; this PC has ' + (Math.round(i.totalRamGB * 10) / 10) + ' GB in total.' };
  if (i.freeRamGB != null && need > i.freeRamGB) return { level: 'tight', need, note: 'Needs about ' + need + ' GB; only about ' + (Math.round(i.freeRamGB * 10) / 10) + ' GB is free now. Close other programs first.' };
  return { level: 'good', need, note: 'Needs about ' + need + ' GB of memory.' };
}

/** The catalogue as the screen shows it: size, what it is, how it fits this PC, sorted with the best fits first. */
function describeCatalog(info, installedIds) {
  const rank = { good: 0, tight: 1, 'too-big': 2 };
  return CATALOG.map((m) => ({ ...m, installed: (installedIds || []).includes(m.id), fit: fit(m, info) }))
    .sort((a, b) => rank[a.fit.level] - rank[b.fit.level] || a.sizeMB - b.sizeMB);
}

const HARD = /\b(?:code|explain|why|compare|essay|step by step|steps|translate|summari[sz]e|write|plan|analy[sz]e|difference|reason)\b/i;
/** Short and simple questions go to the smallest installed model, hard ones to the biggest that fits the free memory. */
function pickModel(question, installed, info) {
  const list = (installed || []).slice().sort((a, b) => a.sizeMB - b.sizeMB);
  if (!list.length) return null; if (list.length === 1) return list[0];
  const q = String(question || ''); const words = q.trim().split(/\s+/).filter(Boolean).length;
  const hard = words > 30 || HARD.test(q) || (q.match(/\n/g) || []).length > 2;
  const free = info && info.freeRamGB != null ? info.freeRamGB : 99;
  const fits = list.filter((m) => needGB(m) <= free * 1.1);
  const pool = fits.length ? fits : [list[0]];
  return hard ? pool[pool.length - 1] : pool[0];
}

const SYSTEM = "You are Diablo, a friendly assistant. Answer clearly and briefly in plain words.";
module.exports = { CATALOG, pcCheck, fit, describeCatalog, pickModel, needGB, oldCpu, SYSTEM };
