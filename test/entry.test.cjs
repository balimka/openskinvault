const test = require('node:test');
const assert = require('node:assert/strict');
const { entryScreen } = require('../src/entry.ts');
const guest = { status: 'offline', remembered: false };

test('sample data requires a deliberate demo choice', () => {
  assert.equal(entryScreen(null, false, false), 'waiting');
  assert.equal(entryScreen(guest, false, false), 'welcome');
  assert.equal(entryScreen(guest, true, false), 'home');
  assert.equal(entryScreen(guest, true, true), 'demo');
  assert.equal(entryScreen({...guest, profiles: [{id:'123'}]}, false, false), 'home');
});
test('reconnect, sign-in failure and an active game bypass the first run', () => {
  for (const status of ['connecting','connected','paused','error']) {
    assert.equal(entryScreen({...guest,status}, false, false), 'home');
  }
  assert.equal(entryScreen({...guest,remembered:true}, false, false), 'home');
  const account = {id:'123',name:'Test'};
  for (const status of ['connected','paused']) {
    assert.equal(entryScreen({...guest,account,status}, false, true), 'live');
  }
});

test('only tour completion persists across launches, including a skip', t => {
  const values = new Map();
  const saved = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved);
    else delete globalThis.localStorage;
  });
  const { hasSeenTour, markTourSeen } = require('../src/entry.ts');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: key => values.get(key), setItem: (key,v) => values.set(key,v) }
  });
  assert.equal(hasSeenTour(),false);
  markTourSeen();
  assert.equal(entryScreen(guest,hasSeenTour(),false),'home');
  assert.deepEqual([...values], [['openvault.tourSeen','1']]);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('Storage disabled')}});
  assert.equal(hasSeenTour(),false);
  assert.doesNotThrow(markTourSeen);
});

test('the first-run copy is translated in every supported language', () => {
  const fs = require('node:fs');
  const start = fs.readFileSync(require.resolve('../src/StartScreen.tsx'), 'utf8');
  const keys = [...start.matchAll(/tr\('([^']+)'\)/g)].map(m=>m[1]);
  assert.ok(keys.length >= 19);
  for (const language of Object.keys(require('../electron/languages.json')).slice(1)) {
    const labels = require('../electron/locales/' + language + '.json');
    for (const key of [...keys, 'Sample items and prices', 'Exit demo', 'Quick tour']) {
      assert.ok(labels[key],language + ' missing ' + key);
    }
  }
});
