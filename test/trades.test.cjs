'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildIndex, validateContract, tradeReader, submitContract } = require('../electron/trades.cjs');
const { candidates, forecast, valueContract } = require('../src/trade.ts');
const { describeItem } = require('../electron/catalog.cjs');
const GlobalOffensive = require('globaloffensive');
const { Reader } = require('protobufjs/minimal');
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
      { ...raw(0), id: String(0xf000000000010007n) },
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
  const bad = buildIndex(
    skins.map((x) => (x === d ? { ...d, min_float: d.max_float } : x)),
    crates
  );
  assert.equal(bad.inputs['7/1'], undefined);
  assert.equal(bad.pools['A/4'], undefined);
  assert.equal(bad.inputs['7/2'].name, 'Beta');
  assert.equal(bad.excluded, 1);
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
function mockClient() {
  const requests = [];
  const user = Object.assign(new EventEmitter(), {
    packageName: 'steam-user',
    packageVersion: '5.3.0',
    steamID: { getSteamID64: () => 'A' },
    logOn() {},
    logOff() {},
    gamesPlayed() {},
    sendToGC: (...args) => requests.push(args),
  });
  const gc = Object.assign(new GlobalOffensive(user), { haveGCSession: true, inventory: list() });
  return { user, gc, requests };
}
function checkRequest(requests, inputs, recipe) {
  assert.equal(requests.length, 1);
  const [app, message, header, bytes] = requests[0];
  assert.equal(app, 730);
  assert.equal(message, 1002);
  assert.deepEqual(header, {});
  const reader = Reader.create(bytes);
  assert.equal(reader.uint32(), 8);
  assert.equal(reader.uint32(), recipe);
  for (const id of inputs) {
    assert.equal(reader.uint32(), 16);
    assert.equal(reader.uint64().toString(), id);
  }
  assert.equal(reader.pos, reader.len);
}
function respond(user, recipe, id) {
  const reply = Buffer.alloc(16);
  reply.writeInt16LE(recipe, 0);
  reply.writeUInt16LE(1, 6);
  reply.writeBigUInt64LE(BigInt(id), 8);
  user.emit('receivedFromGC', 730, 1003, reply);
}
async function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { user, gc, requests } = mockClient();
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
  const craft = (confirm = async () => true, log) => app.craft('A', ids(list()), index, confirm, () => {}, log);
  return { app, user, gc, requests, craft };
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
  const { user, gc, requests, craft } = await setup(t);
  const recorded = [];
  const result = craft(undefined, (inputs, output) => recorded.push({ inputs, output }));
  await Promise.resolve();
  checkRequest(requests, ids(list()), 4);
  await assert.rejects(craft());
  respond(user, 5, '42');
  respond(user, 4, '43');
  assert.equal(recorded.length, 0);
  assert.equal(gc.listenerCount('craftingComplete'), 1);
  gc.inventory = [{ ...raw(1, 3), id: '43' }];
  gc.emit('itemAcquired', gc.inventory[0]);
  assert.deepEqual(await result, { id: '43', name: 'Ruby (Well-Worn)' });
  assert.equal(recorded.length, 1);
  assert.deepEqual(ids(recorded[0].inputs), ids(list()));
  assert.equal(recorded[0].output.name, 'Ruby (Well-Worn)');
  assert.equal(recorded[0].output.id, '43');
  assert.equal(gc.listenerCount('craftingComplete'), 0);
  assert.equal(requests.length, 1);
});
test('a local log failure cannot turn a confirmed trade-up into a failed result', async (t) => {
  const { user, gc, requests, craft } = await setup(t);
  const result = craft(undefined, () => { throw Error('disk full'); });
  await Promise.resolve();
  gc.inventory = [{ ...raw(1, 3), id: '43' }];
  respond(user, 4, '43');
  assert.deepEqual(await result, { id: '43', name: 'Ruby (Well-Worn)', historyWarning: true });
  assert.equal(requests.length, 1);
});
test('trade history persists exact assets only for the requested account', (t) => {
  const fs = require('node:fs');
  const { createTradeLog } = require('../electron/trade-log.cjs');
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'vault-trade-'));
  const log = createTradeLog(dir);
  t.after(() => {
    log.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const lines = list().map((item) => ({ id: item.id, name: 'Sample', float: 0.12345, stickers: ['not saved'] }));
  log.append('A', lines, { id: '1', name: 'Test 1' });
  log.append('A', lines, { id: '1', name: 'Duplicate' });
  log.append('B', lines, { id: '1', name: 'Different account' });
  log.close();
  assert.equal(log.page('B').entries[0].output.name, 'Different account');
  const { entries } = log.page('A');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].output.name, 'Test 1');
  assert.deepEqual(entries[0].inputs[0], { id: lines[0].id, name: 'Sample', float: 0.12345 });
});
test('trade history shows newest entries first without repeating page boundaries', (t) => {
  const log = require('../electron/trade-log.cjs').createTradeLog();
  t.after(() => log.close());
  const lines = list();
  for (let i = 1; i <= 21; i++) log.append('A', lines, { id: String(i), name: 'Test ' + i });
  const page = log.page('A');
  assert.equal(page.entries.length, 20);
  assert.equal(page.more, true);
  assert.equal(page.entries[0].output.name, 'Test 21');
  const tail = log.page('A', page.entries.at(-1).seq);
  assert.equal(tail.more, false);
  assert.equal(tail.entries.length, 1);
  assert.equal(tail.entries[0].output.name, 'Test 1');
  assert.throws(() => log.page('A', -1));
});
test('timeout blocks resubmission even after refresh', async (t) => {
  const { app, gc, requests, craft } = await setup(t);
  const result = craft();
  await Promise.resolve();
  t.mock.timers.tick(21000);
  await assert.rejects(result, /unknown.*No matching response/);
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
  await assert.rejects(next, /unknown.*Connection interrupted/);
  t.mock.timers.tick(120000);
  assert.equal(requests.length, 2);
});

