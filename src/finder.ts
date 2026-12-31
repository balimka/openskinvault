import { forecast, outputName, size, type Picked, type TradeIndex } from './trade.ts';
import type { Market, Catalog } from './model';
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

export type SaleFees = { market: Market; eurPerUnit?: number; nativeCents?: Record<string, number> };

// Public sales only. The fee is charged on the single outcome, in its settlement currency.
export function feeCents(market: Exclude<Market, 'steam'>, cents: number) {
  const bps =
    market === 'csfloat'
      ? 200
      : market === 'buff163'
      ? 150
      : market === 'skinport'
      ? cents >= 100000
        ? 600
        : 800
      : cents >= 100000
      ? 300
      : 500;
  return Math.ceil((cents * bps) / 10000);
}

export function feeSchedule(market: Market, demo: boolean, feed?: Catalog | null, other?: Catalog): SaleFees {
  if (market === 'steam' || market === 'skinport') return { market };
  // Demo prices are synthetic. Live prices use the rate from the same catalog revision.
  if (demo) return { market, eurPerUnit: market === 'buff163' ? 0.125 : 0.9 };
  return {
    market,
    eurPerUnit: feed?.eurPerUnit,
    nativeCents: { ...feed?.nativeCents, ...other?.nativeCents },
  };
}

export function outcomePrice(value: number | undefined, fees: SaleFees | null, name = '') {
  if (!valid(value)) return;
  if (!fees) return value;
  const { market } = fees;
  if (market === 'steam') {
    const payout = steamPayout(value.toFixed(2));
    return payout && payout.net / 100;
  }
  const rate = market === 'skinport' ? 1 : fees.eurPerUnit;
  if (!valid(rate)) return;
  const cents = fees.nativeCents?.[name] ?? Math.round((value * 100) / rate);
  if (!Number.isSafeInteger(cents) || cents < 1) return;
  const fee = feeCents(market, cents);
  if (fee >= cents) return 0;
  // Retain sub-cent fees in EUR. Only round for display, not before computing EV.
  return Math.max(0, Math.round((value - (fee * rate) / 100) * 1e8) / 1e8);
}

export const feeLabels = {
  csfloat: '2%',
  buff163: '1.5%',
  skinport: '8% · ≥ €1,000: 6%',
  csmoney: '5% · ≥ $1,000: 3%',
};

export type Exit = { market: Market; gross: number; net: number };
export type ExitBook = Record<string, Exit>;
export type MarketSheet = { prices: Record<string, number>; fees: SaleFees };

// Compare payouts per possible result, including that market's rounding and tiers.
// Missing quotes cannot win. Only an outcome missing from every market is unpriced.
export function bestExits(sheets: MarketSheet[]): ExitBook {
  const exits: ExitBook = Object.create(null);
  for (const { prices, fees } of sheets) {
    for (const [name, gross] of Object.entries(prices)) {
      const net = outcomePrice(gross, fees, name);
      if (net != null && (!exits[name] || exits[name].net < net))
        exits[name] = { market: fees.market, gross, net };
    }
  }
  return exits;
}

export type SearchData = {
  exits?: ExitBook;
  seeds?: string[][];
  onlySeeds?: boolean;
  rows: Picked[];
  index: TradeIndex;
  prices: Record<string, number>;
  fees: SaleFees | null;
  deep?: boolean;
};
export type Match = {
  ids: string[];
  cost: number;
  gain: number;
  fee: number;
  chance: number;
  worst: number;
  loss: number;
};

// Greedy in the chosen display order. Never truncate before resolving conflicts.
export function selectMatches(matches: Match[], minimum: number, sort: string, unique: boolean) {
  const list = matches.filter((m) => m.chance * 100 + 1e-8 >= minimum);
  if (sort === 'chance') list.sort((a, b) => b.chance - a.chance);
  else if (sort === 'roi') list.sort((a, b) => b.gain / b.cost - a.gain / a.cost);
  if (!unique) return list;
  const used = new Set<string>();
  return list.filter((m) => {
    if (m.ids.some((id) => used.has(id))) return false;
    for (const id of m.ids) used.add(id);
    return true;
  });
}

function normalized(x: Picked) {
  return (x.trade.wear - x.src.min) / (x.src.max - x.src.min);
}

