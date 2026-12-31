const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { marketIds } = require('../src/model.ts');
const { compareValues, highPrices, realisticPrices } = require('../src/priceOutliers.ts');
const { createSkinportSales } = require('../electron/skinport-sales.cjs');
const items = Array.from({length: 5}, () => ({ marketName: 'A' }));
const books = Object.fromEntries(marketIds.map(m => [
  m, { A: { value: { steam: .05, csfloat: .03, buff163: .01, skinport: 3.19, csmoney: .04 }[m] } },
]));
const flags = highPrices(books, items);
const idx = marketIds.indexOf('skinport');
const estimates = (median, volume, at = 100) =>
  realisticPrices(flags, { at, sales: { A: { median, volume } } }, 100);

test('realistic view changes only flagged quotes and leaves raw values and coverage intact', () => {
  const before = compareValues(items, books, false);
  const withSales = compareValues(items, books, false, estimates(.12, 3));
  assert.equal(withSales[idx].adjusted, 5);
  assert.equal(withSales[idx].mills, 600);
  assert.equal(withSales[idx].cents, 1595);
  assert.equal(before[idx].mills, 15950);
  assert.equal(before[idx].qty, withSales[idx].qty);
  for (const i of marketIds.keys()) if (i !== idx) assert.deepEqual(withSales[i], before[i]);
  assert.deepEqual(compareValues(items, books, false), before);
  const partial = { ...books, csfloat: {} };
  assert.equal(compareValues(items, partial, true, estimates(.12, 4))[idx].qty, 0);
});

test('missing, future, expired, sparse or inflated sales use the peer median without rounding each copy', () => {
  for (const adjustments of [
    estimates(.12, 2), estimates(.12, 3, 101), estimates(.12, 3, 100 - 3600000),
    estimates(0, 5), estimates(10, 4), estimates(NaN, 5), realisticPrices(flags, undefined, 100),
  ]) {
    assert.equal(compareValues(items, books, false, adjustments)[idx].mills, 175);
    assert.equal(adjustments.get('A').get('skinport').volume, undefined);
  }
  const peers = { ...books, csfloat: books.skinport, skinport: books.csfloat };
  const nonSkinport = realisticPrices(highPrices(peers, items), { at: 100, sales: { A: { median: .12, volume: 5 } } }, 100);
  assert.deepEqual(nonSkinport.get('A').get('csfloat'), { value: .035 });
});

test('one public request, safe EUR data, disk cache, expiry and cooldown after a failed refresh', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osv-sales-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let calls = 0;
  const fetch = async (url, opts) => {
    calls++;
    assert.equal(url, 'https://api.skinport.com/v1/sales/history?app_id=730&currency=EUR');
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.redirect, 'error');
    if (calls > 1) return new Response(null, { status: 429 });
    const row = (market_hash_name, volume, median, currency = 'EUR') =>
      ({ market_hash_name, currency, last_30_days: { volume, median } });
    return Response.json([row('A', 3, .12), row('B', 2, 1), row('C', 9, 1, 'USD'), row('D', 3, -1)]);
  };
  const read = createSkinportSales(dir, fetch);
  const [a, b] = await Promise.all([read(), read()]);
  assert.equal(a, b);
  assert.deepEqual(Object.keys(a.sales), ['A']);
  assert.deepEqual(a.sales.A, { median: .12, volume: 3 });
  const reOpen = createSkinportSales(dir, fetch);
  assert.deepEqual((await reOpen()).sales.A, a.sales.A);
  assert.equal(calls, 1);
  t.mock.timers.tick(3600000);
  assert.equal(await reOpen(), undefined);
  assert.equal(await reOpen(), undefined);
  assert.equal(calls, 2);
});
