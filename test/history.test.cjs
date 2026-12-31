const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHistory } = require('../electron/history.cjs');

const start = 1736000000000;
const quarter = 900000;
const day = 86400000;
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
  const progressEvents = [];
  const patches = [];
  const open = () =>
    createHistory({
      dir,
      emit(patch) {
        if (patch) patches.push(patch);
      },
      onProgress: () => progressEvents.push(Date.now()),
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
  return { h, open, calls, tick, seedQuotes, progressEvents, patches, dir };
}

const hour = day / 24;
const salesFeed = prices => ({ prices, at: start, expires: start + day });

test('manual draft checks fetch fresh prices in wallet currency without changing background prices', async t => {
  const { h, calls, tick } = setup(t, n => price(n === 1 ? '4,50€' : '$7.32'));
  h.update(snapshot);
  await tick(0);
  const pending = h.listingPrice('A', crate.marketName, 'USD');
  await tick(7999);
  assert.equal(calls.length, 1);
  await tick(1);
  assert.deepEqual(await pending, { cents: 732 });
  assert.equal(calls[1].url.searchParams.get('currency'), '1');
  assert.equal(calls[1].options.credentials, 'omit');
  assert.equal(calls[1].options.cache, 'no-store');
  assert.equal(h.get('A').prices[crate.marketName].value, 4.5);
  assert.deepEqual(await h.listingPrice('B', crate.marketName, 'USD'), { cancelled: true });
  assert.deepEqual(await h.listingPrice('A', 'unknown', 'EUR'), { cancelled: true });
  assert.deepEqual(await h.listingPrice('A', crate.marketName, 'BAD'), { cancelled: true });
});

test('on-demand quotes work in sales mode, never substitute median, and respect a shared 429 pause', async t => {
  const { h, calls, tick } = setup(t, n => n === 1
    ? { ok: true, json: async () => ({ success: true, median_price: '9,99€' }) }
    : { ok: false, status: 429, headers: { get: () => '7200' } });
  h.setSteamSource('sales');
  h.update(snapshot);
  const ask = () => h.listingPrice('A', crate.marketName, 'EUR');
  const one = ask();
  await tick(0);
  assert.equal((await one).cents, undefined);
  const two = ask();
  await tick(8000);
  const blocked = await two;
  assert.equal(blocked.retryAt, start + 8000 + 2 * hour);
  assert.deepEqual(await ask(), blocked);
  h.setSteamSource('listings');
  await tick(1000);
  assert.equal(calls.length, 2);
  assert.deepEqual(await ask(), blocked);
});

test('manual checks serialize with in-flight background calls and are cancellable before and after sending', async t => {
  let release;
  const { h, calls, tick } = setup(t, () => new Promise(resolve => { release = resolve; }));
  h.update(snapshot);
  await tick(0);
  const ask = () => h.listingPrice('A', crate.marketName, 'EUR');
  const pending = ask();
  await tick(500);
  assert.equal(calls.length, 1);
  h.cancelListingPrice();
  assert.deepEqual(await pending, { cancelled: true });
  assert(!calls[0].options.signal.aborted);
  release(price('3,50€'));
  await tick(0);
  const second = ask();
  await tick(7500);
  assert.equal(calls.length, 2);
  h.pause();
  assert.deepEqual(await second, { cancelled: true });
  assert(calls[1].options.signal.aborted);
  release(price('1,50€'));
  await tick(1);
  assert.equal(h.get('A').prices[crate.marketName].value, 3.5);
});

test('draft quote validation rejects wrong and ambiguous currency markers', () => {
  const { listingCents } = require('../electron/listing-price.cjs');
  for (const [code, raw] of [['EUR','1,25 €'], ['USD','$1.25'], ['GBP','£1.25'], ['CAD','CDN$ 1.25'],
    ['PLN','1,25 zł'], ['RUB','1,25 руб.'], ['RUB','1,25 pуб.'], ['CNY','¥ 1.25'], ['BRL','R$ 1,25'], ['TRY', '1,25 TL']])
    assert.equal(listingCents(raw,code), 125);
  for (const [code, raw] of [['EUR','$1.25'], ['CAD','$1.25'], ['TRY','$1.25'], ['USD','R$ 1.25'],
    ['EUR','1234'], ['EUR','1.234€'], ['EUR','0,00 €'], ['EUR', null]])
    assert.equal(listingCents(raw,code), undefined);
});

test('Smart Hybrid waits for estimates and targets 80% by holding across locations, preserving separate history', async t => {
  const { h, calls, tick } = setup(t, () => price('2,50€'));
  h.setSteamSource('hybrid');
  const loose = { marketName: 'Loose' };
  const stock = { ...snapshot, items: [crate, crate, loose, { marketName: 'Unknown' }] };
  h.update(stock);
  await tick(3000);
  assert.equal(calls.length, 0);
  const feed = salesFeed({ [crate.marketName]: 2, Loose: 2 });
  h.setEstimates(feed);
  h.recordMarket('sales', feed);
  assert.equal(h.get('A').history.total.at(-1).value, 4);
  assert.deepEqual(h.progress('A').waiting, [crate.marketName]);
  await tick(1);
  assert.equal(h.get('A').history.total.at(-1).value, 5);
  await tick(8000);
  assert.equal(calls.length, 1);
  h.update({ ...stock, items: [loose, loose] });
  assert.deepEqual(h.progress('A').waiting, ['Loose']);
  h.setSteamSource('sales');
  assert.equal(h.get('A').history.total.at(-1).value, 4);
  h.setSteamSource('listings');
  assert.equal(h.get('A').history.total.at(-1).value, 5);
  h.setSteamSource('hybrid');
  assert.equal(h.get('A').history.total[0].value, 4);
  assert.equal(h.get('A').history.total.at(-1).value, 5);
});

test('Smart Hybrid samples late Steam confirmations once per checkpoint without another request', async t => {
  const { h, calls, tick } = setup(t, () => price('2,50€'));
  h.setSteamSource('hybrid');
  h.update(snapshot);
  await tick(5000);
  h.setEstimates(salesFeed({ [crate.marketName]: 2 }));
  await tick(1);
  await tick(quarter - 5001);
  assert.equal(h.sample(), true);
  assert.equal(h.sample(), false);
  const history = h.get('A').history;
  for (const scope of [unit.id, 'total']) {
    assert.equal(history[scope].at(-1).at, start + quarter);
    assert.equal(history[scope].at(-1).value, 5);
  }
  assert.equal(calls.length, 1);
});

test('Smart Hybrid backs off globally, honors longer Retry-After, retains estimates and resumes', async t => {
  const { h, calls, tick } = setup(t, n => n <= 5
    ? { ok: false, status: 429, headers: { get: () => n === 5 ? '23400' : null } }
    : price('5,00€'));
  h.setSteamSource('hybrid');
  h.update(snapshot);
  h.setEstimates(salesFeed({ [crate.marketName]: 1 }));
  await tick(0);
  for (const [i, hours] of [1, 2, 4, 6, 6.5].entries()) {
    assert.equal(h.progress('A').retryAt, Date.now() + hours * hour);
    assert.equal(h.get('A').history.total.at(-1).value, 2);
    h.refresh();
    await tick(hours * hour - 1);
    assert.equal(calls.length, i + 1);
    await tick(1);
  }
  assert.equal(calls.length, 6);
  assert.equal(h.get('A').history.total.at(-1).value, 10);
  assert.equal(h.progress('A'), undefined);
});

test('hybrid alerts use the listing observation and ignore older estimates after a price miss', async t => {
  const { h, tick, calls } = setup(t, n => n === 1 ? price('2,50€') : { ok: false, status: 404 });
  h.setSteamSource('hybrid');
  h.update(snapshot);
  h.setEstimates(salesFeed({ [crate.marketName]: 1 }));
  h.changeAlert('A', { action: 'add', source: 'hybrid', name: crate.marketName, side: 'above', target: 200 });
  await tick(1);
  assert.equal(h.get('A').priceAlerts[0].firedAt, start + 1);
  await tick(12 * hour);
  assert.equal(calls.length, 2);
  assert.equal(h.get('A').history.total.at(-1).value, 2);
  assert.equal(h.get('A').priceAlerts[0].firedAt, start + 1);
  await tick(day);
  assert.equal(calls.length, 2);
  assert.equal(h.progress('A'), undefined);
});

test('legacy Steam choice and 429 migrate once, without restarting the pause', async t => {
  const { h, dir, open, tick } = setup(t, () => price('0,35€'));
  h.close();
  const db = new (require('node:sqlite').DatabaseSync)(path.join(dir, 'openvault.sqlite'));
  db.exec(`DROP TABLE steam_source;
    CREATE TABLE steam_source (id INTEGER PRIMARY KEY, source TEXT CHECK(source IN ('sales','listings')));
    INSERT INTO steam_source VALUES (1,'sales');
    INSERT INTO steam_pacing VALUES (1,120000,'HTTP 429');
    UPDATE limits SET next=${start + 120000}, blocked=${start + 1800000}, errors=5;`);
  db.close();
  const first = open();
  assert.equal(first.steamSource, 'sales');
  first.setSteamSource('hybrid');
  first.close();
  await tick(hour);
  const next = open();
  try {
    assert.equal(next.steamSource, 'hybrid');
    next.update(snapshot);
    next.setEstimates(salesFeed({ [crate.marketName]: 1 }));
    assert.equal(next.progress('A').retryAt, start + 6 * hour);
  } finally { next.close(); }
});

test('due holdings use total value and refresh preserves progress', async (t) => {
  const { h, calls, tick, seedQuotes, patches } = setup(t, () => price('0,35€'));
  seedQuotes([[crate.marketName, start - day, 9]]);
  const items = ['Single', 'Stack', 'Stack', 'Stack'].map((marketName) => ({ marketName }));
  h.update({ ...snapshot, items });
  await tick(0);
  assert.equal(calls[0].url.searchParams.get('market_hash_name'), 'Stack');
  assert.equal(h.progress('A').done, 1);
  h.refresh();
  assert.equal(h.progress('A').done, 1);
  await tick(8000);
  await tick(8000);
  await tick(8000);
  assert.deepEqual(
    calls.map((c) => c.url.searchParams.get('market_hash_name')),
    ['Stack', crate.marketName, 'Single']
  );
  assert.deepEqual(patches[0].balances, []);
  assert.equal(patches[0].quote.value, 0.35);
  assert.equal(patches[1].balances.find((b) => b.unit === 'total').value, 0.7);
  assert.equal('history' in patches[0], false);
});

test('bulk hints rank expensive singles and large holdings without becoming confirmed quotes', async (t) => {
  const { h, tick, calls } = setup(t, () => price('0,05€'));
  const items = ['Tiny', 'Valuable', 'Medium', ...Array(98).fill(crate.marketName)].map((marketName) => ({
    marketName,
  }));
  h.update({ ...snapshot, items }, true);
  await tick(500);
  assert.equal(calls.length, 0);
  h.setEstimates({
    expires: start + day,
    prices: { Tiny: 0.03, Valuable: 25, Medium: 4.98, [crate.marketName]: 0.05 },
  });
  assert.deepEqual(h.get('A').prices, {});
  await tick(0);
  for (let i = 0; i < 3; i++) await tick(8000);
  assert.deepEqual(
    calls.map((c) => c.url.searchParams.get('market_hash_name')),
    ['Valuable', crate.marketName, 'Medium', 'Tiny']
  );
  assert.equal(h.get('A').history.total[0].value, 0.1);
});

test('6h, 12h and 24h windows survive restart and manual refresh for a cheap stack', async (t) => {
  const { h, open, seedQuotes, tick, calls } = setup(t, () => price('10,00€'));
  seedQuotes([
    [crate.marketName, start, 99],
    ['Middle', start, 100],
    ['Premium', start, 1000],
  ]);
  const inventory = { ...snapshot, items: [{ marketName: 'Middle' }, { marketName: 'Premium' }] };
  h.update(inventory);
  h.refresh();
  await tick(day / 4 - 1);
  assert.equal(calls.length, 0);
  await tick(1);
  assert.equal(calls[0].url.searchParams.get('market_hash_name'), 'Premium');
  h.close();
  const next = open();
  try {
    next.update(inventory);
    await tick(day / 4);
    await tick(8000);
    assert.ok(calls.some((c) => c.url.searchParams.get('market_hash_name') === 'Middle'));
    next.refresh();
    next.prioritize([crate.marketName]);
    await tick(day / 2 - 8001);
    const cheap = () => calls.filter((c) => c.url.searchParams.get('market_hash_name') === crate.marketName);
    assert.equal(cheap().length, 0);
    assert.equal(next.get('A').history.total.at(-1).value, 1.98);
    await tick(8000);
    await tick(8000);
    await tick(8000);
    assert.equal(cheap().length, 1);
    assert.ok(cheap()[0].at >= start + day);
  } finally {
    next.close();
  }
});

test('visible items get three turns, then background work runs and unknown input is ignored', async (t) => {
  const { h, calls, tick } = setup(t, () => price('0,50€'));
  const items = ['a', 'b', 'c', 'd'].map((marketName) => ({ marketName }));
  h.update({ ...snapshot, items });
  h.prioritize(['a', 'b', 'c', 'd', 'untracked']);
  await tick(0);
  for (let i = 0; i < 4; i++) await tick(8000);
  assert.deepEqual(
    calls.map((c) => c.url.searchParams.get('market_hash_name')),
    ['a', 'b', 'c', crate.marketName, 'd']
  );
});

test('successful requests accelerate gradually, a 429 honors Retry-After and restores conservative pacing', async (t) => {
  const { h, calls, tick } = setup(t, (n) =>
    n === 22 ? { ok: false, status: 429, headers: { get: () => '120' } } : price('0,50€')
  );
  const items = Array.from({ length: 28 }, (_, i) => ({ marketName: 'Loose ' + i }));
  h.update({ ...snapshot, items });
  await tick(0);
  for (let i = 0; i < 21; i++) {
    const gap = i < 19 ? 8000 : 7200;
    await tick(gap - 1);
    assert.equal(calls.length, i + 1);
    await tick(1);
    assert.equal(calls.length, i + 2);
  }
  await tick(hour - 1);
  assert.equal(calls.length, 22);
  assert.equal(h.progress('A').pauseReason, 'HTTP 429');
  assert.equal(h.progress('A').gapMs, 14400);
  await tick(1);
  await tick(14399);
  assert.equal(calls.length, 23);
  await tick(1);
  assert.equal(calls.length, 24);
});

test('negative cache survives a restart and expires without turning a miss into a price', async (t) => {
  const { h, open, calls, tick } = setup(t, (n) => (n === 1 ? { ok: false, status: 404 } : price('0,50€')));
  h.update(snapshot);
  await tick(0);
  h.close();
  const next = open();
  try {
    next.update(snapshot);
    next.refresh();
    await tick(day - 1);
    assert.equal(calls.length, 1);
    assert.deepEqual(next.progress('A').unavailable, [crate.marketName]);
    assert.deepEqual(next.get('A').history, {});
    await tick(1);
    assert.equal(calls.length, 2);
    assert.equal(next.progress('A'), undefined);
  } finally {
    next.close();
  }
});

test('progress counts distinct due prices, exposes in-flight work and clears after completion', async (t) => {
  let release;
  const { h, tick, seedQuotes, progressEvents } = setup(t, (n) =>
    n === 1
      ? new Promise((resolve) => {
          release = resolve;
        })
      : price('0,35€')
  );
  seedQuotes([['Cached', start, 10]]);
  const inventory = {
    ...snapshot,
    items: [crate, { marketName: 'Loose' }, { marketName: 'Cached' }, { name: 'Unknown' }],
  };
  h.update(inventory);
  assert.deepEqual(h.progress('A').waiting, [crate.marketName, 'Loose']);
  assert.equal(h.progress('B'), undefined);
  await tick(0);
  assert.equal(progressEvents.length, 1);
  assert.equal(h.progress('A').current, crate.marketName);
  assert.equal(h.progress('A').nextAt, undefined);
  assert.equal(h.progress('A').done, 0);
  release(price('1,25€'));
  await tick(0);
  h.update(inventory);
  assert.equal(h.progress('A').done, 1);
  assert.equal(h.progress('A').current, undefined);
  assert.deepEqual(h.progress('A').waiting, ['Loose']);
  assert.equal(h.progress('A').nextAt, start + 8000);
  await tick(8000);
  assert.equal(h.progress('A'), undefined);
  h.refresh();
  assert.equal(h.progress('A'), undefined);
  assert.equal(h.get('A').prices.Cached.value, 0.1);
  h.pause();
  assert.equal(h.progress('A'), undefined);
});

test('cooldown keeps an expired refresh queued, missing listings stop spinning and retry on expiry', async (t) => {
  const { h, tick, seedQuotes } = setup(t, (n) =>
    n === 1 ? { ok: false, status: 429 } : n === 2 ? price('N/A') : price('0,90€')
  );
  seedQuotes([[crate.marketName, start - day + 1, 25]]);
  h.update(snapshot);
  assert.equal(h.progress('A'), undefined);
  h.refresh();
  await tick(1);
  assert.equal(h.progress('A').retryAt, start + hour + 1);
  assert.equal(h.progress('A').nextAt, start + hour + 1);
  assert.deepEqual(h.progress('A').waiting, [crate.marketName]);
  assert.equal(h.progress('A').done, 0);
  await tick(hour);
  assert.deepEqual(h.progress('A').waiting, []);
  assert.deepEqual(h.progress('A').unavailable, [crate.marketName]);
  assert.equal(h.get('A').prices[crate.marketName].value, 0.25);
  await tick(day);
  assert.equal(h.progress('A'), undefined);
  assert.equal(h.get('A').prices[crate.marketName].value, 0.9);
});

test('one visible batch spans successive cache expirations without fetching any quote early', async (t) => {
  const { h, calls, tick, seedQuotes } = setup(t, () => price('0,35€'));
  seedQuotes([
    [crate.marketName, start - day, 25],
    ['Next', start - day + 8400, 30],
    ['Later', start - day + 65000, 50],
  ]);
  h.update({ ...snapshot, items: [{ marketName: 'Next' }, { marketName: 'Later' }] });
  await tick(0);
  assert.equal(h.progress('A').done, 1);
  assert.deepEqual(h.progress('A').waiting, ['Next']);
  await tick(8399);
  assert.equal(calls.length, 1);
  await tick(1);
  assert.equal(calls.length, 2);
  assert.equal(h.progress('A'), undefined);
});

test('Steam whole-euro listings count toward history only with valid grouping and currency', async (t) => {
  const amounts = ['4,--€', '1.234,-- €', '1.23,--€', '4,--', '4,-€', '0,--€', '4,--$'];
  const { h, tick } = setup(t, (n) => price(amounts[n - 1]));
  const items = amounts.map((_, i) => ({ id: String(i), marketName: 'Item ' + i }));
  const units = items.map((item) => ({ ...unit, id: item.id, items: [item], count: 1 }));
  h.update({ ...snapshot, units });
  for (let i = 0; i < items.length; i++) await tick(i ? 8000 : 0);
  assert.equal(h.progress('A').unavailable.length, 5);
  const { prices, history } = h.get('A');
  assert.deepEqual(Object.keys(prices).sort(), ['Item 0', 'Item 1']);
  assert.equal(history['0'][0].value, 4);
  assert.equal(history['1'][0].value, 1234);
  assert.equal(history.total, undefined);
});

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
  await tick(8000);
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
  const two = { ...snapshot, items: [{ marketName: 'Second' }] };
  h.update(two);
  await tick(0);
  assert.equal(h.get('A').retryAt, start + hour);
  h.close();
  const next = open();
  try {
    next.update(two);
    next.refresh();
    assert.equal(next.progress('A').gapMs, 16000);
    assert.equal(next.progress('A').pauseReason, 'HTTP 429');
    await tick(hour - 1);
    assert.equal(calls.length, 1);
    await tick(1);
    assert.equal(calls.length, 2);
    next.refresh();
    await tick(15000);
    assert.equal(calls.length, 2);
    await tick(1000);
    assert.equal(calls.length, 3);
    assert.deepEqual(next.get('A').history.total, [{ value: 0.7, at: start + hour }]);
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
  await tick(day - quarter - 5000);
  await tick(day);
  h.update(snapshot);
  const { history, prices } = h.get('A');
  assert.equal(prices[crate.marketName].at, start + day);
  assert.deepEqual(
    history.total.map((p) => p.value),
    [0.18, 0.09, 0.09, 0.09]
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

  await tick(8000);
  assert.equal(calls.length, 1);
  await tick(day - 226 * 4000 - 8000);
  assert.equal(calls.at(-1).url.searchParams.get('market_hash_name'), 'Stored 0');
  const moreItems = [...items, { ...items[1], id: 'another Stored 0' }];
  h.update({ ...snapshot, units: [{ ...unit, count: moreItems.length, items: moreItems }] });
  assert.deepEqual(h.get('A').history.total, [{ value: 20.34, at: start }]);
});

test('failed requests yield to the other due names', async (t) => {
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
    await tick(10000);
  }

  assert.deepEqual(
    calls.map(({ url }) => url.searchParams.get('market_hash_name')),
    ['Stored 0', 'Stored 1', 'Stored 2', crate.marketName, 'Stored 3', 'Stored 4', 'Stored 0']
  );
  assert.deepEqual(
    calls.map(({ at }) => at - start),
    [0, 30000, 40000, 50000, 60000, 70000, 80000]
  );
  assert.deepEqual(h.get('A').history.total, [{ value: 10, at: start + 80000 }]);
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
  assert.equal(h.progress('A'), undefined);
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

test('bulk sales stop in-flight listing checks and preserve independent histories after restart', async (t) => {
  const late = Promise.withResolvers();
  const { h, open, calls, tick } = setup(t, (n) => (n === 1 ? late.promise : price('2,00€')));
  h.update(snapshot);
  await tick(0);
  assert.equal(calls.length, 1);
  h.setSteamSource('sales');
  assert.equal(calls[0].options.signal.aborted, true);
  late.resolve(price('9,00€'));
  await tick(10000);
  assert.equal(h.progress('A'), undefined);
  const feed = { at: start, expires: start + day, prices: { [crate.marketName]: 1.25 } };
  h.recordMarket('sales', feed);
  h.refresh();
  await tick(quarter);
  assert.equal(calls.length, 1);
  assert.equal(h.get('A').history.total[0].value, 2.5);
  assert.equal(h.get('A').history['5'][0].value, 2.5);
  assert.deepEqual(h.get('A').prices, {});
  assert.throws(() => h.setSteamSource('bad'));
  h.setSteamSource('listings');
  assert.deepEqual(h.get('A').history, {});
  await tick(0);
  assert.equal(calls.length, 2);
  assert.equal(h.get('A').history.total[0].value, 4);
  h.setSteamSource('sales');
  h.close();
  const restored = open();
  try {
    assert.equal(restored.steamSource, 'sales');
    restored.update(snapshot);
    assert.equal(restored.get('A').history.total[0].value, 2.5);
    restored.setSteamSource('listings');
    assert.equal(restored.get('A').history.total[0].value, 4);
  } finally {
    restored.close();
  }
});
