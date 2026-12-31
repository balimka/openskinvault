'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRuntime, windowsStartup, localSession, configureProfile } = require('../electron/main.cjs');
const { trackTransfer } = require('../electron/transfer-progress.cjs');

test('taskbar progress follows confirmations and background notifications distinguish partial moves', async () => {
  const bars = [], alerts = [];
  const win = {
    setProgressBar: value => bars.push(value), isDestroyed: () => false,
    isVisible: () => true, isMinimized: () => false, isFocused: () => false,
  };
  const notify = (...args) => alerts.push(args);
  const partial = { done: 1, message: 'Stopped.' };
  assert.equal(await trackTransfer(win, 4, report => { report(1); return partial; }, notify), partial);
  assert.deepEqual(bars, [0, 0.25, -1]);
  assert.deepEqual(alerts, [['Transfer stopped', 1, 4]]);
  await assert.rejects(trackTransfer(win, 4, report => {
    report(2);
    throw Error('unconfirmed');
  }, notify), /unconfirmed/);
  assert.deepEqual(alerts[1], ['Transfer interrupted', 2, 4]);
  assert.equal(bars.at(-1), -1);
  win.isFocused = () => true;
  await trackTransfer(win, 1, async () => {}, notify);
  assert.equal(alerts.length, 2);
  win.isVisible = () => false;
  await trackTransfer(win, 1, async () => {}, notify);
  assert.deepEqual(alerts[2], ['Transfer complete', 1, 1]);
});

test('unavailable taskbar and notification services cannot fail or repeat a confirmed transfer', async () => {
  let calls = 0;
  const fail = () => { throw Error('unavailable'); };
  const win = { isDestroyed: () => false, setProgressBar: fail, isVisible: () => false };
  const result = await trackTransfer(win, 2, () => { calls++; return { done: 2 }; }, fail);
  assert.equal(calls, 1);
  assert.equal(result.done, 2);
});

test('the renamed app keeps the existing profile and respects isolated profiles', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const defaultDir = path.join(root, require('../package.json').productName);
  const legacyDir = path.join(root, 'OpenVault CS2');
  const paths = { appData: root, userData: defaultDir };
  const app = {
    getPath: key => paths[key],
    setPath: (key, value) => { paths[key] = value; },
    commandLine: { hasSwitch: () => false },
  };
  configureProfile(app);
  assert.equal(paths.userData, legacyDir);
  assert.equal(paths.sessionData, legacyDir);
  assert.ok(fs.statSync(legacyDir).isDirectory());
  paths.userData = paths.sessionData = path.join(root, 'custom');
  configureProfile(app);
  assert.equal(paths.userData, path.join(root, 'custom'));
  paths.userData = defaultDir;
  app.commandLine.hasSwitch = key => key === 'user-data-dir';
  configureProfile(app);
  assert.equal(paths.userData, defaultDir);
});

const unit = { id: '90', loaded: true, count: 1, items: [{ id: '1' }] };
const snapshot = { type: 'inventory', account: { id: 'demo' }, units: [unit], items: [{ id: '2' }] };
const minute = 60000;

function setup(t, createBulkPrices) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const calls = [];
  let emit,
    saved = false;
  const runtime = createRuntime({
    createBulkPrices,
    session: {
      exists: () => saved,
      save: (value) => {
        saved = !!value;
      },
    },
    startup: { enabled: () => false, supported: true, set: (value) => calls.push(value) },
    notify: () => {},
    createHistory: () => ({
      pause: () => calls.push('pause'),
      update: (value) => calls.push(value.account.id),
      get: () => ({ prices: { Crate: { value: 5 } }, history: {} }),
      refresh: () => calls.push('quote'),
      sample: () => { calls.push('sample'); return false; },
      close: () => calls.push('history closed'),
    }),
    createSteam: (options) => {
      emit = options.emit;
      return {
        login: (remember) => {
          emit({ type: 'status', status: 'connecting' });
          emit({ type: 'qr', url: 'fixture' });
          if (remember) options.save('only-for-this-test');
        },
        logout() {
          options.save(null);
          emit({ type: 'status', status: 'offline' });
        },
        resume: () => calls.push('resume'),
        suspend: () => calls.push('suspend'),
        wake: () => { calls.push('wake'); return false; },
        move: (...args) => calls.push(args),
        refresh: () => calls.push('refresh'),
        close: () => calls.push('steam closed'),
      };
    },
  });
  const status = (value) => emit({ type: 'status', status: value });
  return { runtime, calls, emit, status };
}

