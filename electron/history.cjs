'use strict';

const { mkdirSync } = require('node:fs');
const { join } = require('node:path');
const TTL = 15 * 60_000;
const REQUEST_GAP = 4000;
const MAX_VALUATION_AGE = 2 * 60 * 60_000;
const STORAGE_REQUESTS_PER_LOOSE_REQUEST = 3;
const DAY = 86_400_000;

// Steam returns localized strings. Reject ambiguous amounts and foreign currency.
function euroCents(raw) {
  if (typeof raw !== 'string') return null;
  const amount = raw.replace(/[\s\u00a0\u202f]/g, '').replace(/^(€|EUR)|(€|EUR)$/g, '');
  if (amount === raw.replace(/\s/g, '')) return null;
  if (
    !/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{2}$/.test(amount) &&
    !/^(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}$/.test(amount)
  )
    return null;
  const cents = Number(amount.replace(/[,.]/g, ''));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

function prepareInventory(snapshot) {
  const storageNames = new Set();
  const units = snapshot.units.map((unit) => {
    const quantities = new Map();
    let valid = unit.loaded && unit.items.length === unit.count;
    for (const { marketName } of unit.items) {
      if (!marketName) {
        valid = false;
        continue;
      }
      storageNames.add(marketName);
      quantities.set(marketName, (quantities.get(marketName) || 0) + 1);
    }
    return { id: unit.id, quantities, valid };
  });
  const names = new Set(storageNames);
  for (const item of snapshot.items) if (item.marketName) names.add(item.marketName);
  const minimumCycle = names.size * REQUEST_GAP;
  const valuationAge = minimumCycle > TTL ? Math.min(MAX_VALUATION_AGE, minimumCycle * 1.5) : TTL;
  return { account: snapshot.account.id, units, names, storageNames, valuationAge };
}

function createHistory({ dir, fetch, emit = () => {}, onProgress = () => {} }) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'openvault.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 2500;
    CREATE TABLE IF NOT EXISTS quotes (
      name TEXT, at INTEGER, cents INTEGER NOT NULL, PRIMARY KEY (name, at)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS tracked (
      account TEXT, name TEXT, PRIMARY KEY (account, name)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS balances (
      account TEXT, unit TEXT, at INTEGER, cents INTEGER NOT NULL,
      PRIMARY KEY (account, unit, at)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS balance_dates ON balances(account, at);
    CREATE TABLE IF NOT EXISTS limits (
      id INTEGER PRIMARY KEY CHECK(id=1), next INTEGER, blocked INTEGER, errors INTEGER
    );
    INSERT OR IGNORE INTO limits VALUES(1,0,0,0);
  `);
  const queries = {
    addName: db.prepare('INSERT INTO tracked VALUES (?,?)'),
    clearNames: db.prepare('DELETE FROM tracked WHERE account=?'),
    quote: db.prepare('INSERT OR REPLACE INTO quotes VALUES (?,?,?)'),
    latest: db.prepare(`SELECT t.name,q.cents,q.at FROM tracked t JOIN quotes q
      ON q.name=t.name AND q.at=(SELECT max(at) FROM quotes WHERE name=t.name)
      WHERE t.account=?`),
    balance: db.prepare('INSERT OR REPLACE INTO balances VALUES (?,?,?,?)'),
    last: db.prepare('SELECT at,cents FROM balances WHERE account=? AND unit=? ORDER BY at DESC LIMIT 1'),
    chart: db.prepare('SELECT unit,at,cents FROM balances WHERE account=? AND at>=? ORDER BY at'),
    limits: db.prepare('UPDATE limits SET next=?,blocked=?,errors=? WHERE id=1'),
  };
  const limits = db.prepare('SELECT * FROM limits WHERE id=1').get();
  const defer = new Map();
  const quotes = new Map();
  const forced = new Set();
  const last = new Map();
  const queue = new Set();
  const checked = new Set();
  let batchUntil = 0;
  let current;
  let storageRequests = 0;
  let active,
    timer,
    pending,
    closed = false;

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      work();
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function record(now) {
    const { account, units, valuationAge } = active;
    const changes = [];
    function consider(id, cents) {
      if (!last.has(id)) last.set(id, queries.last.get(account, id));
      const prev = last.get(id);
      if (!prev || prev.cents !== cents || now - prev.at >= TTL) changes.push([id, cents]);
    }
    let complete = units.length > 0;
    let total = 0;
    for (const unit of units) {
      if (!unit.valid) {
        complete = false;
        continue;
      }
      let cents = 0;
      for (const [name, qty] of unit.quantities) {
        const q = quotes.get(name);
        if (!q || defer.has(name) || now < q.at || now - q.at >= valuationAge) {
          cents = null;
          break;
        }
        cents += q.cents * qty;
      }
      if (!Number.isSafeInteger(cents)) {
        complete = false;
        continue;
      }
      total += cents;
      consider(unit.id, cents);
    }
    if (complete && Number.isSafeInteger(total)) consider('total', total);
    if (!changes.length) return false;
    transaction(() => {
      for (const [id, cents] of changes) queries.balance.run(account, id, now, cents);
    });
    for (const [id, cents] of changes) last.set(id, { at: now, cents });
    return true;
  }

  function setLimits(next, blocked, errors) {
    queries.limits.run(next, blocked, errors);
    Object.assign(limits, { next, blocked, errors });
  }

  function cooldown(status, retry) {
    const now = Date.now();
    const base = status === 429 || status === 403 ? 90_000 : 30_000;
    const backoff = Math.min(1_800_000, base * 2 ** limits.errors);
    const retryAt = /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry);
    setLimits(limits.next, Math.max(now + backoff, retryAt || 0), Math.min(10, limits.errors + 1));
  }

  function dueAt(name) {
    const cached = quotes.get(name);
    const expires = !cached || forced.has(name) ? 0 : cached.at + TTL;
    return Math.max(expires, defer.get(name) || 0);
  }

  // Cached quotes usually expire a few seconds apart in the same order they were fetched.
  // Group adjacent expirations for display only. Steam requests still wait for dueAt().
  function beginBatch(now) {
    batchUntil = now;
    const expirations = [];
    for (const name of queue) {
      const at = dueAt(name);
      if (at > now && !defer.has(name)) expirations.push(at);
    }
    for (const at of expirations.sort((a, b) => a - b)) {
      if (at > batchUntil + REQUEST_GAP + 1000) break;
      batchUntil = at;
    }
  }

  function waitingFor(name, now) {
    if (name === current) return true;
    if (checked.has(name)) return false;
    const deadline = defer.has(name) ? now : Math.max(now, batchUntil);
    return dueAt(name) <= deadline;
  }

  function progress(account) {
    if (!active || active.account !== account) return;
    const now = Date.now();
    const waiting = [];
    const unavailable = [];
    for (const name of queue) {
      if (waitingFor(name, now)) waiting.push(name);
      else if (defer.has(name)) unavailable.push(name);
    }
    if (!waiting.length && !unavailable.length) return;
    return {
      waiting,
      unavailable,
      done: waiting.length ? checked.size : 0,
      current: queue.has(current) ? current : undefined,
      retryAt: limits.blocked > now ? limits.blocked : undefined,
    };
  }

  async function request(name) {
    const url = new URL('https://steamcommunity.com/market/priceoverview/');
    url.search = new URLSearchParams({ appid: '730', currency: '3', country: 'DE', market_hash_name: name });
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 12_000);
    pending = ctrl;
    current = name;
    if (!batchUntil) beginBatch(Date.now());
    checked.delete(name);
    // Rotate even when a request fails so one bad response cannot hold up the queue.
    queue.delete(name);
    queue.add(name);
    storageRequests = active.storageNames.has(name)
      ? Math.min(STORAGE_REQUESTS_PER_LOOSE_REQUEST, storageRequests + 1)
      : 0;
    try {
      setLimits(Date.now() + REQUEST_GAP, limits.blocked, limits.errors);
      onProgress();
      const response = await fetch(url.href, { signal: ctrl.signal, credentials: 'omit', cache: 'no-store' });
      if (pending !== ctrl) return;
      if (!response.ok && response.status !== 400 && response.status !== 404) {
        cooldown(response.status, response.headers?.get('Retry-After'));
        return;
      }
      const data = response.ok ? await response.json() : null;
      if (pending !== ctrl) return;
      const cents = data?.success && euroCents(data.lowest_price);
      const at = Date.now();
      if (cents) {
        queries.quote.run(name, at, cents);
        quotes.set(name, { at, cents });
        defer.delete(name);
      } else {
        defer.set(name, at + TTL);
      }
      setLimits(limits.next, 0, 0);
      forced.delete(name);
      if (queue.has(name)) checked.add(name);
    } catch {
      if (pending === ctrl) cooldown();
    } finally {
      clearTimeout(timeout);
      if (pending === ctrl) {
        pending = null;
        current = undefined;
        record(Date.now());
        schedule();
        emit();
      }
    }
  }

  function nextRequest(now) {
    const allowedAt = Math.max(limits.next, limits.blocked);
    if (allowedAt > now) return { at: allowedAt };
    const preferStorage = storageRequests < STORAGE_REQUESTS_PER_LOOSE_REQUEST;
    let fallback,
      due = Infinity;
    for (const name of queue) {
      const at = dueAt(name);
      due = Math.min(due, at);
      if (at > now) continue;
      if (active.storageNames.has(name) === preferStorage) return { name, at };
      fallback ??= name;
    }
    return { name: fallback, at: due };
  }

  function schedule() {
    clearTimeout(timer);
    if (!active) return;
    const now = Date.now();
    // Close a batch when every outstanding name has been checked once.
    // Items can expire again before a very large inventory finishes.
    if (batchUntil) {
      let outstanding = false;
      for (const name of queue) {
        if (waitingFor(name, now)) {
          outstanding = true;
          break;
        }
      }
      if (!outstanding) {
        checked.clear();
        batchUntil = 0;
      }
    }
    if (pending) return;
    const delay = Math.min(60_000, Math.max(0, nextRequest(now).at - now));
    timer = setTimeout(() => {
      if (!active) return;
      const now = Date.now();
      const { name } = nextRequest(now);
      if (name) void request(name);
      else {
        const changed = record(now);
        schedule();
        if (changed) emit();
      }
    }, delay);
    timer.unref?.();
  }

  function update(snapshot) {
    if (closed) return;
    const next = prepareInventory(snapshot);
    if (active && active.account !== next.account) pause();
    if (
      !active ||
      next.names.size !== active.names.size ||
      [...next.names].some((name) => !active.names.has(name))
    ) {
      transaction(() => {
        queries.clearNames.run(next.account);
        for (const name of next.names) queries.addName.run(next.account, name);
      });
      quotes.clear();
      for (const q of queries.latest.all(next.account)) quotes.set(q.name, q);
      for (const name of queue) {
        if (next.names.has(name)) continue;
        queue.delete(name);
        forced.delete(name);
        checked.delete(name);
      }
      for (const name of next.names) queue.add(name);
    }
    active = next;
    const changed = record(Date.now());
    schedule();
    if (changed) emit();
  }

  function pause() {
    active = null;
    clearTimeout(timer);
    const stop = pending;
    pending = null;
    current = undefined;
    checked.clear();
    batchUntil = 0;
    stop?.abort();
    last.clear();
    forced.clear();
    quotes.clear();
    queue.clear();
    storageRequests = 0;
    onProgress();
  }

  function get(accountId) {
    const prices = {};
    const history = {};
    if (!accountId || closed) return { prices, history };
    for (const { name, cents, at } of queries.latest.all(accountId)) {
      const quote = { value: cents / 100, at };
      if (defer.has(name)) quote.unavailable = true;
      Object.defineProperty(prices, name, { value: quote, enumerable: true });
    }
    for (const { unit, cents, at } of queries.chart.all(accountId, Date.now() - 32 * DAY)) {
      if (!Object.hasOwn(history, unit)) history[unit] = [];
      history[unit].push({ value: cents / 100, at });
    }
    const result = { prices, history };
    if (limits.blocked > Date.now()) result.retryAt = limits.blocked;
    if (active?.account === accountId && active.valuationAge > TTL) result.valuationAge = active.valuationAge;
    return result;
  }

  function refresh() {
    if (!active) return;
    checked.clear();
    for (const name of active.names) forced.add(name);
    schedule();
    onProgress();
  }

  function close() {
    if (closed) return;
    pause();
    db.close();
    closed = true;
  }
  return { update, pause, get, progress, refresh, close };
}

module.exports = { createHistory };
