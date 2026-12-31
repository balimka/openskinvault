'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { inventoryCache } = require('../electron/inventory-cache.cjs');
const { createRuntime } = require('../electron/main.cjs');
const { createHistory } = require('../electron/history.cjs');
const { createSteam } = require('../electron/steam.cjs');

const id = '76561198000000001';
const other = '76561198000000002';
const minute = 60_000;
const snapshot = {
  account: { id, name: 'Test' },
  items: [{ id: '2', name: 'Case', marketName: 'Case' }],
  units: [{ id: '90', name: 'Box', loaded: true, count: 1,
    items: [{ id: '3', name: 'Case', marketName: 'Case' }] }],
};

function folder(t, close) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openvault-inventory-'));
  t.after(() => {
    close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('cache is isolated, validates IDs, ignores partial reads and rejects corrupt data', t => {
  const dir = folder(t), cache = inventoryCache(dir), now = Date.now();
  assert.ok(cache.write({ ...snapshot, account: { ...snapshot.account, extra: 'private' } }, now));
  assert.deepEqual(cache.read(id), { ...snapshot, at: now });
  assert.equal(cache.read(other), undefined);
  assert.equal(cache.read('../other'), undefined);
  assert.equal(cache.write({ ...snapshot, units: [{ ...snapshot.units[0], loaded: false }] }, now), false);
  assert.equal(cache.write({ ...snapshot, items: snapshot.units[0].items }, now), false);
  assert.equal(cache.write({ ...snapshot, items: [{ id: '17293822569102708641', name: 'Fake' }] }, now), false);
  assert.deepEqual(cache.read(id), { ...snapshot, at: now });
  const file = path.join(dir, 'profiles', id, 'inventory-v1.json');
  fs.writeFileSync(file, JSON.stringify({ ...snapshot, at: now, account: { id: other, name: 'Other' } }));
  assert.equal(cache.read(id), undefined);
  fs.writeFileSync(file, '{');
  assert.equal(cache.read(id), undefined);
});

function setup(t, cached = true, readSales) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: Date.now() });
  const dir = folder(t, () => app.close()), cache = inventoryCache(dir), calls = [], writes = [], feeds = new Map();
  if (cached) cache.write(snapshot, Date.now() - 3 * minute);
  let profile = id, logins = 0, reads = 0;
  const user = Object.assign(new EventEmitter(), {
    steamID: { getSteamID64: () => id }, logOn() { logins++; }, logOff() {},
    gamesPlayed: games => calls.push(games),
  });
  const gc = Object.assign(new EventEmitter(), {
    haveGCSession: true,
    inventory: [{ id: '90', def_index: 1201, casket_contained_item_count: 1 }, { id: '2', def_index: 4904 }],
    getCasketContents(unit, reply) { reads++; reply(null, [{ id: '3', casket_id: unit, def_index: 4904 }]); },
    addToCasket(unit, item) { writes.push([unit, item]); },
  });
  const app = createRuntime({
    dir, readSales, notify() {}, startup: { enabled: () => false },
    session: { exists: () => !!profile, selected: () => profile, load: () => 'fixture', save() {},
      list: () => [{ id }, { id: other }], select: value => { profile = value; }, forget() {} },
    fetch: () => assert.fail('Unexpected network request'),
    createSteam: options => createSteam({ ...options, dir: undefined, trace() {}, makeClient: () => ({ user, gc }),
      fetch: async () => ({ ok: true, json: async () => ({ crates: { 4904: { name: 'Case', marketable: true } }, skins: {} }) }) }),
    createHistory,
    createBulkPrices: ({ market = 'sales', emit }) => {
      feeds.set(market, emit);
      return {
        pause() {},
        update() { emit({ at: Date.now(), prices: { Case: 2 }, expires: Date.now() + 60 * minute }); },
        quotes(names) {
          const value = market === 'skinport' ? 8 : .05;
          return { prices: Object.fromEntries(names.map(name => [name, value])) };
        },
      };
    },
  });
  app.setSteamSource('sales');
  function join() {
    user.emit('loggedOn');
    t.mock.timers.tick(3000);
    gc.emit('connectedToGC');
  }
  return { app, cache, user, gc, calls, writes, feeds, join, logins: () => logins, reads: () => reads };
}

