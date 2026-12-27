'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBulkPrices, fetchSnapshot } = require('../electron/bulk-prices.cjs');

const HOUR = 3600000;
const prices = {
  Case: { last_24h: 1.28 },
  Sticker: { last_24h: 0.03 },
  Other: { last_24h: 1 },
  Invalid: { last_24h: -3 },
  Missing: { last_7d: 3 },
  Zero: { last_24h: 0 },
};
const rates = { USD: 1, EUR: 0.9337 };
const inventory = {
  items: [{ marketName: 'Case' }],
  units: [{ items: [{ marketName: 'Sticker' }, { marketName: 'Sticker' }, { marketName: 'Private name' }] }],
};
function response(data, at = Date.now() - HOUR) {
  return new Response(JSON.stringify(data), {
    headers: at ? { 'last-modified': new Date(at).toUTCString() } : {},
  });
}
const feed = (url) => response(url.endsWith('/steam.json') ? prices : rates);

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-bulk-'));
  const services = [];
  t.after(() => {
    for (const service of services) service.pause();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const create = (fetch, emit) => {
    const service = createBulkPrices({ dir, fetch, emit });
    services.push(service);
    return service;
  };
  return { create, cache: path.join(dir, 'bulk-steam-eur-v1.json') };
}

test('two fixed requests serve changing inventories, with a reusable public-only cache', async (t) => {
  const { create, cache } = setup(t);
  const calls = [];
  let result;
  const service = create(
    (url, options) => {
      calls.push({ url, options });
      return feed(url);
    },
    (data) => (result = data)
  );
  const pending = service.update({ items: [], units: [] });
  assert.equal(service.update(inventory), pending);
  await pending;
  assert.deepEqual(calls.map((c) => c.url).sort(), [
    'https://prices.csgotrader.app/latest/exchange_rates.json',
    'https://prices.csgotrader.app/latest/steam.json',
  ]);
  assert.ok(
    calls.every(
      ({ options }) => options.credentials === 'omit' && !options.body && options.redirect === 'error'
    )
  );
  assert.deepEqual({ ...result.prices }, { Case: 1.2, Sticker: 0.03 });
  assert.deepEqual(service.quotes(['Other', 'Missing']).prices, { Other: 0.93 });
  assert.equal(calls.length, 2);
  assert.equal(result.expires, result.at + 36 * HOUR);
  const stored = JSON.parse(fs.readFileSync(cache, 'utf8'));
  assert.deepEqual(stored.cents, { Case: 120, Sticker: 3, Other: 93 });
  service.pause();
  let requests = 0;
  const restarted = create(
    () => {
      requests++;
      throw Error('offline');
    },
    (data) => (result = data)
  );
  await restarted.update({ items: [{ marketName: 'Other' }], units: [] });
  assert.deepEqual({ ...result.prices }, { Other: 0.93 });
  assert.equal(requests, 0);
});

test('comparison markets only accept starting listings and never substitute buy orders or sales', async () => {
  const rows = {
    Case: { starting_at: { price: 1.28 }, highest_order: { price: 1 } },
    Missing: { price: 9, last_24h: 10, highest_order: { price: 2 } },
    Empty: { starting_at: { price: null } },
  };
  for (const market of ['csfloat', 'buff163']) {
    const result = await fetchSnapshot(
      (url) => response(url.endsWith('/' + market + '.json') ? rows : rates),
      undefined,
      market
    );
    assert.deepEqual({ ...result.cents }, { Case: 120 });
  }
  await assert.rejects(fetchSnapshot(feed, undefined, 'bad'), /Unsupported market/);
});

test('rejects stale or undated inputs, invalid exchange rates and empty sales', async () => {
  for (const [market, fx] of [
    [() => response(prices, Date.now() - 37 * HOUR), () => response(rates)],
    [() => response(prices), () => response(rates, Date.now() - 37 * HOUR)],
    [() => response(prices, null), () => response(rates)],
    [() => response(prices), () => response({ USD: 1, EUR: 0 })],
    [() => response({ Case: { last_7d: 3 } }), () => response(rates)],
    [() => new Response('unavailable', { status: 503 }), () => response(rates)],
  ])
    await assert.rejects(fetchSnapshot((url) => (url.endsWith('steam.json') ? market() : fx())));
});

test('on failure keeps usable cached prices, backs off, never serves expired prices', async (t) => {
  const { create, cache } = setup(t);
  const original = create(feed, () => {});
  await original.update(inventory);
  original.pause();
  const stored = JSON.parse(fs.readFileSync(cache, 'utf8'));
  stored.fetched -= 2 * HOUR;
  fs.writeFileSync(cache, JSON.stringify(stored));
  let attempts = 0,
    result;
  const offline = () => {
    attempts++;
    throw Error('offline');
  };
  const retry = create(offline, (data) => (result = data));
  await retry.update(inventory);
  await retry.update(inventory);
  assert.equal(result.prices.Case, 1.2);
  assert.equal(attempts, 2);
  retry.pause();
  stored.expires = Date.now() - 1000;
  fs.writeFileSync(cache, JSON.stringify(stored));
  await create(offline, (data) => (result = data)).update(inventory);
  assert.equal(result, undefined);
});

test('pausing aborts requests and ignores responses that arrive after resume', async (t) => {
  const { create } = setup(t);
  const started = Promise.withResolvers(),
    delayed = Promise.withResolvers();
  let calls = 0;
  const results = [];
  const service = create(
    async (url, { signal }) => {
      if (++calls <= 2) {
        started.resolve(signal);
        await delayed.promise;
      }
      return feed(url);
    },
    (data) => results.push(data)
  );
  const pending = service.update(inventory);
  const signal = await started.promise;
  service.pause();
  assert.ok(signal.aborted);
  await service.update({ items: [{ marketName: 'Other' }], units: [] });
  delayed.resolve();
  await pending;
  assert.equal(results.length, 1);
  assert.deepEqual({ ...results[0].prices }, { Other: 0.93 });
});

test('market and output quotes share a fresh revision after a rate-only update', async (t) => {
  const { create } = setup(t);
  const at = Date.now() - 2 * HOUR;
  t.mock.timers.enable({ apis: ['Date'], now: at + 2 * HOUR });
  let rate = 0.9,
    last;
  const service = create(
    (url) => response(url.endsWith('steam.json') ? prices : { USD: 1, EUR: rate }, at),
    (v) => {
      last = v;
    }
  );
  await service.update(inventory);
  const first = last;
  const outcome = service.quotes(['Other']);
  assert.equal(first.fetched, outcome.fetched);
  assert.equal(outcome.prices.Other, 0.9);
  rate = 0.95;
  t.mock.timers.tick(HOUR + 1);
  await service.update(inventory);
  assert.equal(last.at, first.at);
  assert.equal(last.expires, first.expires);
  assert.notEqual(last.fetched, first.fetched);
  assert.equal(last.fetched, service.quotes(['Other']).fetched);
  assert.equal(service.quotes(['Other']).prices.Other, 0.95);
});
