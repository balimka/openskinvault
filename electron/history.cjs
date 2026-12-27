'use strict';

const { mkdirSync } = require('node:fs');
const { join } = require('node:path');
const TTL = 15 * 60_000;
const REQUEST_GAP = 8000;
const FAST_GAP = 6000;
const MAX_GAP = 120000;
const SPEEDUP_EVERY = 20;
const STORAGE_REQUESTS_PER_LOOSE_REQUEST = 3;
const DAY = 86_400_000;

// Steam returns localized strings. Reject ambiguous amounts and foreign currency.
function euroCents(raw) {
  if (typeof raw !== 'string') return null;
  const compact = raw.replace(/\s/g, '');
  const numeric = compact.replace(/^(€|EUR)|(€|EUR)$/g, '');
  if (numeric === compact) return null;
  // Steam's German format can use two dashes for zero cents, e.g. 4,--€.
  const amount = numeric.replace(/,--$/, ',00');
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
  const counts = new Map();
  function count(name) {
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  const units = snapshot.units.map((unit) => {
    const quantities = new Map();
    const loaded = unit.loaded && unit.items.length === unit.count;
    let valid = loaded;
    for (const { marketName } of unit.items) {
      if (!marketName) {
        valid = false;
        continue;
      }
      storageNames.add(marketName);
      count(marketName);
      quantities.set(marketName, (quantities.get(marketName) || 0) + 1);
    }
    return { id: unit.id, quantities, valid, loaded, count: unit.count };
  });
  for (const item of snapshot.items) if (item.marketName) count(item.marketName);
  // An early quote for a stack can price hundreds of items at once.
  const names = new Set([...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)));
  return { account: snapshot.account.id, units, names, storageNames, counts };
}

function quoteLifetime(cents) {
  return cents >= 1000 ? DAY / 4 : cents >= 100 ? DAY / 2 : DAY;
}

