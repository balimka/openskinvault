const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHistory } = require('../electron/history.cjs');

const start = 1736000000000;
const quarter = 900000;
const crate = { id: '1', name: 'Crate', marketName: 'Crate & Key' };
const unit = { id: '5', name: 'Blue', count: 2, loaded: true, items: [crate, { ...crate, id: '2' }] };
const snapshot = { account: { id: 'A', name: 'Demo' }, units: [unit], items: [] };
const price = (lowest_price) => ({
  ok: true,
  status: 200,
  json: async () => ({ success: true, lowest_price }),
});

function setup(t, respond) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openvault-history-'));
  const calls = [];
  const open = () =>
    createHistory({
      dir,
      emit() {},
      fetch(url, options) {
        calls.push({ url: new URL(url), options, at: Date.now() });
        return respond(calls.length);
      },
    });
  const h = open();
  t.after(() => {
    h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const tick = async (ms) => {
    t.mock.timers.tick(ms);
    await new Promise((resolve) => setImmediate(resolve));
  };
  const seedQuotes = (quotes) => {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'openvault.sqlite'));
    try {
      const insert = db.prepare('INSERT INTO quotes VALUES (?,?,?)');
      db.exec('BEGIN');
      for (const quote of quotes) insert.run(...quote);
      db.exec('COMMIT');
    } finally {
      db.close();
    }
  };
  return { h, open, calls, tick, seedQuotes };
}

test('rates unique names in EUR, prices loose items separately and persists account history', async (t) => {
  const { h, open, calls, tick } = setup(t, (n) => price(n === 1 ? '1.234,56 €' : '€1,000.12'));
  h.update({ ...snapshot, items: [crate, { ...crate, marketName: 'Loose' }] });
  await tick(0);
  assert.equal(calls.length, 1);
  const { url } = calls[0];
  assert.equal(url.host, 'steamcommunity.com');
  assert.equal(url.searchParams.get('market_hash_name'), 'Crate & Key');
  assert.equal(url.searchParams.get('country'), 'DE');
  assert.equal(url.searchParams.get('currency'), '3');
  assert.equal(url.searchParams.get('appid'), '730');
  assert.deepEqual(h.get('A').history.total, [{ value: 2469.12, at: start }]);
  await tick(4000);
  assert.equal(calls.length, 2);
  assert.equal(h.get('A').prices.Loose.value, 1000.12);
  assert.deepEqual(h.get('A').history['5'], h.get('A').history.total);
  const state = h.get('A');
  h.close();
  const next = open();
  try {
    assert.deepEqual(next.get('A'), state);
    next.update(snapshot);
    await tick(8000);
    assert.equal(calls.length, 2);
    assert.deepEqual(next.get('B').history, {});
    assert.deepEqual(next.get('B').prices, {});
  } finally {
    next.close();
  }
});

test('missing names, unloaded units, invalid prices and count mismatches never become zero totals', async (t) => {
  const { h, tick } = setup(t, () => price('$9.00'));
  const empty = { ...unit, id: '6', items: [], count: 0 };
  h.update({
    ...snapshot,
    units: [
      unit,
      empty,
      { ...unit, id: '7', loaded: false },
      { ...unit, id: '8', count: 3 },
      { ...unit, id: '9', items: [{ id: '3', name: 'Unmapped' }], count: 1 },
    ],
  });
  await tick(0);
  assert.deepEqual(h.get('A').prices, {});
  assert.deepEqual(h.get('A').history, { 6: [{ value: 0, at: start }] });
});

test('refresh respects request spacing and cooldown even across restart', async (t) => {
  const { h, tick, open, calls } = setup(t, (n) =>
    n === 1 ? { ok: false, status: 429, headers: { get: () => '180' } } : price('0,35€')
  );
  h.update(snapshot);
  await tick(0);
  assert.equal(h.get('A').retryAt, start + 180000);
  h.close();
  const next = open();
  try {
    next.update(snapshot);
    next.refresh();
    await tick(179999);
    assert.equal(calls.length, 1);
    await tick(1);
    assert.equal(calls.length, 2);
    next.refresh();
    await tick(3000);
    assert.equal(calls.length, 2);
    await tick(1000);
    assert.equal(calls.length, 3);
    assert.deepEqual(next.get('A').history.total, [{ value: 0.7, at: start + 180000 }]);
  } finally {
    next.close();
  }
});

