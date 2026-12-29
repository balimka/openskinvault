'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { comparisonMarkets } = require('./market-history.cjs');
const supported = ['steam', ...comparisonMarkets];
const HOUR = 3600000;
const MAX_AGE = 36 * HOUR;
const ROOT = 'https://prices.csgotrader.app/latest/';
const validCents = (n) => Number.isSafeInteger(n) && n > 0 && n <= 100000000;
const periods = ['24h', '7d', '30d', '90d'];

async function download(fetch, file, signal, limit) {
  const response = await fetch(ROOT + file, {
    credentials: 'omit',
    redirect: 'error',
    signal,
    cache: 'no-store',
  });
  if (!response.ok) throw Error('Bulk price feed unavailable');
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    if (length > limit) throw Error('Unexpected feed size');
    chunks.push(chunk);
  }
  const at = Date.parse(response.headers.get('last-modified'));
  if (!Number.isFinite(at) || at > Date.now() + 300000 || at <= Date.now() - MAX_AGE)
    throw Error('Outdated price data');
  return { data: JSON.parse(Buffer.concat(chunks).toString('utf8')), at };
}

async function downloadRates(fetch, signal) {
  const rates = await download(fetch, 'exchange_rates.json', signal, 65536);
  const { USD, EUR } = rates.data;
  if (USD !== 1 || !Number.isFinite(EUR) || EUR <= 0 || EUR > 10)
    throw Error('Invalid conversion rate');
  return rates;
}

// All catalogs and the display currency share a single public request.
// Cancelling one inventory scan must not cancel another consumer's request.
function createRateSource(fetch) {
  let current, pending, refreshAt = 0;
  return function read() {
    if (current && Date.now() < refreshAt) return Promise.resolve(current);
    pending ??= downloadRates(fetch, AbortSignal.timeout(12000))
      .then((rates) => {
        current = rates;
        refreshAt = Math.min(Date.now() + HOUR, rates.at + MAX_AGE);
        return current;
      })
      .finally(() => { pending = undefined; });
    return pending;
  };
}

async function fetchSnapshot(fetch, signal, market = 'steam', readRates) {
  if (!supported.includes(market)) throw Error('Unsupported market');
  const [catalog, rates] = await Promise.all([
    download(fetch, market + '.json', signal, 16 * 1024 * 1024),
    readRates ? readRates() : downloadRates(fetch, signal),
  ]);
  const rate = rates.data.EUR;
  const cents = Object.create(null);
  const nativeRate = market === 'buff163' ? rates.data.CNY : 1;
  const needsFX = ['csfloat','buff163','csmoney'].includes(market);
  const nativeCents = needsFX && Number.isFinite(nativeRate) && nativeRate > 0
    ? Object.create(null) : undefined;
  const fallback = Object.create(null);
  for (const [name, row] of Object.entries(catalog.data)) {
    if (!name || name.length > 512) continue;
    if (market === 'steam') {
      for (const period of periods) {
        const usd = row?.['last_' + period];
        if (!Number.isFinite(usd)) continue;
        const value = Math.round(usd * rate * 100);
        if (!validCents(value)) continue;
        cents[name] = value;
        if (period !== '24h') fallback[name] = period;
        break;
      }
    } else {
      // These are different CSGO Trader schemas. Never substitute a suggested
      // price, a buy order or a quote from a different marketplace.
      const usd = market === 'skinport' ? row?.starting_at
        : market === 'csmoney' ? row?.price : row?.starting_at?.price;
      const value = Number.isFinite(usd) && Math.round(usd * rate * 100);
      if (validCents(value)) {
        cents[name] = value;
        if (nativeCents) nativeCents[name] = Math.round(usd * nativeRate * 100);
      }
    }
  }
  if (!Object.keys(cents).length) throw Error('No prices in catalog');
  return {
    cents,
    ...(nativeCents && {nativeCents, eurPerUnit:rate/nativeRate}),
    fallback,
    at: catalog.at,
    expires: Math.min(catalog.at, rates.at) + MAX_AGE,
    fetched: Date.now(),
  };
}

function usable(snapshot) {
  const now = Date.now();
  return (
    snapshot?.cents &&
    typeof snapshot.cents === 'object' &&
    Number.isFinite(snapshot.fetched) &&
    snapshot.fetched <= now &&
    Number.isFinite(snapshot.at) &&
    snapshot.at <= now + 300000 &&
    Number.isFinite(snapshot.expires) &&
    snapshot.expires > now &&
    snapshot.expires <= snapshot.at + MAX_AGE
  );
}

