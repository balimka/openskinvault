import { group, type Item } from './model.ts';

export type ListingDraft = {
  items: Item[];
  prices: Record<string, string>;
  quantities: Record<string, string>;
};

export function validQuantity(value: string, maximum: number) {
  const n = Number(value);
  return value !== '' && Number.isInteger(n) && n >= 0 && n <= maximum;
}

// A draft may shrink on refresh, but never add newly acquired or previously removed copies.
export function reconcileListings(draft: ListingDraft, inventory: Item[]): ListingDraft {
  const live = new Map(inventory.map(item => [item.id, item]));
  const items = draft.items.filter(item => {
    const current = live.get(item.id);
    return current && item.marketName === current.marketName && !!item.multiSell === !!current.multiSell;
  });
  if (items.length === draft.items.length) return draft;

  const remaining = new Set(items.map(item => item.id));
  const prices = { ...draft.prices };
  const quantities = { ...draft.quantities };
  for (const copies of group(draft.items.filter(item => item.multiSell && item.marketName))) {
    const first = copies.find(item => remaining.has(item.id));
    if (!first) continue;
    const old = copies[0].id;
    if (prices[old] !== undefined) prices[first.id] = prices[old];
    const value = quantities[old];
    if (value === undefined) continue;
    // Review sends the first n copies. Do not silently substitute another copy if one disappears.
    quantities[first.id] = validQuantity(value, copies.length)
      ? String(copies.slice(0, Number(value)).filter(item => remaining.has(item.id)).length)
      : value;
  }
  return { items, prices, quantities };
}
