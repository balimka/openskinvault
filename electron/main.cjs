'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { isLanguage, translate } = require('./i18n.cjs');
const { confirmTrade } = require('./confirm.cjs');
const { createUpdates } = require('./updates.cjs');
const { trackTransfer } = require('./transfer-progress.cjs');
const { createMarketView } = require('./market-view.cjs');
const { comparisonMarkets } = require('./market-history.cjs');

const { macStartup, linuxStartup, launchMode, backgroundFlag } = require('./desktop.cjs');
const title = 'OpenSkinVault CS2';
const version = require('../package.json').version;
const page = path.join(__dirname, '../dist/index.html');
const pageURL = pathToFileURL(page).href;
const icon = path.join(__dirname, '../dist', process.platform === 'win32' ? 'vault.ico' : 'vault.png');
const interval = 15 * 60 * 1000;

function localSession(dir, safeStorage, platform = process.platform) {
  const file = path.join(dir, 'steam-login.bin');
  function available() {
    return (
      safeStorage.isEncryptionAvailable() &&
      (platform !== 'linux' || !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend()))
    );
  }
  function load() {
    if (!fs.existsSync(file)) return null;
    if (!available()) throw Error('Secure storage unavailable. Sign in again.');
    return safeStorage.decryptString(fs.readFileSync(file));
  }
  function save(token) {
    if (token === null) {
      fs.rmSync(file, { force: true });
      return;
    }
    if (!available()) throw Error('Secure storage unavailable. Disable Remember and try again.');
    const temp = file + '.tmp';
    const encrypted = safeStorage.encryptString(token);
    try {
      fs.writeFileSync(temp, encrypted, { mode: 0o600 });
      fs.renameSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
  return { load, save, exists: () => fs.existsSync(file) };
}

function windowsStartup(app, supported) {
  const launch = { path: app.getPath('exe'), args: [backgroundFlag] };
  function enabled() {
    if (!supported) return false;
    const state = app.getLoginItemSettings(launch);
    return state.openAtLogin && state.executableWillLaunchAtLogin;
  }
  function set(value) {
    if (!supported || typeof value !== 'boolean') throw Error('Windows startup is unavailable.');
    app.setLoginItemSettings({ ...launch, openAtLogin: value, enabled: value });
    if (enabled() !== value) throw Error('Check Startup Apps in Windows Settings.');
  }
  return { supported, enabled, set };
}

function createRuntime({
  dir,
  fetch,
  session,
  startup,
  notify,
  notifyPrices,
  notifyAlert,
  getLanguage,
  createSteam,
  createHistory,
  createBulkPrices,
}) {
  const state = {
    status: 'offline',
    units: [],
    items: [],
    startup: startup.enabled(),
    canStartup: startup.supported,
    remembered: session.exists(),
  };
  let closed = false;
  let checking = false;
  let moving = false,
    batch;
  let media = {};
  let dirty = true;
  let refreshTimer;
  const alerts = require('./price-alerts.cjs').createNotificationQueue(notifyAlert, getLanguage);
  const bulk = createBulkPrices?.({
    dir,
    fetch,
    emit(estimates) {
      if (closed || !state.account || state.status !== 'connected') return;
      state.estimates = estimates ?? null;
      history.setEstimates?.(estimates);
      if (history.recordMarket?.('sales', estimates)) dirty = true;
      notify();
    },
  });
  const comparisons = [];
  function loadMarkets() {
    if (closed || !createBulkPrices || !state.account || state.status !== 'connected' || comparisons.length)
      return;
    for (const market of comparisonMarkets) {
      const service = createBulkPrices({
        dir,
        fetch,
        market,
        emit(snapshot) {
          if (closed || !state.account || state.status !== 'connected') return;
          state.markets = { ...state.markets, [market]: snapshot ?? null };
          if (history.recordMarket?.(market, snapshot)) dirty = true;
          notify();
        },
      });
      comparisons.push(service);
    }
  }
  function pauseFeeds() {
    bulk?.pause();
    for (const service of comparisons) service.pause();
  }
  const history = createHistory({
    dir,
    fetch,
    defaultSteamSource: bulk ? 'hybrid' : 'listings',
    onAlerts(account, fired) {
      if (closed || state.status !== 'connected' || state.account?.id !== account) return;
      dirty = true;
      alerts.push(account, fired);
      notify();
    },
    onProgress: () => {
      // Starting a request doesn't change the SQLite history or inventory.
      if (!closed) notifyPrices?.(history.progress(state.account?.id));
    },
    emit: (patch) => {
      dirty = true;
      if (closed) return;
      if (patch && notifyPrices) {
        notifyPrices(history.progress(state.account?.id), patch);
      } else notify();
    },
  });

  function read() {
    if (session.list) {
      state.profiles = session.list();
      state.selectedProfile = session.selected();
    }
    if (dirty) {
      media = state.account ? history.get(state.account.id) : { prices: {}, history: {} };
      dirty = false;
    }
    return { ...state, ...media, steamSource: history.steamSource, priceSync: history.progress?.(state.account?.id) };
  }
  function updateTimer() {
    clearInterval(refreshTimer);
    if (state.status !== 'connected') {
      alerts.clear();
      pauseFeeds();
      history.pause();
      return;
    }
    if (!state.account) void bulk?.preload?.();
    refreshTimer = setInterval(() => {
      refresh(false).catch(() => {
        if (!closed && state.status === 'connected') {
          state.message = 'Inventory refresh failed. Retrying automatically.';
          notify();
        }
      });
    }, interval);
  }
  function event(message) {
    if (closed) return;
    if (message.type === 'status') {
      state.status = message.status;
      state.message = message.message;
      if (state.status !== 'connected') delete state.preparing;
      if (state.status !== 'connecting') delete state.qr;
      if (state.status === 'offline' || state.status === 'error') {
        delete state.account;
        delete state.estimates;
        delete state.markets;
        state.units = [];
        state.items = [];
        dirty = true;
      }
      updateTimer();
      if (!state.account) comparisons.length = 0;
    } else if (message.type === 'preparing' && !state.account) {
      state.preparing = { name: message.name, read: message.read, total: message.total };
    } else if (message.type === 'qr') {
      state.qr = message.url;
    } else if (message.type === 'inventory' && state.status === 'connected') {
      const { account, items, units } = message;
      try {
        session.identify?.(account);
      } catch {
        steam.close();
        event({ type: 'status', status: 'error', message: 'Cannot verify or save this Steam profile. Please sign in again.' });
        return;
      }
      delete state.preparing;
      if (state.account?.id !== account.id) {
        alerts.clear();
        delete state.estimates;
        delete state.markets;
      }
      Object.assign(state, { account, items, units });
      dirty = true;
      history.update({ account, items, units }, !!bulk);
      void bulk?.update({ items, units });
      loadMarkets();
      for (const service of comparisons) void service.update({ items, units });
    }
    notify();
  }
  function save(token) {
    session.save(token);
    state.remembered = session.exists();
    if (!closed) notify();
  }
  const tradeCatalog = require('./trades.cjs').tradeReader(fetch, dir);
  const tradeLog = require('./trade-log.cjs').createTradeLog(dir);
  const steam = createSteam({ dir, fetch, load: session.load, save, emit: event });
  function personal(account) {
    if (closed || !account || state.account?.id !== account || !history.personal)
      throw Error('Select your active Steam account.');
    return history.personal;
  }
  async function refresh(manual = true) {
    if (closed || checking || moving || state.status !== 'connected') return;
    checking = true;
    try {
      await steam.refresh();
      if (manual && !closed && state.status === 'connected') history.refresh();
    } finally {
      checking = false;
    }
  }
  async function move(unitId, itemId, direction) {
    if (closed || moving || checking || state.status !== 'connected')
      throw Error('Wait for a live inventory.');
    const unit = state.units.find((entry) => entry.id === unitId);
    if (!unit || !unit.loaded || !['in', 'out'].includes(direction))
      throw Error('Select a loaded storage unit.');
    const source = direction === 'in' ? state.items : unit.items;
    if (!source.some((item) => item.id === itemId)) throw Error('Item is no longer available.');
    if (direction === 'in' && unit.count >= 1000) throw Error('Storage unit is full.');
    // History resumes only with the inventory sent after Steam reconciles a move.
    history.pause();
    moving = true;
    try {
      await steam.move(unitId, itemId, direction);
    } catch (error) {
      if (!closed && state.status === 'connected') await steam.refresh().catch(() => {});
      throw error;
    } finally {
      moving = false;
    }
  }
  return {
    read,
    tradeCatalog,
    personal,
    async signInMarket(owner, target, signal) {
      if (!closed && state.status === 'connected' && state.account?.id === owner)
        return steam.signInMarket(owner, target, signal);
    },
    saveCost(account, ids, micros) {
      if (moving || state.status !== 'connected') throw Error('Wait for a live inventory.');
      personal(account).change(state, ids, micros);
    },
    async switchProfile(owner, id) {
      if (!session.select || closed || moving || checking || (state.account?.id ?? null) !== owner)
        throw Error('Wait for the current operation to finish.');
      if (id !== null && !session.list().some(p => p.id === id)) throw Error('Unknown Steam account.');
      if (id && state.account?.id === id) return;
      steam.close();
      event({ type: 'status', status: 'offline' });
      session.select(id);
      state.remembered = session.exists();
      if (id) await steam.resume();
      notify();
    },
    forgetProfile(id) {
      if (closed || moving || !session.forget || id === state.account?.id || id === session.selected())
        throw Error('Sign out before forgetting this Steam account.');
      session.forget(id);
      notify();
    },
    tradeHistory(account, before) {
      if (closed || !state.account || state.account.id !== account)
        throw Error('Connect the account to view its trade-ups.');
      return tradeLog.page(account, before);
    },
    tradePrices(market, names) {
      if (
        !Array.isArray(names) ||
        names.length > 2048 ||
        !names.every((x) => typeof x === 'string' && x.length < 512)
      )
        throw Error('Invalid trade-up price request.');
      const catalog = market === 'steam' ? bulk : comparisons[comparisonMarkets.indexOf(market)];
      return catalog?.quotes(names);
    },
    async craft(account, ids, catalogAt, confirm) {
      if (closed || moving || checking || state.status !== 'connected' || state.account?.id !== account)
        throw Error('Wait for a live inventory.');
      moving = true;
      let submitted = false;
      try {
        const index = await tradeCatalog();
        function checkCatalog() {
          if (
            !Number.isFinite(catalogAt) ||
            index.at !== catalogAt ||
            Date.now() - catalogAt >= 86400000 ||
            catalogAt > Date.now()
          )
            throw Error('Catalog changed. Review the trade-up again.');
        }
        checkCatalog();
        return await steam.craft(account, ids, index, confirm, () => {
          checkCatalog();
          history.pause();
          submitted = true;
        }, (inputs, output) => tradeLog.append(account, inputs, output));
      } catch (error) {
        if (submitted && !closed && state.status === 'connected') await steam.refresh().catch(() => {});
        throw error;
      } finally {
        moving = false;
      }
    },
    async manage(account, request, confirm, progress) {
      if (closed || moving || checking || state.status !== 'connected' || state.account?.id !== account)
        throw Error('Wait for a live inventory.');
      moving = true;
      let started = false;
      batch = new AbortController();
      try {
        return await steam.manage(account, request, confirm, batch.signal, progress, () => {
          history.pause();
          started = true;
        });
      } catch (error) {
        if (started && !closed && state.status === 'connected') await steam.refresh().catch(() => {});
        throw error;
      } finally {
        batch = undefined;
        moving = false;
      }
    },
    stopBatch() {
      batch?.abort();
    },
    isMoving: () => moving,
    prioritize: (names) => history.prioritize(names),
    async listingPrice(owner, id, code) {
      function current() {
        if (closed || moving || !owner || state.status !== 'connected' || state.account?.id !== owner ||
            (state.account.walletCurrency && state.account.walletCurrency !== code)) return;
        return state.items.find(item => item.id === id)?.marketName;
      }
      const name = current();
      if (!name) return { cancelled: true };
      const result = await history.listingPrice(owner, name, code);
      return name === current() ? result : { cancelled: true };
    },
    cancelListingPrice: () => history.cancelListingPrice(),
    changeAlert(account, request) {
      if (closed || state.status !== 'connected' || state.account?.id !== account)
        throw Error('Wait for a live inventory.');
      const rules = history.changeAlert(account, request, { ...state.markets, sales: state.estimates });
      if (request.action !== 'add') alerts.remove(request.id);
      dirty = true;
      notify();
      return rules;
    },
    setSteamSource(value) {
      if (closed || !bulk) throw Error('Market data unavailable.');
      history.setSteamSource(value);
      dirty = true;
      notify();
    },
    refresh,
    move,
    async login(remember) {
      if (typeof remember !== 'boolean' || !['offline', 'error'].includes(state.status)) {
        throw Error('Cancel the current session first.');
      }
      session.select?.(null);
      state.remembered = session.exists();
      await steam.login(remember);
    },
    async resume() {
      if (state.remembered) await steam.resume();
    },
    async logout() {
      if (moving) throw Error('Wait for the move to finish.');
      const signedOut = state.account?.id;
      await steam.logout();
      // A one-off QR sign-in may have an older saved profile for the same account.
      if (signedOut && session.list?.().some(p => p.id === signedOut)) {
        session.forget(signedOut);
        state.remembered = session.exists();
        notify();
      }
    },
    setStartup(enabled) {
      startup.set(enabled);
      state.startup = enabled;
      notify();
    },
    close() {
      closed = true;
      alerts.clear();
      clearInterval(refreshTimer);
      pauseFeeds();
      try {
        steam.close();
      } finally {
        tradeLog.close();
        history.close();
      }
    },
  };
}

function configureProfile(app) {
  // The public product name changed. Reuse the existing database and Chromium settings.
  const root = app.getPath('appData');
  if (app.commandLine.hasSwitch('user-data-dir') || app.getPath('userData') !== path.join(root, title)) return;
  const profile = path.join(root, 'OpenVault CS2');
  fs.mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
}

function run({ app, ipcMain, BrowserWindow, WebContentsView, dialog, net, safeStorage, Tray, Menu, session, shell }) {
  const smoke = !app.isPackaged && process.argv.includes('--smoke');
  const windows = process.platform === 'win32';
  const mac = process.platform === 'darwin';
  const linux = process.platform === 'linux';
  if (!smoke) configureProfile(app);
  if (windows) app.setAppUserModelId('app.openvault.cs2');
  if (!smoke && !app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  let win, tray, runtime, update, updates, marketView;
  let language = 'en';
  const localized = key => translate(language, key);
  let quitting = false;
  let earlyShow = false;
  let fallback = {
    status: 'offline',
    units: [],
    items: [],
    prices: {},
    history: {},
    startup: false,
    canStartup: false,
    remembered: false,
  };

  function show() {
    if (!win) {
      earlyShow = true;
      return;
    }
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  function state() {
    return runtime ? runtime.read() : fallback;
  }
  function setTrayMenu() {
    if (!tray || tray.isDestroyed()) return;
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: localized('Show OpenSkinVault'), click: show },
      { type: 'separator' },
      { label: localized('Quit'), click: () => app.quit() },
    ]));
  }
  function updateTray(status) {
    if (!tray || tray.isDestroyed()) return;
    const labels = {
      paused: localized('History paused while playing'),
      offline: localized('Sign in to Steam'),
      connecting: localized('Connecting'),
      connected: localized('Connected'),
      error: localized('Check Steam connection'),
    };
    const suffix = {
      available: localized('Update available'),
      ready: localized('Update ready'),
    }[updates?.read().status];
    tray.setToolTip([title, labels[status], suffix].filter(Boolean).join(' · '));
  }
  function notify() {
    // Batch progress events when many units are being scanned.
    if (quitting || update) return;
    update = setTimeout(() => {
      update = undefined;
      if (!win || win.isDestroyed()) return;
      const snapshot = state();
      marketView?.sync(snapshot);
      updateTray(snapshot.status);
      win.webContents.send('vault:changed', snapshot);
    }, 100);
  }
  function api(channel, handler) {
    ipcMain.handle('vault:' + channel, (_event, ...args) => {
      const frame = _event.senderFrame;
      if (
        !win ||
        win.isDestroyed() ||
        win.webContents !== _event.sender ||
        frame !== win.webContents.mainFrame ||
        !frame ||
        frame.url.split('#')[0] !== pageURL
      ) {
        throw Error('Invalid window.');
      }
      if (!runtime && channel === 'prioritize') return;
      if (!runtime && channel !== 'state' && channel !== 'language' && !channel.startsWith('updates:'))
        throw Error('Desktop services are unavailable.');
      return handler(...args);
    });
  }
  app.on('second-instance', (_event, args) => {
    if (!args.includes(backgroundFlag)) show();
  });
  if (mac && !smoke)
    app.on('activate', () => {
      if (win && !win.isDestroyed()) show();
    });
  app.on('before-quit', () => {
    quitting = true;
    marketView?.reset();
  });
  app.on('will-quit', () => {
    clearTimeout(update);
    updates?.close();
    if (tray && !tray.isDestroyed()) tray.destroy();
    runtime?.close();
  });
  app.on('window-all-closed', () => app.quit());

  app
    .whenReady()
    .then(async () => {
      win = new BrowserWindow({
        title: title + ' · v' + version,
        icon,
        width: 1440,
        height: 935,
        minWidth: 1024,
        minHeight: 700,
        show: false,
        backgroundColor: '#b4ff00',
        autoHideMenuBar: true,
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          backgroundThrottling: false,
          webviewTag: false,
        },
      });
      if (!mac) win.removeMenu();
      else
        Menu.setApplicationMenu(
          Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
        );
      const contents = win.webContents;
      marketView = createMarketView({
        win, WebContentsView, session, shell, state, refresh: () => runtime.refresh(false),
        clipboard: require('electron').clipboard,
        signIn: (owner, target, signal) => runtime.signInMarket(owner, target, signal),
      });
      contents.setWindowOpenHandler(() => ({ action: 'deny' }));
      contents.on('will-navigate', (event) => event.preventDefault());
      contents.on('will-attach-webview', (event) => event.preventDefault());
      contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      contents.session.setPermissionCheckHandler(() => false);
      win.on('page-title-updated', (event) => event.preventDefault());
      if ((windows || mac || linux) && !smoke) {
        try {
          const trayIcon = mac ? 'vaultTemplate.png' : linux ? 'tray.png' : 'vault.ico';
          tray = new Tray(path.join(__dirname, '../dist', trayIcon));
          tray.setToolTip(title);
          if (!mac) tray.on('click', show);
          setTrayMenu();
        } catch {
          tray?.destroy();
          tray = undefined;
        }
      }
      win.on('session-end', () => {
        quitting = true;
      });
      win.on('close', (event) => {
        // A Linux tray can exist even if no desktop indicator host is installed.
        if (!quitting && !linux && tray && !tray.isDestroyed()) {
          event.preventDefault();
          win.hide();
        }
      });
      const login = mac && app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin;
      const mode = launchMode(process.platform, process.argv, !!tray, login);
      win.once('ready-to-show', () => {
        if (smoke) return;
        if (earlyShow || mode === 'show') show();
        else if (mode === 'minimize') {
          win.showInactive();
          win.minimize();
        }
      });

      const { installAppImage, MacDiskImage } = require('./desktop-updates.cjs');
      const image = process.env.APPIMAGE;
      const config = fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'));
      let updater = null;
      if (app.isPackaged) {
        if (mac && ['arm64', 'x64'].includes(process.arch))
          updater = new MacDiskImage(session.fromPartition('openvault-updates'), shell, path.join(app.getPath('userData'), 'updates'));
        else if (config && process.arch === 'x64') {
          if (windows) updater = new (require('electron-updater').NsisUpdater)();
          else if (linux && image && path.isAbsolute(image)) updater = new (require('electron-updater').AppImageUpdater)();
        }
      }
      const noticeFile = path.join(app.getPath('userData'), 'last-update-notice.txt');
      let announced;
      if (!smoke) {
        try { announced = fs.readFileSync(noticeFile, 'utf8'); } catch { /* First launch. */ }
      }
      function announceUpdate(info) {
        if (smoke || info.status !== 'available' || !info.next || announced === info.next ||
            state().status === 'paused') return;
        announced = info.next;
        try {
          // A visible window already shows the version banner.
          if (!win.isVisible() || win.isMinimized()) {
            const { Notification } = require('electron');
            if (Notification.isSupported()) {
              const toast = new Notification({
                title: 'OpenSkinVault · ' + localized('Update available'),
                body: 'v' + info.next + ' · ' + localized('Review in Settings'), icon,
              });
              toast.on('click', show);
              toast.on('failed', () => console.warn('Desktop notification unavailable.'));
              toast.show();
            }
          }
          fs.writeFileSync(noticeFile, announced, 'utf8');
        } catch { /* Optional notifications must never interrupt the updater. */ }
      }
      updates = createUpdates({
        version,
        dir: app.getPath('userData'),
        updater,
        platform: process.platform,
        arch: process.arch,
        installImage: (...args) => installAppImage(app, image, ...args),
        fetch: (url, options) => net.fetch(url, options),
        isMoving: () => !!runtime?.isMoving(),
        notify: (info) => {
          if (quitting || win.isDestroyed()) return;
          if (info.status !== 'downloading' || info.percent === 0) updateTray(state().status);
          contents.send('vault:updates', info);
          announceUpdate(info);
        },
      });
      api('updates:read', updates.read);
      api('updates:automatic', enabled => updates.setAutomatic?.(enabled));
      api('updates:check', () => updates.check?.());
      api('updates:download', () => updates.download?.());
      api('updates:install', () => updates.install?.());
      api('state', state);
      api('language', (next) => {
        if (!isLanguage(next) || next === language) return;
        language = next;
        setTrayMenu();
        updateTray(state().status);
      });
      api('support', async (id) => {
        const { resolveLink } = await import('./support.mjs');
        const url = resolveLink(id);
        if (!url || smoke || quitting || !win.isVisible() || updates.read().status === 'installing')
          throw Error('Link unavailable.');
        return shell.openExternal(url);
      });
      const { createRateSource, createBulkPrices } = require('./bulk-prices.cjs');
      const readRates = createRateSource((url, options) => net.fetch(url, options));
      api('exchangeRates', () => smoke ? undefined : readRates());
      api('login', (remember) => runtime.login(remember));
      api('logout', () => {
        marketView.reset();
        return runtime.logout();
      });
      const ensureVisible = () => {
        if (smoke || quitting || win.isDestroyed() || !win.isVisible() || updates.read().status === 'installing')
          throw Error('Open the app before continuing.');
      };
      api('switchProfile', (owner, id) => {
        ensureVisible();
        marketView.reset();
        return runtime.switchProfile(owner, id);
      });
      api('forgetProfile', id => {
        ensureVisible();
        return runtime.forgetProfile(id);
      });
      api('costs', owner => runtime.personal(owner).costs(owner));
      api('saveCost', (owner, ids, micros) => {
        ensureVisible();
        runtime.saveCost(owner, ids, micros);
      });
      let fileOpen = false;
      api('historyFile', async (account, restore) => {
        const active = () => {
          ensureVisible();
          if (runtime.isMoving()) throw Error('Wait for item operations to finish.');
          return runtime.personal(account);
        };
        if (fileOpen) throw Error('Another backup dialog is open.');
        active();
        fileOpen = true;
        try {
          return await require('./personal.cjs').historyFile({ dialog, win, account, restore, active, language });
        } finally { fileOpen = false; }
      });
      api('refresh', () => runtime.refresh());
      api('prioritize', (names) => runtime.prioritize(names));
      api('listingPrice', (owner, id, code) => {
        ensureVisible();
        return runtime.listingPrice(owner, id, code);
      });
      api('cancelListingPrice', () => runtime.cancelListingPrice());
      win.on('hide', () => runtime?.cancelListingPrice());
      contents.on('render-process-gone', () => runtime?.cancelListingPrice());
      api('steamSource', (source) => runtime.setSteamSource(source));
      api('priceAlert', (account, request) => runtime.changeAlert(account, request));
      api('reviewListings', (owner, selection, target) => {
        ensureVisible();
        return marketView.review(owner, selection, target);
      });
      api('closeMarket', () => marketView.close());
      api('fitMarket', sidebar => marketView.fit(sidebar));
      api('copyMarketPrice', (value, currency) => marketView.copyPrice(value, currency));
      api('saveCsv', async (content) => {
        if (
          typeof content !== 'string' ||
          content.length > 40000000 ||
          !content.startsWith('\uFEFF"Asset ID"')
        )
          throw Error('Invalid CSV.');
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
          title: localized('Export inventory'),
          buttonLabel: localized('Save'),
          defaultPath: 'OpenSkinVault-' + new Date().toISOString().slice(0, 10) + '.csv',
          filters: [{ name: 'CSV', extensions: ['csv'] }],
        });
        if (canceled || !filePath) return false;
        if (path.extname(filePath).toLowerCase() !== '.csv') throw Error('Choose a .csv filename.');
        await fs.promises.writeFile(filePath, content, 'utf8');
        return true;
      });
      function notifyTransfer(title, done, total) {
        if (quitting || smoke) return;
        const { Notification } = require('electron');
        if (!Notification.isSupported()) return;
        const toast = new Notification({
          title: 'OpenSkinVault · ' + localized(title),
          body: translate(language, '{done} of {total} moves confirmed.', { done, total }) +
            (title === 'Transfer interrupted' ? ' ' + localized('Check your inventory.') : ''),
          icon,
        });
        toast.on('click', show);
        toast.on('failed', () => console.warn('Desktop notification unavailable.'));
        toast.show();
      }
      api('stopBatch', () => runtime.stopBatch());
      api('manage', (account, request) => {
        if (smoke || quitting || updates.read().status === 'installing')
          throw Error('Inventory unavailable.');
        const manage = report => runtime.manage(
          account,
          request,
          async (lines) => {
            if (quitting || win.isDestroyed() || !win.isVisible()) return false;
            const ok = await confirmTrade(win, account, lines, 'open', language);
            return (
              ok &&
              !quitting &&
              !win.isDestroyed() &&
              win.isVisible() &&
              updates.read().status !== 'installing'
            );
          },
          (done, total) => {
            report?.(done);
            if (!quitting && !win.isDestroyed()) contents.send('vault:batch', done, total);
          }
        );
        if (request?.type !== 'batch' || !Array.isArray(request.ids) || !request.ids.length || runtime.isMoving())
          return manage();
        return trackTransfer(win, request.ids.length, manage, notifyTransfer);
      });
      api('tradeCatalog', () => runtime.tradeCatalog());
      api('tradeHistory', (account, before) => runtime.tradeHistory(account, before));
      api('tradePrices', (market, names) => runtime.tradePrices(market, names));
      api('craft', (account, ids, catalogAt) => {
        if (smoke || quitting || updates.read().status === 'installing')
          throw Error('Trade-ups unavailable.');
        return runtime.craft(account, ids, catalogAt, async (lines) => {
          if (quitting || win.isDestroyed() || !win.isVisible()) return false;
          const accepted = await confirmTrade(win, account, lines, 'craft', language);
          return (
            accepted &&
            !quitting &&
            !win.isDestroyed() &&
            win.isVisible() &&
            updates.read().status !== 'installing'
          );
        });
      });
      api('move', (unit, item, direction) => {
        if (updates.read().status === 'installing') throw Error('Restarting to install an update.');
        const run = () => runtime.move(unit, item, direction);
        return runtime.isMoving() ? run() : trackTransfer(win, 1, run, notifyTransfer);
      });
      api('startup', (enabled) => runtime.setStartup(enabled));
      if (!smoke) {
        try {
          const dir = app.getPath('userData');
          fs.mkdirSync(dir, { recursive: true });
          runtime = createRuntime({
            dir,
            fetch: (url, options) => net.fetch(url, options),
            notify,
            notifyPrices: (sync, patch) => {
              if (!quitting && !win.isDestroyed()) contents.send('vault:prices', sync, patch);
            },
            getLanguage: () => language,
            notifyAlert: (body) => {
              const { Notification } = require('electron');
              if (quitting || win.isDestroyed() || !Notification.isSupported()) return;
              const toast = new Notification({ title: 'OpenSkinVault · ' + localized('Price alert'), body, icon });
              toast.on('click', show);
              toast.on('failed', () => console.warn('Desktop notification unavailable.'));
              toast.show();
            },
            session: require('./profiles.cjs').profiles(dir, folder => localSession(folder, safeStorage)),
            startup: linux
              ? linuxStartup(app, app.isPackaged)
              : mac
              ? macStartup(app, !!tray && app.isPackaged)
              : windowsStartup(app, windows && !!tray && app.isPackaged),
            createSteam: require('./steam.cjs').createSteam,
            createHistory: require('./history.cjs').createHistory,
            createBulkPrices: (options) => createBulkPrices({ ...options, readRates }),
          });
        } catch {
          fallback = { ...fallback, status: 'error', message: 'Could not open local desktop services.' };
        }
      }
      await win.loadFile(page, { hash: smoke ? '' : mode === 'show' ? 'intro' : 'background' });
      updates.start();
      notify();
      if (runtime) {
        try {
          await runtime.resume();
        } catch {
          console.warn('Automatic Steam sign-in was unavailable.');
        }
      }
    })
    .catch(() => app.exit(1));
}

module.exports = { createRuntime, windowsStartup, localSession, configureProfile };
if (process.versions.electron && process.type === 'browser') run(require('electron'));
