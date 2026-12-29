import { forecast, size, type Picked, type TradeIndex } from './trade.ts';
import { steamPayout } from './steamFees.ts';

export function safeInput(x: Picked, now: number) {
  return (
    !x.trade.extras &&
    x.trade.quality !== 12 &&
    !x.item.equipped?.length &&
    !x.item.stickers?.length &&
    !(x.item.tradableAfter && x.item.tradableAfter > now)
  );
}

function valid(value?: number): value is number {
  return value != null && Number.isFinite(value) && value > 0;
}

export function outcomePrice(value: number | undefined, steam: boolean) {
  if (!valid(value)) return;
  if (!steam) return value;
  const payout = steamPayout(value.toFixed(2));
  if (payout) return payout.net / 100;
}

export type SearchData = {
  rows: Picked[];
  index: TradeIndex;
  prices: Record<string, number>;
  steam: boolean;
};
export type Match = {
  ids: string[];
  cost: number;
  gain: number;
  chance: number;
  worst: number;
};

function normalized(x: Picked) {
  return (x.trade.wear - x.src.min) / (x.src.max - x.src.min);
}

function* combinations(rows: Picked[], n: number, start = 0, prefix: Picked[] = []): Generator<Picked[]> {
  if (!n) yield prefix;
  else
    for (let i = start; i <= rows.length - n; i++)
      yield* combinations(rows, n - 1, i + 1, [...prefix, rows[i]]);
}

function small(total: number, n: number) {
  let count = 1;
  for (let i = 1; i <= n; i++) {
    count = (count * (total - i + 1)) / i;
    if (count > 1500) return false;
  }
  return true;
}

// Prefer cheap inputs, then explore wear extremes and intermediate tradeoffs.
// Limit each pool to the contract size for each ordering, not each inventory.
function* suggestions(rows: Picked[], price: (x: Picked) => number) {
  const n = size(rows[0]);
  if (small(rows.length, n)) {
    yield* combinations(rows, n);
    return;
  }
  for (const weight of [0, Infinity, 1, 4, -1, -Infinity]) {
    const score = (x: Picked) =>
      Number.isFinite(weight)
        ? Math.log(price(x)) + weight * normalized(x)
        : Math.sign(weight) * normalized(x);
    const sorted = rows
      .slice()
      .sort((a, b) => score(a) - score(b) || price(a) - price(b) || normalized(a) - normalized(b));
    yield sorted.slice(0, n);
    const pools = new Map<string, Picked[]>();
    for (const row of sorted) {
      const pool = pools.get(row.src.pool) ?? [];
      if (pool.length < n) pool.push(row);
      pools.set(row.src.pool, pool);
    }
    const lists = [...pools.values()];
    for (const list of lists) if (list.length === n) yield list;
    // A single cheap-to-low-wear swap can move the entire output pool
    // across an exterior boundary. Try intermediate mixes too.
    if (weight === 0) {
      const byWear = sorted.slice().sort((a, b) => normalized(a) - normalized(b));
      const clean = new Map<string, Picked[]>();
      for (const row of byWear) {
        const list = clean.get(row.src.pool) ?? [];
        if (list.length < n) list.push(row);
        clean.set(row.src.pool, list);
      }
      for (const [pool, cheap] of pools) {
        if (cheap.length < n) continue;
        const low = clean.get(pool)!;
        for (let k = 1; k < n; k++) {
          const prefix = low.slice(0, k);
          yield [...prefix, ...cheap.filter((x) => !prefix.includes(x)).slice(0, n - k)];
        }
      }
    }
    for (let i = 0; i < lists.length; i++)
      for (let j = i + 1; j < lists.length; j++) {
        const a = lists[i],
          b = lists[j];
        for (let k = Math.max(1, n - b.length); k <= Math.min(n - 1, a.length); k++)
          yield [...a.slice(0, k), ...b.slice(0, n - k)];
      }
  }
}

export function findTrades({ rows, index, prices, steam }: SearchData) {
  const price = (x: Picked) => prices[x.item.marketName!];
  const groups = new Map<string, Picked[]>();
  let unpriced = 0,
    checked = 0,
    missing = 0,
    limited = false;
  const ids = new Set<string>();
  for (const x of rows) {
    if (ids.has(x.item.id)) continue;
    ids.add(x.item.id);
    if (!x.item.marketName || !valid(price(x))) {
      unpriced++;
      continue;
    }
    const key = x.src.tier + ':' + x.trade.st;
    const group = groups.get(key) ?? [];
    group.push(x);
    groups.set(key, group);
  }
  const streams: Generator<Picked[]>[] = [];
  for (const group of groups.values()) {
    if (group.length < size(group[0])) continue;
    if (!small(group.length, size(group[0]))) limited = true;
    streams.push(suggestions(group, price));
  }
  const outputs = new Map<string, number | undefined>();
  const matches: Match[] = [];
  const seen = new Set<string>();
  // Round-robin so that a large grade cannot crowd out every other grade.
  let attempts = 0;
  while (streams.length && checked < 12000 && attempts < 30000) {
    const stream = streams.shift()!;
    const next = stream.next();
    if (next.done) continue;
    streams.push(stream);
    attempts++;
    const batch = next.value;
    const key = batch
      .map((x) => x.item.id)
      .sort()
      .join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    const outcomes = forecast(batch, index);
    if (!outcomes.length) continue;
    checked++;
    const cost = batch.reduce((sum, x) => sum + Math.round(price(x) * 100), 0) / 100;
    let gain = 0,
      chance = 0,
      worst = Infinity;
    for (const o of outcomes) {
      if (!outputs.has(o.name)) outputs.set(o.name, outcomePrice(prices[o.name], steam));
      const net = outputs.get(o.name);
      if (net == null) {
        missing++;
        gain = NaN;
        break;
      }
      const delta = net - cost;
      worst = Math.min(worst, delta);
      gain += delta * o.chance;
      if (delta > 0) chance += o.chance;
    }
    // Suppress floating point noise on break-even trades.
    if (gain > 1e-9)
      matches.push({ ids: batch.map((x) => x.item.id), gain, chance: Math.min(1, chance), cost, worst });
  }
  matches.sort((a, b) => b.gain - a.gain || b.chance - a.chance || a.cost - b.cost);
  return { matches, checked, missing, unpriced, limited: limited || !!streams.length };
}
export type SearchResult = ReturnType<typeof findTrades>;
