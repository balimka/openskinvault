'use strict';

const semver = require('semver');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const fs = require('node:fs');
const path = require('node:path');

// Keep the original installer names. Releases through alpha.5 select those names
// and reach this repository through GitHub's openvault-cs2 redirect.
const repo = 'balimka/openskinvault';
const interval = 4 * 60 * 60 * 1000;
function installerName(version, platform = 'win32', arch = 'x64') {
  if (platform === 'darwin' && ['arm64', 'x64'].includes(arch))
    return 'OpenVault-CS2-' + version + '-mac-' + arch + '.dmg';
  if (platform === 'linux' && arch === 'x64') return 'OpenVault-CS2-' + version + '-linux-x86_64.AppImage';
  if (platform === 'win32' && arch === 'x64') return 'OpenVault-CS2-Setup-' + version + '-x64.exe';
  throw Error('Unsupported update target');
}

function manifestName(platform) {
  return platform === 'linux' ? 'latest-linux.yml' : 'latest.yml';
}

function selectRelease(releases, current, platform = 'win32', arch = 'x64') {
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
    const name = installerName(version, platform, arch);
    const setup = asset(name);
    if (!Number.isSafeInteger(setup?.size) || setup.size <= 0) continue;
    if (
      platform === 'darwin'
        ? !/^sha256:[a-f0-9]{64}$/.test(setup.digest)
        : !asset(manifestName(platform))?.size
    )
      continue;
    chosen = {
      version,
      name,
      size: setup.size,
      digest: setup.digest,
      notes: (release.body || '').trim().slice(0, 3000),
    };
  }
  return chosen;
}

function validateManifest(info, version, size, platform = 'win32') {
  const file = info?.files?.[0];
  if (
    info?.version !== version ||
    info.packages ||
    info.files?.length !== 1 ||
    file?.url !== installerName(version, platform) ||
    file.size !== size ||
    !/^[A-Za-z0-9+/]{86}==$/.test(file.sha512) ||
    file.isAdminRightsRequired
  ) {
    throw Error('Unexpected update metadata');
  }
}

async function hashFile(path, algorithm = 'sha512') {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest(algorithm === 'sha256' ? 'hex' : 'base64');
}

function createUpdates({
  version,
  dir,
  updater,
  fetch,
  notify,
  isMoving,
  hash = hashFile,
  platform = 'win32',
  arch = 'x64',
  installImage,
}) {
  const preference = dir && path.join(dir, 'automatic-downloads.txt');
  let automatic = false;
  if (preference && updater) {
    try { automatic = fs.readFileSync(preference, 'utf8') === 'on'; } catch { /* Opt in only. */ }
  }
  let state = { version, automatic, status: updater ? 'idle' : 'disabled' };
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
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'OpenSkinVault-CS2' },
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw Error('Release check failed');
      const release = selectRelease(await res.json(), version, platform, arch);
      if (closed) return;
      if (!release) return set('current', { checkedAt: Date.now() });
      const url = 'https://github.com/' + repo + '/releases/download/v' + release.version + '/';
      if (platform === 'darwin') {
        updater.select(url, release);
        expectedHash = release.digest.slice(7);
      } else {
        updater.setFeedURL({ provider: 'generic', url, useMultipleRangeRequest: false });
        const result = await updater.checkForUpdates();
        if (!result?.isUpdateAvailable) throw Error('Update unavailable');
        validateManifest(result.updateInfo, release.version, release.size, platform);
        expectedHash = result.updateInfo.files[0].sha512;
      }
      set('available', { next: release.version, notes: release.notes, checkedAt: Date.now() });
      if (state.automatic) await download();
    } catch {
      set('error', { message: 'Could not check GitHub for updates. Try again later.' });
    }
  }
  function setAutomatic(enabled) {
    if (closed || typeof enabled !== 'boolean' || !preference) throw Error('Invalid update preference');
    fs.writeFileSync(preference, enabled ? 'on' : 'off', { mode: 0o600 });
    state = { ...state, automatic: enabled };
    notify(state);
    if (enabled && state.status === 'available') return download();
  }
  async function download() {
    if (closed || state.status !== 'available') return;
    set('downloading', { percent: 0 });
    try {
      [installer] = await updater.downloadUpdate();
      if (!installer || (platform === 'darwin' && (await hash(installer, 'sha256')) !== expectedHash))
        throw Error('Invalid download');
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
      if (
        (await hash(installer, platform === 'darwin' ? 'sha256' : 'sha512')) !== expectedHash ||
        updater.installerPath !== installer
      )
        throw Error('Invalid installer');
      if (closed) return;
      if (platform === 'darwin') {
        await updater.openImage();
        set('ready', { message: 'Quit OpenSkinVault and drag the new app into Applications.' });
      } else if (platform === 'linux') {
        await installImage(installer, expectedHash, () => !closed);
      } else updater.quitAndInstall(true, true);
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
  return { read, start, close, check, download, install, setAutomatic };
}

module.exports = { createUpdates, selectRelease, installerName, manifestName, validateManifest, hashFile };