test('protobuf craft preserves recipe zero and StatTrak Covert IDs, including uint64 max', async () => {
  for (const recipe of [0, 15]) {
    const { user, gc, requests } = mockClient();
    gc.inventory = recipe === 0 ? list() : list(5, 3, true);
    gc.inventory[0].id = '18446744073709551615';
    const inputs = ids(gc.inventory);
    const result = submitContract(gc, inputs, recipe, new AbortController().signal);
    const output = '9007199254741999';
    gc.inventory = [{ id: output }];
    gc.emit('itemAcquired', gc.inventory[0]);
    respond(user, recipe, output);
    assert.equal(await result, output);
    checkRequest(requests, inputs, recipe);
  }
});
test('no active Steam transport reports an unsent contract and removes its listeners', async (t) => {
  const { user, gc, requests, craft } = await setup(t);
  user.steamID = null;
  const result = craft();
  await Promise.resolve();
  t.mock.timers.tick(21000);
  await assert.rejects(result, /not sent/);
  assert.equal(requests.length, 0);
  assert.equal(gc.listenerCount('craftingComplete'), 0);
});
test('a transport exception after starting delivery never resends even after refresh', async (t) => {
  const { user, app, requests, craft } = await setup(t);
  user.sendToGC = (...args) => {
    requests.push(args);
    throw Error('Delivery uncertain');
  };
  await assert.rejects(craft(), /unknown.*delivery/);
  await app.refresh();
  await assert.rejects(craft(), /reconnect/);
  assert.equal(requests.length, 1);
});
test('a matching response without inventory reconciliation stays locked and identifies the output', async (t) => {
  const { user, app, requests, craft } = await setup(t);
  const result = craft();
  await Promise.resolve();
  respond(user, 4, '43');
  respond(user, 4, '44');
  t.mock.timers.tick(21000);
  await assert.rejects(result, /#43.*inventory/i);
  await app.refresh();
  await assert.rejects(craft(), /reconnect/);
  assert.equal(requests.length, 1);
});
test('shared finishes participate in each pool but cannot be selected as ambiguous inputs', () => {
  const joint = buildIndex(
    skins.map((x) => (x === d ? { ...d, collections: [...d.collections, ...e.collections] } : x)),
    crates
  );
  assert.equal(joint.inputs['7/4'], undefined);
  for (const p of [1, 2]) {
    const out = forecast(candidates(state(list(10, p)), joint), joint);
    assert.deepEqual(
      out.map((x) => x.chance),
      [0.5, 0.5]
    );
    assert(out.some((x) => x.name.includes('Scarlet')));
  }
});
test('unresolved rare IDs quarantine only the affected outcome pool', () => {
  const partial = buildIndex(
    [...skins, null],
    [...crates, { contains: [e], contains_rare: [{ id: 'unknown' }] }]
  );
  assert.equal(partial.excluded, 1);
  assert.equal(partial.pools['B/5'], undefined);
  assert.equal(partial.inputs['7/5'], undefined);
  assert.equal(partial.inputs['7/3'].name, 'Ruby');
  assert.equal(partial.pools['B/4'].length, 1);
});
test('a failed unit retry waits for confirmation and resumes on cancel', async (t) => {
  const { gc, app, requests, craft } = await setup(t);
  gc.inventory.push({ id: '10000', def_index: 1201, casket_contained_item_count: 1 });
  let scans = 0;
  gc.getCasketContents = (_, reply) => {
    scans++;
    reply(null, []);
  };
  await app.refresh();
  const delay = async () => {
    t.mock.timers.tick(60001);
    await new Promise(setImmediate);
  };
  assert.deepEqual(
    await craft(async () => {
      await delay();
      assert.equal(scans, 1);
      return false;
    }),
    { cancelled: true }
  );
  t.mock.timers.tick(501);
  await new Promise(setImmediate);
  assert.equal(scans, 2);
  const sent = craft(async () => {
    await delay();
    assert.equal(scans, 2);
    return true;
  });
  await new Promise(setImmediate);
  assert.equal(requests.length, 1);
  gc.emit('craftingComplete', -1, []);
  await assert.rejects(sent, /rejected/);
});
test('inventory revalidation catches changes even without GC events', async (t) => {
  const { gc, requests, craft } = await setup(t);
  await assert.rejects(
    craft(async () => {
      gc.inventory[0].paint_wear = 0.11;
      return true;
    }),
    /Ineligible/
  );
  assert.equal(requests.length, 0);
});
test('catalog versions must match before and after the final confirmation', async (t) => {
  const { createRuntime } = require('../electron/main.cjs');
  t.mock.timers.enable({ apis: ['Date'], now: 1700000000000 });
  let emit,
    dialogs = 0,
    sent = 0;
  const runtime = createRuntime({
    session: { exists: () => false },
    startup: { enabled: () => false },
    notify() {},
    fetch: async (url) => ({ ok: true, json: async () => (url.endsWith('skins.json') ? skins : crates) }),
    createHistory: () => ({ pause() {}, update() {}, close() {} }),
    createSteam: (options) => {
      emit = options.emit;
      return {
        async craft(owner, ids, idx, confirm, onSubmit) {
          if (!(await confirm([]))) return { cancelled: true };
          onSubmit();
          sent++;
        },
        close() {},
      };
    },
  });
  t.after(() => runtime.close());
  emit({ type: 'status', status: 'connected' });
  emit({ type: 'inventory', ...state(list()) });
  assert.throws(() => runtime.tradeHistory('B'), /account/);
  assert.deepEqual(runtime.tradeHistory('A').entries, []);
  const first = (await runtime.tradeCatalog()).at;
  const confirm = () => {
    dialogs++;
    return true;
  };
  t.mock.timers.tick(86400001);
  await assert.rejects(runtime.craft('A', ids(list()), first, confirm), /Catalog changed/);
  assert.equal(dialogs, 0);
  const current = (await runtime.tradeCatalog()).at;
  await assert.rejects(
    runtime.craft('A', ids(list()), current, () => {
      t.mock.timers.tick(86400001);
      return confirm();
    }),
    /Catalog changed/
  );
  assert.equal(dialogs, 1);
  assert.equal(sent, 0);
  assert.equal(runtime.isMoving(), false);
  assert.deepEqual(runtime.tradeHistory('A').entries, []);
});
