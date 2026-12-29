'use strict';

// Run manually after a repository rename. Reads only public metadata and asset headers.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { load } = require('js-yaml');
const { selectRelease, validateManifest, manifestName } = require('../electron/updates.cjs');

const original = 'balimka/openvault-cs2';
const current = 'balimka/openskinvault';
const id = 1513741648;
const tag = process.argv[2] || 'v' + require('../package.json').version;
const api = 'https://api.github.com/repos/';
const base = (repo) => 'https://github.com/' + repo + '/releases/download/' + tag + '/';

async function request(url, method = 'GET') {
  const res = await fetch(url, {
    method,
    headers: { 'User-Agent': 'OpenSkinVault-CS2' },
    signal: AbortSignal.timeout(20000),
  });
  assert.ok(res.ok, method + ' ' + url + ' returned ' + res.status);
  return res;
}

async function readRelease(repo) {
  const info = await (await request(api + repo)).json();
  assert.equal(info.id, id, 'Unexpected GitHub repository ID');
  assert.equal(info.full_name, current);
  const feed = await request(api + repo + '/releases?per_page=100');
  if (repo === original) assert.ok(feed.redirected, 'Old API route must redirect');
  const release = (await feed.json()).find((r) => r.tag_name === tag);
  assert.ok(release && !release.draft, 'Missing public release ' + tag);
  assert.equal(release.html_url, 'https://github.com/' + current + '/releases/tag/' + tag);
  return release;
}

async function main() {
  const canonical = await readRelease(current);
  const legacy = await readRelease(original);
  assert.equal(legacy.id, canonical.id);
  console.log('PASS legacy API resolves to', current, id, tag);
  for (const [platform, arch] of [['win32', 'x64'], ['linux', 'x64'], ['darwin', 'x64'], ['darwin', 'arm64']]) {
    const select = (release) => selectRelease([release], '0.1.0-alpha.4', platform, arch);
    const asset = select(legacy);
    assert.ok(asset, 'Missing ' + platform + ' ' + arch);
    assert.deepEqual(asset, select(canonical));
    for (const repo of [original, current]) {
      const url = base(repo);
      if (platform !== 'darwin') {
        const name = manifestName(platform);
        const bytes = Buffer.from(await (await request(url + name)).arrayBuffer());
        const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
        assert.equal(digest, canonical.assets.find((a) => a.name === name).digest);
        validateManifest(load(bytes.toString('utf8')), asset.version, asset.size, platform);
      }
      const head = await request(url + asset.name, 'HEAD');
      assert.equal(Number(head.headers.get('content-length')), asset.size);
      assert.ok(head.headers.get('content-disposition')?.includes(asset.name));
    }
    console.log('PASS legacy and canonical downloads', asset.name);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
