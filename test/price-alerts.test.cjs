'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHistory } = require('../electron/history.cjs');
const { createNotificationQueue } = require('../electron/price-alerts.cjs');
const { fetchSnapshot, createRateSource } = require('../electron/bulk-prices.cjs');

const start = 1790000000000;
const hour = 3600000;
const inventory = id => ({
  account: { id }, items: [{ marketName: 'Loose' }],
  units: [{ id: '100', loaded: true, count: 1, items: [{ marketName: 'Case' }] }],
});
const feed = (amount, at = Date.now()) => ({ at, expires: at + hour, prices: { Case: amount } });
const add = { action: 'add', source: 'skinport', name: 'Case', side: 'above', target: 100 };

function setup(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osv-alerts-'));
  const services = [], events = [];
  const open = () => {
    const h = createHistory({
      dir, defaultSteamSource: 'sales',
      fetch: () => assert.fail('Unexpected Steam request'),
      onAlerts: (account, fired) => events.push({ account, fired }),
    });
    h.update(inventory('A'));
    services.push(h);
    return h;
  };
  t.after(() => {
    for (const h of services) h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { h: open(), open, events };
}

test('Skinport price crossings persist across restarts, ignore replay and require a fresh edge after cooldown', t => {
  const { h, open, events } = setup(t);
  const [row] = h.changeAlert('A', add, { skinport: feed(.95) });
  const tick = (ms = 1) => t.mock.timers.tick(ms);
  h.recordMarket('skinport', feed(1.6, start - 1));
  h.recordMarket('skinport', feed(1, start));
  tick();
  h.recordMarket('skinport', { ...feed(1), expires: Date.now() });
  h.recordMarket('csmoney', feed(1.15));
  assert.equal(events.length, 0);
  h.recordMarket('skinport', feed(1));
  assert.deepEqual(events, [{ account: 'A', fired: [
    { id: row.id, name: 'Case', source: 'skinport', side: 'above', target: 100, cents: 100 },
  ] }]);
  assert.equal(h.get('A').marketHistory.skinport.total.at(-1).value, 1);
  assert.equal(h.get('A').marketHistory.csmoney['100'].at(-1).value, 1.15);
  h.close();
  const next = open();
  assert.equal(next.get('A').priceAlerts[0].firedAt, start + 1);
  for (const amount of [1.32, .94, 1.1]) {
    tick();
    next.recordMarket('skinport', feed(amount));
  }
  tick(hour);
  next.recordMarket('skinport', feed(1.3));
  assert.equal(events.length, 1);
  tick();
  next.recordMarket('skinport', feed(.99));
  tick();
  next.recordMarket('skinport', feed(1.3));
  assert.equal(events.length, 2);
});

test('missing quotes establish a baseline, enabled rules are isolated by Steam source, account and inventory', t => {
  const { h, events } = setup(t);
  const [row] = h.changeAlert('A', { ...add, source: 'sales', side: 'below' }, {});
  const record = (amount) => {
    t.mock.timers.tick(100);
    h.recordMarket('sales', feed(amount));
  };
  record(.5);
  record(1.2);
  h.update(inventory('B'));
  assert.deepEqual(h.get('B').priceAlerts, []);
  record(.9);
  const disable = { action: 'enable', id: row.id, enabled: false };
  assert.throws(() => h.changeAlert('A', disable));
  assert.throws(() => h.changeAlert('B', disable));
  h.update({ ...inventory('A'), units: [] });
  record(.8);
  assert.equal(events.length, 0);
  h.update(inventory('A'));
  record(1);
  assert.equal(events.length, 1);
  h.changeAlert('A', disable);
  t.mock.timers.tick(hour);
  record(1.2);
  record(.7);
  assert.equal(h.get('A').priceAlerts[0].enabled, false);
  h.changeAlert('A', { ...disable, enabled: true }, { sales: feed(.7) });
  record(.6);
  assert.equal(events.length, 1);
  record(1.08);
  record(.5);
  assert.equal(events.length, 2);
  assert.deepEqual(h.changeAlert('A', { action: 'remove', id: row.id }), []);
  h.pause();
  assert.throws(() => h.changeAlert('A', add));
});

test('rules validate user inputs and reject duplicates, unknown items and inactive sources', t => {
  const { h } = setup(t);
  for (const patch of [{ name: 'Other' }, { side: 'any' }, { target: .2 }, { target: 0 },
    { target: 100000001 }, { source: 'listings' }, { source: 'unknown' }])
    assert.throws(() => h.changeAlert('A', { ...add, ...patch }));
  assert.equal(h.changeAlert('A', add).length, 1);
  assert.throws(() => h.changeAlert('A', add));
  assert.equal(h.changeAlert('A', { ...add, source: 'csmoney', name: 'Loose' }).length, 2);
});

test('desktop notifications merge simultaneous updates, limit bursts and clear on account changes', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start });
  const log = [], queue = createNotificationQueue(body => log.push(body));
  const row = { ...add, id: 1, cents: 120 };
  queue.push('A', [row]);
  queue.push('A', [{ ...row, id: 2 }]);
  t.mock.timers.tick(1500);
  assert.match(log[0], /^2 price targets/);
  queue.push('A', [row]);
  t.mock.timers.tick(59000);
  assert.equal(log.length, 1);
  t.mock.timers.tick(1000);
  assert.equal(log[1], 'Case · Skinport €1.20 ≥ €1.00');
  queue.push('A', [row]);
  queue.push('B', [{ ...row, name: 'New' }]);
  t.mock.timers.tick(1500);
  assert.match(log[2], /^New ·/);
  queue.push('B', [row]);
  queue.remove(row.id);
  t.mock.timers.tick(hour);
  queue.push('B', [row]);
  queue.clear();
  t.mock.timers.tick(hour);
  assert.equal(log.length, 3);
});

test('queued price alerts use the current app language and preserve the market name', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start });
  let language = 'en';
  const log = [], queue = createNotificationQueue(body => log.push(body), () => language);
  const row = { ...add, id: 1, cents: 120, name: 'Inventory', source: 'sales' };
  queue.push('A', [row]);
  language = 'bg';
  t.mock.timers.tick(1500);
  assert.equal(log[0], 'Inventory · Продажби в Steam 1,20 € ≥ 1,00 €');
  queue.push('A', [row, { ...row, id: 2 }]);
  t.mock.timers.tick(60000);
  assert.match(log[1], /2 ценови прага/);
});

test('public Skinport and CS.MONEY schemas use distinct fields and share one FX request', async () => {
  const calls = [];
  const fetch = async url => {
    calls.push(url);
    const rows = url.endsWith('/exchange_rates.json') ? { USD: 1, EUR: .9 } : {
      Case: { starting_at: .94, suggested_price: 2, price: .98 },
      Invalid: { starting_at: { price: 99 }, price: '1' },
      Missing: { suggested_price: 25 },
    };
    return new Response(JSON.stringify(rows), { headers: { 'last-modified': new Date().toUTCString() } });
  };
  const rates = createRateSource(fetch);
  const [skinport, csmoney] = await Promise.all(['skinport', 'csmoney'].map(market =>
    fetchSnapshot(fetch, undefined, market, rates)));
  assert.deepEqual({ ...skinport.cents }, { Case: 85 });
  assert.deepEqual({ ...csmoney.cents }, { Case: 88 });
  assert.equal(calls.length, 3);
  assert.ok(calls.includes('https://prices.csgotrader.app/latest/skinport.json'));
  assert.ok(calls.includes('https://prices.csgotrader.app/latest/csmoney.json'));
});
