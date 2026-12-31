const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createSteam } = require('../electron/steam.cjs');
const { describeItem } = require('../electron/catalog.cjs');

const catalog = {
  crates: { 4904: { name: 'Kilowatt Case', marketable: true }, 4001: { name: 'CS:GO Weapon Case', marketable: true } },
  skins: { 7: { 282: { name: 'AK-47 | Redline', marketable: true } } },
  stickers: { 3: { name: 'Sticker | Test', marketable: true } },
};
const unit = { def_index: 1201, id: '90', casket_contained_item_count: 1 };

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [],
    calls = [];
  const qr = Object.assign(new EventEmitter(), {
    startWithQR: async () => ({ qrChallengeUrl: 'fixture' }),
    cancelLoginAttempt: () => {},
  });
  const user = Object.assign(new EventEmitter(), {
    steamID: { getSteamID64: () => '123' },
    logOn: () => {},
    logOff: () => {},
    gamesPlayed: (...values) => calls.push(values),
  });
  const gc = Object.assign(new EventEmitter(), {
    haveGCSession: true,
    inventory: [unit, { id: '2', def_index: 4904 }],
    getCasketContents: (id, reply) => reply(null, [{ id: '3', casket_id: id, def_index: 4904 }]),
  });
  const app = createSteam({
    emit: (event) => events.push(event),
    save() {},
    load: () => 'fixture',
    fetch: async () => ({ ok: true, json: async () => catalog }),
    makeQR: () => qr,
    makeClient: () => ({ user, gc }),
  });
  t.after(() => app.close());
  return { user, gc, qr, app, calls, events };
}

test('Market sign-in is on demand and restricted to the active profile and in-memory Community view', async t => {
  const { user, app, events } = setup(t);
  app.resume();
  const writes = [];
  const target = { isPersistent: () => false, cookies: { set: async c => writes.push(c) } };
  const { signal } = new AbortController();
  let requests = 0;
  user.webLogOn = () => { requests++; };
  user.emit('loggedOn');
  await app.signInMarket('456', target, signal);
  await app.signInMarket('123', { isPersistent: () => true }, signal);
  assert.equal(requests, 0);
  const pending = app.signInMarket('123', target, signal);
  assert.equal(requests, 1);
  user.emit('webSession', 'test', ['sessionid=test', 'steamLoginSecure=123%7C%7Cfixture', 'other=ignore']);
  await pending;
  assert.deepEqual(writes.map(c => c.name), ['sessionid','steamLoginSecure']);
  assert(writes.every(c => c.url === 'https://steamcommunity.com/' && c.secure && !c.domain && !c.expirationDate));
  assert.equal(writes[1].httpOnly, true);
  assert(!JSON.stringify(events).includes('fixture'));
  assert.equal(user.listenerCount('webSession'), 0);
});

test('Market ignores mismatched, expired and cancelled login attempts', async t => {
  const { user, app } = setup(t);
  app.resume();
  user.emit('loggedOn');
  user.webLogOn = () => {};
  const target = { isPersistent: () => false, cookies: { set: async () => assert.fail('unexpected write') } };
  const controller = new AbortController();
  const start = () => app.signInMarket('123', target, controller.signal);
  const wrong = start();
  user.emit('webSession', 'test', ['sessionid=test', 'steamLoginSecure=456%7C%7Cfixture']);
  await wrong;
  const timed = start();
  t.mock.timers.tick(8100);
  await timed;
  assert.equal(user.listenerCount('webSession'), 0);
  const cancelled = start();
  controller.abort();
  await cancelled;
  assert.equal(user.listenerCount('webSession'), 0);
  user.emit('webSession', 'test', ['sessionid=test', 'steamLoginSecure=123%7C%7Cfixture']);
});

