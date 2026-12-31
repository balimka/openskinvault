'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const hour = 3600000;
const url = 'https://api.skinport.com/v1/sales/history?app_id=730&currency=EUR';

// Always request the public catalog. Never include a profile or inventory in the request.
async function download(fetch) {
  const response = await fetch(url, {
    headers: { 'Accept-Encoding': 'br' }, credentials: 'omit', redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error('Skinport sales unavailable');
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    if (length > 32 * 1024 * 1024) throw Error('Unexpected sales feed size');
    chunks.push(chunk);
  }
  const rows = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!Array.isArray(rows)) throw Error('Invalid sales feed');
  const sales = Object.create(null);
  for (const row of rows) {
    const name = row?.market_hash_name;
    const period = row?.last_30_days;
    if (typeof name !== 'string' || !name || name.length > 512 || (row.currency && row.currency !== 'EUR') ||
        !Number.isSafeInteger(period?.volume) || period.volume < 3 ||
        !Number.isFinite(period.median) || period.median < 0.01 || period.median > 1000000) continue;
    sales[name] = { median: Math.round(period.median * 1000) / 1000, volume: period.volume };
  }
  if (!Object.keys(sales).length) throw Error('Empty sales feed');
  return { at: Date.now(), sales };
}

function createSkinportSales(dir, request = globalThis.fetch) {
  const file = path.join(dir, 'skinport-sales-30d-eur-v1.json');
  let snapshot, pending, retryAt = 0;
  const fresh = data => data?.sales && typeof data.sales === 'object' &&
    Number.isSafeInteger(data.at) && data.at <= Date.now() && Date.now() - data.at < hour;
  async function load() {
    if (!snapshot) {
      try { snapshot = JSON.parse(await fs.readFile(file, 'utf8')); } catch { /* First run. */ }
    }
    if (fresh(snapshot)) return snapshot;
    if (Date.now() < retryAt) return;
    try {
      snapshot = await download(request);
    } catch {
      retryAt = Date.now() + 15 * 60000;
      return;
    }
    try {
      const temp = file + '.' + process.pid + '.tmp';
      await fs.writeFile(temp, JSON.stringify(snapshot));
      await fs.rename(temp, file);
    } catch { /* Memory caching still works on a read-only profile. */ }
    return snapshot;
  }
  return () => pending ??= load().finally(() => { pending = undefined; });
}
module.exports = { createSkinportSales };
