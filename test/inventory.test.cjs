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
const setup = async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  const user = Object.assign(new EventEmitter(), {
    logOn() {},
    logOff() {},
    gamesPlayed() {},
    steamID: { getSteamID64: () => 'demo', accountid: 42 },
  });
  const gc = Object.assign(new EventEmitter(), {
    haveGCSession: true,
    inventory: [{ ...unit }, ...raw.map((x) => ({ ...x }))],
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
  });
  const steam = createSteam({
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
  return { gc, user, calls, manage, controller, progress, steam };
};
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