test('inventory includes only the wallet currency code for listing checks', async t => {
  const { app, user, gc, events } = setup(t);
  user.wallet = { hasWallet: true, currency: 3, balance: 9876.54 };
  app.resume();
  user.emit('loggedOn');
  t.mock.timers.tick(5000);
  gc.emit('connectedToGC');
  await app.refresh();
  const account = events.filter(e => e.type === 'inventory').at(-1).account;
  assert.equal(account.walletCurrency, 'EUR');
  assert(!JSON.stringify(account).includes('9876.54'));
});

test('resolves wear, stickers and cases without assigning prices to unknown items', () => {
  const shape = {
    id: '100000000000000001',
    def_index: 7,
    paint_index: 282,
    paint_wear: 0.21,
    stickers: [{ sticker_id: 3 }],
  };
  assert.equal(describeItem(shape, catalog).marketName, 'AK-47 | Redline (Field-Tested)');
  assert.equal(
    describeItem({ ...shape, kill_eater_value: 0 }, catalog).marketName,
    'StatTrak™ AK-47 | Redline (Field-Tested)'
  );
  assert.equal(
    describeItem({ def_index: 1209, stickers: shape.stickers }, catalog).marketName,
    'Sticker | Test'
  );
  assert.equal(describeItem({ def_index: 4904 }, catalog).marketName, 'Kilowatt Case');
  assert.equal(describeItem({ def_index: 9999 }, catalog).marketName, undefined);
});

test('GC faux items never inflate value, block inventory slots or replace real copies of the same case', async t => {
  const { priceSum } = require('../src/model.ts');
  const { app, user, gc, events } = setup(t);
  const ghost = { id: '17293822569102708641', def_index: 4001, origin: 8, flags: 24 };
  const real = { id: '9007199254740993', def_index: 4001, flags: 16, tradable_after: new Date('2032-01-01') };
  gc.inventory = [unit, ghost, real, { id: '17293822569110896676', def_index: 36, paint_index: 125 }];
  const prices = { 'CS:GO Weapon Case': { value: 129.37 } };
  app.resume();
  user.emit('loggedOn');
  t.mock.timers.tick(5000);
  gc.emit('connectedToGC');
  await app.refresh();
  const read = () => events.filter(e => e.type === 'inventory').at(-1);
  assert.deepEqual(read().items.map(i => i.id), [real.id]);
  assert.ok(read().items[0].tradableAfter);
  assert.equal(priceSum(read().items, prices).value, 129.37);
  assert.equal(gc.inventory.length, 4);
  await assert.rejects(app.move(unit.id, ghost.id, 'in'), /Refresh/);
  gc.inventory = [unit, ghost];
  await app.refresh();
  assert.deepEqual(read().items, []);
  assert.equal(priceSum(read().items, prices).value, 0);
  assert.equal(read().units[0].items.length, 1);
});

test('only actual assets count toward storage completeness', async t => {
  const { app, user, gc, events } = setup(t);
  const real = { id: '34', casket_id: unit.id, def_index: 4001 };
  const placeholder = { ...real, id: '17293822569102708641' };
  gc.getCasketContents = (_, reply) => reply(null, [placeholder, real]);
  app.resume();
  user.emit('loggedOn');
  t.mock.timers.tick(5000);
  gc.emit('connectedToGC');
  await app.refresh();
  assert.deepEqual(events.at(-1).units[0].items.map(i => i.id), [real.id]);
  gc.getCasketContents = (_, reply) => reply(null, [placeholder]);
  await app.refresh();
  assert.equal(events.at(-1).units[0].loaded, false);
  assert.deepEqual(events.at(-1).units[0].items, []);
});

test('a cold Market request signs in to Steam without joining CS2', async t => {
  const { app, user, calls } = setup(t);
  const target = { isPersistent: () => false, cookies: { set: async () => {} } };
  user.webLogOn = () => user.emit('webSession', 'test', ['sessionid=test', 'steamLoginSecure=123%7C%7Cfixture']);
  const signIn = app.signInMarket('123', target, new AbortController().signal);
  user.emit('loggedOn');
  assert.equal(await signIn, true);
  t.mock.timers.tick(180000);
  assert.deepEqual(calls, []);
});

