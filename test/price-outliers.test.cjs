const { test } = require('node:test');
const assert = require('node:assert/strict');
const { highPrices, priceImpacts } = require('../src/priceOutliers.ts');
const { marketIds, summarize } = require('../src/model.ts');

function booksFor(values) {
  return Object.fromEntries(marketIds.map(m => [m, Object.fromEntries(
    Object.entries(values).map(([name, byMarket]) => [name, { value: byMarket[m], at: 100 }])
  )]));
}
const items = (...names) => names.map((marketName, i) => ({ id: String(i), marketName }));

test('flag each market independently, skip invalid peers and tiny price gaps', () => {
  for (const market of marketIds) {
    const [a, b] = marketIds.filter(m => m !== market);
    const books = booksFor({
      target: { [market]: 0.15, [a]: 0.04, [b]: 0.06 },
      tiny: { [market]: 0.10, [a]: 0.01, [b]: 0.01 },
      missing: { [market]: 3, [a]: 0.01, [b]: NaN },
      removed: { [market]: 3, [a]: 0.03, [b]: 0.04 },
      normal: { [market]: 2.99, [a]: 1, [b]: 1 },
    });
    books[a].removed.unavailable = true;
    const flags = highPrices(books, items('target', 'tiny', 'missing', 'removed', 'normal', undefined));
    assert.deepEqual([...flags], [['target', [{ market, price: 0.15, median: 0.05, ratio: 3 }]]]);
  }
});

test('impacts preserve half cents, sort by quantity-adjusted excess, respect shared coverage and scope', () => {
  const books = booksFor({
    sticker: { steam: 0.05, csfloat: 0.03, buff163: 0.01, csmoney: 0.04, skinport: 3.19 },
    other: { steam: 0.15, csfloat: 14.13, skinport: 0.15 },
  });
  const held = items('other', ...Array(86).fill('sticker'));
  const flags = highPrices(books, held);
  const rows = priceImpacts(held, flags);
  assert.equal(rows[0].name, 'sticker');
  assert.equal(rows[0].quantity, 86);
  assert.equal(rows[0].median, 0.035);
  assert.equal(rows[0].excess, 271.33);
  assert.equal(rows[1].market, 'csfloat');
  assert.deepEqual(priceImpacts(held, flags, books), [rows[0]]);
  assert.deepEqual(priceImpacts(items('other'), flags), [rows[1]]);
  assert.equal(books.skinport.sticker.value, 3.19);
});

test('expired catalog data cannot trigger a warning or supply the second peer', () => {
  const itemsHeld = items('sticker');
  const feed = (price, expires) => ({ prices: { sticker: price }, at: 10, expires });
  const state = { prices: {}, history: {}, units: [], items: itemsHeld,
    markets: { csfloat: feed(0.10, 20), skinport: feed(5, 30), buff163: feed(0.11, 30) } };
  const flags = now => highPrices(summarize(state, now).rawBooks, itemsHeld);
  assert.equal(flags(19).size, 1);
  assert.equal(flags(20).size, 0);
  assert.equal(flags(30).size, 0);
});
