'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { steamPayout, payoutTotals, stepPrice, discountPrices } = require('../src/steamFees.ts');

test('one-cent controls preserve the decimal separator, limits and displayed currency', () => {
  assert.equal(stepPrice('2,99', 1), '3,00');
  assert.equal(stepPrice(' 3 ', -1), '2.99');
  assert.equal(stepPrice('0.04', -1), '0.03');
  assert.equal(stepPrice('0.03', -1), undefined);
  assert.equal(stepPrice('9999999.99', 1), undefined);
  assert.equal(stepPrice('0.12', -1, 4), undefined);
  assert.equal(stepPrice('0.13', -1, 4), '0.12');
  assert.equal(stepPrice('2.01', 1, 4), '2.02');
  for (const price of ['', '0.001', '0.02', 'abc', '1e2', '1,', '-0.50']) {
    assert.equal(stepPrice(price, 1), undefined);
    assert.equal(stepPrice(price, -1), undefined);
  }
  let value = '3.02';
  for (let i = 0; i < 299; i++) value = stepPrice(value, -1);
  assert.equal(value, '0.03');
});

test('a bulk discount changes unit prices once and excludes invalid, minimum and skipped rows', () => {
  const lines = [['2,99', 3], ['1.00', 0], ['0.03', 6], ['', 8], ['0.04', 2]].map(([price, quantity], i) =>
    ({ item: { id: String(i) }, price, quantity, payout: steamPayout(price) }));
  const changes = discountPrices(lines);
  assert.deepEqual(changes, { '0': '2,98', '4': '0.03' });
  const next = lines.map(line => ({ ...line, payout: steamPayout(changes[line.item.id] ?? line.price) }));
  assert.equal(payoutTotals(lines).gross - payoutTotals(next).gross, 5);
  assert.equal(payoutTotals(next).missing, 8);
});

test('Steam EUR fee estimates use cents, minimum fees and platform rounding steps', () => {
  for (const [price, gross, net] of [
    ['0.03', 3, 1],
    [',04', 4, 2],
    ['0.21', 21, 19],
    ['0.22', 22, 19],
    ['0.23', 23, 20],
    ['0.43', 43, 39],
    ['0.44', 44, 39],
    ['0.45', 45, 39],
    ['0.46', 46, 40],
    ['1', 100, 88],
    ['1,15', 115, 100],
    ['1.32', 132, 116],
    ['1.65', 165, 144],
    ['115.00', 11500, 10000],
  ])
    assert.deepEqual(steamPayout(price), { gross, net, fees: gross - net }, price);
  for (const price of ['', '0', '-1', '0,02', '3.001', '1e3', '€5', '12,3.4', 'Infinity'])
    assert.equal(steamPayout(price), undefined);
});
test('all batches and individual items use per-copy fees, reporting partial price coverage', () => {
  const lines = Array.from({ length: 9 }, () => ({ payout: steamPayout('0.03'), quantity: 3 }));
  lines.push(
    { payout: steamPayout('1.15'), quantity: 1 },
    { payout: undefined, quantity: 2 },
    { payout: steamPayout('10'), quantity: 0 }
  );
  assert.deepEqual(payoutTotals(lines), { gross: 196, net: 127, fees: 69, priced: 28, missing: 2 });
});
test('every net price through 100 euros survives a forward and reverse conversion', () => {
  for (let net = 1; net <= 10000; net++) {
    const gross = net + Math.max(1, Math.floor((net * 5) / 100)) + Math.max(1, Math.floor((net * 10) / 100));
    assert.equal(steamPayout((gross / 100).toFixed(2)).net, net);
  }
});
