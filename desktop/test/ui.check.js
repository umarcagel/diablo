'use strict';
// Click-through of every screen with a pretend backend. Skipped when Playwright is not installed.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
let chromium = null; try { chromium = require('playwright').chromium; } catch (e) { /* skip */ }

test('navigation: every page goes back exactly one step', { skip: !chromium && 'playwright not installed' }, async () => {
  const b = await chromium.launch(); const pg = await b.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
  await pg.addInitScript(() => {
    const st = { version: '1.5.0', receiveDir: 'C:\\Diablo', sort: true, autoStart: true, hasKeys: false, roots: [], recent: [], packaged: true, firewall: false, update: { state: 'current' }, activity: [{ dir: 'in', name: 'a.mp4', size: 5e6, from: 'Phone', ok: true, path: 'x', speed: 12.5 }], phones: [{ pid: 'p1', name: 'Phone', waiting: 0, lastSeen: Date.now() }] };
    const files = { '': [{ n: 'DCIM', d: true, p: '/DCIM' }], '/DCIM': [{ n: 'Camera', d: true, p: '/DCIM/Camera' }], '/DCIM/Camera': [{ n: 'v.mp4', d: false, p: '/DCIM/Camera/v.mp4', s: 5 }] };
    window.diablo = new Proxy({ state: async () => st, check: async () => ({ ok: true, bat: 80 }), onBusy() {}, onRecent() {}, allowFirewall: async () => ({ ok: true, state: { ...st, firewall: true } }),
      list: async (pid, p) => ({ ok: true, entries: files[p] || [], path: p }), snap: async () => ({ ok: true, notes: [], tasks: [], alarms: [], off: false }), pathOf: () => '' }, { get: (t, k) => (k in t ? t[k] : async () => ({ ok: true })) });
  });
  await pg.goto('file://' + path.join(__dirname, '../src/ui/index.html'));
  const vis = async (id) => pg.locator('#' + id).isVisible();
  assert.ok(await vis('home'));
  assert.ok(await vis('fw'), 'firewall row shows when blocked');
  await pg.click('#askBtn'); assert.ok(await vis('chat')); await pg.click('#back'); assert.ok(await vis('home'));
  await pg.click('#askBtn'); await pg.keyboard.press('Escape'); assert.ok(await vis('home'), 'Esc goes back');
  await pg.click('[data-a=notes]'); assert.ok(await vis('notes')); await pg.click('#back'); assert.ok(await vis('home'));
  await pg.click('[data-a=look]'); assert.ok(await vis('browse'));
  assert.deepEqual(errs, []);
  await b.close();
});
