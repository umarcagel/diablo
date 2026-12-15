'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { compareVersions, parseVersion, createUpdates } = require('../src/updates');

const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
function make(over = {}) {
  const updater = over.updater === null ? null : Object.assign(new EventEmitter(), { checkForUpdates: over.check || (async () => ({})) });
  const calls = { install: 0, states: [] };
  const u = createUpdates({
    current: '1.7.0', updater, install: () => { calls.install++; }, onChange: (s) => calls.states.push(s.state),
    fetchText: over.feed || (async () => "version: 1.7.0\nfiles:\n"), watchdogMs: over.watchdog || 60000,
  });
  return { u, updater, calls };
}

test('version numbers compare like numbers', () => {
  assert.equal(compareVersions('1.10.0', '1.9.0'), 1);
  assert.equal(compareVersions('1.7.0', '1.7.0'), 0);
  assert.equal(compareVersions('1.6.9', '1.7.0'), -1);
  assert.equal(parseVersion("version: 1.8.0\nfiles:\n  - url: x"), '1.8.0');
  assert.equal(parseVersion('nothing'), '');
});

test('pressing the button: found, downloads with progress, installs by itself', async () => {
  const { u, updater, calls } = make();
  u.installNow();
  assert.equal(u.get().state, 'checking');
  await wait();
  updater.emit('update-available', { version: '1.8.0' });
  updater.emit('download-progress', { percent: 42.4, bytesPerSecond: 3e6 });
  assert.deepEqual([u.get().state, u.get().percent, u.get().version], ['downloading', 42, '1.8.0']);
  updater.emit('update-downloaded', { version: '1.8.0' });
  assert.equal(u.get().state, 'ready');
  assert.equal(calls.install, 1);
});

test('the quiet hourly check downloads but waits for you', async () => {
  const { u, updater, calls } = make();
  u.check();
  await wait();
  updater.emit('update-available', { version: '1.8.0' });
  updater.emit('update-downloaded', { version: '1.8.0' });
  assert.equal(calls.install, 0);
  assert.equal(u.get().state, 'ready');
  u.installNow();
  assert.equal(calls.install, 1);
});

test('"Update now" while it is still downloading installs as soon as it is ready', async () => {
  const { u, updater, calls } = make();
  u.check();
  await wait();
  updater.emit('update-available', { version: '1.8.0' });
  u.installNow();
  assert.equal(calls.install, 0);
  updater.emit('update-downloaded', { version: '1.8.0' });
  assert.equal(calls.install, 1);
});

test('nothing new: says so', async () => {
  const { u, updater } = make();
  u.check();
  await wait();
  updater.emit('update-not-available', {});
  await wait();
  assert.equal(u.get().state, 'current');
});

test('never says "up to date" when the page lists a newer version', async () => {
  const { u, updater } = make({ feed: async () => 'version: 1.9.0\n' });
  u.check();
  await wait();
  updater.emit('update-not-available', {});
  await wait();
  assert.deepEqual([u.get().state, u.get().version], ['failed', '1.9.0']);
});

test('updater error + newer version on the page: failed with the reason and a way to download', async () => {
  const { u } = make({ check: async () => { throw new Error('sha512 checksum mismatch'); }, feed: async () => 'version: 1.8.0\n' });
  u.check();
  await wait(50);
  assert.equal(u.get().state, 'failed');
  assert.equal(u.get().version, '1.8.0');
  assert.match(u.get().error, /checksum/);
});

test('no internet: a plain error, not "up to date"', async () => {
  const { u } = make({ check: async () => { throw new Error('getaddrinfo ENOTFOUND github.com'); }, feed: async () => { throw new Error('ENOTFOUND'); } });
  u.check();
  await wait(50);
  assert.equal(u.get().state, 'error');
  assert.match(u.get().error, /internet/i);
});

test('running from source (no updater) still reports a newer version', async () => {
  const { u } = make({ updater: null, feed: async () => 'version: 2.0.0\n' });
  u.check();
  await wait(50);
  assert.deepEqual([u.get().state, u.get().version], ['failed', '2.0.0']);
});

test('a silent updater does not leave "Checking…" forever', async () => {
  const { u } = make({ watchdog: 40, check: () => new Promise(() => {}), feed: async () => 'version: 1.7.0\n' });
  u.check();
  await wait(120);
  assert.notEqual(u.get().state, 'checking');
});