test('background valuations track originals and adjustments together without opening Markets or starting CS2', async t => {
  const { app, cache, feeds, logins } = setup(t, true, async () => ({
    at: Date.now(), sales: { Case: { median: .125, volume: 4 }, Other: { median: .2, volume: 10 } },
  }));
  const units = Array.from({ length: 10 }, (_, i) => ({
    ...snapshot.units[0], id: String(90 + i), items: [{ ...snapshot.units[0].items[0], id: String(200 + i) }],
  }));
  cache.write({ ...snapshot, units }, Date.now());
  await app.resume();
  await new Promise(setImmediate);
  const first = Date.now();
  for (const [market, emit] of feeds) emit({
    at: first, expires: first + 3600000, prices: { Case: market === 'skinport' ? 8 : .05 },
  });
  t.mock.timers.tick(1500);
  assert.deepEqual(Object.keys(app.read().skinportSales.sales), ['Case']);
  assert.equal(app.read().realisticHistory.skinport.total.at(-1).value, 1.25);
  t.mock.timers.tick(15 * minute - 1500);
  const state = app.read();
  assert.equal(Object.keys(state.realisticHistory).length, 5);
  for (const [market, series] of Object.entries(state.realisticHistory)) {
    assert.equal(Object.keys(series).length, 11);
    for (const [scope, points] of Object.entries(series)) {
      const n = scope === 'total' ? 10 : 1;
      const point = points.at(-1);
      assert.equal(point.at, first + 15 * minute);
      assert.equal(point.original, market === 'skinport' ? 8 * n : .05 * n);
      assert.equal(point.value, market === 'skinport' ? .125 * n : .05 * n);
      assert.equal(point.adjusted, market === 'skinport' ? n : 0);
    }
  }
  assert.equal(state.marketHistory.skinport.total.at(-1).value, 80);
  const { summarize } = require('../src/model.ts');
  const view = summarize(state, Date.now(), 'skinport');
  assert.equal(view.total, 1.25);
  assert.equal(view.inventoryValue, .125);
  assert.equal(view.rows[0].value, .125);
  assert.equal(view.displayPrices.Case.original, 8);
  assert.equal(view.history.total.at(-1).value, view.total);
  const original = summarize(state, Date.now(), 'skinport', false);
  assert.equal(original.total, 80);
  assert.equal(original.inventoryValue, 8);
  assert.deepEqual(app.tradePrices('skinport', ['Other', 'Unowned'], true).prices, { Other: .2, Unowned: .05 });
  assert.deepEqual(app.tradePrices('skinport', ['Other'], false).prices, { Other: 8 });
  assert.equal(original.history.total.at(-1).value, 80);
  assert.equal(logins(), 0);
  await app.logout();
  assert.equal(app.read().realisticHistory, undefined);
});

test('late catalog changes cannot skip the next shared quarter-hour sample', async t => {
  const { app, feeds, reads, calls } = setup(t);
  await app.resume();
  const first = Date.now();
  t.mock.timers.tick(6_000);
  for (const emit of feeds.values()) emit({ at: Date.now(), prices: { Case: 3 }, expires: Date.now() + 60 * minute });
  t.mock.timers.tick(15 * minute - 6_000);
  const state = app.read();
  assert.equal(Object.keys(state.marketHistory).length, 4);
  for (const series of [state.history, ...Object.values(state.marketHistory)]) {
    for (const scope of ['90', 'total']) {
      assert.deepEqual(series[scope].map(p => p.at), [first, first + 6000, first + 15 * minute]);
      assert.equal(series[scope].at(-1).value, 3);
    }
  }
  assert.equal(reads(), 0);
  assert.deepEqual(calls, []);
});

test('all ten cached units and total keep the same clock, excluding expired feeds', async t => {
  const { app, cache, feeds, logins } = setup(t);
  const units = Array.from({ length: 10 }, (_, i) => ({
    ...snapshot.units[0], id: String(90 + i), items: [{ ...snapshot.units[0].items[0], id: String(200 + i) }],
  }));
  assert.ok(cache.write({ ...snapshot, units }, Date.now()));
  await app.resume();
  const start = Date.now();
  t.mock.timers.tick(5000);
  for (const [market, emit] of feeds) {
    emit({ at: Date.now(), prices: { Case: 3 }, expires: start + (market === 'skinport' ? 30 : 60) * minute });
  }
  t.mock.timers.tick(15 * minute - 5000);
  t.mock.timers.tick(15 * minute);
  const state = app.read();
  for (const [market, history] of Object.entries({ ...state.marketHistory, sales: state.history })) {
    const expected = start + (market === 'skinport' ? 15 : 30) * minute;
    for (const key of [...units.map(u => u.id), 'total']) {
      assert.equal(history[key].at(-1).at, expected);
      assert.equal(history[key].at(-1).value, key === 'total' ? 30 : 3);
    }
  }
  assert.equal(logins(), 0);
});

test('cached launch, history and fresh prices on all markets never start CS2', async t => {
  const { app, logins, calls, feeds, cache } = setup(t);
  await app.resume();
  assert.equal(app.read().inventoryMode, 'cached');
  assert.equal(app.read().history.total[0].value, 2);
  t.mock.timers.tick(15 * minute);
  assert.equal(app.read().history.total.length, 2);
  for (const [market, emit] of feeds) {
    emit({ at: Date.now(), prices: { Case: 3 }, expires: Date.now() + minute });
    const data = app.read();
    assert.equal((market === 'sales' ? data.history : data.marketHistory[market]).total.at(-1).value, 3);
  }
  assert.equal(feeds.size, 5);
  await app.refresh(false);
  assert.equal(logins(), 0);
  assert.deepEqual(calls, []);
  cache.write({ ...snapshot, account: { id: other, name: 'Other' }, units: [] }, Date.now());
  await app.switchProfile(id, other);
  assert.equal(app.read().units.length, 0);
  assert.equal(app.read().account.id, other);
  assert.equal(logins(), 0);
  app.forgetProfile(id);
  assert.equal(cache.read(id), undefined);
  await app.logout();
  assert.equal(cache.read(other), undefined);
});

