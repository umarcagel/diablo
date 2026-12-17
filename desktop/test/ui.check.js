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
      list: async (pid, p) => ({ ok: true, entries: files[p] || [], path: p }), browse: async (pid, p) => ({ ok: true, entries: files[p] || [], path: p }), snap: async () => ({ ok: true, notes: [], tasks: [], alarms: [], off: false }), pathOf: () => '' }, { get: (t, k) => (k in t ? t[k] : async () => ({ ok: true })) });
  });
  await pg.goto('file://' + path.join(__dirname, '../src/ui/index.html'));
  const vis = async (id) => pg.locator('#' + id).isVisible();
  assert.ok(await vis('home'));
  assert.ok(await vis('fw'), 'firewall row shows when blocked');
  await pg.click('#askBtn'); assert.ok(await vis('chat')); await pg.click('#back'); assert.ok(await vis('home'));
  await pg.click('#askBtn'); await pg.keyboard.press('Escape'); assert.ok(await vis('home'), 'Esc goes back');
  await pg.click('[data-a=notes]'); assert.ok(await vis('notes')); await pg.click('#back'); assert.ok(await vis('home'));
  await pg.click('[data-a=look]'); assert.ok(await vis('browse'));
  assert.ok(!(await vis('topRef')), 'files page has its own refresh icon'); await pg.click('#back'); assert.ok(await vis('home'));
  assert.ok(await vis('topRef'), 'refresh icon on the home page');
  await pg.click('#askBtn'); assert.ok(!(await vis('topRef')), 'no refresh icon in the chat'); await pg.click('#back');
  await pg.keyboard.press('F5'); await pg.click('#topRef'); assert.ok(await vis('home'), 'refreshing keeps the page');
  assert.deepEqual(errs, []);
  await b.close();
});

test('PC peers get PC tiles, and the Explorer "Send to" page lists devices and goes back one step', { skip: !chromium && 'playwright not installed' }, async () => {
  const b = await chromium.launch(); const pg = await b.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
  await pg.addInitScript(() => {
    const st = { version: '1.8.0', receiveDir: 'C:\\Diablo', sort: true, autoStart: true, explorer: true, clipOff: false, hasKeys: false, roots: [], recent: [], packaged: true, firewall: true, update: { state: 'current' }, activity: [],
      phones: [{ pid: 'p1', name: 'Phone', kind: 'phone', waiting: 0 }, { pid: 'p2', name: 'Laptop', kind: 'pc', waiting: 0 }] };
    window.__sent = null;
    window.diablo = new Proxy({ state: async () => st, check: async () => ({ ok: true }), onBusy() {}, onRecent() {}, onSendTo: (cb) => { window.__sendto = cb; }, sendAll: async (f) => { window.__sent = ['all', f]; return { ok: true, sent: f.length }; }, sendPaths: async (pid, f) => { window.__sent = [pid, f]; return { ok: true, sent: f.length }; } }, { get: (t, k) => (k in t ? t[k] : async () => ({ ok: true })) });
  });
  await pg.goto('file://' + path.join(__dirname, '../src/ui/index.html'));
  const heads = await pg.locator('.phone-head').count(); assert.equal(heads, 2);
  assert.equal(await pg.locator('.group:has(.n:text("Laptop")) [data-a=ring]').count(), 0, 'no ring tile for a PC');
  assert.equal(await pg.locator('.group:has(.n:text("Laptop")) [data-a=notes]').count(), 0, 'no notes tile for a PC');
  assert.equal(await pg.locator('.group:has(.n:text("Phone")) [data-a=ring]').count(), 1);
  await pg.evaluate(() => window.__sendto(['C:\\Users\\me\\a.mp4', 'C:\\Users\\me\\b.pdf']));
  await pg.waitForSelector('#stBody .row');
  assert.ok(await pg.locator('#sendto').isVisible());
  assert.equal(await pg.locator('#stBody [data-i]').count(), 3, 'two devices and "All my devices"');
  await pg.click('#stBody [data-i=all]');
  await pg.waitForFunction(() => window.__sent);
  assert.equal(await pg.evaluate(() => window.__sent[0]), 'all');
  await pg.click('#back'); assert.ok(await pg.locator('#home').isVisible());
  assert.deepEqual(errs, []);
  await b.close();
});

