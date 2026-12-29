'use strict';

// Assemble only artifacts from one completed desktop workflow. Never publish here.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('js-yaml');
const { version } = require('../package.json');
const { installerName, manifestName, validateManifest, hashFile } = require('../electron/updates.cjs');

async function assemble() {
  const root = path.resolve('out/release-artifacts');
  const target = path.resolve('out/release-' + version);
  const files = [];
  for (const [platform, arch, job] of [
    ['win32', 'x64', 'win'], ['linux', 'x64', 'linux'],
    ['darwin', 'x64', 'mac'], ['darwin', 'arm64', 'mac'],
  ]) {
    const dir = path.join(root, 'openvault-' + job + '-' + arch);
    const name = installerName(version, platform, arch);
    const installer = path.join(dir, name);
    const size = fs.statSync(installer).size;
    assert(size > 0);
    const expected = [name];
    if (platform !== 'darwin') {
      const manifest = manifestName(platform);
      const info = load(fs.readFileSync(path.join(dir, manifest), 'utf8'));
      validateManifest(info, version, size, platform);
      assert.equal(await hashFile(installer), info.files[0].sha512);
      expected.push(manifest);
    }
    if (platform === 'win32') expected.push(name + '.blockmap');
    assert.deepEqual(fs.readdirSync(dir).sort(), expected.sort());
    for (const file of expected) {
      const source = path.join(dir, file);
      assert(fs.lstatSync(source).isFile() && fs.statSync(source).size > 0);
      files.push({ source, file, digest: await hashFile(source, 'sha256') });
    }
  }
  fs.mkdirSync(target);
  const sums = [];
  for (const { source, file, digest } of files) {
    const dest = path.join(target, file);
    fs.copyFileSync(source, dest, fs.constants.COPYFILE_EXCL);
    assert.equal(await hashFile(dest, 'sha256'), digest);
    sums.push(digest + '  ' + file);
  }
  fs.writeFileSync(path.join(target, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
  console.log('Verified', sums.length, 'files in', target);
}
assemble().catch(error => { console.error(error); process.exitCode = 1; });