test('inventory starts all alternative feeds in the background without opening Markets', (t) => {
  const feeds = [],
    stopped = [];
  const { runtime, emit, status } = setup(t, ({ market, emit: notify }) => ({
    update() {
      feeds.push(market);
      notify(market === 'buff163' ? undefined : { prices: { Crate: market ? 2 : 6 } });
    },
    pause() {
      stopped.push(market);
    },
  }));
  status('connected');
  emit(snapshot);
  assert.deepEqual(feeds, [undefined, 'csfloat', 'buff163', 'skinport', 'csmoney']);
  const s = runtime.read();
  assert.equal(s.markets.csfloat.prices.Crate, 2);
  assert.equal(s.markets.buff163, null);
  assert.equal(s.estimates.prices.Crate, 6);
  assert.equal(s.prices.Crate.value, 5);
  status('offline');
  assert.equal(runtime.read().markets, undefined);
  assert.deepEqual(stopped, feeds);
  runtime.close();
});

test('bulk estimates stay separate from confirmed Steam quotes and stop with the session', (t) => {
  const estimates = { at: Date.now(), prices: { Crate: 99 }, expires: Date.now() + minute };
  let push;
  const events = [];
  const { runtime, status, emit } = setup(t, (options) => {
    if (options.market) return { update() {}, pause() {} };
    push = options.emit;
    return {
      update(inventory) {
        assert.deepEqual(Object.keys(inventory).sort(), ['items', 'units']);
        events.push('update');
        push(estimates);
      },
      pause: () => events.push('pause'),
    };
  });
  status('connected');
  emit(snapshot);
  assert.deepEqual(runtime.read().estimates, estimates);
  assert.equal(runtime.read().prices.Crate.value, 5);
  assert.deepEqual(runtime.read().history, {});
  status('paused');
  emit(snapshot);
  status('connected');
  emit(snapshot);
  status('offline');
  push(estimates);
  assert.equal(runtime.read().estimates, undefined);
  runtime.close();
  assert.deepEqual(events, ['update', 'pause', 'pause']);
});

test('idle disconnect keeps price sampling active without background inventory reads', async (t) => {
  const { runtime, emit, status, calls } = setup(t);
  await runtime.login(true);
  assert.equal(runtime.read().qr, 'fixture');
  assert.equal(runtime.read().remembered, true);
  assert.ok(!JSON.stringify(runtime.read()).includes('only-for-this-test'));
  status('connected');
  emit(snapshot);
  assert.equal(runtime.read().qr, undefined);
  assert.equal(runtime.read().prices.Crate.value, 5);
  t.mock.timers.tick(15 * minute);
  await Promise.resolve();
  status('paused');
  emit(snapshot);
  t.mock.timers.tick(45 * minute);
  assert.equal(runtime.read().inventoryMode, 'cached');
  assert.equal(calls.filter(x => x === 'sample').length, 4);
  assert.equal(calls.filter(x => x === 'demo').length, 1);
  assert.ok(!calls.includes('refresh') && !calls.includes('wake'));
  await assert.rejects(runtime.refresh(), /sync with CS2/);
  assert.equal(runtime.read().inventoryMode, 'cached');
  await runtime.logout();
  assert.equal(runtime.read().remembered, false);
  assert.equal(runtime.read().account, undefined);
  assert.deepEqual(runtime.read().history, {});
  runtime.close();
  t.mock.timers.tick(60 * minute);
  assert.deepEqual(calls.slice(-2), ['steam closed', 'history closed']);
});

test('accepts moves only with valid membership and an active connection', async (t) => {
  const { runtime, emit, status, calls } = setup(t);
  t.after(() => runtime.close());
  status('connected');
  emit(snapshot);
  await assert.rejects(runtime.move('90', '1', 'in'));
  await assert.rejects(runtime.move('90', '2', 'out'));
  await assert.rejects(runtime.move('90', '2', 'unknown'));
  await runtime.move('90', '2', 'in');
  await runtime.move('90', '1', 'out');
  assert.deepEqual(calls.slice(-4), ['pause', ['90', '2', 'in'], 'pause', ['90', '1', 'out']]);
  status('paused');
  await assert.rejects(runtime.move('90', '1', 'out'), /sync with CS2/);
});

