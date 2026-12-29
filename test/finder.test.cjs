const assert = require('node:assert/strict');
const { test } = require('node:test');
const { findTrades, safeInput, outcomePrice } = require('../src/finder.ts');
const { forecast, poolNames } = require('../src/trade.ts');

function skin(i, pool = 'a', tier = 5, wear = 0.1) {
  return {
    item: { id: String(i), name: 'Skin', marketName: 'Skin' },
    trade: { quality: 4, st: false, wear },
    src: { pool, min: 0, max: 1, tier, collection: pool },
    location: 'Inventory',
  };
}
const items = Array.from({ length: 5 }, (_, i) => skin(i));
const output = (name) => ({ name, min: 0, max: 1, vanilla: true, st: true });
const index = { pools: { a: [output('High'), output('Low')], b: [output('Other')] } };
const prices = { Skin: 1, High: 12, Low: 2, Other: 3 };
function scan(rows = items, quotes = prices, steam = false, data = index) {
  return findTrades({ rows, prices: quotes, fees: steam ? { market: 'steam' } : null, index: data });
}
test('only positive expected profit, with chance and loss calculated separately', () => {
  const [best] = scan().matches;
  assert.equal(best.gain, 2);
  assert.equal(best.chance, 0.5);
  assert.equal(best.worst, -3);
  assert.equal(best.cost, 5);
  assert.equal(scan(items, { ...prices, High: 8 }).matches.length, 0);
  assert.equal(scan(items, { ...prices, High: 8.2 }, true).matches.length, 0);
  assert.equal(outcomePrice(0.03, { market: 'steam' }), 0.01);
  assert.equal(outcomePrice(0.02, { market: 'steam' }), undefined);
});
test('incomplete and invalid quotes cannot manufacture profit', () => {
  for (const bad of [0, -1, NaN, undefined, Infinity]) {
    assert.equal(scan(items, { ...prices, Skin: bad }).matches.length, 0);
    assert.equal(scan(items, { ...prices, Low: bad }).missing, 1);
    assert.equal(scan(items, { ...prices, Low: bad }).matches.length, 0);
  }
});
test('respect compatibility, distinct IDs, customization and restrictions', () => {
  for (const extra of [items[0], skin(8, 'a', 4), { ...skin(9), trade: { wear: 0, st: true, quality: 9 } }])
    assert.equal(scan([...items.slice(0, 4), extra]).matches.length, 0);
  for (const patch of [
    { trade: { extras: true } },
    { trade: { quality: 12 } },
    { item: { equipped: [{}] } },
    { item: { tradableAfter: 501 } },
    { item: { stickers: [{}] } },
  ])
    assert.equal(safeInput({ ...skin(1), ...patch }, 500), false);
  assert(safeInput({ ...skin(1), unit: 'example' }, 500));
});
test('find mixed ten-item contracts and weight probabilities by collection', () => {
  const rows = Array.from({ length: 10 }, (_, i) => skin(i, i < 7 ? 'a' : 'b', 4));
  const [best] = scan(rows, { ...prices, High: 32 }).matches;
  assert.equal(best.ids.length, 10);
  assert.equal(best.chance, 0.35);
  assert(Math.abs(best.gain - 2.8) < 1e-8);
});
test('small inventory matches brute force, respecting exact normalized float and StatTrak names', () => {
  const rows = Array.from({ length: 7 }, (_, i) => skin(i, 'a', 5, i < 5 ? 0.12 : 0.4));
  rows.forEach((x, i) => {
    x.src.min = 0.1;
    x.src.max = 0.6;
    x.trade.st = true;
    x.trade.quality = 9;
    x.item.marketName = 'Input' + i;
  });
  const data = { pools: { a: [{ ...output('★ Knife'), vanilla: false }] } };
  const quotes = Object.fromEntries(rows.map((x, i) => [x.item.marketName, 7 - i]));
  for (const n of poolNames(data, rows[0])) quotes[n] = n.endsWith('(Factory New)') ? 50 : 18;
  let max = 0;
  for (let i = 0; i < 7; i++)
    for (let j = i + 1; j < 7; j++) {
      const subset = rows.filter((_, k) => k !== i && k !== j);
      const result = forecast(subset, data)[0];
      max = Math.max(max, quotes[result.name] - subset.reduce((s, x) => s + quotes[x.item.marketName], 0));
    }
  assert.equal(max, 25);
  assert.equal(scan(rows, quotes, false, data).matches[0].gain, max);
});
test('large searches stay bounded and expose their limits', () => {
  const rows = Array.from({ length: 10000 }, (_, i) => skin(i, i % 3 ? 'a' : 'b', 5, (i % 100) / 100));
  const result = scan(rows);
  assert(result.limited);
  assert(result.checked > 0 && result.checked <= 12000);
  assert(result.matches.length);
});

