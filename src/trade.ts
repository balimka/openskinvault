import type { Item, State } from './model';
export type TradeItem = {
  key: string;
  wear: number;
  quality: number;
  rarity: number;
  st: boolean;
  extras: boolean;
};
type Finish = { name: string; min: number; max: number; st: boolean };
type Input = Finish & { tier: number; rarity: string; collection: string; pool: string };
type Output = Finish & { vanilla?: boolean };
export type TradeIndex = {
  excluded?: number;
  inputs: Record<string, Input>;
  pools: Record<string, Output[]>;
  at: number;
};
export type Picked = { item: Item; trade: TradeItem; src: Input; unit?: string; location: string };
export type Outcome = { name: string; float?: number; chance: number };
export function candidates(state: State, index: TradeIndex) {
  const choices: Picked[] = [];
  function add(item: Item, location: string, unit?: string) {
    const t = item.trade;
    if (!t) return;
    const src = index.inputs[t.key];
    if (
      !src ||
      src.tier + 1 !== t.rarity ||
      !item.name.includes(src.name) ||
      !(src.min < src.max && t.wear >= src.min - 1e-6 && t.wear <= src.max + 1e-6) ||
      (t.st && (!src.st || !index.pools[src.pool]?.some((x) => x.st)))
    )
      return;
    choices.push({ trade: t, src, item, location, unit });
  }
  for (const item of state.items) add(item, 'Inventory');
  for (const unit of state.units)
    if (unit.loaded) for (const item of unit.items) add(item, unit.name, unit.id);
  return choices;
}
export function fits(a: Picked, b: Picked) {
  return a.src.tier === b.src.tier && a.trade.st === b.trade.st;
}
export function size(a: Picked) {
  return a.src.tier === 5 ? 5 : 10;
}
function exterior(f: number) {
  return f < 0.07
    ? 'Factory New'
    : f < 0.15
    ? 'Minimal Wear'
    : f < 0.38
    ? 'Field-Tested'
    : f < 0.45
    ? 'Well-Worn'
    : 'Battle-Scarred';
}
export function outputName(o: Output, st: boolean, float?: number) {
  const star = o.name.startsWith('★ ') ? '★ ' : '';
  return star + (st ? 'StatTrak™ ' : '') + o.name.slice(star.length) +
    (float === undefined ? '' : ' (' + exterior(float) + ')');
}

// All market names reachable by this pool, independent of the final average float.
export function poolNames(index: TradeIndex, { src, trade }: Picked) {
  const names = new Set<string>();
  for (const o of index.pools[src.pool] ?? []) {
    if (trade.st && !o.st) continue;
    if (o.vanilla) names.add(outputName(o, trade.st));
    else for (const f of [o.min, 0.07, 0.15, 0.38, 0.45, o.max])
      if (f >= o.min && f <= o.max) names.add(outputName(o, trade.st, f));
  }
  return names;
}

export function forecast(items: Picked[], index: TradeIndex): Outcome[] {
  const first = items[0];
  if (
    !first ||
    items.length !== size(first) ||
    new Set(items.map((x) => x.item.id)).size !== items.length ||
    !items.every((x) => fits(first, x))
  )
    return [];
  let average = 0;
  const counts = new Map<string, number>();
  for (const { src, trade } of items) {
    if (!(src.min < src.max && trade.wear >= src.min - 1e-6 && trade.wear <= src.max + 1e-6)) return [];
    average += Math.min(1, Math.max(0, (trade.wear - src.min) / (src.max - src.min)));
    counts.set(src.pool, (counts.get(src.pool) ?? 0) + 1);
  }
  average /= items.length;
  const results = new Map<string, Outcome>();
  for (const [pool, n] of counts) {
    const outputs = index.pools[pool]?.filter((x) => !first.trade.st || x.st);
    if (!outputs?.length) return [];
    for (const o of outputs) {
      const float = o.vanilla ? undefined : o.min + average * (o.max - o.min);
      const name = outputName(o, first.trade.st, float);
      const chance = (results.get(name)?.chance ?? 0) + n / items.length / outputs.length;
      results.set(name, { name, float, chance });
    }
  }
  return [...results.values()].sort((a, b) => b.chance - a.chance || a.name.localeCompare(b.name));
}
export function valueContract(costs: (number | undefined)[], outcomes: (Outcome & { price?: number })[]) {
  const cost =
    costs.length && costs.every((x) => x != null)
      ? costs.reduce<number>((s, x) => s + Math.round(x! * 1000), 0) / 1000
      : undefined;
  const expected =
    outcomes.length && outcomes.every((x) => x.price != null)
      ? outcomes.reduce((s, x) => s + x.price! * x.chance, 0)
      : undefined;
  const gain = cost != null && expected != null ? expected - cost : undefined;
  return { cost, expected, gain };
}
