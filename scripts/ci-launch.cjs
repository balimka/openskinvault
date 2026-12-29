'use strict';

// Run only the packaged entry point with a disposable profile. No Steam sign-in.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const assert = require('node:assert/strict');

async function launch() {
  const local = process.platform === 'win32' && process.argv[2] === '--local-windows';
  assert(local || process.env.GITHUB_ACTIONS === 'true', 'Expected CI or --local-windows');
  const { folder } = require('./preview.cjs');
  const executable = local
    ? path.resolve(__dirname, '../out', folder, 'win-unpacked', require('../package.json').build.win.executableName + '.exe')
    : path.resolve(process.argv[2]);
  assert(fs.existsSync(executable), 'Missing packaged application');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openvault-launch-'));
  const args = ['--user-data-dir=' + profile];
  if (local) args.push('--start-in-tray');
  if (process.platform === 'darwin' && process.arch === 'x64') args.push('--disable-gpu');
  const child = spawn(executable, args, { stdio: 'inherit', windowsHide: true });
  await require('node:events').once(child, 'spawn');
  const database = path.join(profile, 'openvault.sqlite');
  try {
    for (let n = 0; n < 60 && !fs.existsSync(database); n++) {
      assert.equal(child.exitCode, null, 'Application exited during startup');
      await delay(500);
    }
    assert.ok(fs.existsSync(database), 'Desktop services did not initialize in the isolated profile');
    await delay(4000);
    assert.equal(child.exitCode, null, 'Application exited after startup');
    assert.equal(child.signalCode, null, 'Application crashed');
    console.log('PASS native launch and SQLite initialization on', process.platform, process.arch);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}

launch().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