test('rejects late QR completion after cancellation', async (t) => {
  const { app, events, qr, user } = setup(t);
  let count = 0;
  user.logOn = () => {
    count++;
  };
  await app.login(false);
  assert.equal(events.at(-1).type, 'qr');
  app.logout();
  qr.emit('authenticated');
  assert.equal(count, 0);
  assert.equal(events.at(-1).status, 'offline');
});

test('releases CS2 during play, rejects moves and resumes without force', async (t) => {
  const { app, user, gc, events, calls } = setup(t);
  await app.resume();
  user.emit('loggedOn');
  user.emit('playingState', true, 730);
  t.mock.timers.tick(100000);
  assert.equal(events.at(-1).status, 'paused');
  assert.ok(calls.every(([games]) => games.length === 0));
  await assert.rejects(app.move('90', '2', 'in'));
  user.emit('playingState', false, 0);
  gc.emit('connectedToGC');
  assert.equal(events.at(-1).status, 'connecting');
  t.mock.timers.tick(5000);
  assert.deepEqual(calls.at(-1), [[730]]);
  gc.emit('connectedToGC');
  await app.refresh();
  const result = events.filter((e) => e.type === 'inventory').at(-1);
  assert.equal(result.units[0].loaded, true);
  assert.equal(result.units[0].items[0].marketName, 'Kilowatt Case');
  assert.equal(result.items.length, 1);
  user.emit('playingState', true, 730);
  user.emit('playingState', false, 0);
  app.logout();
  const count = calls.length;
  t.mock.timers.tick(200000);
  assert.equal(calls.length, count);
});

test('does not publish an in-flight read after logout', async (t) => {
  const { app, user, gc, events } = setup(t);
  let reply;
  const reading = new Promise((resolve) => {
    gc.getCasketContents = (_, callback) => {
      reply = callback;
      resolve();
    };
  });
  await app.resume();
  user.emit('loggedOn');
  t.mock.timers.tick(5000);
  gc.emit('connectedToGC');
  const pending = app.refresh();
  await reading;
  app.logout();
  reply(null, []);
  await pending;
  assert.equal(events.at(-1).status, 'offline');
});

test('a fatal coordinator error asks for a fresh sign-in and stops rejoining', async (t) => {
  const { app, user, gc, events, calls } = setup(t);
  let logoffs = 0;
  user.logOff = () => {
    logoffs++;
  };
  app.resume();
  user.emit('loggedOn');
  t.mock.timers.tick(5000);
  const count = calls.length;
  gc.emit('error', Error('Logon Fatal Error: fixture'));
  assert.equal(events.at(-1).status, 'error');
  assert.match(events.at(-1).message, /sign in again/i);
  gc.emit('connectedToGC');
  t.mock.timers.tick(180000);
  assert.equal(calls.length, count);
  assert.equal(logoffs, 1);
});

test('accepts automatic coordinator reconnects and reads a new welcome inventory', async (t) => {
  const { app, user, gc, events, calls } = setup(t);
  app.resume();
  user.emit('loggedOn');
  t.mock.timers.tick(5000);
  gc.emit('connectedToGC');
  await app.refresh();
  const count = calls.length;
  gc.emit('disconnectedFromGC');
  gc.inventory = [{ id: '4', def_index: 4904 }];
  gc.emit('connectedToGC');
  await app.refresh();
  assert.deepEqual(
    events.at(-1).items.map((item) => item.id),
    ['4']
  );
  let reply;
  const reading = new Promise((resolve) => {
    gc.getCasketContents = (_, callback) => {
      reply = callback;
      resolve();
    };
  });
  gc.inventory = [unit, { id: '6', def_index: 4904 }];
  gc.emit('connectedToGC');
  const outdated = app.refresh();
  await reading;
  gc.inventory = [{ id: '5', def_index: 4904 }];
  gc.emit('connectedToGC');
  await app.refresh();
  reply(null, []);
  await outdated;
  assert.deepEqual(
    events.at(-1).items.map((item) => item.id),
    ['5']
  );
  t.mock.timers.tick(180000);
  assert.equal(calls.length, count);
});

