'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdates, selectRelease, installerName, validateManifest } = require('../electron/updates.cjs');

const current = '0.1.0-alpha.2';
const next = '0.1.0-alpha.10';
const digest = Buffer.alloc(64, 42).toString('base64');
const file = { url: installerName(next), sha512: digest, size: 123 };
function release(version = next) {
  return {
    tag_name: 'v' + version,
    prerelease: version.includes('-'),
    body: 'New features',
    assets: ['latest.yml', installerName(version)].map((name) => ({ name, state: 'uploaded', size: 123 })),
  };
}
function fixture(options = {}) {
  const events = [],
    installs = [];
  const updater = Object.assign(new EventEmitter(), {
    installerPath: 'cached.exe',
    setFeedURL(config) {
      this.feed = config;
    },
    async checkForUpdates() {
      return { isUpdateAvailable: true, updateInfo: { version: next, files: [file] } };
    },
    async downloadUpdate() {
      this.emit('download-progress', { percent: 47.8 });
      return [this.installerPath];
    },
    quitAndInstall(...args) {
      installs.push(args);
    },
  });
  const updates = createUpdates({
    version: current,
    updater,
    notify: (info) => events.push(info),
    isMoving: () => false,
    fetch: async () => ({ ok: true, json: async () => [release()] }),
    hash: async () => digest,
    ...options,
  });
  return { updates, updater, events, installs };
}

test('choose the newest complete compatible release, including a transition to stable', () => {
  const all = [release('0.2.0-beta.1'), release('0.1.0'), release(), release('0.1.0-alpha.3')];
  assert.equal(selectRelease(all, current).version, '0.2.0-beta.1');
  assert.equal(selectRelease(all, '0.0.1').version, '0.1.0');
  assert.equal(selectRelease(all, '0.1.0'), undefined);
  assert.equal(selectRelease(all.slice(1), current).version, '0.1.0');
  assert.equal(selectRelease(all.slice(2), current).version, next);
  assert.equal(
    selectRelease(
      [
        { ...release(), draft: true },
        { ...release(), assets: [] },
        release('1.0.0/../wrong'),
        release(current),
        release('0.1.0-alpha.1'),
      ],
      current
    ),
    undefined
  );
  assert.equal(selectRelease([{ ...release('1.1.0'), prerelease: true }], '1.0.0'), undefined);
});

test('reject unexpected paths, packages, version, checksum, size and elevation', () => {
  const info = { version: next, files: [file] };
  for (const bad of [
    { version: current },
    { packages: {} },
    { files: [file, file] },
    ...[
      { url: 'https://example.org/setup.exe' },
      { sha512: '' },
      { size: 42 },
      { isAdminRightsRequired: true },
    ].map((mod) => ({ files: [{ ...file, ...mod }] })),
  ]) {
    assert.throws(() => validateManifest({ ...info, ...bad }, next, 123));
  }
});

test('manual download and explicit restart are separate, transfer blocks restart', async () => {
  let moving = true;
  const { updates, updater, events, installs } = fixture({ isMoving: () => moving });
  await Promise.all([updates.check(), updates.check()]);
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(updater.allowDowngrade, false);
  assert.equal(updater.feed.url, 'https://github.com/balimka/openvault-cs2/releases/download/v' + next + '/');
  assert.equal(updates.read().notes, 'New features');
  await updates.install();
  await Promise.all([updates.download(), updates.download(), updates.check()]);
  assert.deepEqual(
    events.map((x) => x.status),
    ['checking', 'available', 'downloading', 'downloading', 'ready']
  );
  assert.equal(events.at(-2).percent, 47);
  await updates.check();
  await updates.install();
  assert.match(updates.read().message, /transfer/);
  assert.deepEqual(installs, []);
  moving = false;
  await Promise.all([updates.install(), updates.install()]);
  assert.deepEqual(installs, [[true, true]]);
  updater.emit('error', Error('installer failed'));
  assert.equal(updates.read().status, 'error');
});

test('retry check after network failure and do not install a modified cached file', async () => {
  let ok = false;
  const { updates, installs } = fixture({
    fetch: async () => ({ ok, json: async () => [release()] }),
    hash: async () => 'wrong',
  });
  await updates.check();
  assert.equal(updates.read().status, 'error');
  ok = true;
  await updates.check();
  await updates.download();
  await updates.install();
  assert.equal(updates.read().status, 'error');
  assert.equal(installs.length, 0);
});

test('old ZIP and equal releases need no manifest and no download', async () => {
  const { updates, updater } = fixture({
    fetch: async () => ({ ok: true, json: async () => [release(current)] }),
  });
  await updates.check();
  assert.equal(updater.feed, undefined);
  assert.equal(updates.read().status, 'current');
  assert.ok(updates.read().checkedAt);
});

test('check on launch and every four hours until closed, even without Steam', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  let count = 0;
  const { updates } = fixture({
    fetch: async () => {
      count++;
      return { ok: false };
    },
  });
  updates.start();
  updates.start();
  t.mock.timers.tick(10000);
  await Promise.resolve();
  assert.equal(count, 1);
  t.mock.timers.tick(4 * 3600000);
  assert.equal(count, 2);
  updates.close();
  t.mock.timers.tick(4 * 3600000);
  assert.equal(count, 2);
});
