'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { displayMoney, HOUR } = require('../src/currency.ts');
const { inventoryCsv, storageCsv } = require('../src/csv.ts');
const { steamPayout, payoutTotals } = require('../src/steamFees.ts');
const { createRateSource, fetchSnapshot } = require('../electron/bulk-prices.cjs');
const now = Date.now();
const rates = {
  at: now - HOUR,
  data: { EUR: 0.8, USD: 1, GBP: 0.64, PLN: 3.2, TRY: 40, RUB: 80, CNY: 6.4, BRL: 4.8, CAD: 1.36 },
};

test('EUR-based values use the USD cross rate and keep missing values, signs and estimate markers', () => {
  for (const [code, amount] of Object.entries({ EUR: 10, USD: 12.5, GBP: 8, PLN: 40, TRY: 500, RUB: 1000 })) {
    const fx = displayMoney(code, rates, now);
    assert.equal(fx.code, code);
    assert.equal(fx.decimal(10), amount.toFixed(2));
    assert.equal(fx.money(undefined), '—');
    assert.equal(fx.valuation(undefined, true), '—');
    assert.equal(fx.valuation(10, true), '≈ ' + fx.money(10));
    assert(fx.money(-10).startsWith('-' + fx.symbol));
  }
  assert.equal(displayMoney('USD', rates).money(1000), '$1,250.00');
});
test('yuan, reais and Canadian dollars keep their symbols in charts, listing inputs and exports', () => {
  for (const [code, symbol, price] of [
    ['CNY', 'CN¥', '80.00'],
    ['BRL', 'R$', '60.00'],
    ['CAD', 'CA$', '17.00'],
  ]) {
    const fx = displayMoney(code, rates, now);
    assert.equal(fx.symbol, symbol);
    assert.equal(fx.valuation(10, true), '≈ ' + symbol + price);
    assert.equal(fx.decimal(10), price);
    assert.equal(fx.money(10, 0), symbol + parseInt(price, 10));
    const payout = steamPayout(fx.decimal(1.15), fx.rate, 1.15);
    assert.equal(fx.format(payout.net / 100), fx.money(1));
    const csv = inventoryCsv(
      [{ id: '1', name: 'Skin', marketName: 'Skin' }],
      'Inventory',
      'steam',
      { Skin: { value: 10 } },
      fx
    );
    assert(csv.includes('Price (' + code + ')'));
    assert(csv.includes('"' + price + '"'));
  }
});
test('unavailable, stale, future and invalid rates fall back to EUR with no false currency label', () => {
  for (const entry of [
    undefined,
    {},
    { ...rates, at: now - 36 * HOUR },
    { ...rates, at: now + 300001 },
    ...[
      { USD: 2 },
      { EUR: 0 },
      { EUR: '1' },
      { TRY: NaN },
      { TRY: -1 },
      { TRY: Infinity },
      { TRY: undefined },
    ].map((s) => ({ ...rates, data: { ...rates.data, ...s } })),
  ]) {
    const fx = displayMoney('TRY', entry, now);
    assert.equal(fx.code, 'EUR');
    assert.equal(fx.money(1000), '€1,000.00');
  }
});
test('CSV price and headers follow the selected currency without modifying the source', () => {
  const item = { id: '1', name: 'Skin', marketName: 'Skin' };
  const prices = { Skin: { value: 1.1, at: 0 } };
  const fx = displayMoney('PLN', rates);
  for (const csv of [
    inventoryCsv([item], 'Inventory', 'steam', prices, fx),
    storageCsv([{ items: [item], name: 'Box', id: '2', count: 1, loaded: true }], 'steam', prices, fx),
  ]) {
    assert(csv.includes('Price (PLN)'));
    assert(csv.includes('"4.40"'));
  }
  assert.equal(prices.Skin.value, 1.1);
});
test('per-copy local estimates reconcile with EUR fees, including the minimum and custom input', () => {
  assert.equal(steamPayout('1.49', 50), undefined);
  assert.deepEqual(steamPayout('1,50', 50), { gross: 150, net: 50, fees: 100 });
  assert.deepEqual(steamPayout('0.02', 0.8, 0.03), { gross: 2, net: 1, fees: 1 });
  assert.deepEqual(steamPayout('0.02', 0.8, 0.02), undefined);
  assert.deepEqual(payoutTotals([{ quantity: 3, payout: steamPayout('4,60', 4) }]), {
    gross: 1380,
    net: 1200,
    fees: 180,
    priced: 3,
    missing: 0,
  });
});
test('multiple catalogs and the display read one public rate file and retry failed downloads', async () => {
  let calls = 0;
  const response = (data) =>
    new Response(JSON.stringify(data), { headers: { 'last-modified': new Date(rates.at).toUTCString() } });
  const read = createRateSource(async (url) => {
    assert.equal(url, 'https://prices.csgotrader.app/latest/exchange_rates.json');
    if (++calls === 1) throw Error('offline');
    return response(rates.data);
  });
  await assert.rejects(read(), /offline/);
  const [steam, other, fx] = await Promise.all([
    fetchSnapshot(() => response({ Case: { last_24h: 1 } }), undefined, 'steam', read),
    fetchSnapshot(() => response({ Case: { starting_at: { price: 1 } } }), undefined, 'buff163', read),
    read(),
  ]);
  assert.equal(steam.cents.Case, 80);
  assert.equal(other.cents.Case, 80);
  assert.equal(displayMoney('PLN', fx).money(0.8), displayMoney('PLN', await read()).format(3.2));
  assert.equal(calls, 2);
});