test('first sync caches inventory, suspends after two minutes and only reopens on request', async t => {
  const { app, join, cache, calls, reads, user, gc } = setup(t, false);
  await app.resume();
  join();
  await new Promise(setImmediate);
  assert.equal(cache.read(id).units[0].items[0].id, '3');
  t.mock.timers.tick(119999);
  assert.equal(app.read().inventoryMode, 'live');
  t.mock.timers.tick(1);
  assert.equal(app.read().inventoryMode, 'cached');
  assert.deepEqual(calls.at(-1), []);
  user.emit('playingState', true);
  await assert.rejects(app.refresh(), /sync with CS2/);
  user.emit('playingState', false);
  gc.emit('connectedToGC');
  t.mock.timers.tick(15 * minute);
  assert.equal(calls.filter(g => g.length).length, 1);
  assert.equal(reads(), 1);
  assert.equal(app.read().history.total.length, 2);
  const refresh = app.refresh();
  assert.equal(app.read().inventoryMode, 'syncing');
  t.mock.timers.tick(1);
  assert.deepEqual(calls.at(-1), [730]);
  gc.emit('connectedToGC');
  await refresh;
  assert.equal(reads(), 2);
  assert.equal(app.read().inventoryMode, 'live');
});

test('stale selection never reaches Steam and the fresh snapshot replaces it', async t => {
  const { app, join, cache, writes, gc } = setup(t);
  await app.resume();
  gc.inventory.pop();
  const move = app.move('90', '2', 'in');
  join();
  await assert.rejects(move, /no longer available/);
  assert.equal(cache.read(id).items.length, 0);
  assert.deepEqual(writes, []);
});

test('a confirmed move wakes once, invalidates the old cache and stores the reconciled items', async t => {
  const { app, join, cache, writes, gc, calls } = setup(t);
  await app.resume();
  const move = app.move('90', '2', 'in');
  assert.equal(writes.length, 0);
  join();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(cache.read(id), undefined);
  assert.deepEqual(writes, [['90', '2']]);
  gc.inventory.pop();
  gc.inventory[0].casket_contained_item_count = 2;
  gc.getCasketContents = (unit, reply) => reply(null, ['2','3'].map(id => ({ id, casket_id: unit, def_index: 4904 })));
  gc.emit('itemCustomizationNotification', ['90'], 1013);
  await Promise.resolve();
  t.mock.timers.tick(500);
  await move;
  assert.equal(cache.read(id).units[0].count, 2);
  assert.equal(calls.filter(g => g.length).length, 1);
});

test('starting the game releases a live GC and price tracking continues after the game exits', async t => {
  const { app, join, calls, user, reads } = setup(t, false);
  await app.resume();
  join();
  await new Promise(setImmediate);
  user.emit('playingState', true);
  assert.equal(app.read().inventoryMode, 'cached');
  assert.deepEqual(calls.at(-1), []);
  user.emit('playingState', false);
  t.mock.timers.tick(15 * minute);
  assert.equal(app.read().history.total.length, 2);
  assert.equal(reads(), 1);
  assert.equal(calls.filter(g => g.length).length, 1);
});

test('Stop cancels a cached batch during sign-in without sending a move', async t => {
  const { app, user, gc, calls, writes } = setup(t);
  await app.resume();
  const result = app.manage(id, { type: 'batch', ids: ['2'], unit: '90', direction: 'in' });
  assert.equal(app.isMoving(), true);
  app.stopBatch();
  await assert.rejects(result, /Stopped/);
  user.emit('loggedOn');
  t.mock.timers.tick(minute);
  gc.emit('connectedToGC');
  assert.deepEqual(calls, []);
  assert.deepEqual(writes, []);
  assert.equal(app.read().inventoryMode, 'cached');
  assert.equal(app.isMoving(), false);
});

test('timeout cancels the action and late welcomes cannot start a transfer', async t => {
  const { app, gc, user, calls, writes } = setup(t);
  await app.resume();
  const move = app.move('90', '2', 'in');
  user.emit('loggedOn');
  t.mock.timers.tick(90_001);
  await assert.rejects(move, /sync with CS2/);
  const count = calls.length;
  gc.emit('connectedToGC');
  t.mock.timers.tick(10 * minute);
  assert.equal(calls.length, count);
  assert.deepEqual(writes, []);
  assert.equal(app.read().inventoryMode, 'cached');
});
