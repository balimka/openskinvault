'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { translate } = require('./i18n.cjs');
const page = path.join(__dirname, '../dist/confirm.html');
const url = pathToFileURL(page).href;

// This window receives the validated Steam items directly from main. The workspace
// renderer has no API to approve a contract or answer on behalf of this window.
function confirmTrade(parent, account, lines, mode = 'craft', language) {
  const { BrowserWindow, ipcMain, app } = require('electron');
  const bounds = parent.getContentBounds();
  const open = mode === 'open';
  const tr = key => translate(language, key, { count: lines.length });
  const copy = {
    title: tr(open ? 'Open container' : 'Confirm trade-up'),
    heading: tr('Final confirmation').toLocaleUpperCase(language),
    close: tr('Cancel and close'),
    count: tr(open ? (lines.length === 2 ? '1 container + 1 key' : '1 container') : '{count} skins'),
    result: tr('1 random item'),
    list: tr('Items to consume'),
    item: tr(open ? 'Item' : 'Skin'),
    type: open ? tr('Type') : 'Float',
    id: tr('Item ID'),
    warning: tr(open ? 'This cannot be undone.' : 'This trade-up is permanent.'),
    details: tr(open
      ? 'Opening consumes the listed items for a random result. No purchase or rental will be requested. The result may be worth less.'
      : 'These skins, stickers, customizations and Souvenir status will be lost. The result may be worth less than the items you consume.'),
    cancel: tr('Cancel'),
    consume: tr(open ? 'Open permanently' : 'Consume {count} items'),
    customized: tr('Customized'),
    key: tr('Key'),
    container: tr('Container'),
  };
  const child = new BrowserWindow({
    parent,
    modal: true,
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    title: copy.title,
    width: Math.min(744, bounds.width),
    height: Math.min(mode === 'open' ? 325 + lines.length * 35 : 260 + lines.length * 44, bounds.height - 12),
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      preload: path.join(__dirname, 'confirm-preload.cjs'),
    },
  });
  const web = child.webContents,
    owner = parent.webContents;
  web.setWindowOpenHandler(() => ({ action: 'deny' }));
  web.on('will-navigate', (event) => event.preventDefault());
  return new Promise((resolve, reject) => {
    let ended = false;
    function finish(ok, error) {
      if (ended) return;
      ended = true;
      ipcMain.off('trade:answer', answer);
      app.off('before-quit', cancel);
      for (const event of ['hide', 'minimize', 'closed']) parent.off(event, cancel);
      owner.off('did-start-navigation', cancel);
      if (!child.isDestroyed()) child.destroy();
      if (error) reject(error);
      else resolve(ok);
    }
    function cancel() {
      finish(false);
    }
    function failed() {
      finish(false, Error('Could not open the confirmation. No contract sent.'));
    }
    function answer(event, accepted) {
      if (
        ended ||
        event.sender !== web ||
        !event.senderFrame ||
        event.senderFrame !== web.mainFrame ||
        event.senderFrame.url !== url
      )
        return;
      finish(
        accepted === true &&
          child.isVisible() &&
          child.isFocused() &&
          !parent.isDestroyed() &&
          parent.isVisible()
      );
    }
    child.once('closed', cancel);
    web.once('render-process-gone', failed);
    web.on('before-input-event', (event, key) => {
      if (key.type === 'keyDown' && key.key === 'Escape') {
        event.preventDefault();
        cancel();
      }
    });
    for (const event of ['hide', 'minimize', 'closed']) parent.once(event, cancel);
    owner.once('did-start-navigation', cancel);
    app.once('before-quit', cancel);
    ipcMain.on('trade:answer', answer);
    child
      .loadFile(page)
      .then(() => {
        if (ended) return;
        if (web.getURL() !== url) return failed();
        web.send('trade:details', { account, lines, mode, language, copy });
        if (parent.isVisible()) child.show();
      })
      .catch(failed);
  });
}
module.exports = { confirmTrade };
