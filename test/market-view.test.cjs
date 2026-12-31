'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createMarketView, marketHost } = require('../electron/market-view.cjs');

const rows = [{ id: '32', name: 'Case' }];
function setup(signIn) {
  const snapshot = { status: 'connected', account: { id: 'A' },
    items: [{ id: '32', marketName: 'Case', multiSell: true }] };
  const views = [], urls = [], cleared = [], copied = [];
  const win = Object.assign(new EventEmitter(), {
    getContentSize: () => [950, 700], isDestroyed: () => false,
    contentView: { addChildView() {}, removeChildView() {} },
    webContents: Object.assign(new EventEmitter(), { getZoomFactor: () => 1.25, send() {} }),
  });
  class View {
    constructor({ webPreferences }) {
      this.options = webPreferences;
      this.webContents = Object.assign(new EventEmitter(), {
        setWindowOpenHandler: handler => { this.popup = handler; }, focus() {},
        loadURL: async url => { this.url = url; }, isDestroyed: () => false,
        close: () => { this.webContents.emit('destroyed'); },
      });
      views.push(this);
    }
    setBounds(bounds) { this.bounds = bounds; }
  }
  const session = { fromPartition: name => Object.assign(new EventEmitter(), {
    setPermissionCheckHandler() {}, setPermissionRequestHandler() {},
    webRequest: { onBeforeRequest() {} }, clearData: async () => { cleared.push(name); },
  }) };
  const market = createMarketView({ win, session, WebContentsView: View, signIn,
    clipboard: { writeText: value => copied.push(value) },
    shell: { openExternal: async url => { urls.push(url); } },
    state: () => snapshot, refresh: async () => {} });
  return { market, views, urls, cleared, snapshot, copied };
}

test('Market top-level navigation allows only exact secure Steam origins', () => {
  for (const host of ['steamcommunity.com', 'store.steampowered.com', 'login.steampowered.com'])
    assert.equal(marketHost('https://' + host + '/login'), host);
  for (const url of ['http://steamcommunity.com', 'https://steamcommunity.com.example.org',
    'https://user@steamcommunity.com', 'https://steamcommunity.com:9000', 'file:///test', 'invalid'])
    assert.equal(marketHost(url), null);
});

test('In-app review is the default, with no silent external fallback or parallel reviews', async () => {
  const { market, views, urls } = setup();
  assert.throws(() => market.review('A', rows, 'invalid'));
  assert.throws(() => market.review('B', rows, 'external'));
  const review = market.review('A', rows);
  assert.throws(() => market.review('A', rows, 'external'));
  const view = views[0];
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(view.options.sandbox, true);
  assert.equal(view.options.nodeIntegration, false);
  assert.equal(view.popup().action, 'deny');
  assert.deepEqual(view.bounds, { x: 0, y: 125, width: 570, height: 575 });
  market.fit(false);
  assert.equal(view.bounds.width, 950);
  market.fit(true);
  assert.equal(view.bounds.width, 570);
  let blocked = false;
  view.webContents.emit('will-redirect', { url: 'https://example.org', preventDefault() { blocked = true; } });
  assert.equal(blocked, true);
  view.webContents.emit('did-fail-load', {}, -105, '', view.url, true);
  assert.equal(await review, 'failed');
  assert.deepEqual(urls, []);
  assert.equal(await market.review('A', rows, 'external'), 'external');
  assert.deepEqual(urls, [view.url]);
});

test('only plain positive prices from the active Market panel reach the clipboard', async () => {
  const { market, copied, snapshot } = setup();
  snapshot.account.walletCurrency = 'EUR';
  assert.equal(market.copyPrice('2.99', 'EUR'), false);
  const review = market.review('A', rows);
  assert.equal(market.copyPrice('2.99', 'EUR'), true);
  assert.equal(market.copyPrice('2,99', 'EUR'), true);
  assert.equal(market.copyPrice('2.99', 'USD'), false);
  for (const bad of ['0.00', '2.345', '€2.99', '2.99 per item', '1e3', '-2.99', null, 299])
    assert.equal(market.copyPrice(bad, 'EUR'), false);
  market.fit(false);
  assert.equal(market.copyPrice('2.99', 'EUR'), false);
  market.fit(true);
  snapshot.account.id = 'B';
  assert.equal(market.copyPrice('2.99', 'EUR'), false);
  market.reset();
  await review;
  assert.deepEqual(copied, ['2.99', '2,99']);
});

