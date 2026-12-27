'use strict';

// Exercise the real Windows updater against the packaged app, without executing the installer.
const { app } = require('electron');
const { createServer } = require('node:http');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'openvault-update-test-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);
const resources = path.resolve('out/win-unpacked/resources');
const root = path.join(resources, 'app.asar');
const { createUpdates, installerName } = require(path.join(root, 'electron/updates.cjs'));
const { version } = require(path.join(root, 'package.json'));
const name = installerName(version);
const assets = [name, 'latest.yml'].map((name) => ({
  name,
  state: 'uploaded',
  size: fs.statSync(path.join('out', name)).size,
}));
const requests = [];
const server = createServer((req, res) => {
  const route = new URL(req.url, 'http://localhost').pathname;
  const asset = assets.find((item) => route === '/' + item.name);
  if (!asset) return res.writeHead(404).end();
  requests.push(asset.name);
  res.writeHead(200, { 'Content-Length': asset.size });
  fs.createReadStream(path.join('out', asset.name)).pipe(res);
});

async function run() {
  const { NsisUpdater } = require(path.join(root, 'node_modules/electron-updater'));
  const prior = '0.0.0-alpha.0';
  const getVersion = app.getVersion;
  app.getVersion = () => prior;
  const updater = new NsisUpdater();
  app.getVersion = getVersion;
  updater.forceDevUpdateConfig = true;
  updater.updateConfigPath = path.join(resources, 'app-update.yml');
  Object.defineProperty(updater.app, 'baseCachePath', { value: temp });
  updater.logger = null;
  updater.on('error', (err) => console.error(err));
  let restart = false;
  updater.quitAndInstall = (silent, launch) => {
    restart = silent && launch;
  };
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const configure = updater.setFeedURL.bind(updater);
  updater.setFeedURL = (config) => {
    assert.equal(config.url, 'https://github.com/balimka/openvault-cs2/releases/download/v' + version + '/');
    configure({ ...config, url: 'http://127.0.0.1:' + server.address().port + '/' });
  };
  const updates = createUpdates({
    version: prior,
    updater,
    notify: () => {},
    isMoving: () => false,
    fetch: async () => ({ ok: true, json: async () => [{ tag_name: 'v' + version, assets }] }),
  });
  await updates.check();
  if (updates.read().status === 'error') console.error('Requested files', requests);
  assert.equal(updates.read().status, 'available');
  assert.deepEqual(requests, ['latest.yml']);
  await updates.download();
  assert.equal(updates.read().status, 'ready');
  assert.deepEqual(requests, ['latest.yml', name]);
  assert.equal(restart, false);
  assert(updater.installerPath.startsWith(temp + path.sep));
  await updates.install();
  assert.equal(restart, true);
  updates.close();
  fs.unlinkSync(updater.installerPath);
  console.log(
    'PASS packaged NSIS updater, manifest, manual download, SHA-512 and restart request (installer execution stubbed)'
  );
}
setTimeout(() => app.exit(1), 90000);
app
  .whenReady()
  .then(run)
  .then(
    () => app.exit(0),
    (err) => {
      console.error(err);
      app.exit(1);
    }
  )
  .finally(() => server.close());
