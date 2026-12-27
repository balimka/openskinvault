'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { macStartup, linuxStartup, launchMode, backgroundFlag } = require('../electron/desktop.cjs');
const { localSession } = require('../electron/main.cjs');

function profile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openvault-platform-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('normal launch is visible and a hidden login always has a way back', () => {
  for (const os of ['linux', 'darwin', 'win32']) assert.equal(launchMode(os, [], true), 'show');
  assert.equal(launchMode('win32', [backgroundFlag], true), 'hide');
  assert.equal(launchMode('win32', [backgroundFlag], false), 'show');
  assert.equal(launchMode('darwin', [], true, true), 'hide');
  assert.equal(launchMode('darwin', [], false, true), 'show');
  assert.equal(launchMode('linux', [backgroundFlag], true), 'minimize');
  assert.equal(launchMode('linux', [backgroundFlag], false), 'minimize');
});

test('macOS startup uses login items without Windows arguments and checks the result', () => {
  let openAtLogin = false;
  const app = {
    getLoginItemSettings: () => ({ openAtLogin }),
    setLoginItemSettings: (opts) => {
      assert.deepEqual(Object.keys(opts), ['openAtLogin']);
      openAtLogin = opts.openAtLogin;
    },
  };
  const startup = macStartup(app, true);
  assert.equal(startup.enabled(), false);
  startup.set(true);
  assert.equal(startup.enabled(), true);
  startup.set(false);
  assert.throws(() => macStartup(app, false).set(true));
  app.setLoginItemSettings = () => {};
  assert.throws(() => startup.set(true), /Login Items/);
});

test('Linux startup is opt-in and references the persistent AppImage', (t) => {
  const dir = profile(t);
  const app = { getPath: (key) => (key === 'appData' ? dir : '/tmp/.mount_/openvault-cs2') };
  const image = '/home/test/My Apps/100% OpenVault.AppImage';
  const startup = linuxStartup(app, true, image);
  assert.equal(startup.enabled(), false);
  startup.set(true);
  const file = path.join(dir, 'autostart', 'app.openvault.cs2.desktop');
  assert.equal(startup.enabled(), true);
  assert.ok(
    fs
      .readFileSync(file, 'utf8')
      .includes('Exec="/home/test/My Apps/100%% OpenVault.AppImage" --start-in-tray')
  );
  assert.equal(linuxStartup(app, true, '/new/version').enabled(), false);
  startup.set(false);
  assert.equal(fs.existsSync(file), false);
  assert.throws(() => linuxStartup(app, false, image).set(true));
  assert.throws(() => linuxStartup(app, true, '/test\nExtra=1').set(true));
});

test('Linux refuses to remember a session without a secure keyring', (t) => {
  const dir = profile(t);
  for (const backend of ['basic_text', 'unknown']) {
    const session = localSession(
      dir,
      {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => backend,
      },
      'linux'
    );
    assert.throws(() => session.save('test'), /Secure storage/);
    assert.equal(session.exists(), false);
  }
});