test('login item is opt-in and follows Windows startup approvals', () => {
  const changes = [];
  let allowed = true;
  const app = {
    getPath: () => 'C:\\Example App\\OpenVault.exe',
    getLoginItemSettings: (options) => ({
      openAtLogin: changes.at(-1)?.openAtLogin === true && changes.at(-1).args[0] === options.args[0],
      executableWillLaunchAtLogin: allowed,
    }),
    setLoginItemSettings: (value) => changes.push(value),
  };
  const startup = windowsStartup(app, true);
  assert.equal(startup.enabled(), false);
  assert.equal(changes.length, 0);
  startup.set(true);
  assert.deepEqual(changes[0], {
    path: app.getPath(),
    args: ['--start-in-tray'],
    openAtLogin: true,
    enabled: true,
  });
  assert.equal(startup.enabled(), true);
  allowed = false;
  assert.equal(startup.enabled(), false);
  startup.set(false);
  assert.equal(changes.length, 2);
  assert.throws(() => windowsStartup(app, false).set(true));
});

test('stored login uses the OS-protected result and is removed on request', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openvault-desktop-'));
  t.after(() => fs.rmdirSync(dir));
  const service = {
    getSelectedStorageBackend: () => 'gnome_libsecret',
    isEncryptionAvailable: () => true,
    encryptString: () => Buffer.from('mock OS storage'),
    decryptString: (value) => (value.toString() === 'mock OS storage' ? 'demo' : null),
  };
  const session = localSession(dir, service);
  assert.equal(session.load(), null);
  session.save('demo');
  assert.equal(session.load(), 'demo');
  assert.equal(fs.readFileSync(path.join(dir, 'steam-login.bin'), 'utf8'), 'mock OS storage');
  session.save(null);
  assert.equal(session.exists(), false);
  service.isEncryptionAvailable = () => false;
  assert.throws(() => session.save('demo'));
  assert.equal(session.exists(), false);
});

test('real desktop modules start offline without a remembered account', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openvault-offline-'));
  const runtime = createRuntime({
    dir,
    notify() {},
    fetch: () => assert.fail('Unexpected request during offline startup'),
    session: localSession(dir, {}),
    startup: windowsStartup({ getPath: () => 'example' }, false),
    createSteam: require('../electron/steam.cjs').createSteam,
    createHistory: require('../electron/history.cjs').createHistory,
  });
  t.after(() => {
    runtime.close();
    fs.rmSync(path.join(dir, 'openvault.sqlite'), { force: true });
    fs.rmdirSync(dir);
  });
  await runtime.resume();
  assert.deepEqual(runtime.read(), {
    status: 'offline',
    steamSource: 'listings',
    units: [],
    items: [],
    prices: {},
    history: {},
    priceSync: undefined,
    canStartup: false,
    startup: false,
    remembered: false,
  });
});

test('desktop defaults to Smart Hybrid, with separate sales and listing modes', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openvault-fast-'));
  let send;
  const calls = [];
  const runtime = createRuntime({
    dir,
    notify() {},
    fetch: () => assert.fail('Unexpected individual price check'),
    session: { exists: () => false },
    startup: { enabled: () => false },
    createSteam: ({ emit }) => {
      send = emit;
      return { close() {}, suspend() {} };
    },
    createHistory: require('../electron/history.cjs').createHistory,
    createBulkPrices: ({ market, emit }) => ({
      preload() {
        calls.push('preload');
      },
      update() {
        calls.push(market || 'steam');
        emit({ prices: { Case: 2.5 }, at: Date.now(), expires: Date.now() + minute });
      },
      pause() {},
    }),
  });
  t.after(() => {
    runtime.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  assert.equal(runtime.read().steamSource, 'hybrid');
  send({ type: 'status', status: 'connected' });
  assert.deepEqual(calls, ['preload']);
  send({ ...snapshot, items: [], units: [{ ...unit, items: [{ marketName: 'Case' }] }] });
  assert.equal(runtime.read().history.total[0].value, 2.5);
  assert.deepEqual(runtime.read().priceSync.waiting, ['Case']);
  runtime.setSteamSource('listings');
  assert.deepEqual(runtime.read().priceSync.waiting, ['Case']);
  assert.deepEqual(runtime.read().history, {});
  runtime.setSteamSource('sales');
  assert.equal(runtime.read().history.total[0].priced, 1);
  assert.equal(runtime.read().priceSync, undefined);
});
