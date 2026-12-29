'use strict';

const { comparisonMarkets } = require('./market-history.cjs');
const { isLanguage, translate } = require('./i18n.cjs');
const labels = {
  hybrid: 'Smart Hybrid', sales: 'Steam sales', listings: 'Steam listing', csfloat: 'CSFloat',
  buff163: 'BUFF163', skinport: 'Skinport', csmoney: 'CS.MONEY',
};
const valid = n => Number.isSafeInteger(n) && n > 0 && n <= 100000000;
const maxRules = 100;
const cooldown = 3600000;
const reached = (side, cents, target) => side === 'above' ? cents >= target : cents <= target;

function createPriceAlerts(db, transaction) {
  db.exec(`CREATE TABLE IF NOT EXISTS price_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, source TEXT NOT NULL, name TEXT NOT NULL,
    side TEXT NOT NULL, target INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
    lastCents INTEGER, lastAt INTEGER, firedAt INTEGER,
    UNIQUE(account, source, name, side, target)
  )`);
  const read = db.prepare('SELECT id,source,name,side,target,enabled,firedAt FROM price_alerts WHERE account=? ORDER BY id DESC');
  const rules = db.prepare('SELECT * FROM price_alerts WHERE account=? AND source=? AND enabled=1');
  const add = db.prepare('INSERT OR IGNORE INTO price_alerts(account,source,name,side,target) VALUES (?,?,?,?,?)');
  const remove = db.prepare('DELETE FROM price_alerts WHERE account=? AND id=?');
  const enable = db.prepare('UPDATE price_alerts SET enabled=?,lastAt=NULL,lastCents=NULL WHERE account=? AND id=? AND enabled<>?');
  const sample = db.prepare('UPDATE price_alerts SET lastCents=?,lastAt=?,firedAt=? WHERE id=?');
  function list(account) {
    return read.all(account).map(row => ({ ...row, enabled: !!row.enabled }));
  }
  function edit(active, request, steamSource, baseline) {
    const { account, names } = active;
    function seed(id, source, name, firedAt) {
      const quote = baseline(source, name);
      if (valid(quote?.cents) && Number.isSafeInteger(quote.at) && quote.at > 0 && quote.at <= Date.now() + 300000)
        sample.run(quote.cents, quote.at, firedAt, id);
    }
    const { action, id, source, name, side, target, enabled } = request ?? {};
    if (action === 'add') {
      if (!(source === steamSource || comparisonMarkets.includes(source)) ||
          !['above', 'below'].includes(side) || !valid(target) || !names.has(name) ||
          typeof name !== 'string' || name.length > 512 || /[\x00-\x1f]/.test(name))
        throw Error('Select an available item, market and valid target.');
      if (list(account).length >= maxRules) throw Error('Remove an alert before adding another.');
      const result = add.run(account, source, name, side, target);
      if (!result.changes) throw Error('This price alert already exists.');
      seed(result.lastInsertRowid, source, name, null);
      return;
    }
    if (!Number.isSafeInteger(id) || id < 1) throw Error('Invalid price alert.');
    if (action === 'remove' && remove.run(account, id).changes) return;
    if (action === 'enable' && typeof enabled === 'boolean') {
      const row = list(account).find(item => item.id === id);
      if (row && enable.run(+enabled, account, id, +enabled).changes) {
        if (enabled) seed(id, row.source, row.name, row.firedAt);
        return;
      }
    }
    throw Error('Price alert unavailable.');
  }
  // Missing prices, stale observations and replayed snapshots never re-arm a rule.
  // Persist the edge before posting the notification, even if the OS suppresses it.
  function observe(active, source, at, centsForName) {
    const changes = [], fired = [];
    const now = Date.now();
    if (!active || !Number.isSafeInteger(at) || at <= 0 || at > now + 300000) return fired;
    for (const row of rules.all(active.account, source)) {
      if (!active.names.has(row.name)) continue;
      const sampleValue = centsForName(row.name);
      const observedAt = source === 'hybrid' ? sampleValue?.at : at;
      if (!Number.isSafeInteger(observedAt) || observedAt <= row.lastAt || observedAt > now + 300000) continue;
      const cents = source === 'hybrid' ? sampleValue?.cents : sampleValue;
      if (!valid(cents)) continue;
      const crossed = valid(row.lastCents) && !reached(row.side, row.lastCents, row.target) &&
        reached(row.side, cents, row.target) && (row.firedAt === null || now >= row.firedAt + cooldown);
      if (crossed) fired.push({ id: row.id, name: row.name, side: row.side, source, cents, target: row.target });
      changes.push([cents, observedAt, crossed ? now : row.firedAt, row.id]);
    }
    if (changes.length) transaction(() => {
      for (const values of changes) sample.run(...values);
    });
    return fired;
  }
  return { list, edit, observe };
}

function createNotificationQueue(send, getLanguage) {
  let timer, account, events = [], last = 0;
  function clear() {
    clearTimeout(timer);
    timer = account = undefined;
    events = [];
  }
  function push(owner, fired) {
    if (!send || !fired.length) return;
    if (account !== owner) {
      clear();
      account = owner;
      last = 0;
    }
    events.push(...fired);
    if (timer) return;
    // Merge simultaneous catalog updates, with at most one desktop toast per minute.
    timer = setTimeout(() => {
      timer = undefined;
      const items = events;
      events = [];
      last = Date.now();
      const quote = items[0];
      const current = getLanguage?.();
      const language = isLanguage(current) ? current : 'en';
      const source = translate(language, labels[quote.source]);
      const euros = new Intl.NumberFormat(language, { style: 'currency', currency: 'EUR', useGrouping: false });
      const money = n => euros.format(n / 100).replace(/\u00a0/g, ' ');
      const body = items.length > 1
        ? translate(language, '{count} price targets reached. Review them in Markets.', { count: items.length })
        : quote.name + ' · ' + source + ' ' + money(quote.cents) +
          (quote.side === 'above' ? ' ≥ ' : ' ≤ ') + money(quote.target);
      try { send(body); } catch { /* OS notifications may be disabled. */ }
    }, Math.max(1500, last + 60000 - Date.now()));
    timer.unref?.();
  }
  function remove(id) {
    events = events.filter(row => row.id !== id);
    if (!events.length) {
      clearTimeout(timer);
      timer = undefined;
    }
  }
  return { push, clear, remove };
}

module.exports = { createPriceAlerts, createNotificationQueue };
