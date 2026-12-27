'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRuntime, windowsStartup, localSession } = require('../electron/main.cjs');

const unit = { id: '90', loaded: true, count: 1, items: [{ id: '1' }] };
const snapshot = { type: 'inventory', account: { id: 'demo' }, units: [unit], items: [{ id: '2' }] };
const minute = 60000;

function setup(t, createBulkPrices) {
  t.mock.timers.enable({ apis: ['setInterval'] });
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
        move: (...args) => calls.push(args),
        refresh: () => calls.push('refresh'),
        close: () => calls.push('steam closed'),
      };
    },
  });
  const status = (value) => emit({ type: 'status', status: value });
  return { runtime, calls, emit, status };
}

test('opening Markets starts each alternative once and keeps them isolated from Steam', (t) => {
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
  runtime.loadMarkets();
  status('connected');
  emit(snapshot);
  assert.equal(feeds.length, 1);
  runtime.loadMarkets();
  runtime.loadMarkets();
  assert.deepEqual(feeds, [undefined, 'csfloat', 'buff163']);
  const s = runtime.read();
  assert.equal(s.markets.csfloat.prices.Crate, 2);
  assert.equal(s.markets.buff163, null);
  assert.equal(s.estimates.prices.Crate, 6);
  assert.equal(s.prices.Crate.value, 5);
  status('offline');
  assert.equal(runtime.read().markets, undefined);
  assert.deepEqual(stopped, [undefined, 'csfloat', 'buff163']);
  runtime.close();
});

test('bulk estimates stay separate from confirmed Steam quotes and stop with the session', (t) => {
  const estimates = { at: Date.now(), prices: { Crate: 99 }, expires: Date.now() + minute };
  let push;
  const events = [];
  const { runtime, status, emit } = setup(t, (options) => {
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
  assert.deepEqual(events, ['update', 'pause', 'update', 'pause', 'pause']);
});

test('suspends scans and ignores late snapshots, then accepts fresh inventory', async (t) => {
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
  await runtime.refresh();
  assert.deepEqual(calls, ['pause', 'demo', 'refresh', 'pause']);
  status('connected');
  emit(snapshot);
  await runtime.refresh();
  assert.deepEqual(calls.slice(-3), ['demo', 'refresh', 'quote']);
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
  await assert.rejects(runtime.move('90', '1', 'out'));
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