// The on-disk snapshot is public market data only. Project inventory names onto
// it locally. Neither these quotes nor their timestamps enter the Steam ledger.
function createBulkPrices({ dir, fetch, emit, market = 'steam', readRates }) {
  if (!supported.includes(market)) throw Error('Unsupported market');
  const legacy = path.join(dir, 'bulk-' + market + '-eur-v1.json');
  const cache = market === 'steam' ? path.join(dir, 'bulk-steam-eur-v2.json') : legacy;
  let snapshot, active, controller, timer, pending;
  let retryAt = 0;
  function settlement(prices) {
    if (!snapshot.nativeCents || !(snapshot.eurPerUnit > 0)) return {};
    // Project only the requested names, as with EUR prices.
    const nativeCents = Object.create(null);
    for(const name of Object.keys(prices)) nativeCents[name]=snapshot.nativeCents[name];
    return {nativeCents,eurPerUnit:snapshot.eurPerUnit};
  }
  function show() {
    if (!active) return;
    if (!usable(snapshot)) return emit(undefined);
    const prices = Object.create(null);
    const fallback = Object.create(null);
    const add = ({ marketName }) => {
      if (!marketName || Object.hasOwn(prices, marketName) || !Object.hasOwn(snapshot.cents, marketName))
        return;
      const value = snapshot.cents[marketName];
      if (validCents(value)) prices[marketName] = value / 100;
      const period = snapshot.fallback?.[marketName];
      if (periods.includes(period)) fallback[marketName] = period;
    };
    for (const item of active.items) add(item);
    for (const unit of active.units) for (const item of unit.items) add(item);
    emit({ at: snapshot.at, fetched: snapshot.fetched, expires: snapshot.expires, prices, fallback, ...settlement(prices) });
  }
  async function load(ctrl) {
    if (!snapshot) {
      try {
        const stored = JSON.parse(
          await fs.readFile(cache, 'utf8').catch(async (err) => {
            if (cache === legacy || err.code !== 'ENOENT') throw err;
            return fs.readFile(legacy, 'utf8');
          })
        );
        if (ctrl.signal.aborted) return;
        if (usable(stored)) {
          snapshot = stored;
          // A v1 snapshot can cover startup while we fetch the longer sales windows.
          if ((market === 'steam' && !stored.fallback) ||
              (['csfloat','buff163','csmoney'].includes(market) && !stored.nativeCents)) snapshot.fetched = 0;
          show();
        }
      } catch {
        /* Missing or incomplete cache. */
      }
    }
    if (ctrl.signal.aborted || (usable(snapshot) && Date.now() < snapshot.fetched + HOUR)) return;
    try {
      const feed = await fetchSnapshot(
        fetch,
        AbortSignal.any([ctrl.signal, AbortSignal.timeout(15000)]),
        market,
        readRates
      );
      if (ctrl.signal.aborted) return;
      snapshot = feed;
      show();
      const tmp = cache + '.' + process.pid + '.tmp';
      try {
        await fs.writeFile(tmp, JSON.stringify(feed));
        await fs.rename(tmp, cache);
      } catch {
        /* A read-only profile can still use the in-memory estimate. */
      }
    } catch {
      if (!ctrl.signal.aborted) {
        ctrl.abort();
        retryAt = Date.now() + 15 * 60000;
        show();
      }
    }
  }
  function refresh() {
    if (!active || pending) return pending;
    clearTimeout(timer);
    const now = Date.now();
    const next = Math.max(
      retryAt,
      usable(snapshot) ? Math.min(snapshot.fetched + HOUR, snapshot.expires) : 0
    );
    if (next > now) {
      timer = setTimeout(refresh, next - now);
      timer.unref?.();
      return;
    }
    const ctrl = (controller = new AbortController());
    pending = load(ctrl).finally(() => {
      if (controller !== ctrl) return;
      controller = pending = undefined;
      refresh();
    });
    return pending;
  }
  function update(inventory) {
    active = inventory;
    if (snapshot || retryAt > Date.now()) show();
    return refresh();
  }
  function pause() {
    active = undefined;
    clearTimeout(timer);
    controller?.abort();
    controller = pending = undefined;
  }
  function quotes(names) {
    if (!usable(snapshot)) return;
    const prices = {};
    for (const name of names) {
      const value = snapshot.cents[name];
      if (validCents(value)) prices[name] = value / 100;
    }
    return { prices, ...settlement(prices), at: snapshot.at, fetched: snapshot.fetched, expires: snapshot.expires };
  }
  // Warm the public cache in parallel with the initial storage scan.
  function preload() {
    if (!active) return update({ items: [], units: [] });
  }
  return { update, preload, pause, quotes };
}
module.exports = { createBulkPrices, fetchSnapshot, createRateSource };
