'use strict';
const { highQuotes, adjustment } = require('./valuation.mjs');
const { comparisonMarkets } = require('./market-history.cjs');
const ids = ['steam', ...comparisonMarkets];

function createValuations(db, transaction) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS valuations (
      account TEXT NOT NULL, source TEXT NOT NULL, market TEXT NOT NULL, unit TEXT NOT NULL,
      at INTEGER NOT NULL, original INTEGER NOT NULL, realistic INTEGER NOT NULL,
      priced INTEGER NOT NULL, quantity INTEGER NOT NULL, adjusted INTEGER NOT NULL,
      PRIMARY KEY (account, source, market, unit, at)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS valuation_dates ON valuations(account,source,at);
  `);
  const write = db.prepare('INSERT OR REPLACE INTO valuations VALUES(?,?,?,?,?,?,?,?,?,?)');
  const read = db.prepare('SELECT * FROM valuations WHERE account=? AND source=? AND at>=? ORDER BY at');
  function get(account, source) {
    const result = {};
    for (const r of read.all(account, source, Date.now() - 32 * 86400000)) {
      const series = result[r.market] ??= {};
      (series[r.unit] ??= []).push({
        at: r.at, original: r.original / 100, value: r.realistic / 1000,
        priced: r.priced, quantity: r.quantity, adjusted: r.adjusted,
      });
    }
    return result;
  }

  // Capture both sides together. A market without a quote never gains one by imputation.
  function record(active, source, at, lookup, sales) {
    if (!active?.units.length) return false;
    const prices = new Map();
    for (const name of active.storageNames) {
      const raw = lookup(name);
      const adjusted = {};
      for (const flag of highQuotes(raw))
        adjusted[flag.market] = adjustment(flag, name, sales, at).value;
      prices.set(name, { raw, adjusted });
    }
    const rows = [];
    for (const market of ids) {
      const total = [0, 0, 0, 0, 0];
      let complete = true;
      for (const unit of active.units) {
        if (!unit.loaded) { complete = false; continue; }
        let cents = 0, mills = 0, priced = 0, adjusted = 0;
        for (const [name, qty] of unit.quantities) {
          const pair = prices.get(name);
          const raw = pair.raw[market];
          if (!Number.isFinite(raw) || raw <= 0) continue;
          const original = Math.round(raw * 100);
          const estimate = pair.adjusted[market];
          cents += original * qty;
          mills += (estimate === undefined ? original * 10 : Math.round(estimate * 1000)) * qty;
          priced += qty;
          if (estimate !== undefined) adjusted += qty;
        }
        if (market === 'steam' && source === 'listings' && priced < unit.count) {
          complete = false;
          continue;
        }
        const values = [cents, mills, priced, unit.count, adjusted];
        if (!values.every(Number.isSafeInteger)) { complete = false; continue; }
        if (priced || !unit.count) rows.push([unit.id, market, values]);
        values.forEach((v, i) => { total[i] += v; });
      }
      if (complete && total.every(Number.isSafeInteger) && (total[2] || !total[3])) rows.push(['total', market, total]);
    }
    if (!rows.length) return false;
    transaction(() => {
      for (const [unit, market, values] of rows)
        write.run(active.account, source, market, unit, at, ...values);
    });
    return true;
  }
  return { get, record };
}
module.exports = { createValuations };
