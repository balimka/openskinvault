'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const { join } = require('node:path');
const { createHistory } = require('../electron/history.cjs');
const { historyFile } = require('../electron/personal.cjs');
const { localSession, createRuntime } = require('../electron/main.cjs');
const { profiles } = require('../electron/profiles.cjs');
const { profit, parsePurchase } = require('../src/profit.ts');
const { markets } = require('../electron/market-history.cjs');

const anna = '76561198000000001', ben = '76561198000000002';
const now = Date.now() - 1000;
const snapshot = id => ({ account: {id, name: id === anna ? 'Anna' : 'Ben'},
  items: [{id: '22'}], units: [{id: '50', loaded: true, count: 1, items: [{id: '33'}]}] });
const archive = {
  format: 'OpenSkinVault', version: 1, account: anna, savedAt: now,
  listings: [['50', now, 300], ['total', now, 300]],
  markets: markets.flatMap(m => ['50', 'total'].map(unit => [m, unit, now, now - 1000, 400, 1, 1])),
  purchases: [['33',1200000], ['22', 0]],
};
function temp(t) {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'osv-personal-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return dir;
}
const storage = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: x => Buffer.from('mock:' + x),
  decryptString: x => x.toString().slice(5),
};
const openProfiles = dir => profiles(dir, folder => localSession(folder, storage));

test('per-copy profit compares matched costs only and treats a real zero differently from missing data', () => {
  const items = ['1','2','3'].map(id => ({id, marketName:'Prisma'}));
  items.push({id:'4',marketName:'Unpriced'});
  const p = profit(items, {1:0, 2:2000000, 4:9999999}, {Prisma:{value:1.55,estimated:true}});
  assert.deepEqual(p, {tracked:3,matched:2,estimated:true,cost:2,value:3.1,difference:1.1,percent:55});
  assert.equal(profit(items, {}, {}).difference, undefined);
  assert.equal(profit(items, {1:0}, {Prisma:{value:3}}).percent, undefined);
  assert.equal(profit(items, {1:8000000}, {Prisma:{value:3}}).difference,-5);
  assert.equal(parsePurchase('2,50', 1.25), 2000000);
  assert.equal(parsePurchase('0.01', 100), 100);
  for(const s of ['-2','-0.1','0.111','Infinity','10.00€','1e2','','10000000000']) assert.equal(parsePurchase(s,1),undefined);
});

test('one backup merges all market histories atomically, is repeatable and keeps local prices', t => {
  const dir = temp(t);
  const history = createHistory({ dir });
  const a = history.personal;
  a.change(snapshot(anna), ['33'], 777777);
  a.change(snapshot(ben), ['33'], 666666);
  assert.throws(() => a.change(snapshot(anna), ['33','55'], 0));
  const plan = a.preview(anna, JSON.stringify(archive));
  assert.equal(plan.count, 4 + markets.length * 2);
  assert.equal(plan.merge(), plan.count - 1);
  assert.equal(plan.merge(), 0);
  assert.equal(a.costs(anna)['33'], 777777);
  assert.equal(a.costs(anna)['22'], 0);
  assert.equal(a.costs(ben)['33'], 666666);
  assert.equal(history.get(anna).history.total[0].value, 3);
  assert.equal(history.get(anna).marketHistory.skinport.total[0].value,4);
  history.setSteamSource('sales');
  assert.equal(history.get(anna).history['50'][0].value, 4);
  const data = a.serialize(anna);
  assert(!data.includes(ben) && !data.includes('666666'));
  assert.equal(JSON.parse(data).markets.length, markets.length * 2);
  assert.throws(() => a.preview(ben, data), /another Steam/);
  assert.equal(history.get(ben).history.total, undefined);
  history.close();
  const after = createHistory({ dir });
  assert.equal(after.personal.costs(anna)['33'],777777);
  after.personal.change(snapshot(anna),['33'],null);
  assert.equal(after.personal.costs(anna)['33'],undefined);
  assert.equal(after.personal.costs(ben)['33'],666666);
  after.close();
});

test('malformed, incomplete and future history files never change local records', t => {
  const history = createHistory({ dir:temp(t) });
  const a = history.personal;
  for (const patch of [{version:2},{listings:[['__proto__',now,1]]},{markets:[['bad','1',now,now,1,1,0]]},
    {listings:[['1',now,-10]]},{purchases:[['4',0],['6',-1]]},{savedAt:Date.now()+86400000},{markets:null}]) {
    assert.throws(() => a.preview(anna, JSON.stringify({...archive,...patch})));
  }
  assert.throws(() => a.preview(anna, '{'));
  assert.deepEqual(a.costs(anna),{});
  assert.deepEqual(history.get(anna).history,{});
  history.close();
});

