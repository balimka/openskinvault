const { test } = require('node:test');
const assert = require('node:assert/strict');
const sqlite = require('node:sqlite');
const { serialize } = require('node:v8');
const { createRuntime } = require('../electron/main.cjs');
const { createHistory } = require('../electron/history.cjs');
// Keep a large price cycle reproducible without a Steam account, disk I/O or wall-clock sleeps.
test('a large scan uses one history read and one compact patch per distinct price', async (t) => {
  const now = 1700000000000;
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now });
  const db = new sqlite.DatabaseSync(':memory:');
  t.mock.method(sqlite, 'DatabaseSync', function () {
    return db;
  });
  let suspensions = 0, checkpoints = 0;
  let steam,
    notifications = 0,
    readCount = 0,
    num = 0;
  const seen = new Set(),
    calls = [],
    sizes = [];
  const runtime = createRuntime({
    dir: __dirname,
    session: { exists: () => false },
    startup: { enabled: () => false },
    notify: () => {
      notifications++;
    },
    notifyPrices: (sync, patch) => {
      if (patch) {
        if (patch.name) num++;
        else {
          assert.ok(patch.balances.length);
          assert.equal((patch.at - now) % 900000, 0);
          checkpoints++;
        }
        sizes.push(serialize([sync, patch]).length);
      }
    },
    createSteam: ({ emit }) => {
      steam = emit;
      return { refresh: async () => {}, suspend() { suspensions++; }, close() {} };
    },
    createHistory: (opts) => {
      const h = createHistory(opts);
      return {
        ...h,
        get(id) {
          readCount++;
          return h.get(id);
        },
      };
    },
    fetch: async (url) => {
      const name = new URL(url).searchParams.get('market_hash_name');
      seen.add(name);
      calls.push({ name, at: Date.now() - now });
      return { ok: true, status: 200, json: async () => ({ success: true, lowest_price: '1,00€' }) };
    },
  });
  t.after(() => runtime.close());
  const units = Array.from({ length: 50 }, (_, i) => ({ id: String(i), loaded: true, items: [], count: 0 }));
  for (let i = 0; i < 700; i++) {
    const name = 'Synthetic Case ' + i;
    const u = units[i % 50];
    u.items.push({ id: String(i), marketName: name });
    u.count++;
    if (i < 150) db.prepare('INSERT INTO quotes VALUES (?,?,?)').run(name, now - 86400000, 5);
  }
  db.prepare(
    `WITH RECURSIVE
    units(id) AS (SELECT 0 UNION ALL SELECT id+1 FROM units WHERE id<50),
    ticks(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM ticks WHERE i<3071)
    INSERT INTO balances SELECT 'sample',CASE WHEN id=50 THEN 'total' ELSE CAST(id AS TEXT) END,
      ? - i*900000, 100000 + (i*37+id)%7000 FROM units CROSS JOIN ticks`
  ).run(now);
  steam({ type: 'status', status: 'connected' });
  steam({ type: 'inventory', account: { id: 'sample' }, units, items: [] });
  const full = serialize(runtime.read()).length;
  const n = notifications;
  for (let i = 0; i < 51000 && calls.length < 700; i++) {
    t.mock.timers.tick(i === 0 ? 0 : 100);
    await new Promise((resolve) => setImmediate(resolve));
    if (i === 320) await runtime.refresh();
  }
  assert.ok(calls.at(-1).at < 700 * 6300);
  assert.ok(Math.max(...sizes) < full / 100);
  assert.equal(num, 700);
  assert.ok(checkpoints > 0);
  assert.equal(seen.size, 700);
  assert.equal(readCount, 1);
  assert.equal(suspensions, 1);
  assert.equal(notifications, n + 1); // Only the transition to cached inventory.
  assert.equal(calls.slice(0, 550).filter((v) => parseInt(v.name.split(' ').at(-1)) < 150).length, 0);
});
