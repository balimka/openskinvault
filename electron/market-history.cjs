'use strict';

// Steam keeps its existing balances table. Catalog observations are denominated in
// EUR cents and include coverage because missing listings are not worth zero.
const comparisonMarkets = ['csfloat', 'buff163', 'skinport', 'csmoney'];
const markets = [...comparisonMarkets, 'sales', 'hybrid'];
const sampleInterval = 15 * 60000;
const windowMs = 32 * 86400000;

function createMarketHistory(db, transaction) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS market_balances (
      account TEXT NOT NULL, market TEXT NOT NULL, unit TEXT NOT NULL,
      at INTEGER NOT NULL, source_at INTEGER NOT NULL, cents INTEGER NOT NULL,
      priced INTEGER NOT NULL, quantity INTEGER NOT NULL,
      PRIMARY KEY (account, market, unit, at)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS market_dates ON market_balances(account, at);
  `);
  const latest = db.prepare(
    'SELECT * FROM market_balances WHERE account=? AND market=? AND unit=? ORDER BY at DESC LIMIT 1'
  );
  const write = db.prepare('INSERT OR REPLACE INTO market_balances VALUES(?,?,?,?,?,?,?,?)');
  const read = db.prepare('SELECT * FROM market_balances WHERE account=? AND at>=? ORDER BY at');

  function record(active, market, feed, checkpoint) {
    const now = checkpoint ?? Date.now();
    if (
      !active ||
      !markets.includes(market) ||
      !feed?.prices ||
      !Number.isFinite(feed.at) ||
      !(now < feed.expires)
    )
      return false;
    const { account, units } = active;
    let complete = units.length > 0;
    const changes = [];
    const total = { cents: 0, priced: 0, quantity: 0 };
    function consider(id, { cents, priced, quantity }) {
      if ((quantity && !priced) || !Number.isSafeInteger(cents)) return;
      const prev = latest.get(account, market, id);
      if (
        prev &&
        prev.cents === cents &&
        prev.priced === priced &&
        prev.quantity === quantity &&
        prev.source_at === feed.at &&
        (checkpoint === undefined ? now - prev.at < sampleInterval : now <= prev.at)
      )
        return;
      changes.push([account, market, id, now, feed.at, cents, priced, quantity]);
    }
    for (const unit of units) {
      if (!unit.loaded) {
        complete = false;
        continue;
      }
      const result = { cents: 0, priced: 0, quantity: unit.count };
      for (const [name, qty] of unit.quantities) {
        const price = feed.prices[name];
        if (!Number.isFinite(price) || price <= 0) continue;
        result.cents += Math.round(price * 100) * qty;
        result.priced += qty;
      }
      consider(unit.id, result);
      total.quantity += result.quantity;
      total.cents += result.cents;
      total.priced += result.priced;
    }
    if (complete) consider('total', total);
    if (!changes.length) return false;
    transaction(() => {
      for (const entry of changes) write.run(...entry);
    });
    return true;
  }
  function get(account) {
    const series = Object.fromEntries(comparisonMarkets.map((id) => [id, {}]));
    for (const row of read.all(account, Date.now() - windowMs)) {
      if (!markets.includes(row.market)) continue;
      const market = (series[row.market] ??= {});
      if (!Object.hasOwn(market, row.unit))
        Object.defineProperty(market, row.unit, { value: [], enumerable: true });
      market[row.unit].push({
        at: row.at,
        value: row.cents / 100,
        priced: row.priced,
        quantity: row.quantity,
        sourceAt: row.source_at,
      });
    }
    return series;
  }
  return { record, get };
}
module.exports = { createMarketHistory, markets, comparisonMarkets };