test('exposes the Steam display name and progress only during the first inventory scan', async (t) => {
  const { app, user, gc, events } = setup(t);
  await app.resume();
  user.emit('loggedOn');
  user.accountInfo = { name: 'Test profile' };
  user.emit('accountInfo');
  assert.equal(events.at(-1).name, 'Test profile');
  t.mock.timers.tick(3000);
  gc.emit('connectedToGC');
  await app.refresh();
  const progress = events.filter((event) => event.type === 'preparing' && event.total != null);
  assert.deepEqual(progress.map((e) => [e.read, e.total]), [[0, 1], [1, 1]]);
  const after = events.length;
  await app.refresh();
  assert.equal(events.slice(after).some((event) => event.type === 'preparing'), false);
});

test('refreshes again after an inventory change during a casket read', async (t) => {
  const { app, user, gc, events } = setup(t);
  const loaded = { id: '3', casket_id: '90', def_index: 4904 };
  let reply,
    reads = 0;
  const reading = new Promise((resolve) => {
    gc.getCasketContents = (_, callback) => {
      reads++;
      if (reads > 1) return callback(null, [loaded]);
      reply = callback;
      resolve();
    };
  });
  app.resume();
  user.emit('loggedOn');
  t.mock.timers.tick(5000);
  gc.emit('connectedToGC');
  const pending = app.refresh();
  await reading;
  gc.emit('itemAcquired', loaded);
  gc.inventory = [unit, { id: '4', def_index: 4904 }];
  gc.emit('itemAcquired', gc.inventory[1]);
  t.mock.timers.tick(700);
  reply(null, [loaded]);
  await pending;
  assert.equal(events.filter((event) => event.type === 'inventory').length, 0);
  t.mock.timers.tick(700);
  await new Promise(setImmediate);
  assert.deepEqual(
    events.at(-1).items.map((item) => item.id),
    ['4']
  );
  gc.emit('itemAcquired', loaded);
  t.mock.timers.tick(700);
  await new Promise(setImmediate);
  assert.equal(reads, 2);
});

test('validates moves and matches unit and notification before confirming', async (t) => {
  const { app, user, gc } = setup(t);
  await app.resume();
  user.emit('loggedOn');
  t.mock.timers.tick(5000);
  gc.emit('connectedToGC');
  await app.refresh();
  const requests = [];
  gc.addToCasket = (...args) => requests.push(args);
  await assert.rejects(app.move('90', '3', 'in'));
  await assert.rejects(app.move('90', '2', 'invalid'));
  const move = app.move('90', '2', 'in');
  await assert.rejects(app.move('90', '2', 'in'));
  gc.emit('itemCustomizationNotification', ['91'], 1013);
  gc.emit('itemCustomizationNotification', ['90'], 1014);
  assert.equal(gc.listenerCount('itemCustomizationNotification'), 1);
  gc.emit('itemCustomizationNotification', ['90'], 1013);
  assert.equal(gc.listenerCount('itemCustomizationNotification'), 0);
  await Promise.resolve();
  t.mock.timers.tick(500);
  await move;
  assert.deepEqual(requests, [['90', '2']]);
});

test('a transfer timeout never repeats the request', async (t) => {
  const { app, user, gc } = setup(t);
  await app.resume();
  user.emit('loggedOn');
  t.mock.timers.tick(5000);
  gc.emit('connectedToGC');
  await app.refresh();
  let requests = 0;
  gc.removeFromCasket = () => {
    requests++;
  };
  const result = app.move('90', '3', 'out');
  t.mock.timers.tick(15000);
  await assert.rejects(result, /not confirmed/);
  assert.equal(gc.listenerCount('itemCustomizationNotification'), 0);
  t.mock.timers.tick(120000);
  assert.equal(requests, 1);
});
