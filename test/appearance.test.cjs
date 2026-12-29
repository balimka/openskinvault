'use strict';
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { languages, loadLanguage, readLanguage, readTheme, resolvedTheme, translate, translateDesktop } = require('../src/localization.ts');
const bg = require('../electron/locales/bg.json');
const readMessages = async language => require('../electron/locales/' + language + '.json');
before(() => loadLanguage('bg', readMessages));
const { displayMoney } = require('../src/currency.ts');
const desktop = require('../electron/i18n.cjs');

test('only registered language codes can select a local file', async () => {
  for (const invalid of ['constructor', '__proto__', 'en/../de', '../package', '', 'de.json', ['de']]) {
    assert.equal(desktop.isLanguage(invalid), false);
    assert.equal(readLanguage(invalid), 'en');
    await assert.rejects(loadLanguage(invalid, () => assert.fail('Unexpected file request')), /Unsupported/);
  }
});

for (const code of Object.keys(languages)) {
  if (code === 'en') continue;
  test('complete desktop and UI translations for ' + code, async () => {
    const data = await readMessages(code);
    assert.equal(readLanguage(code), code);
    assert.equal(desktop.isLanguage(code), true);
    assert.deepEqual(Object.keys(data).sort(), Object.keys(bg).sort());
    await loadLanguage(code, readMessages);
    const tokens = s => (s.match(/\{\w+\}/g) || []).sort();
    for (const [key, value] of Object.entries(data)) {
      assert.equal(typeof value, 'string', key);
      assert(value.trim() && !value.includes('\ufffd'), key);
      assert.deepEqual(tokens(value), tokens(key), key);
      assert.equal(translate(' ' + key + ' ', code), ' ' + value + ' ', key);
      assert.equal(desktop.translate(code, key), value);
    }
    for (const key of ['Settings', 'Language', 'Price history', 'Steam profiles', 'This cannot be undone.']) {
      assert.notEqual(translate(key, code), key);
    }
    const opened = translateDesktop('Container opened. Received Inventory {id} #12345.', code);
    assert(opened.includes('Inventory {id}') && opened.includes('#12345'), opened);
    const partial = translateDesktop('1 of 3 moves confirmed. Withdrawal of #52 confirmed. Deposit unconfirmed. Destination is full. Check Inventory and destination #79. No automatic retry.', code);
    assert(partial.includes('#52') && partial.includes('#79') && !partial.includes('{'), partial);
    const money = displayMoney('EUR', undefined, Date.now(), code);
    assert.equal(money.decimal(12.5), '12.50');
    assert.equal(money.money(12.5), new Intl.NumberFormat(code, { style: 'currency', currency: 'EUR' }).format(12.5));
  });
}

test('appearance falls back safely, and only System follows the OS', () => {
  for (const invalid of [null, 'invalid', 'constructor', '']) {
    assert.equal(readLanguage(invalid), 'en');
    assert.equal(readTheme(invalid), 'light');
  }
  assert.equal(readLanguage('bg'), 'bg');
  for (const dark of [true, false]) {
    assert.equal(resolvedTheme(readTheme('light'), dark), 'light');
    assert.equal(resolvedTheme(readTheme('dark'), dark), 'dark');
    assert.equal(resolvedTheme(readTheme('system'), dark), dark ? 'dark' : 'light');
  }
});

test('translation preserves English fallback, inline spacing and unrelated strings', () => {
  for (const key of ['Overview', 'Storage units', 'Inventory', 'Price history', 'Trade Ups',
    'Markets', 'Settings', 'Support', 'Profit & loss', 'Price alerts', 'Back up and restore', 'Steam profiles']) {
    assert.match(translate(key, 'bg'), /[а-яА-Я]/);
  }
  for (const [key, value] of Object.entries(bg)) {
    assert.equal(translate(key, 'en'), key);
    assert.equal(translate(' ' + key + ' ', 'bg'), ' ' + value + ' ');
  }
  for (const key of ['Hello world', 'constructor', '__proto__', 'MP5-SD | Picnic', '']) {
    assert.equal(translate(key, 'bg'), key);
  }
});

test('desktop messages preserve names, identifiers and partial operation results', () => {
  const opened = 'Container opened. Received Inventory #12345.';
  assert.equal(translateDesktop(opened, 'en'), opened);
  assert.equal(translateDesktop(opened, 'bg'), 'Контейнерът е отворен. Получи Inventory #12345.');
  const pending = '1 of 3 moves confirmed. Withdrawal of #52 confirmed. Deposit unconfirmed. Destination is full. Check Inventory and destination #79. No automatic retry.';
  const error = "Error invoking remote method 'vault:manage': Error: " + pending;
  assert.equal(translateDesktop(error, 'en'), pending);
  assert.match(translateDesktop(error, 'bg'), /1 от 3.*#52.*не е потвърдено.*#79.*Няма автоматичен повторен опит/);
  const uncertain = 'Trade-up result unknown. CS2 returned item #445, but inventory changes are unconfirmed. Check CS2, then sign out and reconnect. No automatic retry.';
  assert.match(translateDesktop(uncertain, 'bg'), /неизвестен.*#445.*Провери в CS2.*Няма автоматичен повторен опит/);
  assert.equal(translateDesktop('Unknown OS error', 'bg'), 'Unknown OS error');
});

test('Bulgarian currency display keeps machine-readable decimals for export and price inputs', () => {
  const bgMoney = displayMoney('EUR', undefined, Date.now(), 'bg-BG');
  assert.match(bgMoney.money(123.45), /123,45/);
  assert.equal(bgMoney.decimal(123.45), '123.45');
});
