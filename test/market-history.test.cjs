'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHistory } = require('../electron/history.cjs');
const minute = 60000;
const start = 1790000000000;
const unit = (id, ...names) => ({
  id,
  loaded: true,
  count: names.length,
  items: names.map((marketName) => ({ marketName })),
});
const inventory = {
  account: { id: 'A' },
  items: [{ marketName: 'Loose' }],
  units: [unit('1', 'Case', 'Case'), unit('2', 'Sticker', 'Other')],
};
const feed = (prices) => ({ at: start - minute, expires: start + 3600000, prices });
function setup(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ledger-'));
  const services = [];
  const open = () => {
    const h = createHistory({ dir, fetch: () => assert.fail('Unexpected Steam request') });
    services.push(h);
    return h;
  };
  t.after(() => {
    for (const h of services) h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { h: open(), open };
}
test('independent catalog valuations persist across restarts without populating Steam quotes', (t) => {
  const { h, open } = setup(t);
  h.update(inventory);
  const cs = feed({ Case: 1.24, Sticker: 0.03, Loose: 400 });
  assert.equal(h.recordMarket('csfloat', cs), true);
  assert.equal(h.recordMarket('buff163', feed({ Case: 0.98, Sticker: 0.23, Other: 1 })), true);
  assert.equal(h.recordMarket('csfloat', cs), false);
  assert.equal(h.recordMarket('steam', cs), false);
  assert.equal(h.recordMarket('csfloat', { ...cs, expires: start }), false);
  const { history, prices, marketHistory: m } = h.get('A');
  assert.deepEqual(history, {});
  assert.deepEqual(prices, {});
  assert.equal(m.csfloat['1'][0].value, 2.48);
  assert.equal(m.csfloat['2'][0].value, 0.03);
  assert.deepEqual(m.csfloat.total, [{ at: start, value: 2.51, priced: 3, quantity: 4, sourceAt: cs.at }]);
  assert.equal(m.buff163.total[0].value, 3.19);
  assert.equal(m.buff163.total[0].priced, 4);
  assert.deepEqual(h.get('B').marketHistory, { buff163: {}, csfloat: {}, skinport: {}, csmoney: {} });
  h.close();
  assert.deepEqual(open().get('A').marketHistory, m);
});
test('coverage and holdings changes are recorded, missing units and paused sessions do not create totals', (t) => {
  const { h } = setup(t);
  const cs = feed({ Case: 1 });
  h.update({
    ...inventory,
    units: [unit('1', 'Case'), unit('2', 'Missing'), unit('3'), { ...unit('4'), loaded: false }],
  });
  h.recordMarket('csfloat', cs);
  const before = h.get('A').marketHistory.csfloat;
  assert.equal(before.total, undefined);
  assert.equal(before['2'], undefined);
  assert.equal(before['3'][0].value, 0);
  h.pause();
  assert.equal(h.recordMarket('csfloat', cs), false);
  h.update(inventory);
  h.recordMarket('csfloat', cs);
  t.mock.timers.setTime(start + 1);
  h.recordMarket('csfloat', feed({ Case: 0.75, Sticker: 0.5 }));
  t.mock.timers.setTime(start + 2);
  h.update({ ...inventory, units: [unit('1', 'Case'), unit('2', 'Sticker')] });
  h.recordMarket('csfloat', cs);
  t.mock.timers.setTime(start + 16 * minute);
  h.recordMarket('csfloat', cs);
  assert.deepEqual(
    h.get('A').marketHistory.csfloat.total.map((p) => [p.value, p.priced, p.quantity]),
    [
      [2, 2, 4],
      [2, 3, 4],
      [1, 1, 2],
      [1, 1, 2],
    ]
  );
});
