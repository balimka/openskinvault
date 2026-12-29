import {
  bestExits,
  type ExitBook,
  type MarketSheet,
  findTrades,
  selectMatches,
  type Match,
  type SearchData,
  type SearchResult,
} from './finder.ts';

const total = (list: Match[]) => list.reduce((sum, m) => sum + m.gain, 0);

// Contracts sharing an asset are connected. Separate components can be optimized
// independently, without storing a quadratic conflict matrix.
function components(matches: Match[]) {
  const parent = matches.map((_, i) => i);
  const owner = new Map<string, number>();
  function root(i: number) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  matches.forEach((m, i) => {
    for (const id of m.ids) {
      const first = owner.get(id);
      if (first === undefined) owner.set(id, i);
      else parent[root(i)] = root(first);
    }
  });
  const groups = new Map<number, Match[]>();
  matches.forEach((m, i) => {
    const key = root(i);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(m);
  });
  return groups.values();
}

// Maximum weight set packing. A deterministic work budget bounds large searches.
// All comparisons use unrounded net EV. Steam asset IDs stay strings.
export function optimizePortfolio(matches: Match[], budget = 20000000) {
  const selected: Match[] = [];
  let limited = false;
  const ranked = matches.slice().sort((a, b) => b.gain - a.gain);
  for (const group of components(ranked)) {
    if (group.length === 1) {
      selected.push(group[0]);
      continue;
    }
    let best = selectMatches(group, 0, 'gain', true);
    let value = total(best);
    const ids = new Map<string, number>();
    const frequency: number[] = [];
    const assets = group.map((m) =>
      m.ids.map((id) => {
        if (!ids.has(id)) {
          ids.set(id, ids.size);
          frequency.push(0);
        }
        const k = ids.get(id)!;
        frequency[k]++;
        return k;
      })
    );
    // Assign each row to its most contested asset. At most one row in
    // each such bucket can be taken, giving an upper bound on any suffix.
    const bucket = assets.map((a) => a.reduce((x, y) => (frequency[x] >= frequency[y] ? x : y)));
    const prices = new Float64Array(ids.size);
    const blocked = new Uint8Array(ids.size);
    const path: Match[] = [];
    function visit(rows: number[], gain: number) {
      if (gain > value) {
        best = path.slice();
        value = gain;
      }
      if (!rows.length) return;
      if (path.length >= 80 || (budget -= rows.length) < 0) {
        limited = true;
        return;
      }
      const bound = new Float64Array(rows.length);
      let upper = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i],
          key = bucket[r];
        upper += group[r].gain - prices[key];
        prices[key] = group[r].gain;
        bound[i] = upper;
      }
      for (const r of rows) prices[bucket[r]] = 0;
      for (let i = 0; i < rows.length; i++) {
        if (gain + bound[i] <= value + 1e-10) break;
        if ((budget -= rows.length - i) < 0) {
          limited = true;
          return;
        }
        const r = rows[i];
        const next: number[] = [];
        for (const id of assets[r]) blocked[id] = 1;
        outer: for (let j = i + 1; j < rows.length; j++) {
          const candidate = rows[j];
          for (const id of assets[candidate]) if (blocked[id]) continue outer;
          next.push(candidate);
        }
        for (const id of assets[r]) blocked[id] = 0;
        path.push(group[r]);
        visit(next, gain + group[r].gain);
        path.pop();
        if (budget < 0) return;
      }
    }
    visit(
      group.map((_, i) => i),
      0
    );
    selected.push(...best);
  }
  return { selected: selected.sort((a, b) => b.gain - a.gain), limited };
}

export type Strategy = 'profit' | 'roi' | 'risk';
type Plans = Record<Strategy, Match[]>;
export type PortfolioResult = SearchResult & {
  portfolio?: { baseline: number; candidates: number; limited: boolean; plans: Plans };
  cross?: { exits: ExitBook; single: Plans; sources: string[] };
};

