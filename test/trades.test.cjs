'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildIndex, validateContract, tradeReader } = require('../electron/trades.cjs');
const { candidates, forecast, valueContract } = require('../src/trade.ts');
const { describeItem } = require('../electron/catalog.cjs');
const { EventEmitter } = require('node:events');
const { createSteam } = require('../electron/steam.cjs');

const skin = (id, name, rarity, collection = 'A') => ({
  id,
  name,
  rarity: { name: rarity },
  collections: [{ id: collection, name: collection }],
  weapon: { weapon_id: 7 },
  paint_index: id,
  min_float: 0.1,
  max_float: 0.7,
  stattrak: true,
  category: { name: 'Rifles' },
});
const a = skin(1, 'Alpha', 'Classified'),
  b = skin(2, 'Beta', 'Classified', 'B');
const c = skin(3, 'Ruby', 'Covert'),
  d = skin(4, 'Scarlet', 'Covert'),
  e = skin(5, 'Cherry', 'Covert', 'B');
const knife = {
  ...skin(6, '★ Knife', 'Covert'),
  category: { name: 'Knives' },
  paint_index: null,
  min_float: null,
  max_float: null,
};
const gloves = { ...skin(7, '★ Gloves', 'Covert'), category: { name: 'Gloves' }, stattrak: false };
const skins = [a, { ...b, max_float: 0.5 }, c, d, e, knife, gloves];
const crates = [
  { contains: [c, d], contains_rare: [knife, knife] },
  { contains: [e], contains_rare: [gloves] },
];
const index = buildIndex(skins, crates);
const catalog = {
  crates: {},
  skins: { 7: Object.fromEntries(skins.map((x) => [x.id, { name: x.name, marketable: true }])) },
};
function raw(i, paint = 1, st = false) {
  return {
    id: String(9007199254740993n + BigInt(i)),
    def_index: 7,
    paint_index: paint,
    paint_wear: 0.4,
    quality: st ? 9 : 4,
    rarity: paint < 3 ? 5 : 6,
    ...(st ? { kill_eater_value: 0 } : {}),
  };
}
const state = (items) => ({
  account: { id: 'A' },
  units: [],
  items: items.map((x) => describeItem(x, catalog)),
});
const list = (n = 10, p = 1, st = false) => Array.from({ length: n }, (_, i) => raw(i, p, st));
const ids = (items) => items.map((x) => x.id);
const recipe = (items) => validateContract(state(items), items, index, 'A', ids(items)).recipe;
test('standard, Souvenir, StatTrak and Covert recipe selection and input guards', () => {
  assert.equal(recipe(list()), 4);
  assert.equal(recipe([{ ...raw(0), quality: 12 }, ...list().slice(1)]), 4);
  assert.equal(recipe(list(10, 1, true)), 14);
  assert.equal(recipe(list(5, 3)), 5);
  assert.equal(recipe(list(5, 3, true)), 15);
  for (const rows of [
    list(9),
    list(11),
    list(4, 3),
    list(6, 3),
    list(5),
    list(10, 3),
    list(5, 5, true),
    ...[
      raw(1),
      raw(0, 3),
      raw(0, 1, true),
      { ...raw(0), id: '0123' },
      { ...raw(0), casket_id: '9' },
      { ...raw(0), paint_wear: 0.0999 },
      { ...raw(0), paint_wear: 0.7001 },
      { ...raw(0), quality: 1 },
    ].map((x) => [x, ...list().slice(1)]),
  ])
    assert.throws(() => recipe(rows));
  assert.throws(() => validateContract(state(list()), list(), index, 'B', ids(list())));
});
test('collection share, normalized float and one market listing for overlapping results', () => {
  const items = list().map((x, i) => (i < 6 ? x : raw(i, 2)));
  const picks = candidates(state(items), index);
  const out = forecast(picks, index);
  assert.deepEqual(
    out.map((x) => x.chance),
    [0.4, 0.3, 0.3]
  );
  assert.ok(out.every((x) => Math.abs(x.float - 0.46) < 1e-10));
  assert.deepEqual(forecast([...picks.slice(1), picks[1]], index), []);
  assert.deepEqual(forecast(picks.slice(1), index), []);
  assert.equal(forecast(candidates(state(list(5, 3, true)), index), index)[0].name, '★ StatTrak™ Knife');
  assert.equal(forecast(candidates(state(list(5, 5)), index), index)[0].chance, 1);
  assert.equal(candidates(state(list(5, 5, true)), index).length, 0);
});
test('exact minimum / maximum and degenerate ranges', () => {
  for (const wear of [0.1, 0.7]) {
    const items = list().map((x) => ({ ...x, paint_wear: wear }));
    const out = forecast(candidates(state(items), index), index);
    assert.equal(out[0].float, wear);
  }
  assert.throws(() => buildIndex([{ ...a, min_float: a.max_float }], []));
});
test('no invented profit if either side is missing prices', () => {
  const out = [{ chance: 0.5, price: 12.5 }, { chance: 0.5 }];
  assert.deepEqual(valueContract([2, 4], out), { cost: 6, expected: undefined, gain: undefined });
  out[1].price = 7.5;
  assert.deepEqual(valueContract([2, 4], out), { cost: 6, expected: 10, gain: 4 });
  assert.equal(valueContract([2, undefined], out).gain, undefined);
});
test('public trade catalog is lazy and reused across previews', async () => {
  let calls = 0;
  const read = tradeReader(async (url) => {
    calls++;
    return { ok: true, json: async () => (url.endsWith('skins.json') ? skins : crates) };
  });
  assert.equal(calls, 0);
  await Promise.all([read(), read()]);
  assert.deepEqual((await read()).pools, index.pools);
  assert.equal(calls, 2);
});
async function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const requests = [];
  const user = Object.assign(new EventEmitter(), {
    steamID: { getSteamID64: () => 'A' },
    logOn() {},
    logOff() {},
    gamesPlayed() {},
  });
  const gc = Object.assign(new EventEmitter(), {
    haveGCSession: true,
    inventory: list(),
    craft: (...args) => requests.push(args),
  });
  const app = createSteam({
    emit() {},
    load: () => 'fixture',
    save() {},
    fetch: async () => ({ ok: true, json: async () => catalog }),
    makeClient: () => ({ user, gc }),
  });
  t.after(() => app.close());
  app.resume();
  user.emit('loggedOn');
  t.mock.timers.tick(5000);
  gc.emit('connectedToGC');
  await app.refresh();
  const craft = (confirm = async () => true) => app.craft('A', ids(list()), index, confirm, () => {});
  return { app, gc, requests, craft };
}
test('cancel and stale inventory during manual confirmation never send', async (t) => {
  const { gc, requests, craft } = await setup(t);
  assert.deepEqual(
    await craft(async (lines) => {
      assert.equal(lines.length, 10);
      return false;
    }),
    { cancelled: true }
  );
  await assert.rejects(
    craft(async () => {
      gc.emit('itemRemoved', gc.inventory[0]);
      return true;
    }),
    /changed/
  );
  assert.equal(requests.length, 0);
});
test('submit once using exact IDs, require matching response and reconciled inventory', async (t) => {
  const { gc, requests, craft } = await setup(t);
  const result = craft();
  await Promise.resolve();
  assert.deepEqual(requests, [[ids(list()), 4]]);
  await assert.rejects(craft());
  gc.emit('craftingComplete', 5, ['42']);
  gc.emit('craftingComplete', 4, ['43']);
  assert.equal(gc.listenerCount('craftingComplete'), 1);
  gc.inventory = [{ ...raw(1, 3), id: '43' }];
  gc.emit('itemAcquired', gc.inventory[0]);
  assert.deepEqual(await result, { id: '43', name: 'Ruby (Well-Worn)' });
  assert.equal(gc.listenerCount('craftingComplete'), 0);
  assert.equal(requests.length, 1);
});
test('timeout blocks resubmission even after refresh', async (t) => {
  const { app, gc, requests, craft } = await setup(t);
  const result = craft();
  await Promise.resolve();
  t.mock.timers.tick(21000);
  await assert.rejects(result, /unknown/);
  await app.refresh();
  await assert.rejects(craft(), /reconnect/);
  assert.equal(requests.length, 1);
  assert.equal(gc.listenerCount('craftingComplete'), 0);
});
test('disconnect and explicit rejection never retry', async (t) => {
  const { gc, requests, craft, app } = await setup(t);
  const first = craft();
  await Promise.resolve();
  gc.emit('craftingComplete', -1, []);
  await assert.rejects(first, /rejected/);
  await app.refresh();
  const next = craft();
  await Promise.resolve();
  gc.emit('disconnectedFromGC');
  await assert.rejects(next, /unknown/);
  t.mock.timers.tick(120000);
  assert.equal(requests.length, 2);
});

test('installed GC client encodes all 64-bit asset IDs without number rounding', () => {
  const client = require('globaloffensive').prototype;
  const inputs = ids(list(5, 3, true));
  let sent = 0;
  client.craft.call(
    {
      _send(_type, _proto, buffer) {
        sent++;
        buffer.flip();
        assert.equal(buffer.readInt16(), 15);
        assert.equal(buffer.readInt16(), inputs.length);
        for (const id of inputs) assert.equal(buffer.readUint64().toString(), id);
      },
    },
    inputs,
    15
  );
  assert.equal(sent, 1);
});
