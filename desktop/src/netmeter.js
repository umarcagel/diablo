'use strict';
// Internet data meter for the PC: counts everything this PC sends and receives, per day.
// Reads the Windows byte counters (netstat -e) every few seconds; tiny CPU use.
const fs = require('fs');
const { execFile } = require('child_process');

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

function parseNetstat(text) {
  // Locale-proof: the first line with two big numbers is "Bytes  received  sent".
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^\s*\S+\s+(\d+)\s+(\d+)\s*$/.exec(line);
    if (m) return { rx: Number(m[1]), tx: Number(m[2]) };
  }
  return null;
}
function fmtBytes(n) {
  n = Math.max(0, Number(n) || 0);
  if (n < 1024) return Math.round(n) + ' B';
  if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
}
function sumDays(days, from, to) {
  let d = 0, u = 0;
  for (const k of Object.keys(days)) if (k >= from && k <= to) { d += days[k][0]; u += days[k][1]; }
  return { down: d, up: u, total: d + u };
}
function planPeriodStart(plan, now) {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  if (plan.period === 'day') return d;
  if (plan.period === 'week') { d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }
  const day = Math.min(28, Math.max(1, plan.day || 1));
  if (d.getDate() < day) d.setMonth(d.getMonth() - 1);
  d.setDate(day); return d;
}
function summary(data, now) {
  now = now || new Date();
  const back = (n) => { const d = new Date(now); d.setDate(d.getDate() - n); return ymd(d); };
  const today = ymd(now);
  const out = {
    today: sumDays(data.days, today, today), yesterday: sumDays(data.days, back(1), back(1)),
    d7: sumDays(data.days, back(6), today), d30: sumDays(data.days, back(29), today),
    m6: sumDays(data.days, back(182), today), y1: sumDays(data.days, back(364), today),
  };
  const n = Object.keys(data.days).filter((k) => k >= back(29) && data.days[k][0] + data.days[k][1] > 0).length;
  out.avg = n ? Math.round(out.d30.total / n) : 0;
  if (data.plan && data.plan.limit > 0) {
    const start = planPeriodStart(data.plan, now);
    const used = sumDays(data.days, ymd(start), today).total;
    const end = new Date(start);
    if (data.plan.period === 'day') end.setDate(end.getDate() + 1);
    else if (data.plan.period === 'week') end.setDate(end.getDate() + 7);
    else end.setMonth(end.getMonth() + 1);
    const total = Math.max(1, Math.round((end - start) / 864e5));
    const gone = Math.max(1, Math.round((new Date(today) - new Date(ymd(start))) / 864e5) + 1);
    out.plan = { limit: data.plan.limit, used, percent: Math.round(used * 100 / data.plan.limit),
      projected: Math.round(used / gone * total), daysLeft: Math.max(0, total - gone), period: data.plan.period };
    out.plan.willPass = out.plan.projected > data.plan.limit;
  }
  return out;
}

function createMeter(file, opts) {
  opts = opts || {};
  const read = opts.read || (() => new Promise((res) => {
    execFile('netstat', ['-e'], { windowsHide: true, timeout: 5000 }, (e, so) => res(e ? null : parseNetstat(so)));
  }));
  const nowFn = opts.now || (() => new Date());
  let data = { days: {}, plan: null, icon: false, alerted: '' };
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && j.days) data = Object.assign(data, j); } catch (e) { /* new */ }
  let last = null, lastT = 0, speed = { down: 0, up: 0 }, dirty = false, timer = null, flushT = null;

  function add(rx, tx) {
    const k = ymd(nowFn());
    const d = data.days[k] || (data.days[k] = [0, 0]);
    d[0] += rx; d[1] += tx; dirty = true;
  }
  async function tick() {
    const cur = await read(); if (!cur) return;
    const t = nowFn().getTime();
    if (last) {
      const rx = cur.rx >= last.rx ? cur.rx - last.rx : cur.rx;
      const tx = cur.tx >= last.tx ? cur.tx - last.tx : cur.tx;
      const dt = Math.max(0.5, (t - lastT) / 1000);
      speed = { down: rx / dt, up: tx / dt };
      if (rx || tx) add(rx, tx);
    }
    last = cur; lastT = t;
    if (opts.onTick) opts.onTick(speed);
  }
  function prune() {
    const keys = Object.keys(data.days).sort();
    while (keys.length > 400) delete data.days[keys.shift()];
  }
  function flush() {
    if (!dirty) return; dirty = false; prune();
    try { fs.writeFileSync(file, JSON.stringify(data)); } catch (e) { /* ignore */ }
  }
  function start(ms) {
    if (timer) return;
    tick(); timer = setInterval(() => tick(), ms || 3000);
    flushT = setInterval(flush, 60000);
  }
  function stop() { clearInterval(timer); clearInterval(flushT); timer = flushT = null; flush(); }
  return {
    start, stop, tick, flush, add,
    speed: () => speed,
    summary: () => summary(data, nowFn()),
    setPlan(p) {
      if (!p || !(p.limit > 0)) data.plan = null;
      else data.plan = { limit: Math.round(p.limit), period: ['day', 'week', 'month'].includes(p.period) ? p.period : 'month', day: Math.min(28, Math.max(1, Number(p.day) || 1)) };
      data.alerted = ''; dirty = true; flush();
    },
    setIcon(on) { data.icon = !!on; dirty = true; flush(); },
    iconOn: () => !!data.icon,
    alertDue() {
      const s = summary(data, nowFn()); if (!s.plan) return null;
      const lvl = s.plan.percent >= 100 ? 100 : s.plan.percent >= 80 ? 80 : 0;
      const key = ymd(planPeriodStart(data.plan, nowFn())) + ':' + lvl;
      if (!lvl || data.alerted === key) return null;
      data.alerted = key; dirty = true; flush();
      return { level: lvl, used: s.plan.used, limit: s.plan.limit };
    },
  };
}
module.exports = { createMeter, parseNetstat, fmtBytes, summary, ymd };
