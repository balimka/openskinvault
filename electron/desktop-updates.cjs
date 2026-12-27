'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { hashFile } = require('./updates.cjs');

// Stage on the same filesystem and keep the original pathname used by XDG autostart.
async function installAppImage(app, image, installer, expected, active) {
  const stat = await fs.lstat(image);
  if (!path.isAbsolute(image) || !stat.isFile() || stat.uid !== process.getuid())
    throw Error('A user-owned AppImage is required');
  const handle = await fs.open(image, 'r');
  try {
    const { buffer } = await handle.read(Buffer.alloc(3), 0, 3, 8);
    if (!buffer.equals(Buffer.from([65, 73, 2]))) throw Error('Expected AppImage type 2');
  } finally {
    await handle.close();
  }
  const staging = await fs.mkdtemp(path.join(path.dirname(image), '.openvault-'));
  const next = path.join(staging, 'next.AppImage');
  try {
    await fs.copyFile(installer, next);
    await fs.chmod(next, 0o755);
    if ((await hashFile(next)) !== expected) throw Error('Staged AppImage changed');
    const current = await fs.lstat(image);
    if (stat.dev !== current.dev || stat.ino !== current.ino) throw Error('AppImage path changed');
    if (!active()) return;
    await fs.rename(next, image);
    app.relaunch({ execPath: image, args: [] });
    app.quit();
  } finally {
    await fs.rm(next, { force: true });
    await fs.rmdir(staging);
  }
}

// A different ad hoc signature on each build cannot use Squirrel.Mac. Keep the
// normal macOS download and disk image flow, including OS application checks.
class MacDiskImage extends EventEmitter {
  constructor(session, shell, directory) {
    super();
    this.session = session;
    this.shell = shell;
    this.directory = directory;
  }
  select(base, release) {
    this.url = base + release.name;
    this.release = release;
  }
  async downloadUpdate() {
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    const { name, size } = this.release;
    const dest = path.join(this.directory, name);
    const tmp = await fs.mkdtemp(path.join(this.directory, 'download-'));
    const file = path.join(tmp, name);
    try {
      await new Promise((resolve, reject) => {
        let item;
        const fail = () => {
          clearTimeout(timer);
          this.session.off('will-download', start);
          item?.cancel();
          reject(Error('DMG download failed'));
        };
        const timer = setTimeout(fail, 15 * 60 * 1000);
        const start = (event, download) => {
          if (download.getURLChain()[0] !== this.url) {
            event.preventDefault();
            return fail();
          }
          item = download;
          item.setSavePath(file);
          item.on('updated', () =>
            this.emit('download-progress', { percent: (100 * item.getReceivedBytes()) / size })
          );
          item.once('done', (_, state) => {
            clearTimeout(timer);
            if (state === 'completed') resolve();
            else reject(Error('Incomplete DMG'));
          });
        };
        this.session.once('will-download', start);
        try {
          this.session.downloadURL(this.url);
        } catch {
          fail();
        }
      });
      if (
        (await fs.stat(file)).size !== size ||
        'sha256:' + (await hashFile(file, 'sha256')) !== this.release.digest
      )
        throw Error('Unexpected disk image');
      await fs.rename(file, dest);
      this.installerPath = dest;
      return [dest];
    } finally {
      await fs.rm(file, { force: true });
      await fs.rmdir(tmp).catch(() => {});
    }
  }
  async openImage() {
    const error = await this.shell.openPath(this.installerPath);
    if (error) throw Error(error);
  }
}
module.exports = { installAppImage, MacDiskImage };
