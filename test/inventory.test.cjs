'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const P = require('globaloffensive/protobufs/generated/_load.js');
const { Reader } = require('protobufjs/minimal');
const { describeItem } = require('../electron/catalog.cjs');
const { createSteam } = require('../electron/steam.cjs');
const { inventoryCsv, storageCsv } = require('../src/csv.ts');
const { validateAction, sendAction, performAction } = require('../electron/inventory-actions.cjs');
const catalog = {
  crates: { 4904: { name: 'Kilowatt Case' }, 4014: { name: 'EMS Katowice 2014 Challengers' } },
  keys: { 1394: { name: 'Kilowatt Case Key' } },
  skins: {
    7: { 282: { name: 'AK-47 | Redline', marketable: true, rarity: { name: 'Classified', color: '#d32ce6' } } },
  },
  stickers: { 23: { name: 'Sticker | Good, "morning"' } },
};
const unit = { id: '99', def_index: 1201, custom_name: 'Old', casket_contained_item_count: 0 };
const skin = {
  id: '100000000000000001',
  def_index: 7,
  paint_index: 282,
  paint_seed: 123,
  paint_wear: 0.235812345,
  stickers: [{ slot: 3, sticker_id: 23, wear: 0.125 }],
};
const box = { id: '100000000000000002', def_index: 4904 };
const key = { id: '100000000000000003', def_index: 1394 };
const capsule = { id: '100000000000000004', def_index: 4014 };
const raw = [skin, box, key, capsule];
const snapshot = { items: raw.map((x) => describeItem(x, catalog)), units: [unit] };
const open = { type: 'open', id: box.id, key: key.id };
const equip = { type: 'equip', id: skin.id, slot: 14, team: 2 };
const setup = async (t, inventory = [{ ...unit }, ...raw.map((x) => ({ ...x }))]) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [], trace = [];
  const user = Object.assign(new EventEmitter(), {
    logOn() {},
    logOff() {},
    gamesPlayed() {},
    steamID: { getSteamID64: () => 'demo', accountid: 42 },
  });
  const gc = Object.assign(new EventEmitter(), {
    haveGCSession: true,
    inventory,
    getCasketContents: (id, cb) =>
      cb(
        null,
        gc.inventory.filter((x) => x.casket_id === id)
      ),
    _send: (...args) => {
      calls.push(args);
    },
    nameItem: (...args) => calls.push(args),
    addToCasket: (...args) => calls.push(args),
    removeFromCasket: (...args) => calls.push(args),
  });
  const steam = createSteam({
    trace: (event, details) => trace.push({ event, ...details }),
    emit() {},
    load: () => 'fixture',
    save() {},
    fetch: async () => ({ ok: true, json: async () => catalog }),
    makeClient: () => ({ user, gc }),
  });
  t.after(() => steam.close());
  steam.resume();
  user.emit('loggedOn');
  t.mock.timers.tick(5000);
  gc.emit('connectedToGC');
  await steam.refresh();
  const controller = new AbortController(),
    progress = [];
  const manage = (a, confirm = async () => false) =>
    steam.manage(
      'demo',
      a,
      confirm,
      controller.signal,
      (...x) => progress.push(x),
      () => {}
    );
  return { gc, user, calls, manage, controller, progress, steam, trace };
};
test('a conflicting location logs the cause before sending anything, without account or asset IDs', async t => {
  const { gc, manage, calls, trace } = await setup(t);
  gc.inventory[1].casket_id = '123456789';
  await assert.rejects(manage({ type: 'batch', direction: 'in', unit: unit.id, ids: [skin.id] }), /location changed/);
  assert.deepEqual(calls, []);
  assert.equal(trace.find(row => row.event === 'location-mismatch')?.reason, 'other-unit');
  assert.equal(trace.at(-1).done, 0);
  assert.doesNotMatch(JSON.stringify(trace), /demo|123456789|100000000000000001|Redline/);
});

