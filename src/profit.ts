import type { Item, State } from './model';

export type Costs = Record<string, number>;
export const SCALE = 1_000_000;

export function parsePurchase(text: string, rate: number) {
  const clean = text.trim().replace(',', '.');
  if (!/^(?:\d{1,12}(?:\.\d{1,2})?|\.\d{1,2})$/.test(clean) || !Number.isFinite(rate) || rate <= 0) return;
  const micros = Math.round(Number(clean) * SCALE / rate);
  if (!Number.isSafeInteger(micros) || micros > 10_000_000_000_000) return;
  return micros;
}

export function profit(items: Item[], costs: Costs, prices: State['prices']) {
  let tracked = 0, matched = 0, paid = 0, value = 0, estimated = false;
  for (const item of items) {
    if (!Object.hasOwn(costs, item.id)) continue;
    tracked++;
    const quote = item.marketName && prices[item.marketName];
    if (!quote || quote.unavailable || !Number.isFinite(quote.value) || quote.value < 0) continue;
    matched++;
    paid += costs[item.id];
    value += Math.round(quote.value * 100) * (SCALE / 100);
    estimated ||= !!quote.estimated;
  }
  return {
    tracked, matched, estimated,
    cost: matched ? paid / SCALE : undefined,
    value: matched ? value / SCALE : undefined,
    difference: matched ? (value - paid) / SCALE : undefined,
    percent: matched && paid > 0 ? (value - paid) * 100 / paid : undefined,
  };
}
