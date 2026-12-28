'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { steamPayout, payoutTotals } = require('../src/steamFees.ts');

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