test('transfer log rotates and survives an unavailable log directory', t => {
  const fs = require('node:fs'), path = require('node:path');
  const { createMoveLog } = require('../electron/move-log.cjs');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'vault-log-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'moves.log');
  fs.writeFileSync(file, 'x'.repeat(1024 * 1024));
  const trace = createMoveLog(dir);
  trace('confirmed', { done: 1 });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).done, 1);
  assert.ok(fs.existsSync(file + '.1'));
  assert.doesNotThrow(() => createMoveLog(file)('confirmed', { done: 1 }));
});
test('catalog exposes per-copy float, seed, stickers, rarity and collection', () => {
  const x = snapshot.items[0];
  assert.equal(x.float, skin.paint_wear);
  assert.equal(x.seed, 123);
  assert.equal(x.collection, 'The Phoenix Collection');
  assert.equal(x.rarity, 'Classified');
  assert.equal(x.rarityColor, '#d32ce6');
  const invalid = { name: x.name, rarity: { color: 'url(https://example.com)' } };
  assert.equal(describeItem(skin, { skins: { 7: { 282: invalid } } }).rarityColor, undefined);
  assert.equal(x.stickers[0].wear, 0.125);
  assert.equal(x.stickers[0].slot, 3);
  assert.equal(snapshot.items[1].container.keyDef, 1394);
});
test('trade deadlines survive catalog mapping for skins, cases and unrecognized assets', () => {
  const date = new Date('2032-01-03T08:00:00Z');
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(date.getTime() / 1000);
  const attribute = [{ def_index: 75, value_bytes: bytes }];
  assert.equal(describeItem({ ...skin, tradable_after: date }, catalog).tradableAfter, date.getTime());
  assert.equal(describeItem({ ...box, attribute }, catalog).tradableAfter, date.getTime());
  assert.equal(describeItem({ ...skin, attribute }, {}).tradableAfter, date.getTime());
  assert.equal(describeItem({ ...skin, tradable_after: new Date(NaN) }, catalog).tradableAfter, undefined);
  assert.equal(describeItem({ ...skin, flags: 8 }, catalog).tradableAfter, undefined);
});
test('CSV preserves IDs, quotes cells and prevents spreadsheet formula interpretation', () => {
  const item = snapshot.items[0];
  const csv = inventoryCsv([item, snapshot.items[1]], ' =SUM(2,3)', 'buff163', {
    [item.marketName]: { at: 0, value: 123.45 },
  });
  assert(csv.startsWith('\ufeff"Asset ID"'));
  assert(csv.includes('\t' + skin.id));
  assert(csv.includes("' =SUM(2,3)"));
  assert(csv.includes('""morning""'));
  assert(csv.includes('0.235812345'));
  assert(csv.includes('"BUFF163","123.45","Priced","1970-01-01T00:00:00.000Z"'));
  assert(csv.includes('"No price"'));
  assert.equal(csv.trimEnd().split('\r\n').length, 3);
});
test('storage names are validated and only a matching unit change finishes the operation', async (t) => {
  const { gc, calls, manage } = await setup(t);
  const rename = { type: 'rename', name: 'Нови скинове', id: unit.id };
  for (const name of ['Old', ' ', 'A\nB', 'x'.repeat(21)]) await assert.rejects(manage({ ...rename, name }));
  const pending = manage(rename);
  assert.deepEqual(calls, [['0', '99', rename.name]]);
  gc.inventory[0].custom_name = rename.name;
  gc.emit('itemChanged', unit, gc.inventory[0]);
  assert.match((await pending).message, /renamed/);
});
test('bulk moves reject duplicates and stale IDs, serialize requests, and stop between items', async (t) => {
  const { gc, calls, manage, controller, progress } = await setup(t);
  const req = { type: 'batch', direction: 'in', unit: '99', ids: [skin.id, box.id] };
  await assert.rejects(manage({ ...req, ids: [skin.id, skin.id] }));
  await assert.rejects(manage({ ...req, ids: [skin.id, '00001'] }));
  const pending = manage(req);
  await assert.rejects(manage(req));
  assert.deepEqual(calls, [['99', skin.id]]);
  gc.emit('itemCustomizationNotification', ['98'], 1013);
  assert.equal(calls.length, 1);
  gc.inventory[1].casket_id = '99';
  gc.inventory[0].casket_contained_item_count = 1;
  gc.emit('itemCustomizationNotification', ['99'], 1013);
  await Promise.resolve();
  controller.abort();
  t.mock.timers.tick(401);
  assert.equal((await pending).done, 1);
  assert.deepEqual(progress, [
    [0, 2],
    [1, 2],
  ]);
  assert.equal(calls.length, 1);
});
test('bulk timeout stops the rest and never retries', async (t) => {
  const { calls, manage } = await setup(t);
  const pending = manage({ type: 'batch', direction: 'in', unit: '99', ids: [box.id, skin.id] });
  t.mock.timers.tick(15000);
  await assert.rejects(pending, /0 of 2/);
  assert.equal(calls.length, 1);
});
const storage = (loose = 0) => [
  { ...unit, casket_contained_item_count: 2 },
  { ...unit, id: '98' },
  { ...skin, casket_id: '99' },
  { ...box, casket_id: '99' },
  ...Array.from({ length: loose }, (_, i) => ({ ...box, id: String(1000 + i) })),
];
const between = { type: 'batch', direction: 'between', unit: '99', destination: '98', ids: [skin.id, box.id] };
test('a faux case cannot be opened, selected or occupy the last transit slot', async t => {
  const phantom = { id: '17293822569102708641', def_index: 4001 };
  const { manage, calls, user } = await setup(t, [...storage(997), phantom]);
  const invalid = manage({ type: 'batch', direction: 'in', unit: '98', ids: [phantom.id] });
  t.mock.timers.tick(15000); // A regression that sends a request must fail instead of waiting for a fake GC.
  await assert.rejects(invalid, /Invalid batch|no longer available/);
  await assert.rejects(manage({ type: 'open', id: phantom.id }, async () => true));
  assert.deepEqual(calls, []);
  const pending = manage(between);
  const ended = assert.rejects(pending, /No deposit/);
  user.emit('disconnected');
  await ended;
  assert.deepEqual(calls, [['99', skin.id]]);
});
// Exercise the real storage reader. Only the coordinator transport is simulated.
function unloadSource(gc) {
  const { CasketItemLoadContents } = require('globaloffensive/language.js');
  const stored = gc.inventory.filter(x => x.casket_id === '99');
  gc.inventory = gc.inventory.filter(x => x.casket_id !== '99');
  for (const x of stored) gc.emit('itemRemoved', x);
  const reads = [];
  gc.getCasketContents = require('globaloffensive').prototype.getCasketContents;
  gc._send = (type, codec, data) => {
    assert.equal(type, CasketItemLoadContents);
    reads.push(data.casket_item_id);
  };
  function load(id, rows = stored) {
    for (const row of rows) {
      gc.inventory.push(row);
      gc.emit('itemAcquired', row);
    }
    gc.emit('itemCustomizationNotification', [id], 1012);
  }
  return { reads, load, stored };
}
test('batch withdrawal reloads the exact source after its cached items disappear', async t => {
  const { gc, calls, manage } = await setup(t, storage());
  const { reads, load, stored } = unloadSource(gc);
  const pending = manage({ type: 'batch', unit: '99', direction: 'out', ids: [box.id] });
  assert.deepEqual(calls, []);
  load('99');
  await new Promise(setImmediate);
  assert.deepEqual(reads, ['99']);
  assert.deepEqual(calls, [['99', box.id]]);
  delete stored[1].casket_id;
  gc.inventory[0].casket_contained_item_count--;
  gc.emit('itemCustomizationNotification', ['99'], 1014);
  await Promise.resolve();
  t.mock.timers.tick(401);
  assert.equal((await pending).done, 1);
});
test('a different copy in a reloaded unit cannot replace the selected asset', async t => {
  const { gc, calls, manage } = await setup(t, storage());
  const { reads, load, stored } = unloadSource(gc);
  const pending = manage(between);
  load('99', [{ ...stored[0], id: '512' }, stored[1]]);
  await assert.rejects(pending, /location changed|no longer available/i);
  assert.deepEqual(reads, ['99']);
  assert.deepEqual(calls, []);
});
test('stop during a source reload prevents even the first withdrawal', async t => {
  const { gc, calls, manage, controller } = await setup(t, storage());
  const { load } = unloadSource(gc);
  const pending = manage(between);
  controller.abort();
  load('99');
  assert.equal((await pending).done, 0);
  assert.deepEqual(calls, []);
});
test('unit transfer checks a reloaded destination after Steam removes the loose item', async t => {
  const { gc, calls, manage } = await setup(t, storage());
  const { reads, load, stored } = unloadSource(gc);
  const pending = manage({ ...between, ids: [skin.id] });
  load('99');
  await new Promise(setImmediate);
  assert.deepEqual(calls, [['99', skin.id]]);
  delete stored[0].casket_id;
  gc.inventory[0].casket_contained_item_count--;
  gc.emit('itemCustomizationNotification', ['99'], 1014);
  await Promise.resolve();
  t.mock.timers.tick(401);
  await Promise.resolve();
  assert.deepEqual(calls, [['99', skin.id], ['98', skin.id]]);
  gc.inventory.splice(gc.inventory.indexOf(stored[0]), 1);
  gc.emit('itemRemoved', stored[0]);
  gc.inventory[1].casket_contained_item_count++;
  gc.emit('itemCustomizationNotification', ['98'], 1013);
  await new Promise(setImmediate);
  assert.deepEqual(reads, ['99', '98']);
  load('98', [{ ...skin, casket_id: '98' }]);
  await new Promise(setImmediate);
  t.mock.timers.tick(401);
  assert.equal((await pending).done, 1);
  assert.equal(calls.length, 2);
});
test('a late destination read never triggers a second load or a second transfer', async t => {
  const { gc, calls, manage } = await setup(t, storage());
  const pending = manage({ ...between, ids: [skin.id] });
  const [asset] = gc.inventory.splice(2, 1);
  gc.inventory.push({ ...asset, casket_id: undefined });
  gc.emit('itemCustomizationNotification', ['99'], 1014);
  await Promise.resolve();
  t.mock.timers.tick(401);
  await Promise.resolve();
  const reads = [];
  gc.getCasketContents = (id, reply) => {
    reads.push(id);
    // The GC discards the just-loaded row before the callback is consumed.
    reply(null, reads.length === 1 ? [{ ...asset, casket_id: id }] : []);
  };
  gc.inventory.pop();
  gc.inventory[1].casket_contained_item_count = 1;
  gc.emit('itemCustomizationNotification', ['98'], 1013);
  await assert.rejects(pending, /Deposit unconfirmed/);
  assert.deepEqual(reads, ['98']);
  assert.deepEqual(calls, [['99', skin.id], ['98', skin.id]]);
});
test('source reload rejects an incomplete response and a changed Steam account', async t => {
  const { gc, calls, manage, user, steam } = await setup(t, storage());
  const first = unloadSource(gc);
  const incomplete = manage(between);
  first.load('99', [first.stored[0]]);
  await assert.rejects(incomplete, /Source unit or item changed/);
  gc.inventory = storage();
  await steam.refresh();
  const second = unloadSource(gc);
  const switched = manage(between);
  user.steamID.getSteamID64 = () => 'other';
  second.load('99');
  await assert.rejects(switched, /Steam connection changed/);
  assert.deepEqual(calls, []);
});
test('unit-to-unit checks both units and the one temporary slot before withdrawal', async (t) => {
  const { calls, manage, gc, steam } = await setup(t, storage(998));
  await assert.rejects(manage(between), /free inventory/);
  gc.inventory = storage();
  await steam.refresh();
  for (const destination of ['99', '17', undefined])
    await assert.rejects(manage({ ...between, destination }), /different/);
  await assert.rejects(manage({ ...between, ids: [skin.id, skin.id] }), /batch/);
  await assert.rejects(manage({ ...between, unit: '98', destination: '99' }), /available/);
  gc.inventory[1].casket_contained_item_count = 999;
  await assert.rejects(manage(between), /Destination/);
  assert.deepEqual(calls, []);
});
test('a direct batch reuses one Inventory slot and confirms both assets in order', async (t) => {
  const { calls, manage, gc, progress } = await setup(t, storage(997));
  const pending = manage(between);
  for (const asset of gc.inventory.slice(2, 4)) {
    assert.deepEqual(calls.at(-1), ['99', asset.id]);
    asset.casket_id = undefined;
    gc.inventory[0].casket_contained_item_count--;
    gc.emit('itemCustomizationNotification', ['99'], 1014);
    await Promise.resolve();
    t.mock.timers.tick(401);
    await Promise.resolve();
    assert.deepEqual(calls.at(-1), ['98', asset.id]);
    asset.casket_id = '98';
    gc.inventory[1].casket_contained_item_count++;
    gc.emit('itemCustomizationNotification', ['98'], 1013);
    await Promise.resolve();
    t.mock.timers.tick(401);
    await Promise.resolve();
  }
  assert.equal((await pending).done, 2);
  assert.equal(calls.length, 4);
  assert.deepEqual(progress, [[0, 2], [1, 2], [2, 2]]);
});
test('a stale storage snapshot cannot withdraw from a missing unit', async (t) => {
  const { calls, manage, gc } = await setup(t, storage());
  gc.inventory.shift();
  await assert.rejects(manage(between), /Source unit/);
  assert.deepEqual(calls, []);
});
test('a different live account cannot initiate the withdrawal', async (t) => {
  const { user, calls, manage } = await setup(t, storage());
  user.steamID.getSteamID64 = () => 'other';
  await assert.rejects(manage(between), /connection changed/);
  assert.deepEqual(calls, []);
});
test('one slot suffices for a batch; cancellation completes the current pair only', async (t) => {
  const { calls, manage, gc, controller, progress } = await setup(t, storage(997));
  const pending = manage(between);
  assert.deepEqual(calls, [['99', skin.id]]);
  gc.emit('itemCustomizationNotification', ['99'], 1014);
  gc.inventory.push({ ...skin, id: '512' });
  gc.emit('itemAcquired', gc.inventory.at(-1));
  await Promise.resolve();
  t.mock.timers.tick(500);
  assert.equal(calls.length, 1);
  gc.inventory[2].casket_id = undefined;
  gc.emit('itemChanged', {}, gc.inventory[2]);
  await Promise.resolve();
  controller.abort();
  t.mock.timers.tick(401);
  await Promise.resolve();
  assert.deepEqual(calls[1], ['98', skin.id]);
  assert.deepEqual(progress, [[0, 2]]);
  gc.inventory[2].casket_id = '98';
  gc.emit('itemChanged', {}, gc.inventory[2]);
  gc.emit('itemCustomizationNotification', ['98'], 1013);
  await Promise.resolve();
  t.mock.timers.tick(401);
  assert.equal((await pending).done, 1);
  assert.deepEqual(progress, [[0, 2], [1, 2]]);
  assert.equal(calls.length, 2);
  assert.equal(gc.listenerCount('itemChanged'), 1);
  assert.equal(gc.listenerCount('itemCustomizationNotification'), 0);
});
test('withdrawal with a changed ID cannot deposit a lookalike or progress to the next item', async (t) => {
  const { calls, manage, gc } = await setup(t, storage());
  const pending = manage(between);
  gc.inventory[2] = { ...skin, id: '812' };
  gc.emit('itemAcquired', gc.inventory[2]);
  gc.emit('itemCustomizationNotification', ['99'], 1014);
  t.mock.timers.tick(14001);
  await assert.rejects(pending, /0 of 2.*No deposit/);
  assert.equal(calls.length, 1);
});
test('disconnect after withdrawal leaves the asset in Inventory, with no second request or retry', async (t) => {
  const { calls, manage, gc, user } = await setup(t, storage());
  const pending = manage(between);
  gc.inventory[2].casket_id = undefined;
  gc.emit('itemCustomizationNotification', ['99'], 1014);
  await Promise.resolve();
  user.emit('disconnected');
  t.mock.timers.tick(401);
  await assert.rejects(pending, /Deposit unconfirmed.*Inventory.*#98/);
  assert.equal(calls.length, 1);
});
test('a deposit notice without a matching inventory update is not counted as success', async (t) => {
  const { calls, manage, gc, progress } = await setup(t, storage());
  const pending = manage(between);
  gc.inventory[2].casket_id = undefined;
  gc.emit('itemCustomizationNotification', ['99'], 1014);
  await Promise.resolve();
  t.mock.timers.tick(401);
  await Promise.resolve();
  gc.emit('itemCustomizationNotification', ['98'], 1013);
  t.mock.timers.tick(14001);
  await assert.rejects(pending, /0 of 2.*Deposit unconfirmed/);
  assert.equal(calls.length, 2);
  assert.deepEqual(progress, [[0, 2]]);
});
test('equipment only uses eligible teams and slots, observes actual item update', async (t) => {
  const { gc, calls, manage } = await setup(t);
  await assert.rejects(manage({ ...equip, team: 3 }));
  await assert.rejects(manage({ ...equip, slot: 0 }));
  const pending = manage(equip);
  const [type, codec, body] = calls[0];
  assert.equal(type, 2531);
  const decoded = P.CMsgAdjustEquipSlots.decode(codec.encode(body).finish());
  assert.equal(decoded.slots[0].item_id.toString(), skin.id);
  assert.equal(decoded.slots[0].class_id, 2);
  assert.equal(decoded.slots[0].slot_id, 14);
  gc.inventory[1].equipped_state = [{ new_class: 2, new_slot: 14 }];
  gc.emit('itemChanged', skin, gc.inventory[1]);
  assert.match((await pending).message, /equipped/);
});
test('container requires a matching key, native confirmation and unchanged selection', async (t) => {
  const { gc, calls, manage } = await setup(t);
  for (const a of [
    { ...open, key: undefined },
    { ...open, key: skin.id },
    { ...open, id: unit.id },
    { ...open, id: capsule.id },
  ])
    await assert.rejects(manage(a, async () => true));
  assert.match((await manage(open)).message, /Cancelled/);
  await assert.rejects(
    manage(open, async (lines) => {
      assert.equal(lines.length, 2);
      gc.inventory[3].casket_id = unit.id;
      return true;
    })
  );
  assert.equal(calls.length, 0);
});
test('current open message contains two exact IDs, never rental, and reconciles the result', async (t) => {
  const { gc, calls, manage } = await setup(t);
  const pending = manage(open, async () => true);
  await Promise.resolve();
  const [type, codec, body] = calls[0];
  assert.equal(type, 2534);
  const reader = Reader.create(codec.encode(body).finish());
  assert.equal(reader.uint32(), 8);
  assert.equal(reader.uint64().toString(), key.id);
  assert.equal(reader.uint32(), 16);
  assert.equal(reader.uint64().toString(), box.id);
  assert.equal(reader.uint32(), 24);
  assert.equal(reader.bool(), false);
  gc.emit('itemCustomizationNotification', ['123456'], 1007);
  gc.inventory = gc.inventory.filter((x) => x.id !== box.id && x.id !== key.id);
  gc.inventory.push({ ...skin, id: '123456' });
  gc.emit('itemAcquired', gc.inventory.at(-1));
  assert.match((await pending).message, /Redline.*123456/);
});
test('keyless capsule sends a zero tool ID and never requests a purchase', () => {
  const action = validateAction(snapshot, raw, { type: 'open', id: capsule.id });
  assert.equal(action.lines.length, 1);
  sendAction(
    {
      _send: (t, codec, b) => {
        const wire = Reader.create(codec.encode(b).finish());
        wire.uint32();
        assert.equal(wire.uint64().toString(), '0');
      },
    },
    action
  );
});
test('a standalone loadout update replaces the previous equipped skin', async (t) => {
  const { gc, user, manage } = await setup(t);
  const old = {
    ...skin,
    id: '81234',
    equipped_state: [
      { new_class: 2, new_slot: 14 },
      { new_class: 3, new_slot: 15 },
    ],
  };
  gc.inventory.push(old);
  const result = manage(equip);
  const slot = P.CSOEconEquipSlot.encode({
    account_id: 42,
    class_id: 2,
    slot_id: 14,
    item_id: skin.id,
  }).finish();
  const msg = P.CMsgSOSingleObject.encode({ type_id: 999, object_data: slot }).finish();
  user.emit('receivedFromGC', 730, require('globaloffensive/language.js').SO_Update, msg);
  assert.match((await result).message, /equipped/);
  assert.deepEqual(old.equipped_state, [{ new_class: 3, new_slot: 15 }]);
  assert.deepEqual(gc.inventory[1].equipped_state, [{ new_class: 2, new_slot: 14 }]);
});
test('all storage export uses one header and rejects incomplete inventories', () => {
  const units = ['1', '2'].map((id) => ({
    id,
    name: 'Duplicate',
    loaded: true,
    count: 1,
    items: [snapshot.items[0]],
  }));
  const csv = storageCsv(units, 'steam', {});
  assert.equal(csv.match(/Asset ID/g).length, 1);
  assert(csv.includes('Duplicate (#1)') && csv.includes('Duplicate (#2)'));
  units[0].loaded = false;
  assert.throws(() => storageCsv(units, 'steam', {}), /load/);
});