test('find an intermediate mix when the cheapest set misses a wear threshold', () => {
  const rows = Array.from({ length: 24 }, (_, i) => skin(i, 'a', 5, i < 12 ? 0.1 : 0));
  for (const [i, row] of rows.entries()) row.item.marketName = i < 12 ? 'Cheap' : 'Clean';
  const data = { pools: { a: [{ ...output('Skin'), vanilla: false }] } };
  const quotes = { Cheap: 1, Clean: 3, 'Skin (Factory New)': 10, 'Skin (Minimal Wear)': 4 };
  assert.equal(scan(rows, quotes, false, data).matches[0].gain, 1);
});
test('finder labels are available in every app language', () => {
  const fs = require('node:fs');
  const source = fs.readFileSync(require.resolve('../src/TradeFinder.tsx'), 'utf8');
  const keys = [...source.matchAll(/tr\('([^']+)'\)/g)].map((m) => m[1]);
  assert(keys.length > 15);
  for (const lang of Object.keys(require('../electron/languages.json')).slice(1)) {
    const labels = require('../electron/locales/' + lang + '.json');
    for (const key of [...keys, 'Deduct Steam sale fee from outcomes'])
      assert(labels[key], lang + ' missing ' + key);
  }
});

test('deep scan finds a profitable mix of many collections missed by price and wear alone', () => {
  const rows = Array.from({ length: 44 }, (_, i) => skin(i, 'pool' + i, 4, 0.1));
  const pools = {},
    quotes = { Skin: 1 };
  rows.forEach((row, i) => {
    pools[row.src.pool] = [output('out' + i)];
    quotes['out' + i] = i >= 20 && i < 30 ? 13 : 1;
  });
  const input = { rows, prices: quotes, fees: null, index: { pools } };
  const quick = findTrades(input);
  const deep = findTrades({ ...input, deep: true });
  assert.equal(quick.matches.length, 0);
  assert.equal(deep.matches[0].cost, 10);
  assert(Math.abs(deep.matches[0].gain - 3) < 1e-8);
  assert(deep.checked > quick.checked);
  assert.deepEqual(
    deep.matches[0].ids.slice().sort(),
    rows.slice(20, 30).map((x) => x.item.id)
  );
  assert.equal(new Set(deep.matches.map((m) => m.ids.slice().sort().join(','))).size, deep.matches.length);
});
test('deep scan exhausts medium groups and retains the quick scan results', () => {
  const rows = Array.from({ length: 16 }, (_, i) => skin(i));
  const input = { rows, prices, index, fees: null };
  const quick = findTrades(input);
  const deep = findTrades({ ...input, deep: true });
  assert.equal(deep.checked, 4368);
  assert.equal(deep.limited, false);
  const deepIds = new Set(deep.matches.map((m) => m.ids.slice().sort().join(',')));
  assert(quick.matches.every((m) => deepIds.has(m.ids.slice().sort().join(','))));
});

test('deep scan recovers the optimal mix across wear ranges in the 24-skin fixture', () => {
  const rows = Array.from({ length: 24 }, (_, i) => skin(i, 'c' + (i % 8), 5, 0.1 + ((i * 37) % 95) / 125));
  const prices = {},
    pools = {};
  rows.forEach((r, i) => {
    r.src.min = 0.1;
    r.src.max = 0.9;
    r.item.marketName = 'input' + i;
    prices[r.item.marketName] = 1 + ((i * 103) % 400) / 100;
  });
  for (let j = 0; j < 8; j++) {
    const name = 'out' + j;
    pools['c' + j] = [{ name, min: 0, max: 0.5 }];
    for (const [k, v] of [
      'Factory New',
      'Minimal Wear',
      'Field-Tested',
      'Well-Worn',
      'Battle-Scarred',
    ].entries())
      prices[name + ' (' + v + ')'] = Math.round((((24 - k * 5) * (j + 1)) / 8) * 100) / 100;
  }
  const input = { rows, index: { pools }, prices, fees: null };
  let best = -Infinity;
  function compare(start, batch) {
    if (batch.length === 5) {
      const gain =
        forecast(batch, input.index).reduce((sum, o) => sum + o.chance * prices[o.name], 0) -
        batch.reduce((sum, x) => sum + prices[x.item.marketName], 0);
      best = Math.max(best, gain);
      return;
    }
    for (let i = start; i <= rows.length + batch.length - 5; i++) compare(i + 1, [...batch, rows[i]]);
  }
  compare(0, []);
  assert(findTrades(input).matches[0].gain < best);
  const deep = findTrades({ ...input, deep: true });
  assert(Math.abs(deep.matches[0].gain - best) < 1e-8);
  assert(deep.limited);
});

test('native sale fees use the right tier and round per item, not on the average', () => {
  const { feeCents } = require('../src/finder.ts');
  assert.equal(feeCents('skinport', 1), 1);
  assert.equal(feeCents('skinport', 101), 9);
  assert.equal(feeCents('skinport', 99999), 8000);
  assert.equal(feeCents('skinport', 100000), 6000);
  assert.equal(feeCents('csmoney', 100000), 3000);
  assert.equal(feeCents('csmoney', 99999), 5000);
  assert.equal(feeCents('csmoney', 3), 1);
  assert.equal(feeCents('csfloat', 51), 2);
  assert.equal(feeCents('buff163', 101), 2);
  const fees = { market: 'skinport' };
  const result = findTrades({ rows: items, index, prices: { Skin: 1, High: 10.01, Low: 1.13 }, fees });
  assert.equal(result.matches.length, 1);
  assert(Math.abs(result.matches[0].fee - 0.455) < 1e-8);
  assert(Math.abs(result.matches[0].gain - 0.115) < 1e-8);
  assert.equal(result.matches[0].chance, 0.5);
  assert.equal(
    findTrades({ rows: items, index, prices: { Skin: 1, High: 9, Low: 1.6 }, fees, deep: true }).matches
      .length,
    0
  );
});
test('use the original currency for tiers and fractional euro fees, reject missing FX', () => {
  const usd = { market: 'csmoney', eurPerUnit: 0.9, nativeCents: { A: 100000 } };
  assert.equal(outcomePrice(900, usd, 'A'), 873);
  assert.equal(outcomePrice(900, { market: 'csmoney' }, 'A'), undefined);
  const cny = { market: 'buff163', eurPerUnit: 0.125, nativeCents: { A: 16 } };
  assert.equal(outcomePrice(0.02, cny, 'A'), 0.01875);
});
test('non-overlapping mode respects rank and chance, scans beyond first 50 and uses exact asset IDs', () => {
  const { selectMatches } = require('../src/finder.ts');
  const a = '9007199254740992',
    b = '9007199254740993';
  const picks = Array.from({ length: 60 }, (_, i) => ({
    ids: [a, String(i)],
    cost: 1,
    gain: 2 - i / 100,
    chance: 0.5,
  }));
  picks.push({ ids: [b, '1'], cost: 0.1, gain: 1, chance: 0.9 });
  assert.equal(selectMatches(picks, 0, 'gain', false).length, 61);
  const selected = selectMatches(picks, 0, 'gain', true);
  assert.deepEqual(selected, [picks[0], picks[60]]);
  assert.deepEqual(selectMatches(picks, 75, 'gain', true), [picks[60]]);
  for (const order of ['chance', 'roi']) assert.equal(selectMatches(picks, 0, order, true)[0], picks[60]);
  assert.equal(picks[0].ids[0], a);
});
