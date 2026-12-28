'use strict';

const fs = require('node:fs');
const path = require('node:path');
const backgroundFlag = '--start-in-tray';

function macStartup(app, supported) {
  function enabled() {
    return supported && app.getLoginItemSettings().openAtLogin;
  }
  function set(value) {
    if (!supported || typeof value !== 'boolean') throw Error('Login items are unavailable.');
    app.setLoginItemSettings({ openAtLogin: value });
    if (enabled() !== value) throw Error('Check Login Items in System Settings.');
  }
  return { supported, enabled, set };
}

function linuxStartup(app, packaged, image = process.env.APPIMAGE) {
  // Register the persistent AppImage, never its temporary mount point.
  const exe = image || app.getPath('exe');
  const supported = packaged && path.posix.isAbsolute(exe) && !/[\x00-\x1f=]/.test(exe);
  const dir = path.join(app.getPath('appData'), 'autostart');
  const file = path.join(dir, 'app.openvault.cs2.desktop');
  // Desktop Entry Exec has a quoting pass and a separate string-unescape pass.
  const quoted = exe
    .replace(/["`$\\]/g, (c) => '\\' + c)
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '%%');
  const entry = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=OpenSkinVault CS2',
    'Exec="' + quoted + '" ' + backgroundFlag,
    'Terminal=false',
    '',
  ].join('\n');
  function enabled() {
    if (!supported) return false;
    try {
      return fs.readFileSync(file, 'utf8') === entry;
    } catch {
      return false;
    }
  }
  function set(value) {
    if (!supported || typeof value !== 'boolean') throw Error('Desktop startup is unavailable.');
    if (!value) {
      fs.rmSync(file, { force: true });
      return;
    }
    fs.mkdirSync(dir, { recursive: true });
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, entry, { mode: 0o600, flag: 'wx' });
    try {
      fs.renameSync(tmp, file);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  return { supported, enabled, set };
}

function launchMode(platform, args, hasTray, login = false) {
  if (!args.includes(backgroundFlag) && !login) return 'show';
  if (platform === 'linux') return 'minimize';
  return hasTray ? 'hide' : 'show';
}

module.exports = { macStartup, linuxStartup, launchMode, backgroundFlag };
