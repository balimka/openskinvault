const assert = require('node:assert/strict');
const { test } = require('node:test');
const { bestExits } = require('../src/finder.ts');
const { alternatives, scanAcross } = require('../src/optimizeTrades.ts');
const skin = { market: 'skinport' },
  usd = { market: 'csfloat', eurPerUnit: 1 };
const base = { fees: skin, prices: { Input: 1, A: 10, B: 2 } };
const other = { fees: usd, prices: { Input: 0.01, A: 9.1, B: 7 } };
const rows = Array.from({ length: 5 }, (_, i) => ({
  item: { id: String(i), marketName: 'Input' },
  trade: { st: false, wear: 0.1 },
  src: { pool: 'a', min: 0, max: 1, tier: 5 },
}));
const input = {
  rows,
  index: { pools: { a: ['A', 'B'].map((name) => ({ name, min: 0, max: 1, vanilla: true })) } },
  ...base,
};
test('price each outcome independently after fees and preserve full input costs', () => {
  const result = scanAcross(input, [base, other], 0);
  const { exits, single } = result.cross;
  assert.equal(exits.A.net, 9.2);
  assert.equal(exits.B.market, 'csfloat');
  assert.equal(exits.B.net, 6.86);
  assert.equal(result.matches[0].cost, 5);
  assert(Math.abs(result.matches[0].gain - 3.03) < 1e-8);
  assert(Math.abs(result.matches[0].fee - 0.47) < 1e-8);
  assert(Math.abs(single.profit[0].gain - 0.52) < 1e-8);
  assert.equal(result.matches[0].loss, 0);
  assert.equal(result.matches[0].chance, 1);
  assert.equal(single.risk[0].loss, 0.5);
  const filtered = scanAcross(input, [base, other], 90);
  assert(!filtered.cross.single.profit.length);
  assert.equal(filtered.matches.length, 1);
});
test('highest gross price can lose, missing native data never wins, incomplete routes are excluded', () => {
  const exits = bestExits([
    base,
    { fees: usd, prices: { A: 9.75 } },
    { fees: { market: 'buff163' }, prices: { A: 1000 } },
  ]);
  assert.equal(exits.A.market, 'csfloat');
  assert.equal(exits.B.market, 'skinport');
  const incomplete = scanAcross(input, [{ fees: usd, prices: { A: 20 } }], 0);
  assert.equal(incomplete.matches.length, 0);
  assert.equal(incomplete.missing, 1);
});
test('break-even outcomes are neither gains nor losses', () => {
  const res = scanAcross(input, [{ fees: usd, prices: { A: 10, B: 5.11 } }], 0);
  assert.equal(res.matches[0].chance, 0.5);
  assert.equal(res.matches[0].loss, 0);
});
test('ROI uses cost-weighted ratios, risk minimizes any losing contract, ties honor unique copies', () => {
  const m = (id, cost, gain, loss) => ({ ids: [id], cost, gain, loss, chance: 1 - loss });
  const all = [
    m('a', 100, 20, 0.2),
    m('b', 2, 2, 0.4),
    m('c', 1, 1, 0.4),
    m('d', 40, 4, 0.1),
    m('b', 5, 5, 0.5),
  ];
  const result = alternatives(all);
  assert.deepEqual(result.roi, [all[4], all[2]]);
  assert.deepEqual(result.risk, [all[3]]);
  assert.deepEqual(
    alternatives([...all, m('d', 1, 0.1, 0), m('e', 1, 0.5, 0)]).risk.map((x) => x.ids[0]),
    ['e', 'd']
  );
});
