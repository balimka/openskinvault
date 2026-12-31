'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { validId } = require('./asset-id.cjs');

// Only complete, reconciled snapshots are eligible for offline valuations.
// Never persist the login session, raw GC messages or price data here.
function completeInventory({ items, units }) {
  const seen = new Set();
  function unique(row) {
    if (!validId(row?.id) || seen.has(row.id) || typeof row.name !== 'string') return false;
    seen.add(row.id);
    return true;
  }
  const item = row => unique(row) && (row.marketName === undefined || typeof row.marketName === 'string');
  return Array.isArray(items) && items.every(item) && Array.isArray(units) && units.every(unit =>
    unique(unit) && unit.loaded === true && Array.isArray(unit.items) &&
    unit.count === unit.items.length && unit.count <= 1000 && unit.items.every(item));
}

function inventoryCache(dir) {
  function file(id) {
    if (!dir || typeof id !== 'string' || !/^\d{17}$/.test(id)) return;
    return path.join(dir, 'profiles', id, 'inventory-v1.json');
  }
  function read(id) {
    const source = file(id);
    if (!source) return;
    try {
      const data = JSON.parse(fs.readFileSync(source, 'utf8'));
      if (data?.account?.id !== id || typeof data.account.name !== 'string' ||
          !Number.isSafeInteger(data.at) || data.at <= 0 || data.at > Date.now() ||
          !completeInventory(data)) return;
      return data;
    } catch { return; }
  }
  function remove(id) {
    const source = file(id);
    if (source) fs.rmSync(source, { force: true });
  }
  function write({ account, items, units }, at) {
    const target = file(account.id);
    if (!target || !completeInventory({ items, units })) return false;
    const tmp = target + '.tmp';
    const { id, name, avatar, walletCurrency } = account;
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
      fs.writeFileSync(tmp, JSON.stringify({ account: { id, name, avatar, walletCurrency }, items, units, at }),
        { mode: 0o600 });
      fs.renameSync(tmp, target);
      return true;
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  return { read, write, remove };
}

module.exports = { inventoryCache, completeInventory };
