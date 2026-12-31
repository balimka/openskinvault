'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { reconcileListings } = require('../src/listingDraft.ts');

const copy = id => ({ id, name: 'Case', marketName: 'Case', multiSell: true });
const single = { id: '4', name: 'Skin', marketName: 'Skin' };
const draft = {
  items: [copy('1'), copy('2'), copy('3'), single],
  quantities: { 1: '2' },
  prices: { 1: '2,97', 4: '1.14' },
};

test('a refresh preserves the edited price without replacing missing copies in the requested quantity', () => {
  const live = [copy('3'), copy('2'), copy('5')];
  const next = reconcileListings(draft, live);
  assert.deepEqual(next.items.map(item => item.id), ['2', '3']);
  assert.equal(next.quantities['2'], '1');
  assert.equal(next.prices['2'], '2,97');
  const last = reconcileListings(next, [copy('3'), copy('1')]);
  assert.equal(last.quantities['3'], '0');
  assert.equal(last.prices['3'], '2,97');
  assert.equal(reconcileListings(last, draft.items), last);
  assert.deepEqual(draft.quantities, { 1: '2' });
});

test('a refresh rejects renamed or reclassified items and preserves blank, zero and invalid edits', () => {
  const live = [{ ...copy('1'), multiSell: false }, copy('2'), { ...copy('3'), marketName: 'Other' }, single];
  for (const value of ['', '0', '4']) {
    const next = reconcileListings({ ...draft, quantities: { 1: value }, prices: { 1: '' } }, live);
    assert.deepEqual(next.items.map(item => item.id), ['2', '4']);
    assert.equal(next.quantities['2'], value);
    assert.equal(next.prices['2'], '');
  }
  assert.deepEqual(reconcileListings(draft, []).items, []);
});
