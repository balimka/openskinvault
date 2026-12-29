'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { load } = require('js-yaml');
const { preview, folder } = require('./preview.cjs');
const version = require('../package.json').version + (preview ? '-preview.' + preview : '');
const { installerName, validateManifest } = require('../electron/updates.cjs');

const name = installerName(version);
const out = preview || process.argv.includes('--local') ? 'out/' + folder + '/' : 'out/';
const manifest = load(fs.readFileSync(out + 'latest.yml', 'utf8'));
const installer = fs.readFileSync(out + name);
validateManifest(manifest, version, installer.length);
assert.equal(createHash('sha512').update(installer).digest('base64'), manifest.files[0].sha512);
const config = load(fs.readFileSync(out + 'win-unpacked/resources/app-update.yml', 'utf8'));
assert.equal(config.owner + '/' + config.repo, 'balimka/openskinvault');
assert(config.updaterCacheDirName);
const sums = [name, name + '.blockmap', 'latest.yml'].map((file) => {
  const data = file === name ? installer : fs.readFileSync(out + file);
  assert(data.length > 0);
  return createHash('sha256').update(data).digest('hex') + '  ' + file;
});
fs.writeFileSync(out + 'SHA256SUMS.txt', sums.join('\n') + '\n');
console.log('Verified Windows update files and wrote ' + out + 'SHA256SUMS.txt');
