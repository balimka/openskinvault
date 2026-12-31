const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHistory } = require('../electron/history.cjs');
const { summarize, priceSum } = require('../src/model.ts');
const { profit } = require('../src/profit.ts');
const items = Array.from({length: 5}, (_, i) => ({ id: String(i + 1), marketName: 'A' }));
const stock = { account: { id: '76561198000000001' }, items: [],
  units: [{ id: '90', loaded: true, count: items.length, items }] };
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osv-valuation-'));
  const h = createHistory({ dir, defaultSteamSource: 'sales' });
  t.after(() => { h.close(); fs.rmSync(dir, {recursive:true,force:true}); });
  return h;
}
const now = Date.now() - 10;
const feeds = Object.fromEntries(Object.entries({steam:.05,csfloat:.03,buff163:.01,csmoney:.04,skinport:3.19})
  .map(([k, v]) => [k, { at: now, expires: now + 600000, prices: { A: v } }]));

test('half-cent precision survives paired storage, profit totals and merge, with account and source isolation', t => {
  const h = setup(t), account = stock.account.id;
  h.update(stock);
  h.recordValuations(now, feeds);
  h.recordValuations(now, feeds);
  const record = h.get(account).realisticHistory.skinport.total;
  assert.deepEqual(record, [{at:now, original:15.95, value:.175, quantity:5, priced:5, adjusted:5}]);
  const {steam, ...markets} = feeds;
  const data = summarize({...stock, ...h.get(account), steamSource:'sales', estimates:steam, markets}, now, 'skinport');
  assert.equal(priceSum(items, data.books.skinport).value, .175);
  assert.equal(profit(items, Object.fromEntries(items.map(i => [i.id,0])), data.books.skinport).value, .175);
  assert.equal(data.total, record[0].value);
  assert.equal(data.rawBooks.skinport.A.value, 3.19);
  assert.deepEqual(h.get('76561198000000002').realisticHistory, {});
  const backup = h.personal.serialize(account);
  const next = setup(t);
  const plan = next.personal.preview(account, backup);
  assert.equal(plan.merge(), 10);
  assert.equal(plan.merge(), 0);
  assert.deepEqual(next.get(account).realisticHistory.skinport.total, record);
  const invalid = JSON.parse(backup);
  invalid.valuations[0][5] = 999999999;
  assert.throws(() => next.personal.preview(account, JSON.stringify(invalid)), /Invalid/);
  next.setSteamSource('hybrid');
  assert.deepEqual(next.get(account).realisticHistory, {});
});

test('an original-only archive does not create fictional realistic data', t => {
  const h = setup(t), account = stock.account.id;
  const legacy = { format:'OpenSkinVault', version:1, account, savedAt:now, listings:[], purchases:[],
    markets:[['skinport','total',now,now,1595,5,5]] };
  h.personal.preview(account, JSON.stringify(legacy)).merge();
  const data = { ...stock, ...h.get(account), steamSource: 'sales', markets: { skinport: feeds.skinport } };
  assert.deepEqual(summarize(data, now, 'skinport').history, {});
  assert.equal(summarize(data, now, 'skinport', false).history.total[0].value, 15.95);
});

test('missing quotes stay missing, partial units block totals, expired feeds never generate paired history', t => {
  const h=setup(t), account=stock.account.id;
  h.update({...stock, units:[...stock.units, {id:'91', loaded:false, count:3, items:[]}]});
  h.recordValuations(now, {...feeds, skinport: { ...feeds.skinport, expires: now }});
  const data = h.get(account).realisticHistory;
  assert.equal(data.skinport, undefined);
  assert.equal(data.steam.total, undefined);
  assert.equal(data.steam['90'][0].priced,5);
  h.pause();
  assert.equal(h.recordValuations(now, feeds),false);
});
