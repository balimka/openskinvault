'use strict';

// Exercise the native update flow against the packaged app, without executing the installer.
const { app, net, session } = require('electron');
const { createServer } = require('node:http');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'openvault-update-test-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);
const platform = process.platform;
const mac = platform === 'darwin';
const linux = platform === 'linux';
const resources = process.argv[2]
  ? path.dirname(path.resolve(process.argv[2]))
  : path.resolve('out/win-unpacked/resources');
const root = path.join(resources, 'app.asar');
const { createUpdates, installerName, manifestName } = require(path.join(root, 'electron/updates.cjs'));
const { version } = require(path.join(root, 'package.json'));
const name = installerName(version, platform, process.arch);
const manifest = manifestName(platform);
const assets = (mac ? [name] : [name, manifest]).map((name) => ({
  name,
  state: 'uploaded',
  digest:
    'sha256:' +
    require('node:crypto')
      .createHash('sha256')
      .update(fs.readFileSync(path.join('out', name)))
      .digest('hex'),
  size: fs.statSync(path.join('out', name)).size,
}));
const requests = [];
const server = createServer((req, res) => {
  const route = new URL(req.url, 'http://localhost').pathname;
  // Existing clients follow the old API route and an extra repository redirect
  // before GitHub's normal asset redirect. Exercise both in real Electron.
  if (route === '/legacy-api') return res.writeHead(301, { Location: '/api' }).end();
  if (route === '/api') {
    return res.writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify([{ tag_name: 'v' + version, assets }]));
  }
  if (route.startsWith('/legacy/')) return res.writeHead(301, { Location: '/current/' + route.slice(8) }).end();
  if (route.startsWith('/current/')) return res.writeHead(302, { Location: route.slice(8) }).end();
  const asset = assets.find((item) => route === '/' + item.name);
  if (!asset) return res.writeHead(404).end();
  requests.push(asset.name);
  res.writeHead(200, { 'Content-Length': asset.size });
  fs.createReadStream(path.join('out', asset.name)).pipe(res);
});

async function run() {
  const prior = '0.0.0-alpha.0';
  let restart = false;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const local = origin + '/legacy/';
  const base = 'https://github.com/balimka/openskinvault/releases/download/v' + version + '/';
  const { MacDiskImage, installAppImage } = require(path.join(root, 'electron/desktop-updates.cjs'));
  const image = path.join(temp, 'OpenVault.AppImage');
  let updater;
  if (mac) {
    updater = new MacDiskImage(
      session.fromPartition('test-download'),
      {
        openPath: async (file) => {
          restart = file === path.join(temp, name);
          return '';
        },
      },
      temp
    );
    const select = updater.select.bind(updater);
    updater.select = (url, asset) => {
      assert.equal(url, base);
      select(local, asset);
    };
  } else {
    const { NsisUpdater, AppImageUpdater } = require(path.join(root, 'node_modules/electron-updater'));
    const getVersion = app.getVersion;
    app.getVersion = () => prior;
    if (linux) {
      fs.copyFileSync(path.join('out', name), image);
      process.env.APPIMAGE = image;
    }
    updater = linux ? new AppImageUpdater() : new NsisUpdater();
    app.getVersion = getVersion;
    updater.forceDevUpdateConfig = true;
    updater.updateConfigPath = path.join(resources, 'app-update.yml');
    Object.defineProperty(updater.app, 'baseCachePath', { value: temp });
    updater.logger = null;
    updater.on('error', (err) => console.error(err));
    updater.quitAndInstall = (silent, launch) => {
      restart = silent && launch;
    };
    const configure = updater.setFeedURL.bind(updater);
    updater.setFeedURL = (config) => {
      assert.equal(config.url, base);
      configure({ ...config, url: local });
    };
  }
  const updates = createUpdates({
    platform,
    arch: process.arch,
    installImage: (...args) =>
      installAppImage(
        {
          relaunch: (options) => {
            restart = options.execPath === image;
          },
          quit: () => {},
        },
        image,
        ...args
      ),
    version: prior,
    updater,
    notify: () => {},
    isMoving: () => false,
    fetch: (url, options) => {
      assert.equal(url, 'https://api.github.com/repos/balimka/openskinvault/releases?per_page=100');
      return net.fetch(origin + '/legacy-api', options);
    },
  });
  await updates.check();
  if (updates.read().status === 'error') console.error('Requested files', requests);
  assert.equal(updates.read().status, 'available');
  assert.deepEqual(requests, mac ? [] : [manifest]);
  await updates.download();
  assert.equal(updates.read().status, 'ready');
  assert.deepEqual(requests, mac ? [name] : [manifest, name]);
  assert.equal(restart, false);
  assert(updater.installerPath.startsWith(temp + path.sep));
  await updates.install();
  assert.equal(restart, true);
  updates.close();
  fs.unlinkSync(updater.installerPath);
  console.log(
    'PASS packaged update selection, download, verification and install request (restart or mount stubbed)'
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
