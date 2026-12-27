'use strict';

const semver = require('semver');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');

const repo = 'balimka/openvault-cs2';
const interval = 4 * 60 * 60 * 1000;
const installerName = (version) => 'OpenVault-CS2-Setup-' + version + '-x64.exe';

function selectRelease(releases, current) {
  const preview = !!semver.prerelease(current);
  if (!Array.isArray(releases)) throw Error('Invalid release list');
  let chosen;
  for (const release of releases) {
    if (release.draft || !release.tag_name?.startsWith('v')) continue;
    const version = release.tag_name.slice(1);
    if (semver.valid(version) !== version || !semver.gt(version, current)) continue;
    if (!preview && (release.prerelease || semver.prerelease(version))) continue;
    if (chosen && !semver.gt(version, chosen.version)) continue;
    const asset = (name) => release.assets?.find((a) => a.name === name && a.state === 'uploaded');
    const setup = asset(installerName(version));
    if (!setup?.size || !asset('latest.yml')?.size) continue;
    chosen = { version, size: setup.size, notes: (release.body || '').trim().slice(0, 3000) };
  }
  return chosen;
}

function validateManifest(info, version, size) {
  const file = info?.files?.[0];
  if (
    info?.version !== version ||
    info.packages ||
    info.files?.length !== 1 ||
    file?.url !== installerName(version) ||
    file.size !== size ||
    !/^[A-Za-z0-9+/]{86}==$/.test(file.sha512) ||
    file.isAdminRightsRequired
  ) {
    throw Error('Unexpected Windows update metadata');
  }
}

async function hashFile(path) {
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('base64');
}

function createUpdates({ version, updater, fetch, notify, isMoving, hash = hashFile }) {
  let state = { version, status: updater ? 'idle' : 'disabled' };
  const read = () => state;
  if (!updater) return { read, start() {}, close() {} };
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowDowngrade = false;
  updater.allowPrerelease = !!semver.prerelease(version);
  updater.disableWebInstaller = true;
  updater.disableDifferentialDownload = true;
  let first, periodic, expectedHash, installer;
  let closed = false;
  function set(status, extra) {
    if (closed) return;
    state = { ...state, message: undefined, status, ...extra };
    notify(state);
  }
  function progress({ percent }) {
    const next = Math.min(100, Math.max(0, Math.floor(percent)));
    if (state.status === 'downloading' && next > state.percent) set('downloading', { percent: next });
  }
  function onError() {
    // Check and download also reject their promises. Installation reports errors only by event.
    if (state.status === 'installing')
      set('error', { message: 'Could not start the installer. Check again.' });
  }
  updater.on('error', onError);
  updater.on('download-progress', progress);
  async function check() {
    if (closed || !['idle', 'current', 'available', 'error'].includes(state.status)) return;
    set('checking', { next: undefined, notes: undefined, percent: undefined });
    try {
      // Select a published tag first. The original portable ZIP has no update manifest.
      const res = await fetch('https://api.github.com/repos/' + repo + '/releases?per_page=100', {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'OpenVault-CS2' },
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw Error('Release check failed');
      const release = selectRelease(await res.json(), version);
      if (closed) return;
      if (!release) return set('current', { checkedAt: Date.now() });
      updater.setFeedURL({
        provider: 'generic',
        url: 'https://github.com/' + repo + '/releases/download/v' + release.version + '/',
        useMultipleRangeRequest: false,
      });
      const result = await updater.checkForUpdates();
      if (!result?.isUpdateAvailable) throw Error('Update unavailable');
      validateManifest(result.updateInfo, release.version, release.size);
      expectedHash = result.updateInfo.files[0].sha512;
      set('available', { next: release.version, notes: release.notes, checkedAt: Date.now() });
    } catch {
      set('error', { message: 'Could not check GitHub for updates. Try again later.' });
    }
  }
  async function download() {
    if (closed || state.status !== 'available') return;
    set('downloading', { percent: 0 });
    try {
      [installer] = await updater.downloadUpdate();
      if (!installer) throw Error('No installer');
      set('ready', { percent: 100 });
    } catch {
      set('error', { message: 'Download or verification failed. Check again to retry.' });
    }
  }
  async function install() {
    if (closed || state.status !== 'ready') return;
    if (isMoving()) return set('ready', { message: 'Wait for the transfer to finish before restarting.' });
    set('installing');
    try {
      // The downloaded file may have sat in the cache while the app was in the tray.
      if ((await hash(installer)) !== expectedHash || updater.installerPath !== installer)
        throw Error('Invalid installer');
      if (!closed) updater.quitAndInstall(true, true);
    } catch {
      set('error', { message: 'Could not verify or install the update. Check again.' });
    }
  }
  function start() {
    if (periodic || closed) return;
    first = setTimeout(check, 10000);
    periodic = setInterval(check, interval);
  }
  function close() {
    closed = true;
    clearTimeout(first);
    clearInterval(periodic);
    updater.off('download-progress', progress);
  }
  return { read, start, close, check, download, install };
}

module.exports = { createUpdates, selectRelease, installerName, validateManifest };