// Portfolio ROI is the cost-weighted average of contract ROIs. Only the
// highest ratio and its ties can maximize it. Minimize the probability of
// ANY losing contract: adding a risky contract cannot reduce this probability.
// Among equal objectives prefer the largest combined profit.
export function alternatives(rows: Match[]) {
  if (!rows.length) return { roi: [], risk: [], limited: false };
  let max = -Infinity,
    min = Infinity;
  for (const m of rows) {
    max = Math.max(max, m.gain / m.cost);
    min = Math.min(min, m.loss);
  }
  const roi = optimizePortfolio(rows.filter((m) => max - m.gain / m.cost < 1e-10));
  const safest = rows.filter((m) => m.loss - min < 1e-10);
  const risk =
    min === 0
      ? optimizePortfolio(safest.filter((m) => m.loss === 0))
      : { selected: [safest.reduce((a, b) => (a.gain >= b.gain ? a : b))], limited: false };
  return { roi: roi.selected, risk: risk.selected, limited: roi.limited || risk.limited };
}

export function scanPortfolio(
  input: SearchData,
  minimum: number,
  progress?: (n: number) => void
): PortfolioResult {
  const seen = new Set<string>();
  const result = findTrades({ ...input, deep: true }, progress, seen);
  const eligible = selectMatches(result.matches, minimum, 'gain', false);
  const baseline = total(selectMatches(eligible, 0, 'gain', true));
  let { selected, limited } = optimizePortfolio(eligible);
  let candidates = result.matches.length;

  // Deep Scan favors high-value inputs. Remove the current portfolio and
  // scan unused assets for additional candidates under the same price snapshot.
  for (let pass = 0; pass < 2 && result.limited && selected.length && result.checked < 60000; pass++) {
    const used = new Set(selected.flatMap((m) => m.ids));
    const rows = input.rows.filter((x) => !used.has(x.item.id));
    if (rows.length < 5) break;
    const extra = findTrades(
      { ...input, seeds: undefined, rows, deep: true },
      (n) => progress?.(result.checked + n),
      seen,
      60000 - result.checked
    );
    result.checked += extra.checked;
    result.missing += extra.missing;
    candidates += extra.matches.length;
    const additions = selectMatches(extra.matches, minimum, 'gain', false);
    if (!additions.length) break;
    // Keep an attainable improvement even if the expanded search hits its budget.
    selected.push(...selectMatches(additions, 0, 'gain', true));
    eligible.push(...additions);
    const improved = optimizePortfolio(eligible);
    if (total(improved.selected) > total(selected)) selected = improved.selected;
    limited = improved.limited;
  }
  const other = alternatives(eligible);
  // Under a work limit, retain feasible plans we already know how to achieve.
  if (limited) {
    const known = new Set(input.seeds?.map((ids) => ids.slice().sort().join(',')));
    const seeded = eligible.filter((m) => known.has(m.ids.slice().sort().join(',')));
    for (const plan of [
      selectMatches(eligible, 0, 'gain', true),
      selectMatches(seeded, 0, 'gain', true),
      other.roi,
      other.risk,
    ]) {
      if (total(plan) > total(selected)) selected = plan;
    }
  }
  const plans = { profit: selected.sort((a, b) => b.gain - a.gain), roi: other.roi, risk: other.risk };
  return {
    ...result,
    matches: plans.profit,
    portfolio: { baseline, candidates, limited: limited || other.limited, plans },
  };
}

export function scanAcross(
  input: SearchData,
  sheets: MarketSheet[],
  minimum: number,
  progress?: (n: number) => void
): PortfolioResult {
  const single = scanPortfolio(input, minimum).portfolio!.plans;
  const exits = bestExits(sheets);
  const seeds = Object.values(single).flatMap((rows) => rows.map((m) => m.ids));
  const result = scanPortfolio({ ...input, seeds, exits }, minimum, progress);
  return { ...result, cross: { exits, single, sources: sheets.map((s) => s.fees.market) } };
}
