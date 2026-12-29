'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { describeItem } = require('../electron/catalog.cjs');
const { listingUrl } = require('../electron/listings.cjs');

const catalog = {
  crates: { 4904: { name: 'Dreams & Nightmares Case', marketable: true } },
  stickers: { 10: { name: 'Sticker | A+B #1 (Gold) & Gold', marketable: true } },
  skins: { 7: { 282: { name: 'AK-47 | Redline', marketable: true } } },
};
const items = [
  { id: '1', def_index: 4904 },
  { id: '2', def_index: 4904 },
  { id: '3', def_index: 1209, stickers: [{ sticker_id: 10 }] },
  { id: '9007199254740993', def_index: 7, paint_index: 282, paint_wear: 0.2 },
  { id: '5', def_index: 999 },
].map((x) => describeItem(x, catalog));
const state = { status: 'connected', account: { id: 'A' }, items };
const selection = items.map(({ id, name }) => ({ id, name }));

test('a stale selection cannot list a GC faux item even with a matching market name', () => {
  const phantom = { ...items[0], id: '17293822569102708641' };
  assert.throws(() => listingUrl({ ...state, items: [phantom] }, 'A',
    [{ id: phantom.id, name: phantom.marketName }]), /Selection changed/);
});

test('Steam MultiSell groups selected copies and safely encodes names and quantities', () => {
  const url = new URL(listingUrl(state, 'A', selection.slice(0, 3)));
  assert.equal(url.origin, 'https://steamcommunity.com');
  assert.equal(url.pathname, '/market/multisell');
  assert.deepEqual(
    [...url.searchParams],
    [
      ['appid', '730'],
      ['contextid', '2'],
      ['items[0]', items[0].marketName],
      ['qty[0]', '2'],
      ['items[1]', items[2].marketName],
      ['qty[1]', '1'],
    ]
  );
  assert.equal(new URL(listingUrl(state, 'A', [selection[1]])).searchParams.get('qty[0]'), '1');
});
test('a skin opens its exact inventory page and cannot be sent to MultiSell', () => {
  assert.equal(
    listingUrl(state, 'A', [selection[3]]),
    'https://steamcommunity.com/my/inventory/#730_2_9007199254740993'
  );
  assert.throws(() => listingUrl(state, 'A', [selection[0], selection[3]]));
});
test('unavailable, stale, duplicate, foreign or stored items cannot be handed off', () => {
  for (const input of [
    [],
    null,
    [selection[4]],
    [selection[0], selection[0]],
    [{ id: '1', name: 'changed' }],
    [{ id: '100', name: items[0].name }],
    [null],
  ])
    assert.throws(() => listingUrl(state, 'A', input));
  assert.throws(() => listingUrl(state, 'B', [selection[0]]));
  assert.throws(() => listingUrl({ ...state, status: 'paused' }, 'A', [selection[0]]));
  assert.throws(() => listingUrl({ ...state, items: [], units: [{ items }] }, 'A', [selection[0]]));
});