test('Search and Protection pages open, show results and go back one step', { skip: !chromium && 'playwright not installed' }, async () => {
  const b = await chromium.launch(); const pg = await b.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
  await pg.addInitScript(() => {
    const st = { version: '1.9.0', receiveDir: 'C:\\Diablo', sort: true, autoStart: true, explorer: true, clipOff: false, hasKeys: false, roots: [], recent: [], packaged: true, firewall: true, update: { state: 'current' }, activity: [], phones: [], index: { at: 1, files: 1200, docs: 3, building: false }, report: { at: Date.now(), lines: ['No new files from your devices.'] } };
    window.diablo = new Proxy({ state: async () => st, onBusy() {}, onRecent() {}, searchFiles: async (q) => ({ ok: true, info: st.index, results: q ? [{ kind: 'file', name: 'invoice.txt', path: 'C:\\x\\invoice.txt', hit: 'name' }] : [] }), protection: async () => [{ id: 'av', ok: true, label: 'Windows Defender is on', hint: 'ok' }], pathOf: () => '' }, { get: (t, k) => (k in t ? t[k] : async () => ({})) });
  });
  await pg.goto('file://' + path.join(__dirname, '../src/ui/index.html'));
  assert.ok(await pg.locator('#repBox').isVisible(), 'morning report shows');
  await pg.click('#findBtn'); assert.ok(await pg.locator('#find').isVisible());
  await pg.fill('#fq', 'invoice'); await pg.waitForSelector('#fList .item');
  assert.ok((await pg.locator('#fList').innerText()).includes('invoice.txt'));
  await pg.click('#back'); assert.ok(await pg.locator('#home').isVisible());
  await pg.click('#secBtn'); await pg.waitForSelector('#sList .item'); assert.ok(await pg.locator('#secure').isVisible());
  await pg.keyboard.press('Escape'); assert.ok(await pg.locator('#home').isVisible());
  assert.deepEqual(errs, []);
  await b.close();
});

test('Phone files: grid by default with pictures, switch to list, menu has Open and Save a copy, folder download from a folder', { skip: !chromium && 'playwright not installed' }, async () => {
  const b = await chromium.launch(); const pg = await b.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
  await pg.addInitScript(() => {
    const st = { version: '1.11.0', receiveDir: 'C:\\Diablo', sort: true, autoStart: true, explorer: true, hasKeys: false, roots: [], recent: [], packaged: true, firewall: true, update: { state: 'current' }, activity: [], phones: [{ pid: 'p1', name: 'A13', kind: 'phone', waiting: 0, lastSeen: 0, online: true }] };
    window.__calls = [];
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    window.diablo = new Proxy({ state: async () => st, check: async () => ({ ok: true, bat: 50 }), browse: async () => ({ ok: true, path: '/sdcard/DCIM', entries: [{ n: 'Camera', d: true, s: 0, p: '/sdcard/DCIM/Camera' }, { n: 'a.jpg', d: false, s: 2048, p: '/sdcard/DCIM/a.jpg' }, { n: 'doc.pdf', d: false, s: 10, p: '/sdcard/DCIM/doc.pdf' }] }), thumb: async () => png,
      openRemote: async (...a) => { window.__calls.push(['open', ...a]); return { ok: true, how: 'your default app' }; }, downloadFolder: async (...a) => { window.__calls.push(['folder', ...a]); return { ok: true, files: 3, skipped: 0 }; }, onBusy() {}, onRecent() {}, onPresence() {}, onFolderProgress() {} }, { get: (t, k) => (k in t ? t[k] : async () => ({})) });
  });
  await pg.goto('file://' + path.join(__dirname, '../src/ui/index.html'));
  await pg.click('[data-a="look"]');
  await pg.waitForSelector('#bList .cell'); assert.equal(await pg.locator('#bList .cell').count(), 3, 'grid is the default');
  await pg.waitForSelector('#bList .cell img', { timeout: 3000 });
  await pg.click('#bView'); await pg.waitForSelector('#bList .item'); assert.equal(await pg.locator('#bList .cell').count(), 0);
  await pg.click('#bView'); await pg.waitForSelector('#bList .cell');
  await pg.locator('#bList .cell').nth(1).locator('.more').click();
  const txt = await pg.locator('#ctx').innerText(); assert.ok(/Open with your app/.test(txt) && /Save a copy/.test(txt));
  await pg.click('#ctx button:first-child'); await pg.waitForFunction(() => window.__calls.some((c) => c[0] === 'open'));
  await pg.locator('#bList .cell').nth(0).locator('.more').click(); assert.ok(/Download folder/.test(await pg.locator('#ctx').innerText()));
  await pg.click('#ctx button:nth-child(2)'); await pg.waitForFunction(() => window.__calls.some((c) => c[0] === 'folder'));
  assert.deepEqual(errs, []);
  await b.close();
});
