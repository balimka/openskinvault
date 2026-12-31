'use strict';

// priceoverview returns formatted strings. Require an unambiguous currency
// marker and two fractional digits. Never convert a fallback currency.
const markets = new Map([
  ['EUR', [3, 'DE', /^(?:€|EUR)|(?:€|EUR)$/]],
  ['USD', [1, 'US', /^(?:US\$|\$|USD)|USD$/]],
  ['GBP', [2, 'GB', /^(?:£|GBP)|GBP$/]],
  ['RUB', [5, 'RU', /^(?:₽|RUB)|(?:₽|[pр]уб\.?|RUB)$/i]],
  ['PLN', [6, 'PL', /^(?:zł|PLN)|(?:zł|PLN)$/i]],
  ['BRL', [7, 'BR', /^(?:R\$|BRL)|BRL$/]],
  ['TRY', [17, 'TR', /^(?:₺|TL|TRY)|(?:₺|TL|TRY)$/]],
  ['CAD', [20, 'CA', /^(?:C\$|CDN\$|CA\$|CAD)|CAD$/]],
  ['CNY', [23, 'CN', /^(?:¥|￥|CN¥|CNY)|(?:元|CNY)$/]],
]);

function priceUrl(name, code) {
  const market = markets.get(code);
  if (!market) return;
  const [currency, country] = market;
  const url = new URL('https://steamcommunity.com/market/priceoverview/');
  url.search = new URLSearchParams({ appid: '730', currency: String(currency), country, market_hash_name: name });
  return url.href;
}

function listingCents(raw, code) {
  const market = markets.get(code);
  if (!market || typeof raw !== 'string') return;
  const compact = raw.replace(/\s/g, '');
  const numeric = compact.replace(market[2], '');
  if (numeric === compact) return;
  const amount = numeric.replace(/([,.])--$/, '$100');
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{2}$/.test(amount) &&
      !/^(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}$/.test(amount)) return;
  const cents = Number(amount.replace(/[,.]/g, ''));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : undefined;
}

module.exports = { priceUrl, listingCents };
