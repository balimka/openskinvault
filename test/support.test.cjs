const assert = require('node:assert/strict');
const test = require('node:test');
const { campaign, giving, resolveLink } = require('../electron/support.mjs');

test('only verified support profiles are enabled and match the GitHub funding file', () => {
  assert.equal(campaign(), null);
  assert.deepEqual(giving.map(item => item.url), ['https://ko-fi.com/balimka', 'https://github.com/sponsors/balimka', 'https://www.paypal.me/balimka']);
  for (const id of ['sponsor', 'bitcoin', 'unknown', '__proto__', 'https://example.org']) {
    assert.equal(resolveLink(id), null);
  }
  assert.equal(resolveLink('feedback'), 'https://github.com/balimka/openskinvault/issues');
  assert.equal(resolveLink('support'), 'https://openskinvault.com/#support');
  assert.equal(resolveLink('changelog'), 'https://openskinvault.com/changelog/');
  assert.equal(resolveLink('x'), 'https://x.com/OpenSkinVault');
  const funding = require('js-yaml').load(require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../.github/FUNDING.yml'), 'utf8'));
  assert.deepEqual(funding.custom, [resolveLink('paypal'), resolveLink('support')]);
  assert.equal(resolveLink('kofi'), 'https://ko-fi.com/' + funding.ko_fi);
  assert.equal(resolveLink('github'), 'https://github.com/sponsors/' + funding.github);
});

test('sponsorships require explicit activation, a public HTTPS link and a name', () => {
  const valid = { enabled: true, name: 'Example', url: 'https://example.org/market', affiliate: true };
  for (const override of [{ enabled: false }, {enabled: 'true'}, { name: ' ' }, { url: 'file:///local' },
    { url: 'javascript:alert(1)' }, { url: 'https://user:password@example.org' }, {url: ''}]) {
    assert.equal(campaign({ ...valid, ...override }), null);
  }
  assert.deepEqual(campaign(valid), { name: valid.name, url: valid.url, affiliate: true });
});
