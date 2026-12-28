'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { confirmTrade } = require('./confirm.cjs');
const { createUpdates } = require('./updates.cjs');
const { listingUrl } = require('./listings.cjs');

const { macStartup, linuxStartup, launchMode, backgroundFlag } = require('./desktop.cjs');
const title = 'OpenSkinVault CS2';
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
    for (const market of ['csfloat', 'buff163']) {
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
    defaultSteamSource: bulk ? 'sales' : 'listings',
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
    if (dirty) {
      media = state.account ? history.get(state.account.id) : { prices: {}, history: {} };
      dirty = false;
    }
    return { ...state, ...media, steamSource: history.steamSource, priceSync: history.progress?.(state.account?.id) };
  }
  function updateTimer() {
    clearInterval(refreshTimer);
    if (state.status !== 'connected') {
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
      delete state.preparing;
      if (state.account?.id !== account.id) {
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
  const steam = createSteam({ dir, fetch, load: session.load, save, emit: event });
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
    tradePrices(market, names) {
      if (
        !Array.isArray(names) ||
        names.length > 2048 ||
        !names.every((x) => typeof x === 'string' && x.length < 512)
      )
        throw Error('Invalid trade-up price request.');
      return { steam: bulk, csfloat: comparisons[0], buff163: comparisons[1] }[market]?.quotes(names);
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
        });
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
      await steam.login(remember);
    },
    async resume() {
      if (state.remembered) await steam.resume();
    },
    async logout() {
      if (moving) throw Error('Wait for the move to finish.');
      await steam.logout();
    },
    setStartup(enabled) {
      startup.set(enabled);
      state.startup = enabled;
      notify();
    },
    close() {
      closed = true;
      clearInterval(refreshTimer);
      pauseFeeds();
      try {
        steam.close();
      } finally {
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

function run({ app, ipcMain, BrowserWindow, dialog, net, safeStorage, Tray, Menu, session, shell }) {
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
  let win, tray, runtime, update, updates;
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
  function updateTray(status) {
    if (!tray || tray.isDestroyed()) return;
    const labels = {
      paused: 'History paused while playing',
      offline: 'Sign in to Steam',
      connecting: 'Connecting',
      connected: 'Connected',
      error: 'Check Steam connection',
    };
    const suffix = { available: 'Update available', ready: 'Update ready' }[updates?.read().status];
    tray.setToolTip([title, labels[status], suffix].filter(Boolean).join(' · '));
  }
  function notify() {
    // Batch progress events when many units are being scanned.
    if (quitting || update) return;
    update = setTimeout(() => {
      update = undefined;
      if (!win || win.isDestroyed()) return;
      const snapshot = state();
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
      if (!runtime && channel !== 'state' && !channel.startsWith('updates:'))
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
        title,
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
          tray.setContextMenu(
            Menu.buildFromTemplate([
              { label: 'Show OpenSkinVault', click: show },
              { type: 'separator' },
              { label: 'Quit', click: () => app.quit() },
            ])
          );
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
      updates = createUpdates({
        version: require('../package.json').version,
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
        },
      });
      api('updates:read', updates.read);
      api('updates:check', () => updates.check?.());
      api('updates:download', () => updates.download?.());
      api('updates:install', () => updates.install?.());
      api('state', state);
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
      api('logout', () => runtime.logout());
      api('refresh', () => runtime.refresh());
      api('prioritize', (names) => runtime.prioritize(names));
      api('steamSource', (source) => runtime.setSteamSource(source));
      api('reviewListings', (owner, selection) => {
        if (smoke || quitting || !win.isVisible() || updates.read().status === 'installing')
          throw Error('Inventory unavailable.');
        return shell.openExternal(listingUrl(state(), owner, selection));
      });
      api('saveCsv', async (content) => {
        if (
          typeof content !== 'string' ||
          content.length > 40000000 ||
          !content.startsWith('\uFEFF"Asset ID"')
        )
          throw Error('Invalid CSV.');
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
          title: 'Export inventory',
          defaultPath: 'OpenSkinVault-' + new Date().toISOString().slice(0, 10) + '.csv',
          filters: [{ name: 'CSV', extensions: ['csv'] }],
        });
        if (canceled || !filePath) return false;
        if (path.extname(filePath).toLowerCase() !== '.csv') throw Error('Choose a .csv filename.');
        await fs.promises.writeFile(filePath, content, 'utf8');
        return true;
      });
      api('stopBatch', () => runtime.stopBatch());
      api('manage', (account, request) => {
        if (smoke || quitting || updates.read().status === 'installing')
          throw Error('Inventory unavailable.');
        return runtime.manage(
          account,
          request,
          async (lines) => {
            if (quitting || win.isDestroyed() || !win.isVisible()) return false;
            const ok = await confirmTrade(win, account, lines, 'open');
            return (
              ok &&
              !quitting &&
              !win.isDestroyed() &&
              win.isVisible() &&
              updates.read().status !== 'installing'
            );
          },
          (done, total) => {
            if (!quitting && !win.isDestroyed()) contents.send('vault:batch', done, total);
          }
        );
      });
      api('tradeCatalog', () => runtime.tradeCatalog());
      api('tradePrices', (market, names) => runtime.tradePrices(market, names));
      api('craft', (account, ids, catalogAt) => {
        if (smoke || quitting || updates.read().status === 'installing')
          throw Error('Trade-ups unavailable.');
        return runtime.craft(account, ids, catalogAt, async (lines) => {
          if (quitting || win.isDestroyed() || !win.isVisible()) return false;
          const accepted = await confirmTrade(win, account, lines);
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
        return runtime.move(unit, item, direction);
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
            session: localSession(dir, safeStorage),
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
      await win.loadFile(page, { hash: !smoke && mode === 'show' ? 'intro' : '' });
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
