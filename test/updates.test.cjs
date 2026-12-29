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

test('local previews never offer the base release or an older preview', () => {
  const version = '0.1.0-alpha.5.preview.5';
  const old = [release('0.1.0-alpha.5'), release('0.1.0-alpha.5.preview.4'), release(version)];
  assert.equal(selectRelease(old, version), undefined);
  assert.equal(selectRelease([...old, release('0.1.0-alpha.6')], version).version, '0.1.0-alpha.6');
});

test('public 0.1.x releases upgrade alpha and local preview builds without opting stable users into previews', () => {
  const first = release('0.1.0');
  for (const installed of ['0.1.0-alpha.5', '0.1.0-alpha.5.preview.6', '0.1.0-preview.7']) {
    assert.equal(selectRelease([first], installed).version, '0.1.0');
  }
  const patch = release('0.1.1');
  const preview = release('0.1.2-preview.1');
  assert.equal(selectRelease([first, preview, patch], '0.1.0').version, '0.1.1');
  assert.equal(selectRelease([first, preview, patch], '0.1.1'), undefined);
  assert.equal(selectRelease([release('0.1.9'), release('0.1.10')], '0.1.8').version, '0.1.10');
});

test('automatic downloads persist across launches, check on startup and wait for an explicit restart', async t => {
  const fs = require('node:fs');
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'vault-pref-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const first = fixture({ dir });
  assert.equal(first.updates.read().automatic, false);
  assert.throws(() => first.updates.setAutomatic('true'));
  await first.updates.check();
  await first.updates.setAutomatic(true);
  assert.equal(first.updates.read().status, 'ready');
  first.updates.close();
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { updates, installs, events } = fixture({ dir });
  assert.equal(updates.read().automatic, true);
  updates.start();
  t.mock.timers.tick(10001);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(updates.read().status, 'ready');
  assert.equal(events.filter(x => x.status === 'ready').length, 1);
  assert.deepEqual(installs, []);
  await updates.setAutomatic(false);
  updates.close();
  assert.equal(fixture({ dir }).updates.read().automatic, false);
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

test('renamed repository keeps the legacy installer name and fixed download origin', async () => {
  const entry = release();
  entry.assets[1].browser_download_url = 'https://example.org/repacked.exe';
  let request;
  const { updates, updater } = fixture({
    fetch: async (url) => {
      request = url;
      return { ok: true, json: async () => [entry] };
    },
  });
  await updates.check();
  assert.equal(request, 'https://api.github.com/repos/balimka/openskinvault/releases?per_page=100');
  assert.equal(updater.feed.url, 'https://github.com/balimka/openskinvault/releases/download/v' + next + '/');
  assert.equal(file.url, 'OpenVault-CS2-Setup-' + next + '-x64.exe');
});

test('manual download and explicit restart are separate, transfer blocks restart', async () => {
  let moving = true;
  const { updates, updater, events, installs } = fixture({ isMoving: () => moving });
  await Promise.all([updates.check(), updates.check()]);
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(updater.allowDowngrade, false);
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

test('only the matching architecture and update files qualify for each platform', () => {
  const linuxName = 'OpenVault-CS2-' + next + '-linux-x86_64.AppImage';
  const macName = 'OpenVault-CS2-' + next + '-mac-arm64.dmg';
  const entry = release();
  const candidates = [entry];
  const linux = () => selectRelease(candidates, current, 'linux');
  const mac = (arch) => selectRelease(candidates, current, 'darwin', arch);
  assert.equal(linux(), undefined);
  entry.assets.push({ name: linuxName, size: 123, state: 'uploaded' });
  assert.equal(linux(), undefined);
  entry.assets.push({ name: 'latest-linux.yml', size: 123, state: 'uploaded' });
  assert.equal(linux().name, linuxName);
  validateManifest({ version: next, files: [{ ...file, url: linuxName }] }, next, 123, 'linux');
  assert.throws(() => validateManifest({ version: next, files: [file] }, next, 123, 'linux'));
  const disk = { name: macName, size: 123, state: 'uploaded' };
  entry.assets.push(disk);
  assert.equal(mac('arm64'), undefined);
  disk.digest = 'sha256:' + 'a'.repeat(64);
  assert.equal(mac('arm64').name, macName);
  assert.equal(mac('x64'), undefined);
  assert.equal(selectRelease(candidates, current).name, file.url);
});

test('macOS refuses a modified disk image before opening it', async () => {
  const entry = release();
  const digest = 'a'.repeat(64);
  entry.assets.push({
    name: installerName(next, 'darwin'),
    size: 123,
    state: 'uploaded',
    digest: 'sha256:' + digest,
  });
  let value = digest;
  const { updates, updater } = fixture({
    platform: 'darwin',
    hash: async () => value,
    fetch: async () => ({ ok: true, json: async () => [entry] }),
  });
  let opened = false;
  updater.select = (base, selected) => assert.equal(selected.name, entry.assets[2].name);
  updater.openImage = async () => {
    opened = true;
  };
  await updates.check();
  await updates.download();
  assert.equal(updates.read().status, 'ready');
  value = '0'.repeat(64);
  await updates.install();
  assert.equal(updates.read().status, 'error');
  assert.equal(opened, false);
});

test(
  'Linux keeps the old AppImage when verification fails or the app closes',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const fs = require('node:fs/promises');
    const path = require('node:path');
    const { installAppImage } = require('../electron/desktop-updates.cjs');
    const dir = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'vault-image-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const image = path.join(dir, 'vault.AppImage');
    const old = Buffer.concat([Buffer.alloc(8), Buffer.from([65, 73, 2])]);
    await fs.writeFile(image, old);
    const next = path.join(dir, 'new');
    await fs.writeFile(next, 'next');
    await assert.rejects(
      installAppImage({}, image, next, 'wrong', () => true),
      /changed/
    );
    const expected = await require('../electron/updates.cjs').hashFile(next);
    await installAppImage({}, image, next, expected, () => false);
    assert.deepEqual(await fs.readFile(image), old);
  }
);