function createHistory({
  dir,
  fetch,
  emit = () => {},
  onProgress = () => {},
  defaultSteamSource = 'listings',
}) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'openvault.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 2500;
    CREATE TABLE IF NOT EXISTS quotes (
      name TEXT, at INTEGER, cents INTEGER NOT NULL, PRIMARY KEY (name, at)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS steam_source (
      id INTEGER PRIMARY KEY CHECK(id=1), source TEXT NOT NULL CHECK(source IN ('sales','listings'))
    );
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
    CREATE TABLE IF NOT EXISTS steam_pacing (
      id INTEGER PRIMARY KEY CHECK(id=1), gap INTEGER NOT NULL, reason TEXT
    );
    CREATE TABLE IF NOT EXISTS unlisted (
      name TEXT PRIMARY KEY, retry INTEGER NOT NULL
    ) WITHOUT ROWID;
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
    pace: db.prepare('INSERT OR REPLACE INTO steam_pacing VALUES (1,?,?)'),
    miss: db.prepare('INSERT OR REPLACE INTO unlisted VALUES (?,?)'),
    listed: db.prepare('DELETE FROM unlisted WHERE name=?'),
  };
  let source = db.prepare('SELECT source FROM steam_source WHERE id=1').get()?.source ?? defaultSteamSource;
  const limits = db.prepare('SELECT * FROM limits WHERE id=1').get();
  db.prepare('DELETE FROM unlisted WHERE retry<=?').run(Date.now());
  const defer = new Map(
    db
      .prepare('SELECT * FROM unlisted')
      .all()
      .map((row) => [row.name, row.retry])
  );
  const quotes = new Map();
  const failed = new Set();
  let hints;
  let waitForHints = 0;
  const last = new Map();
  const queue = new Set();
  const checked = new Set();
  const visible = new Set();
  let visibleStreak = 0;
  let batchUntil = 0;
  let current;
  let storageRequests = 0;
  const saved = db.prepare('SELECT * FROM steam_pacing WHERE id=1').get();
  let gap = saved?.gap ?? (limits.errors ? 2 * REQUEST_GAP : REQUEST_GAP);
  let reason = saved?.reason;
  let successes = 0;
  let slowUntil = limits.blocked ? limits.blocked + TTL : 0;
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

  const catalogs = require('./market-history.cjs').createMarketHistory(db, transaction);
  function recordMarket(market, snapshot) {
    return !closed && catalogs.record(active, market, snapshot);
  }
  function record(now) {
    if (source === 'sales') return [];
    const { account, units } = active;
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
        if (!q || defer.has(name) || now < q.at || now - q.at >= DAY) {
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
    if (!changes.length) return [];
    transaction(() => {
      for (const [id, cents] of changes) queries.balance.run(account, id, now, cents);
    });
    for (const [id, cents] of changes) last.set(id, { at: now, cents });
    return changes.map(([unit, cents]) => ({ unit, at: now, value: cents / 100 }));
  }

  function publish(now, name) {
    const balances = record(now);
    schedule();
    if (!name && !balances.length) return;
    const q = queue.has(name) && quotes.get(name);
    const quote = q ? { value: q.cents / 100, at: q.at, unavailable: defer.has(name) } : undefined;
    emit({ account: active.account, name, quote, balances, at: now });
  }

  function setLimits(next, blocked, errors) {
    queries.limits.run(next, blocked, errors);
    Object.assign(limits, { next, blocked, errors });
  }

  function setPace(ms, why = null) {
    const next = Math.min(MAX_GAP, Math.max(FAST_GAP, Math.round(ms)));
    if (gap === next && reason === why) return;
    gap = next;
    reason = why;
    queries.pace.run(gap, reason);
  }

  function cooldown(status, retry) {
    const now = Date.now();
    const base = status === 429 || status === 403 ? 90_000 : 30_000;
    const backoff = Math.min(1_800_000, base * 2 ** limits.errors);
    const retryAt = /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry);
    const until = Number.isFinite(retryAt) && retryAt <= 8640000000000000 ? retryAt : 0;
    setLimits(limits.next, Math.max(now + backoff, until), Math.min(10, limits.errors + 1));
    successes = 0;
    const limited = status === 429 || status === 403;
    setPace(
      limited ? gap * 2 : gap + 2000,
      typeof status === 'number' ? 'HTTP ' + status : status || 'Network or response error'
    );
    slowUntil = limits.blocked + TTL;
  }

  function dueAt(name) {
    const cached = quotes.get(name);
    const expires = cached ? cached.at + quoteLifetime(cached.cents) : 0;
    return Math.max(expires, defer.get(name) || 0);
  }

  function estimatedCents(name, now) {
    const price = hints && now < hints.expires && hints.prices[name];
    return Number.isFinite(price) && price > 0 ? Math.round(price * 100) : quotes.get(name)?.cents;
  }

  function setEstimates(estimates) {
    if (!active) return;
    hints = estimates;
    waitForHints = 0;
    schedule();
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
      if (at > batchUntil + gap + 1000) break;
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
    if (source === 'sales' || !active || active.account !== account) return;
    const now = Date.now();
    const waiting = [];
    const unavailable = [];
    let firstDue = Infinity;
    for (const name of queue) {
      if (waitingFor(name, now)) {
        waiting.push(name);
        firstDue = Math.min(firstDue, dueAt(name));
      } else if (defer.has(name)) unavailable.push(name);
    }
    if (!waiting.length && !unavailable.length) return;
    return {
      waiting,
      unavailable,
      done: waiting.length ? checked.size : 0,
      gapMs: gap,
      nextAt:
        !current && waiting.length
          ? Math.max(now, firstDue, limits.next, limits.blocked, waitForHints)
          : undefined,
      pauseReason: limits.blocked > now ? reason : undefined,
      remainingMs: Math.max(0, limits.next - now) + Math.max(0, waiting.length - 1) * gap,
      current: queue.has(current) ? current : undefined,
      retryAt: limits.blocked > now ? limits.blocked : undefined,
    };
  }

  async function request(name) {
    const url = new URL('https://steamcommunity.com/market/priceoverview/');
    url.search = new URLSearchParams({ appid: '730', currency: '3', country: 'DE', market_hash_name: name });
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 12_000);
    const started = Date.now();
    pending = ctrl;
    current = name;
    visibleStreak = visible.has(name) ? (visibleStreak + 1) % 4 : 0;
    if (!batchUntil) beginBatch(Date.now());
    checked.delete(name);
    // Rotate even when a request fails so one bad response cannot hold up the queue.
    queue.delete(name);
    queue.add(name);
    storageRequests = active.storageNames.has(name)
      ? Math.min(STORAGE_REQUESTS_PER_LOOSE_REQUEST, storageRequests + 1)
      : 0;
    try {
      setLimits(started + gap, limits.blocked, limits.errors);
      onProgress();
      const response = await fetch(url.href, { signal: ctrl.signal, credentials: 'omit', cache: 'no-store' });
      if (pending !== ctrl) return;
      if (!response.ok && response.status !== 400 && response.status !== 404) {
        failed.add(name);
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
        if (defer.delete(name)) queries.listed.run(name);
      } else {
        const retry = quoteLifetime(estimatedCents(name, at) ?? 0);
        defer.set(name, at + retry);
        queries.miss.run(name, at + retry);
      }
      failed.delete(name);
      if (at - started > gap / 2) {
        setPace(gap + 2000);
        successes = 0;
      } else if (cents && at >= slowUntil && ++successes >= SPEEDUP_EVERY) {
        successes = 0;
        setPace(gap - Math.max(500, gap * 0.1));
      } else if (reason) setPace(gap);
      setLimits(started + gap, 0, 0);
      if (queue.has(name)) checked.add(name);
    } catch {
      if (pending === ctrl) {
        failed.add(name);
        cooldown(ctrl.signal.aborted ? 'Timeout' : undefined);
      }
    } finally {
      clearTimeout(timeout);
      if (pending === ctrl) {
        pending = null;
        current = undefined;
        publish(Date.now(), name);
      }
    }
  }

  function nextRequest(now) {
    const allowedAt = Math.max(limits.next, limits.blocked, waitForHints);
    if (allowedAt > now) return { at: allowedAt };
    const preferStorage = storageRequests < STORAGE_REQUESTS_PER_LOOSE_REQUEST;
    let best,
      rank = Infinity,
      bestImpact = -1,
      due = Infinity;
    for (const name of queue) {
      const at = dueAt(name);
      due = Math.min(due, at);
      if (at > now) continue;
      // Rank the whole holding across inventory and units. Keep the queue fair.
      const cost = estimatedCents(name, now) ?? 10;
      const impact = cost * active.counts.get(name);
      const score =
        (checked.has(name) ? 16 : 0) +
        (failed.has(name) ? 8 : 0) +
        (!preferStorage && active.storageNames.has(name) ? 4 : 0) +
        (visibleStreak < 3 && visible.size && !visible.has(name) ? 2 : 0);
      if (score < rank || (score === rank && impact > bestImpact)) {
        best = name;
        rank = score;
        bestImpact = impact;
      }
    }
    return { name: best, at: due };
  }

  function schedule() {
    clearTimeout(timer);
    if (source === 'sales' || !active) return;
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
      else publish(now);
    }, delay);
    timer.unref?.();
  }

  function loadListings(next) {
    transaction(() => {
      queries.clearNames.run(next.account);
      for (const name of next.names) queries.addName.run(next.account, name);
    });
    quotes.clear();
    for (const q of queries.latest.all(next.account)) quotes.set(q.name, q);
    for (const name of queue) {
      if (next.names.has(name)) continue;
      queue.delete(name);
      failed.delete(name);
      checked.delete(name);
    }
    for (const name of next.names) queue.add(name);
  }

  function update(snapshot, awaitEstimates = false) {
    if (closed) return;
    const next = prepareInventory(snapshot);
    if (active && active.account !== next.account) pause();
    if (source === 'sales') {
      // Only direct listing checks need a persistent set of tracked Steam names.
      active = next;
      return;
    }
    if (!active && awaitEstimates) waitForHints = Date.now() + 2000;
    if (
      !active ||
      next.names.size !== active.names.size ||
      [...next.names].some((name) => !active.names.has(name))
    ) {
      loadListings(next);
    }
    active = next;
    const changed = record(Date.now());
    schedule();
    if (changed.length) emit();
  }

  function stopChecks() {
    clearTimeout(timer);
    const stop = pending;
    pending = null;
    current = undefined;
    checked.clear();
    batchUntil = 0;
    stop?.abort();
  }

  function setSteamSource(value) {
    if (value !== 'sales' && value !== 'listings') throw Error('Invalid Steam price source.');
    if (source === value) return;
    db.prepare('INSERT OR REPLACE INTO steam_source VALUES(1,?)').run(value);
    source = value;
    stopChecks();
    failed.clear();
    queue.clear();
    quotes.clear();
    visible.clear();
    waitForHints = 0;
    if (active && source === 'listings') {
      loadListings(active);
      record(Date.now());
      schedule();
    }
  }

  function pause() {
    active = null;
    stopChecks();
    last.clear();
    failed.clear();
    hints = undefined;
    waitForHints = 0;
    quotes.clear();
    queue.clear();
    visible.clear();
    visibleStreak = 0;
    storageRequests = 0;
    onProgress();
  }

  function get(accountId) {
    const prices = {};
    const history = {};
    if (!accountId || closed) return { prices, history };
    const { sales, ...marketHistory } = catalogs.get(accountId);
    if (source === 'sales') return { prices, history: sales || {}, marketHistory };
    for (const { name, cents, at } of queries.latest.all(accountId)) {
      const quote = { value: cents / 100, at };
      if (defer.has(name)) quote.unavailable = true;
      Object.defineProperty(prices, name, { value: quote, enumerable: true });
    }
    for (const { unit, cents, at } of queries.chart.all(accountId, Date.now() - 32 * DAY)) {
      if (!Object.hasOwn(history, unit)) history[unit] = [];
      history[unit].push({ value: cents / 100, at });
    }
    const result = { prices, history, marketHistory };
    if (limits.blocked > Date.now()) result.retryAt = limits.blocked;
    result.valuationAge = DAY;
    return result;
  }

  function prioritize(names) {
    visible.clear();
    if (!active || !Array.isArray(names) || names.length > 25) return;
    for (const name of names) if (queue.has(name)) visible.add(name);
  }

  function refresh() {
    // Manual inventory refresh never shortens a quote's lifetime.
    if (!active || pending) return;
    schedule();
    onProgress();
  }

  function close() {
    if (closed) return;
    pause();
    db.close();
    closed = true;
  }
  return {
    update,
    setEstimates,
    recordMarket,
    pause,
    get,
    progress,
    prioritize,
    refresh,
    close,
    setSteamSource,
    get steamSource() {
      return source;
    },
  };
}

module.exports = { createHistory };