test('Escape preserves the current Steam view session, profile changes dispose it', async () => {
  const { market, views, cleared, snapshot } = setup();
  const first = market.review('A', rows);
  views[0].webContents.emit('before-input-event', { preventDefault() {} }, { type: 'keyDown', key: 'Escape' });
  assert.equal(await first, 'closed');
  const second = market.review('A', rows);
  assert.equal(views[1].options.session, views[0].options.session);
  snapshot.account = { id: 'B' };
  market.sync(snapshot);
  assert.equal(await second, 'cancelled');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cleared.length, 1);
  const third = market.review('B', rows);
  assert.notEqual(views[2].options.session, views[1].options.session);
  market.sync({ status: 'disconnected' });
  assert.equal(await third, 'cancelled');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cleared.length, 2);
});

test('only embedded navigation awaits sign-in, once per profile, before its first request', async () => {
  const attempts = [];
  let release;
  const { market, views } = setup((owner, session, signal) => {
    attempts.push({owner, session, signal});
    return new Promise(resolve => { release = resolve; });
  });
  await market.review('A', rows, 'external');
  assert.equal(attempts.length, 0);
  const pending = market.review('A', rows);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(views[0].url, undefined);
  assert.equal(attempts[0].session, views[0].options.session);
  assert.equal(attempts[0].owner, 'A');
  release(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(marketHost(views[0].url), 'steamcommunity.com');
  market.close();
  await pending;
  const next = market.review('A', rows);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(attempts.length, 1);
  assert.equal(views[1].url, views[0].url);
  market.reset();
  await next;
  assert(attempts[0].signal.aborted);
});

test('a late sign-in cannot navigate after profile change and refusal stays in Steam', async () => {
  let release;
  const { market, views, snapshot, urls } = setup(owner => {
    if (owner === 'A') return new Promise(resolve => { release = resolve; });
    throw Error('unavailable');
  });
  const first = market.review('A', rows);
  await new Promise(resolve => setImmediate(resolve));
  snapshot.account.id = 'B';
  market.sync(snapshot);
  release();
  assert.equal(await first, 'cancelled');
  const second = market.review('B', rows);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(views[0].url, undefined);
  assert.equal(marketHost(views[1].url), 'steamcommunity.com');
  assert.deepEqual(urls, []);
  market.close();
  await second;
});

test('retry a failed Market sign-in on reopen and keep later Steam error pages visible', async () => {
  let signIns = 0;
  const { market, views } = setup(async () => ++signIns > 1);
  const loaded = () => new Promise(resolve => setImmediate(resolve));
  const first = market.review('A', rows);
  await loaded();
  market.close();
  await first;
  const second = market.review('A', rows);
  await loaded();
  assert.equal(signIns, 2);
  assert.notEqual(views[1].options.session, views[0].options.session);
  const web = views[1].webContents;
  web.emit('did-navigate', {}, views[1].url, 200);
  web.emit('did-navigate', {}, views[1].url, 429);
  assert.equal(market.copyPrice('1.23', 'EUR'), true);
  web.emit('did-navigate', {}, 'https://steamcommunity.com/login/home/', 200);
  assert.equal(signIns, 2);
  market.close();
  assert.equal(await second, 'closed');
  const third = market.review('A', rows);
  await loaded();
  assert.equal(signIns, 3);
  views[2].webContents.emit('did-navigate', {}, views[2].url, 404);
  assert.equal(await third, 'failed');
  market.reset();
});