test('records fresh changes and quarter-hour samples only, retaining the last known quote on error', async (t) => {
  const { h, tick } = setup(t, (n) => price(n === 3 ? 'N/A' : '0,09€'));
  h.update(snapshot);
  await tick(0);
  await tick(5000);
  h.update({ ...snapshot, units: [{ ...unit, count: 1, items: [crate] }] });
  await tick(quarter);
  await tick(quarter);
  h.update(snapshot);
  const { history, prices } = h.get('A');
  assert.equal(prices[crate.marketName].at, start + 5000 + quarter);
  assert.deepEqual(
    history.total.map((p) => p.value),
    [0.18, 0.09, 0.09]
  );
});

test('values more stored names than can be refreshed in fifteen minutes', async (t) => {
  const { h, calls, tick, seedQuotes } = setup(t, (n) => price(n === 1 ? '0,09€' : 'N/A'));
  const stored = Array.from({ length: 226 }, (_, id) => ({ id: String(id), marketName: `Stored ${id}` }));
  const remaining = stored.pop();
  seedQuotes(
    stored.map(({ marketName }, index) => [marketName, start - (stored.length + 1 - index) * 4000, 9])
  );
  const items = [remaining, ...stored];
  h.update({ ...snapshot, units: [{ ...unit, count: items.length, items }] });

  assert.deepEqual(h.get('A').history, {});
  await tick(0);
  assert.deepEqual(h.get('A').history.total, [{ value: 20.34, at: start }]);

  await tick(4000);
  assert.equal(calls.at(-1).url.searchParams.get('market_hash_name'), 'Stored 0');
  const moreItems = [...items, { ...items[1], id: 'another Stored 0' }];
  h.update({ ...snapshot, units: [{ ...unit, count: moreItems.length, items: moreItems }] });
  assert.deepEqual(h.get('A').history.total, [{ value: 20.34, at: start }]);
});

test('failed and forced requests yield to the other due names', async (t) => {
  const { h, calls, tick } = setup(t, (n) => (n === 1 ? { ok: false, status: 500 } : price('2,00€')));
  const stored = Array.from({ length: 5 }, (_, id) => ({ id: String(id), marketName: `Stored ${id}` }));
  h.update({ ...snapshot, units: [{ ...unit, count: stored.length, items: stored }], items: [crate] });

  await tick(0);
  h.refresh();
  await tick(29999);
  assert.equal(calls.length, 1);
  await tick(1);
  for (let i = 0; i < stored.length; i++) {
    h.refresh();
    await tick(4000);
  }

  assert.deepEqual(
    calls.map(({ url }) => url.searchParams.get('market_hash_name')),
    ['Stored 0', 'Stored 1', 'Stored 2', crate.marketName, 'Stored 3', 'Stored 4', 'Stored 0']
  );
  assert.deepEqual(
    calls.map(({ at }) => at - start),
    [0, 30000, 34000, 38000, 42000, 46000, 50000]
  );
  assert.deepEqual(h.get('A').history.total, [{ value: 10, at: start + 50000 }]);
});

test('pause aborts requests, ignores late replies and allows a different account to resume', async (t) => {
  let late;
  const { h, tick, calls } = setup(t, (n) =>
    n === 1
      ? new Promise((resolve) => {
          late = resolve;
        })
      : price('2,00€')
  );
  h.update(snapshot);
  await tick(0);
  h.pause();
  assert.ok(calls[0].options.signal.aborted);
  late(price('3,00€'));
  h.refresh();
  await tick(quarter);
  assert.equal(calls.length, 1);
  assert.deepEqual(h.get('A').history, {});
  h.update({ ...snapshot, account: { id: 'B', name: 'Other' } });
  await tick(0);
  assert.equal(h.get('B').history.total[0].value, 4);
  assert.deepEqual(h.get('A').history, {});
});