test('native history restore requires another confirmation and a matching active account', async t => {
  const dir=temp(t);
  const history=createHistory({dir});
  const file=join(dir, 'history.osv');
  let response=0, selected=true;
  const dialog={
    showSaveDialog: async () => ({filePath:file}),
    showOpenDialog:async () => ({filePaths:[file]}),
    showMessageBox:async () => ({response}),
  };
  const call = restore => historyFile({account:anna,restore,dialog,active:()=>selected?history.personal:undefined});
  history.personal.change(snapshot(anna), ['33'], 500);
  assert.deepEqual(await call(false),{saved:true});
  history.personal.change(snapshot(anna), ['33'], null);
  await call(true);
  assert.deepEqual(history.personal.costs(anna),{});
  response=1;
  assert.deepEqual(await call(true),{added:1});
  dialog.showMessageBox=async()=>{selected=false;return {response:1}};
  await assert.rejects(call(true), /changed/);
  history.close();
});

test('remembered profiles remain isolated across restart and logout, including the legacy file', t => {
  const dir = temp(t);
  localSession(dir,storage).save('first-fixture');
  const app = openProfiles(dir);
  app.identify(snapshot(anna).account);
  assert.equal(app.load(),'first-fixture');
  assert.throws(()=>app.select('../../'));
  app.select(null);
  assert.equal(app.load(),null);
  app.save('second-fixture');
  app.identify(snapshot(ben).account);
  assert.throws(()=>app.identify(snapshot(anna).account));
  const back=openProfiles(dir);
  assert.equal(back.load(),'second-fixture');
  assert.deepEqual(back.list().map(p=>p.id),[anna,ben]);
  assert(!fs.readFileSync(join(dir,'steam-accounts.json'),'utf8').includes('fixture'));
  back.select(anna);
  assert.equal(back.load(),'first-fixture');
  back.save(null);
  assert.equal(back.load(),null);
  assert.deepEqual(openProfiles(dir).list(),[snapshot(ben).account]);
  back.forget(ben);
  assert.deepEqual(openProfiles(dir).list(),[]);
});

test('recover saved profile after interrupted index write without silently logging in', t => {
  const dir = temp(t);
  const app = openProfiles(dir);
  app.save('fixture' + anna);
  app.identify(snapshot(anna).account);
  fs.writeFileSync(join(dir,'steam-accounts.json'),'{');
  const recovered = openProfiles(dir);
  assert.equal(recovered.selected(), null);
  assert.deepEqual(recovered.list(), [{id:anna, name:anna}]);
  recovered.save('unbound');
  recovered.select(anna);
  assert.equal(recovered.load(), 'fixture' + anna);
  recovered.select(null);
  assert.equal(recovered.exists(), false);
});

test('switching clears the old portfolio and blocks stale reads and writes', async t => {
  let runtime;
  t.after(()=>runtime?.close());
  const dir=temp(t), session=openProfiles(dir);
  for (const owner of [anna,ben]) {
    session.save('fixture' + owner);
    session.identify(snapshot(owner).account);
    session.select(null);
  }
  session.select(anna);
  let emit, closed=0;
  runtime=createRuntime({dir,session,notify(){},startup:{enabled:()=>false,supported:false},
    createHistory,createSteam:options=>{
      emit=options.emit;
      return {close(){closed++},resume(){emit({type:'status',status:'connecting'})}};
    }});
  function connect(id) {
    emit({type:'status',status:'connected'});
    emit({type:'inventory',...snapshot(id)});
  }
  connect(anna);
  runtime.saveCost(anna,['22'],123);
  await assert.rejects(runtime.switchProfile(ben,null));
  await runtime.switchProfile(anna,ben);
  assert.equal(closed,1);
  assert.equal(runtime.read().account,undefined);
  assert.deepEqual(runtime.read().items,[]);
  assert.throws(()=>runtime.personal(anna));
  connect(ben);
  assert.throws(()=>runtime.saveCost(anna,['22'],111));
  assert.deepEqual(runtime.personal(ben).costs(ben),{});
  assert.equal(JSON.stringify(runtime.read()).includes('fixture'),false);
  await runtime.switchProfile(ben,anna);
  connect(anna);
  assert.equal(runtime.personal(anna).costs(anna)['22'],123);
});