function* combinations(rows: Picked[], n: number, start = 0, prefix: Picked[] = []): Generator<Picked[]> {
  if (!n) yield prefix;
  else
    for (let i = start; i <= rows.length - n; i++)
      yield* combinations(rows, n - 1, i + 1, [...prefix, rows[i]]);
}

function small(total: number, n: number, limit = 1500) {
  let count = 1;
  for (let i = 1; i <= n; i++) {
    count = (count * (total - i + 1)) / i;
    if (count > limit) return false;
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

// Between consecutive exterior boundaries each pool's expected payout is constant.
// One input contributes 1/n of that payout. Use this to optimize mixed contracts,
// then always reprice the exact floats and probabilities with forecast().
function* deepSuggestions(
  rows: Picked[],
  index: TradeIndex,
  price: (x: Picked) => number,
  payout: (name: string) => number | undefined
) {
  const n = size(rows[0]);
  if (small(rows.length, n, 20000)) {
    yield* combinations(rows, n);
    return;
  }
  const st = rows[0].trade.st;
  const pools = new Map(
    [...new Set(rows.map((x) => x.src.pool))].map((id) => [
      id,
      (index.pools[id] ?? []).filter((o) => !st || o.st),
    ])
  );
  const wear = (x: Picked) => Math.max(0, Math.min(1, normalized(x)));
  const sorted = rows.map(wear).sort((a, b) => a - b);
  const average = (a: number[]) => a.reduce((s, x) => s + x, 0) / n;
  const min = average(sorted.slice(0, n)),
    max = average(sorted.slice(-n));
  const boundaries = new Set([min, max + 1e-10]);
  for (const outputs of pools.values())
    for (const o of outputs) {
      if (o.vanilla || o.min === o.max) continue;
      for (const boundary of [0.07, 0.15, 0.38, 0.45]) {
        const f = (boundary - o.min) / (o.max - o.min);
        if (f > min && f <= max) boundaries.add(f);
      }
    }
  const edges = [...boundaries].sort((a, b) => a - b);
  const bands = Math.min(48, edges.length - 1);
  const seeds: { picks: Picked[]; ranked: Picked[] }[] = [];
  for (let b = 0; b < bands; b++) {
    const i = Math.round((b * (edges.length - 2)) / Math.max(1, bands - 1));
    const lo = edges[i],
      hi = edges[i + 1],
      mid = (lo + hi) / 2;
    const values = new Map<string, number>();
    for (const [pool, outputs] of pools) {
      let sum = 0;
      for (const o of outputs) {
        const name = outputName(o, st, o.vanilla ? undefined : o.min + mid * (o.max - o.min));
        const value = payout(name);
        if (value == null) {
          sum = NaN;
          break;
        }
        sum += value;
      }
      if (outputs.length && Number.isFinite(sum)) values.set(pool, sum / outputs.length / n);
    }
    const ranked = rows
      .filter((x) => values.has(x.src.pool))
      .map((x) => ({
        x,
        w: wear(x),
        score: values.get(x.src.pool)! - price(x),
      }))
      .sort((a, b) => b.score - a.score || a.w - b.w);
    if (ranked.length < n) continue;
    // Keep wear extremes and low-cost float fillers even in very large portfolios.
    const candidates = new Set(ranked.slice(0, 96));
    if (ranked.length > 96) {
      const byWear = ranked.slice().sort((a, b) => a.w - b.w);
      for (const r of [...byWear.slice(0, n), ...byWear.slice(-n)]) candidates.add(r);
      const bins = new Set<number>();
      for (const r of ranked) {
        const bin = Math.floor(r.w * 32);
        if (!bins.has(bin)) {
          candidates.add(r);
          bins.add(bin);
        }
      }
    }
    // A descending count prevents reusing an asset. Bucket the running wear
    // sum only to bound the number of paths, never to determine the output.
    type Path = { score: number; sum: number; picks: Picked[] };
    const dp = Array.from({ length: n + 1 }, () => new Map<number, Path>());
    dp[0].set(0, { score: 0, sum: 0, picks: [] });
    for (const r of candidates)
      for (let k = n; k > 0; k--) {
        for (const prev of dp[k - 1].values()) {
          const sum = prev.sum + r.w;
          if (sum > hi * n + 1e-8 || sum + (n - k) < lo * n - 1e-8) continue;
          const bucket = Math.round(sum * 64);
          const score = prev.score + r.score;
          const prior = dp[k].get(bucket);
          if (!prior || prior.score < score) dp[k].set(bucket, { sum, score, picks: [...prev.picks, r.x] });
        }
      }
    const paths = [...dp[n].values()].sort((a, b) => b.score - a.score);
    for (const path of paths) yield path.picks;
    const best =
      paths.find((p) => p.sum / n >= lo && p.sum / n < hi)?.picks ?? ranked.slice(0, n).map((r) => r.x);
    yield best;
    seeds.push({ picks: best, ranked: [...candidates].map((r) => r.x) });
  }
  // Also examine close alternatives, including swaps crossing a wear boundary.
  for (const { picks, ranked } of seeds)
    for (const x of ranked) {
      if (picks.includes(x)) continue;
      for (let i = 0; i < n; i++) yield picks.map((p, j) => (j === i ? x : p));
    }
}

export function findTrades(
  { rows, index, prices, fees, deep = false, exits, seeds, onlySeeds }: SearchData,
  progress?: (checked: number) => void,
  seen = new Set<string>(),
  limit = 60000
) {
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
  const extra: Generator<Picked[]>[] = [];
  const outputs = new Map<string, number | undefined>();
  function payout(name: string) {
    if (exits) return exits[name]?.net;
    if (!outputs.has(name)) outputs.set(name, outcomePrice(prices[name], fees, name));
    return outputs.get(name);
  }
  for (const group of groups.values()) {
    if (group.length < size(group[0])) continue;
    if (!small(group.length, size(group[0]), deep ? 20000 : 1500)) limited = true;
    if (deep && !small(group.length, size(group[0])))
      extra.push(deepSuggestions(group, index, price, payout));
    streams.push(suggestions(group, price));
  }
  const matches: Match[] = [];
  // Round-robin so that a large grade cannot crowd out every other grade.
  let attempts = 0;
  // Complete the same quick pass first. Deep Scan can only add to its results.
  function scan(streams: Generator<Picked[]>[], max: number, attemptLimit: number) {
    while (streams.length && checked < max && attempts < attemptLimit) {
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
      if (checked % 2000 === 0) progress?.(checked);
      const cost = batch.reduce((sum, x) => sum + Math.round(price(x) * 1000), 0) / 1000;
      let gain = 0,
        fee = 0,
        chance = 0,
        loss = 0,
        worst = Infinity;
      for (const o of outcomes) {
        const net = payout(o.name);
        if (net == null) {
          missing++;
          gain = NaN;
          break;
        }
        const delta = net - cost;
        worst = Math.min(worst, delta);
        gain += delta * o.chance;
        fee += ((exits ? exits[o.name].gross : prices[o.name]) - net) * o.chance;
        if (delta > 1e-10) chance += o.chance;
        if (delta < -1e-10) loss += o.chance;
      }
      // Suppress floating point noise on break-even trades.
      if (gain > 1e-9)
        matches.push({
          ids: batch.map((x) => x.item.id),
          gain,
          chance: Math.min(1, chance),
          cost,
          worst,
          loss: Math.min(1, loss),
          fee,
        });
    }
  }
  // Re-evaluate the single-market selections under the new exit prices before
  // searching. A different wear heuristic must not lose those combinations.
  if (seeds?.length) {
    const byId = new Map(rows.map((x) => [x.item.id, x]));
    function* seedRows() {
      for (const list of seeds!) {
        const batch = list.flatMap((id) => byId.get(id) ?? []);
        if (batch.length === list.length && batch.every((x) => valid(price(x)))) yield batch;
      }
    }
    scan([seedRows()], limit, 150000);
  }
  if (!onlySeeds) {
    scan(streams, Math.min(12000, limit), 30000);
    if (deep) scan(extra, limit, 150000);
  }
  matches.sort((a, b) => b.gain - a.gain || b.chance - a.chance || a.cost - b.cost);
  return { matches, checked, missing, unpriced, limited: limited || !!streams.length || !!extra.length };
}
export type SearchResult = ReturnType<typeof findTrades>;
