'use strict';

const { mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { priceUrl, listingCents } = require('./listing-price.cjs');
const TTL = 15 * 60_000;
const REQUEST_GAP = 8000;
const FAST_GAP = 6000;
const MAX_GAP = 120000;
const SPEEDUP_EVERY = 20;
const STORAGE_REQUESTS_PER_LOOSE_REQUEST = 3;
const DAY = 86_400_000;
const rateLimitDelay = errors => Math.min(6, 2 ** errors) * 3_600_000;

// Rank the entire holding, including loose copies. Use the same catalog for
// all weights so an individual listing cannot reshuffle an in-flight batch.
function hybridTargets(counts, feed) {
  if (!feed?.prices || !(Date.now() < feed.expires)) return [];
  const ranked = [];
  let total = 0;
  for (const [name, qty] of counts) {
    const price = Object.hasOwn(feed.prices, name) && feed.prices[name];
    if (!Number.isFinite(price) || price <= 0) continue;
    const weight = Math.round(price * 100) * qty;
    if (!weight) continue;
    total += weight;
    ranked.push({ name, weight });
  }
  ranked.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
  const targets = [];
  let covered = 0;
  for (const { name, weight } of ranked) {
    targets.push(name);
    covered += weight;
    if (covered * 5 >= total * 4) break;
  }
  return targets;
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
  onAlerts = () => {},
  defaultSteamSource = 'listings',
}) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'openvault.sqlite'));
  const last = new Map();
  let catalogs, alerts, personal, valuations;
  // Commit schema creation once instead of flushing the WAL for every table.
  try {
    db.exec('PRAGMA busy_timeout = 2500; PRAGMA journal_mode = WAL;');
    transaction(() => {
      db.exec(`
    CREATE TABLE IF NOT EXISTS quotes (
      name TEXT, at INTEGER, cents INTEGER NOT NULL, PRIMARY KEY (name, at)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS steam_source (
      id INTEGER PRIMARY KEY CHECK(id=1), source TEXT NOT NULL CHECK(source IN ('sales','listings','hybrid'))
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
      const schema = db.prepare("SELECT sql FROM sqlite_master WHERE name='steam_source'").get();
      if (!schema.sql.includes("'hybrid'")) {
        db.exec(`ALTER TABLE steam_source RENAME TO previous_source;
          CREATE TABLE steam_source (
            id INTEGER PRIMARY KEY CHECK(id=1), source TEXT NOT NULL CHECK(source IN ('sales','listings','hybrid'))
          );
          INSERT INTO steam_source SELECT * FROM previous_source;
          DROP TABLE previous_source;`);
        // Upgrade the old short cooldown once, anchored to the last attempt.
        const old = db.prepare('SELECT * FROM limits JOIN steam_pacing USING(id) WHERE id=1').get();
        if (old?.reason === 'HTTP 429' && old.errors > 0) {
          db.prepare('UPDATE limits SET blocked=max(blocked,?) WHERE id=1')
            .run(old.next - old.gap + rateLimitDelay(old.errors - 1));
        }
      }
      catalogs = require('./market-history.cjs').createMarketHistory(db, transaction);
      valuations = require('./valuation-history.cjs').createValuations(db, transaction);
      alerts = require('./price-alerts.cjs').createPriceAlerts(db, transaction);
      personal = require('./personal.cjs').createPersonal(db, transaction, () => {
        last.clear();
        emit();
      });
    });
  } catch (error) {
    db.close();
    throw error;
  }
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
  const queue = new Set();
  const checked = new Set();
  const visible = new Set();
  let visibleStreak = 0;
  let batchUntil = 0;
  let current;
  let listing;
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

  const feedPrice = (feed, name) => feed?.prices && Date.now() < feed.expires &&
    Object.hasOwn(feed.prices, name) && Number.isFinite(feed.prices[name])
    ? Math.round(feed.prices[name] * 100) : undefined;
  function changeAlert(account, request, feeds) {
    if (closed || !active || active.account !== account) throw Error('Wait for a live inventory.');
    transaction(() => alerts.edit(active, request, source, (id, name) => {
      if (id === 'hybrid') return hybridQuote(name, Date.now());
      if (id !== 'listings') {
        const feed = feeds?.[id];
        return { cents: feedPrice(feed, name), at: feed?.at };
      }
      const quote = quotes.get(name);
      if (quote && !defer.has(name) && Date.now() - quote.at < DAY) return quote;
    }));
    return alerts.list(account);
  }
  function observe(source, at, lookup) {
    const fired = alerts.observe(active, source, at, lookup);
    if (fired.length) onAlerts(active.account, fired);
    return !!fired.length;
  }
  function recordMarket(market, snapshot, checkpoint) {
    if (closed || !active) return false;
    const changed = catalogs.record(active, market, snapshot, checkpoint);
    if (!snapshot?.prices || Date.now() >= snapshot.expires || (market === 'sales' && source !== 'sales')) return changed;
    return observe(market, snapshot.at, name => feedPrice(snapshot, name)) || changed;
  }
  function hybridQuote(name, now) {
    const q = quotes.get(name);
    if (q && !defer.has(name) && now >= q.at && now - q.at < DAY) return q;
    const cents = feedPrice(hints, name);
    if (cents > 0) return { cents, at: hints.at };
  }

  function recordHybrid(now, scheduled = false) {
    if (!active || source !== 'hybrid' || !(now < hints?.expires)) return false;
    const prices = Object.create(null);
    for (const name of active.names) {
      const q = hybridQuote(name, now);
      if (q) prices[name] = q.cents / 100;
    }
    const changed = catalogs.record(active, 'hybrid', { ...hints, prices }, scheduled ? now : undefined);
    // Evaluate each rule against its actual observation time. An older
    // fallback must never re-arm a rule after a more recent listing.
    const fired = alerts.observe(active, 'hybrid', now, name => hybridQuote(name, now));
    if (fired.length) onAlerts(active.account, fired);
    return changed;
  }

  function record(now, scheduled = false) {
    if (source !== 'listings') return [];
    const { account, units } = active;
    const changes = [];
    function consider(id, cents) {
      if (!last.has(id)) last.set(id, queries.last.get(account, id));
      const prev = last.get(id);
      if (!prev || prev.cents !== cents || (scheduled ? now > prev.at : now - prev.at >= TTL))
        changes.push([id, cents]);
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
    if (source === 'hybrid') {
      const changed = recordHybrid(now);
      schedule();
      if (changed || name) emit();
      return;
    }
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
    const backoff = status === 429 ? rateLimitDelay(limits.errors) : Math.min(1_800_000, base * 2 ** limits.errors);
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
    if (source === 'hybrid') {
      syncQueue(hybridTargets(active.counts, hints));
      if (recordHybrid(Date.now())) emit();
    }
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
    if (source === 'hybrid' && !(now < hints?.expires)) return;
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

  // A user-requested listing uses the next paced slot, even in sales-only mode.
  // It never reads estimates or changes the EUR history / background queue.
  function listingPrice(account, name, code) {
    if (listing || closed || !active || active.account !== account || !active.names.has(name) ||
        !priceUrl(name, code)) return Promise.resolve({ cancelled: true });
    return new Promise(resolve => {
      listing = { name, code, resolve };
      schedule();
    });
  }

  function cancelListingPrice() {
    if (!listing) return;
    const job = listing;
    listing = undefined;
    if (job.ctrl && pending === job.ctrl) {
      pending = null;
      job.ctrl.abort();
    }
    job.resolve({ cancelled: true });
    schedule();
  }

  async function request(name, job) {
    const code = job?.code ?? 'EUR';
    const url = priceUrl(name, code);
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 12_000);
    const started = Date.now();
    pending = ctrl;
    let result;
    if (job) job.ctrl = ctrl;
    else {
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
    }
    try {
      setLimits(started + gap, limits.blocked, limits.errors);
      onProgress();
      const response = await fetch(url, { signal: ctrl.signal, credentials: 'omit', cache: 'no-store' });
      if (pending !== ctrl) return;
      if (!response.ok && response.status !== 400 && response.status !== 404) {
        if (!job) failed.add(name);
        cooldown(response.status, response.headers?.get('Retry-After'));
        return;
      }
      const data = response.ok ? await response.json() : null;
      if (pending !== ctrl) return;
      const cents = data?.success ? listingCents(data.lowest_price, code) : undefined;
      const at = Date.now();
      if (job) result = { cents };
      else if (cents) {
        queries.quote.run(name, at, cents);
        quotes.set(name, { at, cents });
        if (defer.delete(name)) queries.listed.run(name);
        if (source === 'listings') observe('listings', at, item => item === name ? cents : undefined);
      } else {
        const retry = quoteLifetime(estimatedCents(name, at) ?? 0);
        defer.set(name, at + retry);
        queries.miss.run(name, at + retry);
      }
      if (!job) failed.delete(name);
      if (at - started > gap / 2) {
        setPace(gap + 2000);
        successes = 0;
      } else if (cents && at >= slowUntil && ++successes >= SPEEDUP_EVERY) {
        successes = 0;
        setPace(gap - Math.max(500, gap * 0.1));
      } else if (reason) setPace(gap);
      setLimits(started + gap, 0, 0);
      if (!job && queue.has(name)) checked.add(name);
    } catch {
      if (pending === ctrl) {
        if (!job) failed.add(name);
        cooldown(ctrl.signal.aborted ? 'Timeout' : undefined);
      }
    } finally {
      clearTimeout(timeout);
      if (pending === ctrl) {
        pending = null;
        current = undefined;
        if (job) {
          listing = undefined;
          job.resolve(result ?? { retryAt: limits.blocked });
          schedule();
          onProgress();
        } else publish(Date.now(), name);
      }
    }
  }

  function nextRequest(now) {
    if (source === 'hybrid' && !(now < hints?.expires)) return { at: Infinity };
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
        (source === 'listings' && !preferStorage && active.storageNames.has(name) ? 4 : 0) +
        (source === 'listings' && visibleStreak < 3 && visible.size && !visible.has(name) ? 2 : 0);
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
    if (listing && active) {
      if (pending) return;
      const now = Date.now();
      if (limits.blocked > now || !active.names.has(listing.name)) {
        listing.resolve(limits.blocked > now ? { retryAt: limits.blocked } : { cancelled: true });
        listing = undefined;
      } else {
        const job = listing;
        timer = setTimeout(() => {
          if (listing !== job || !active || pending) return;
          if (Date.now() < Math.max(limits.next, limits.blocked)) return schedule();
          void request(job.name, job);
        }, Math.max(0, limits.next - now));
        timer.unref?.();
        return;
      }
    }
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
    if (source === 'listings') syncQueue(next.names);
  }

  function syncQueue(names) {
    const targets = names instanceof Set ? names : new Set(names);
    for (const name of queue) {
      if (targets.has(name)) continue;
      queue.delete(name);
      failed.delete(name);
      checked.delete(name);
    }
    for (const name of targets) queue.add(name);
  }

  function replayListingAlerts() {
    // Another profile may have refreshed the shared listing cache since this
    // account last ran. Preserve observation times so replays are idempotent.
    const now = Date.now();
    const names = new Set(alerts.list(active.account)
      .filter(rule => rule.enabled && rule.source === 'listings').map(rule => rule.name));
    for (const name of names) {
      const q = quotes.get(name);
      if (!q || defer.has(name) || q.at > now || now - q.at >= DAY) continue;
      observe('listings', q.at, item => item === name ? q.cents : undefined);
    }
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
    const reload = !active ||
      next.names.size !== active.names.size ||
      [...next.names].some((name) => !active.names.has(name));
    if (reload) loadListings(next);
    active = next;
    if (source === 'hybrid') {
      syncQueue(hybridTargets(next.counts, hints));
      schedule();
      // The desktop immediately rematches the feed against the new names.
      if (reload && awaitEstimates) return;
      if (recordHybrid(Date.now())) emit();
      return;
    }
    if (reload) replayListingAlerts();
    const changed = record(Date.now());
    schedule();
    if (changed.length) emit();
  }

  function stopChecks() {
    clearTimeout(timer);
    listing?.resolve({ cancelled: true });
    listing = undefined;
    const stop = pending;
    pending = null;
    current = undefined;
    checked.clear();
    batchUntil = 0;
    stop?.abort();
  }

  function setSteamSource(value) {
    if (!['sales', 'listings', 'hybrid'].includes(value)) throw Error('Invalid Steam price source.');
    if (source === value) return;
    db.prepare('INSERT OR REPLACE INTO steam_source VALUES(1,?)').run(value);
    source = value;
    stopChecks();
    failed.clear();
    queue.clear();
    quotes.clear();
    visible.clear();
    waitForHints = 0;
    if (active && source !== 'sales') {
      loadListings(active);
      if (source === 'hybrid') {
        syncQueue(hybridTargets(active.counts, hints));
        recordHybrid(Date.now());
      } else {
        replayListingAlerts();
        record(Date.now());
      }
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

  function recordValuations(at, feeds, sales) {
    if (closed || !active) return false;
    const valid = Object.entries(feeds).filter(([, feed]) => feed?.prices && at < feed.expires);
    if (!valid.length) return false;
    return valuations.record(active, source, at, name => {
      const prices = {};
      for (const [market, feed] of valid) prices[market] = feed.prices[name];
      const q = source !== 'sales' && quotes.get(name);
      if (q && !defer.has(name) && q.at <= at && at - q.at < DAY) prices.steam = q.cents / 100;
      return prices;
    }, sales);
  }

  function get(accountId) {
    const prices = {};
    const history = {};
    if (!accountId || closed) return { prices, history };
    const { sales, hybrid, ...marketHistory } = catalogs.get(accountId);
    const priceAlerts = alerts.list(accountId);
    const realisticHistory = valuations.get(accountId, source);
    if (source === 'sales') return { prices, history: sales || {}, marketHistory, priceAlerts, realisticHistory };
    for (const { name, cents, at } of queries.latest.all(accountId)) {
      const quote = { value: cents / 100, at };
      if (defer.has(name)) quote.unavailable = true;
      Object.defineProperty(prices, name, { value: quote, enumerable: true });
    }
    if (source === 'listings') for (const { unit, cents, at } of queries.chart.all(accountId, Date.now() - 32 * DAY)) {
      if (!Object.hasOwn(history, unit)) history[unit] = [];
      history[unit].push({ value: cents / 100, at });
    }
    const result = { prices, history: source === 'hybrid' ? hybrid || {} : history, marketHistory, priceAlerts, realisticHistory };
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
    personal,
    update,
    sample(at = Date.now()) {
      if (!active || closed) return false;
      if (source === 'hybrid') return recordHybrid(at, true);
      if (source === 'listings') {
        // Reuse the compact balance channel instead of resending the full inventory.
        const balances = record(at, true);
        if (balances.length) emit({ account: active.account, balances, at });
      }
      return false;
    },
    setEstimates,
    recordValuations,
    recordMarket,
    changeAlert,
    pause,
    get,
    progress,
    listingPrice,
    cancelListingPrice,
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
