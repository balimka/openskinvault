'use strict';
const { randomUUID } = require('node:crypto');
const { listingUrl } = require('./listings.cjs');

const steamHosts = new Set(['steamcommunity.com', 'login.steampowered.com', 'store.steampowered.com']);

function marketHost(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && !u.username && !u.password && !u.port && steamHosts.has(u.hostname))
      return u.hostname;
  } catch { /* Not a valid Steam location. */ }
  return null;
}

// Steam alone handles sign-in and submission. No preload, injected scripts or
// shared browser data. Reuse an in-memory partition only for this connected profile.
function createMarketView({ win, session, WebContentsView, shell, state, refresh, signIn, clipboard }) {
  let active, profile;
  function reset() {
    close('cancelled');
    const old = profile;
    profile = undefined;
    if (old) {
      old.controller.abort();
      // Wait for any in-flight cookie write before discarding this partition.
      void old.ready.then(() => old.session.clearData()).catch(() => {});
    }
  }
  function sync(snapshot) {
    if (profile && (snapshot.status !== 'connected' || snapshot.account?.id !== profile.id)) reset();
  }
  function getSession(owner) {
    // Never retry while a sale is being reviewed. On a subsequent explicit open,
    // start fresh if sign-in failed or Steam redirected the previous view to login.
    if (profile?.id === owner && !profile.retry) return profile;
    reset();
    const isolated = session.fromPartition('market-' + randomUUID(), { cache: false });
    isolated.setPermissionCheckHandler(() => false);
    isolated.setPermissionRequestHandler((_wc, _permission, done) => done(false));
    isolated.on('will-download', event => event.preventDefault());
    isolated.webRequest.onBeforeRequest((request, done) => {
      done({ cancel: request.resourceType === 'mainFrame' && !marketHost(request.url) });
    });
    const controller = new AbortController();
    // On timeout or refusal leave sign-in to Steam's own page.
    const next = { id: owner, session: isolated, controller, retry: false };
    next.ready = Promise.resolve().then(() => signIn?.(owner, isolated, controller.signal))
      .then(ok => { next.retry = !ok; }, () => { next.retry = true; });
    profile = next;
    return profile;
  }

  function fit(sidebar) {
    if (!active || win.isDestroyed()) return;
    if (typeof sidebar === 'boolean') active.sidebar = sidebar;
    const [width, height] = win.getContentSize();
    const zoom = win.webContents.getZoomFactor();
    const top = Math.ceil(100 * zoom);
    // Keep the native view beside the app's .market-prices panel, including at non-default zoom.
    const rail = active.sidebar ? Math.ceil(Math.min(320 * zoom, width * 0.4)) : 0;
    active.view.setBounds({ x: 0, y: top, width: width - rail, height: Math.max(0, height - top) });
  }

  function copyPrice(value, currency) {
    const snapshot = state();
    if (!active?.sidebar || snapshot.status !== 'connected' || snapshot.account?.id !== active.owner ||
        typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
        (snapshot.account.walletCurrency && snapshot.account.walletCurrency !== currency) ||
        typeof value !== 'string' || !/^\d{1,7}[.,]\d{2}$/.test(value) || Number(value.replace(',', '.')) <= 0)
      return false;
    clipboard.writeText(value);
    return true;
  }

  function close(result = 'closed') {
    if (!active) return;
    const { view, resolve, owner } = active;
    active = undefined;
    if (!win.isDestroyed()) win.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close({ waitForBeforeUnload: false });
    resolve(result);
    if (result === 'closed' && state().account?.id === owner) void refresh().catch(() => {});
  }

  function review(owner, rows, target = 'embedded') {
    if (active || !['embedded', 'external'].includes(target)) throw Error('Could not open Steam.');
    const url = listingUrl(state(), owner, rows);
    if (target === 'external') return shell.openExternal(url).then(() => 'external');
    const partition = getSession(owner);
    const view = new WebContentsView({ webPreferences: {
      session: partition.session, sandbox: true, contextIsolation: true, nodeIntegration: false,
      webviewTag: false, webSecurity: true, allowRunningInsecureContent: false,
      navigateOnDragDrop: false, devTools: false,
    } });
    const web = view.webContents;
    const result = new Promise(resolve => { active = { view, resolve, owner, sidebar: true }; });
    const current = () => active?.view === view;
    const failed = () => { if (current()) close('failed'); };
    const status = (address, loading) => {
      if (!current() || win.isDestroyed()) return;
      const host = marketHost(address);
      if (host) win.webContents.send('vault:marketStatus', host, loading);
    };
    try {
      web.setWindowOpenHandler(() => ({ action: 'deny' }));
      web.on('will-attach-webview', event => event.preventDefault());
      const guard = (details, destination) => {
        if (details.isMainFrame === false) return;
        if (!marketHost(details.url ?? destination)) details.preventDefault();
      };
      web.on('will-navigate', guard);
      web.on('will-redirect', guard);
      web.on('did-start-loading', () => status(web.getURL() || url, true));
      let loaded = false;
      web.on('did-navigate', (_e, address, code) => {
        if (!marketHost(address) || (!loaded && code >= 400)) return failed();
        // Keep subsequent Steam error pages visible. Never abandon an in-progress review.
        loaded = true;
        const target = new URL(address);
        if (target.hostname === 'steamcommunity.com' && code < 400)
          partition.retry = /^\/login(?:\/|$)/.test(target.pathname);
        status(address, true);
      });
      web.on('did-stop-loading', () => status(web.getURL(), false));
      web.on('did-fail-load', (_e, code, _description, _url, main) => {
        if (main && code !== -3) failed();
      });
      web.once('render-process-gone', failed);
      web.once('destroyed', failed);
      web.on('before-input-event', (e, input) => {
        if (current() && input.type === 'keyDown' && input.key === 'Escape') {
          e.preventDefault();
          close();
        }
      });
      win.contentView.addChildView(view);
      fit();
      web.focus();
      partition.ready.then(() => {
        if (!current()) return;
        const snapshot = state();
        if (snapshot.status !== 'connected' || snapshot.account?.id !== owner) return reset();
        return web.loadURL(url);
      }).catch(error => {
        if (current() && (error.code !== 'ERR_ABORTED' || !marketHost(web.getURL()))) failed();
      });
    } catch { failed(); }
    return result;
  }

  win.on('resize', fit);
  win.on('hide', () => close());
  win.on('closed', reset);
  win.webContents.on('render-process-gone', reset);
  win.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) reset();
  });
  return { review, close, reset, sync, fit, copyPrice };
}

module.exports = { createMarketView, marketHost };
