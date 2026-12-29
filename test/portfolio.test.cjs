const assert = require('node:assert/strict');
const { test } = require('node:test');
const { optimizePortfolio, scanPortfolio } = require('../src/optimizeTrades.ts');
const { findTrades, selectMatches } = require('../src/finder.ts');

const row = (gain, ...ids) => ({ ids, gain, cost: 1, chance: 0.5, worst: -1, fee: 0.02 });
function check(selected) {
  const ids = selected.flatMap((x) => x.ids);
  assert.equal(new Set(ids).size, ids.length);
  return selected.reduce((sum, x) => sum + x.gain, 0);
}

test('replaces a top contract with compatible alternatives beyond the first 50, keeps independent assets', () => {
  const a = '9007199254740992',
    b = '9007199254740993';
  const rows = [
    ...Array.from({ length: 60 }, (_, i) => row(10 - i / 100, a, b, String(i))),
    row(6, a, 'x'),
    row(7, b, 'y'),
    row(2, 'z'),
  ];
  const result = optimizePortfolio(rows);
  assert.equal(result.limited, false);
  assert.equal(check(result.selected), 15);
  assert.equal(check(selectMatches(rows, 0, 'gain', true)), 12);
  const stopped = optimizePortfolio(rows, 0);
  assert(stopped.limited);
  assert.equal(check(stopped.selected), 12);
});

test('matches exhaustive search on overlapping groups, using sub-cent gains', () => {
  let seed = 49;
  function next() {
    seed = (seed * 16807) % 2147483647;
    return seed;
  }
  for (let trial = 0; trial < 120; trial++) {
    const rows = Array.from({ length: 12 }, () => {
      const ids = new Set();
      const n = 2 + (next() % 4);
      while (ids.size < n) ids.add(String(next() % 13));
      return row((1 + (next() % 1000)) / 10000, ...ids);
    });
    function exact(i, used) {
      if (i === rows.length) return 0;
      const r = rows[i],
        skip = exact(i + 1, used);
      if (r.ids.some((id) => used.has(id))) return skip;
      return Math.max(skip, r.gain + exact(i + 1, new Set([...used, ...r.ids])));
    }
    const result = optimizePortfolio(rows);
    assert(!result.limited);
    assert(Math.abs(check(result.selected) - exact(0, new Set())) < 1e-10);
  }
});

test('full pipeline rescans unused items with the same fees, threshold and inventory IDs', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    item: { id: String(i), marketName: 'In' },
    trade: { st: false, wear: 0.1 },
    src: { pool: 'a', min: 0, max: 1, tier: 5 },
  }));
  const pools = { a: ['High', 'Low'].map((name) => ({ name, min: 0, max: 1, vanilla: true })) };
  const input = {
    rows,
    prices: { In: 1, High: 10, Low: 2 },
    fees: { market: 'skinport' },
    index: { pools },
    deep: true,
  };
  const previous = findTrades(input);
  const baseline = check(selectMatches(previous.matches, 50, 'gain', true));
  const result = scanPortfolio(input, 50);
  assert.equal(result.portfolio.baseline, baseline);
  assert(check(result.matches) > baseline);
  assert(result.matches.every((m) => Math.abs(m.gain - 0.52) < 1e-9));
  assert(result.checked > previous.checked && result.checked <= 120000);
  assert.equal(scanPortfolio(input, 75).matches.length, 0);
  assert.equal(scanPortfolio({ ...input, prices: { In: 1, High: 10 } }, 0).matches.length, 0);
});
test('dense and sparse inputs have explicit budgets and no display cap', () => {
  const dense = Array.from({ length: 60000 }, (_, i) => row(1, 'shared', String(i)));
  const result = optimizePortfolio(dense);
  assert(!result.limited);
  assert.equal(check(result.selected), 1);
  assert.equal(
    check(optimizePortfolio(Array.from({ length: 110 }, (_, i) => row(1, String(i)))).selected),
    110
  );
});

test('wider search resolves a contested group that exceeded the old budget', () => {
  const edges = [
    ['a', 'b'],
    ['b', 'c'],
    ['a', 'c'],
  ];
  const rows = Array.from({ length: 7200 }, (_, i) =>
    row(10 - i / 10000, ...edges[i % 3], String(i % 40), String(40 + (i % 53)), String(93 + (i % 31)))
  );
  assert(optimizePortfolio(rows, 20_000_000).limited);
  const completed = optimizePortfolio(rows);
  assert(!completed.limited);
  assert.deepEqual(completed.selected, [rows[0]]);
});
test('refinement candidates share the scan cap and reject duplicate input IDs', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({
    item: { id: String(i), marketName: 'In' },
    trade: { st: false, wear: 0.1 },
    src: { pool: 'a', min: 0, max: 1, tier: 5 },
  }));
  const pools = { a: [{ name: 'Result', min: 0, max: 1, vanilla: true }] };
  const input = {
    rows,
    index: { pools },
    prices: { In: 1, Result: 8 },
    fees: null,
    onlySeeds: true,
    seeds: ['00123', '01234', '43210', '12345', '23456'].map((s) => s.split('')),
  };
  const seen = new Set();
  const first = findTrades(input, undefined, seen, 2);
  assert.equal(first.checked, 2);
  assert.equal(first.matches.length, 2);
  assert.equal(findTrades(input, undefined, seen, 2).checked, 1);
});
