'use strict';

// Run the real packaged entry point on a disposable hosted runner. No Steam sign-in.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const assert = require('node:assert/strict');

async function launch() {
  assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Hosted CI only');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openvault-launch-'));
  const args = ['--user-data-dir=' + profile];
  if (process.platform === 'darwin' && process.arch === 'x64') args.push('--disable-gpu');
  const child = spawn(path.resolve(process.argv[2]), args, { stdio: 'inherit' });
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
