import { highQuotes, adjustment } from '../electron/valuation.mjs';
import { marketIds, type Item, type Market, type State } from './model.ts';

type Books = Record<Market, State['prices']>;
export type SalesSnapshot = { at: number; sales: Record<string, { median: number; volume: number }> };
type HighPrice = { market: Market; price: number; median: number; ratio: number };
export type PriceWarnings = Map<string, HighPrice[]>;

// Books already exclude expired quotes. Compare each market with independent
// peers only. Work in EUR cents and retain half cents until after aggregation.
export function highPrices(books: Books, items: Item[]): PriceWarnings {
  const result: PriceWarnings = new Map();
  for (const name of new Set(items.map(item => item.marketName))) {
    if (!name) continue;
    const prices: Partial<Record<Market, number>> = {};
    for (const market of marketIds) {
      const q = books[market][name];
      if (q && !q.unavailable) prices[market] = q.value;
    }
    const warnings = highQuotes(prices);
    if (warnings.length) result.set(name, warnings);
  }
  return result;
}

// Keep original quotes intact, including timestamps and the Steam listing source.
export function realisticPrices(warnings: PriceWarnings, snapshot: SalesSnapshot | undefined, now: number) {
  const result = new Map<string, Map<Market, { value: number; volume?: number }>>();
  for (const [name, flags] of warnings) {
    const prices = new Map<Market, { value: number; volume?: number }>();
    for (const flag of flags) {
      prices.set(flag.market, adjustment(flag, name, snapshot, now));
    }
    result.set(name, prices);
  }
  return result;
}

export function compareValues(items: Item[], books: Books, shared: boolean, adjustments?: ReturnType<typeof realisticPrices>) {
  const sums = marketIds.map(() => ({ cents: 0, mills: 0, adjusted: 0, qty: 0, estimated: false }));
  for (const { marketName: name } of items) {
    if (!name) continue;
    if (shared && !marketIds.every(market => books[market][name]?.value > 0)) continue;
    const corrections = adjustments?.get(name);
    marketIds.forEach((market, i) => {
      const q = books[market][name];
      if (!Number.isFinite(q?.value) || q.value <= 0) return;
      const sum = sums[i];
      const cents = Math.round(q.value * 100);
      sum.cents += cents;
      sum.qty++;
      if (q.estimated) sum.estimated = true;
      const corrected = corrections?.get(market);
      // Aggregate in thousandths so a half-cent median isn't rounded per copy.
      sum.mills += corrected ? Math.round(corrected.value * 1000) : cents * 10;
      if (corrected) sum.adjusted++;
    });
  }
  return sums;
}

export function priceImpacts(items: Item[], warnings: PriceWarnings, sharedBooks?: Books) {
  const counts = new Map<string, number>();
  for (const { marketName: name } of items) {
    if (!name || !warnings.has(name)) continue;
    if (sharedBooks && !marketIds.every(market => sharedBooks[market][name]?.value > 0)) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].flatMap(([name, quantity]) =>
    warnings.get(name)!.map(warning => ({
      ...warning, name, quantity,
      excess: Math.round((warning.price - warning.median) * 200) * quantity / 200,
    }))
  ).sort((a, b) => b.excess - a.excess);
}
