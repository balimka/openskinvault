import type { TradeIndex, TradeItem } from './trade';
export type Item = {
  id: string;
  name: string;
  marketName?: string;
  multiSell?: boolean;
  image?: string;
  category?: string;
  trade?: TradeItem;
  float?: number;
  seed?: number;
  rarity?: string;
  rarityColor?: string;
  tradableAfter?: number;
  collection?: string;
  stickers?: { name: string; slot: number; wear?: number }[];
  keyDef?: number;
  container?: { type: string; keyDef: number; keyName?: string };
  loadout?: { type: string; teams: number[]; slots: number[] };
  equipped?: { team: number; slot: number }[];
};
export type Unit = { id: string; name: string; count: number; loaded: boolean; items: Item[] };
export const marketNames = { steam: 'Steam', csfloat: 'CSFloat', buff163: 'BUFF163' } as const;
export type Market = keyof typeof marketNames;
export type SteamSource = 'sales' | 'listings';
type SalesPeriod = '24h' | '7d' | '30d' | '90d';
export const marketIds = Object.keys(marketNames) as Market[];
export type Coverage = { priced: number; quantity: number };
export type Quote = {
  priced?: number;
  quantity?: number;
  sourceAt?: number;
  value: number;
  at: number;
  unavailable?: boolean;
  estimated?: boolean;
  salesPeriod?: SalesPeriod;
};
export type Catalog = {
  fetched?: number;
  prices: Record<string, number>;
  at: number;
  expires: number;
  fallback?: Record<string, SalesPeriod>;
};
export type PriceSync = {
  nextAt?: number;
  gapMs?: number;
  pauseReason?: string;
  waiting: string[];
  unavailable: string[];
  done: number;
  current?: string;
  remainingMs?: number;
  retryAt?: number;
};
export type PricePatch = {
  account: string;
  at: number;
  name?: string;
  quote?: Quote;
  balances: (Quote & { unit: string })[];
};
export type State = {
  status: 'offline' | 'connecting' | 'paused' | 'connected' | 'error';
  message?: string;
  qr?: string;
  account?: { id: string; name: string; avatar?: string };
  preparing?: { name?: string; read?: number; total?: number };
  units: Unit[];
  items: Item[];
  prices: Record<string, Quote>;
  estimates?: Catalog | null;
  steamSource?: SteamSource;
  markets?: Partial<Record<'csfloat' | 'buff163', Catalog | null>>;
  marketHistory?: Partial<Record<'csfloat' | 'buff163', Record<string, Quote[]>>>;
  priceSync?: PriceSync;
  history: Record<string, Quote[]>;
  retryAt?: number;
  startup: boolean;
  canStartup: boolean;
  remembered: boolean;
  valuationAge?: number;
};
export type Direction = 'in' | 'out';
export type AppUpdate = {
  version: string;
  status:
    | 'disabled'
    | 'idle'
    | 'checking'
    | 'current'
    | 'available'
    | 'downloading'
    | 'ready'
    | 'installing'
    | 'error';
  next?: string;
  checkedAt?: number;
  percent?: number;
  notes?: string;
  message?: string;
};
export type InventoryAction =
  | { type: 'rename'; id: string; name: string }
  | { type: 'equip'; id: string; team: number; slot: number }
  | { type: 'open'; id: string; key?: string }
  | { type: 'batch'; unit: string; ids: string[]; direction: Direction };
export interface Vault {
  reviewListings(owner: string, rows: { id: string; name: string }[]): Promise<void>;
  manage(account: string, action: InventoryAction): Promise<{ message: string; done?: number }>;
  onBatch(callback: (done: number, total: number) => void): () => void;
  stopBatch(): Promise<void>;
  saveCsv(content: string): Promise<boolean>;
  platform: 'win32' | 'darwin' | 'linux';
  onPrices(callback: (sync?: PriceSync, patch?: PricePatch) => void): () => void;
  getUpdate(): Promise<AppUpdate>;
  onUpdate(callback: (info: AppUpdate) => void): () => void;
  checkUpdate(): Promise<void>;
  downloadUpdate(): Promise<void>;
  installUpdate(): Promise<void>;
  getState(): Promise<State>;
  onState(callback: (s: State) => void): () => void;
  login(remember: boolean): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
  prioritize(names: string[]): Promise<void>;
  tradeCatalog(): Promise<TradeIndex>;
  tradePrices(market: Market, names: string[]): Promise<Catalog | undefined>;
  craft(
    account: string,
    ids: string[],
    catalogAt: number
  ): Promise<{ cancelled: true } | { cancelled?: false; id: string; name?: string }>;
  move(unit: string, item: string, direction: Direction): Promise<void>;
  setStartup(enabled: boolean): Promise<void>;
  setSteamSource(source: SteamSource): Promise<void>;
}
declare global {
  interface Window {
    vault?: Vault;
  }
}
export const empty: State = {
  status: 'offline',
  units: [],
  items: [],
  prices: {},
  history: {},
  startup: false,
  canStartup: false,
  remembered: false,
};
export const DAY = 86400000;
export function applyPrices(state: State, sync?: PriceSync, patch?: PricePatch): State {
  if (patch && (state.account?.id !== patch.account || state.status !== 'connected')) return state;
  const next = { ...state, priceSync: sync, retryAt: sync?.retryAt };
  if (!patch) return next;
  if (patch.name && patch.quote) next.prices = { ...state.prices, [patch.name]: patch.quote };
  if (patch.balances.length) {
    next.history = { ...state.history };
    for (const { unit, at, value } of patch.balances) {
      const points = state.history[unit] || [];
      const from = points.findIndex((p) => p.at >= patch.at - 32 * DAY);
      const until = points.findLastIndex((p) => p.at < at) + 1;
      next.history[unit] = [...(from < 0 ? [] : points.slice(from, until)), { at, value }];
    }
  }
  return next;
}
export const ranges = [1, 7, 30] as const;
const fmt = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
export const euro = (v?: number) => (v === undefined ? '—' : fmt.format(v));
export const valuation = (amount?: number, estimated?: boolean) =>
  (estimated && amount !== undefined ? '≈ ' : '') + euro(amount);
export const count = (v: number) => v.toLocaleString('en-US');
export const timestamp = (v: number) =>
  new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const key = (i: Item) => i.marketName || i.name;
export function priceSum(items: Item[], prices: State['prices'], quantity = items.length) {
  let cents = 0,
    priced = 0,
    estimated = false;
  for (const item of items) {
    const q = item.marketName && prices[item.marketName];
    if (!q || !Number.isFinite(q.value)) continue;
    priced++;
    cents += Math.round(q.value * 100);
    if (q.estimated) estimated = true;
  }
  return {
    value: priced || !quantity ? cents / 100 : undefined,
    priced,
    quantity,
    estimated,
    partial: priced < quantity,
  };
}
export function delta(
  points: Quote[],
  days: number,
  current: number | undefined,
  now: number,
  coverage?: Coverage
) {
  const cutoff = now - days * DAY;
  const base = points.findLast((p) => p.at <= cutoff);
  if (!base || cutoff - base.at > Math.min((days * DAY) / 6, DAY) || current === undefined) return;
  if (
    coverage &&
    base.priced !== undefined &&
    base.quantity !== undefined &&
    (coverage.priced < coverage.quantity || base.priced < base.quantity) &&
    (coverage.priced !== base.priced || coverage.quantity !== base.quantity)
  )
    return;
  const diff = current - base.value;
  return { diff, percent: base.value ? (diff * 100) / base.value : undefined };
}
export function summarize(s: State, now: number, market: Market = 'steam') {
  const sales = s.steamSource === 'sales';
  // Keep the source maps separate. A confirmed Steam quote wins even if
  // the public snapshot finishes downloading after the direct request.
  const prices: State['prices'] = sales
    ? {}
    : Object.fromEntries(
        Object.entries(s.prices).filter(
          ([, q]) => !q.unavailable && q.at <= now && now - q.at < (s.valuationAge ?? 900000)
        )
      );
  const estimates = s.estimates;
  let estimateCount = 0;
  if (estimates && now < estimates.expires) {
    for (const [name, amount] of Object.entries(estimates.prices)) {
      if (Object.hasOwn(prices, name) || !Number.isFinite(amount) || amount <= 0) continue;
      Object.defineProperty(prices, name, {
        value: {
          value: amount,
          at: estimates.at,
          estimated: true,
          salesPeriod: estimates.fallback?.[name] ?? '24h',
        },
        enumerable: true,
      });
      estimateCount++;
    }
  }
  function catalogPrices(name: 'csfloat' | 'buff163'): State['prices'] {
    const feed = s.markets?.[name];
    if (!feed || now >= feed.expires) return {};
    return Object.fromEntries(
      Object.entries(feed.prices)
        .filter(([, v]) => Number.isFinite(v) && v > 0)
        .map(([n, value]) => [n, { value, at: feed.at }])
    );
  }
  const books = { steam: prices, csfloat: catalogPrices('csfloat'), buff163: catalogPrices('buff163') };
  const isSteam = market === 'steam';
  const displayPrices =
    isSteam && !sales ? (estimateCount ? { ...s.prices, ...prices } : s.prices) : books[market];
  const history = isSteam ? s.history : s.marketHistory?.[market] ?? {};
  const waiting = new Set(isSteam ? s.priceSync?.waiting : []);
  const sum = (items: Item[], quantity = items.length, loaded = true) => {
    const result = priceSum(items, books[market], quantity);
    if (!loaded || (isSteam && !sales && result.partial)) result.value = undefined;
    return result;
  };
  const rows = s.units.map((unit) => ({
    ...unit,
    sales,
    ...sum(unit.items, unit.count, unit.loaded && unit.count === unit.items.length),
    pricing: waiting.size > 0 && unit.items.some((i) => i.marketName && waiting.has(i.marketName)),
    pricingPaused: !!s.priceSync?.retryAt,
    series: history[unit.id] || [],
  }));
  const stored = s.units.flatMap((u) => u.items);
  const overall = sum(
    stored,
    rows.reduce((n, u) => n + u.count, 0),
    rows.every((u) => u.loaded && u.count === u.items.length)
  );
  const inventory = sum(s.items);
  return {
    rows,
    overall,
    inventory,
    stored,
    history,
    books,
    displayPrices,
    usablePrices: prices,
    total: overall.value,
    quantity: overall.quantity,
    totalEstimated: overall.estimated,
    inventoryValue: inventory.value,
    inventoryEstimated: inventory.estimated,
    estimateCount,
  };
}
export type Row = ReturnType<typeof summarize>['rows'][number];
export function group(items: Item[]) {
  const map = new Map<string, Item[]>();
  for (const i of items) {
    const k = key(i);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(i);
  }
  return Array.from(map.values());
}
export function category(i: Item) {
  const n = (i.category + ' ' + i.name).toLowerCase();
  if (/capsule/.test(n)) return 'Capsules';
  if (/sticker|patch/.test(n)) return 'Stickers';
  if (/case|crate|package|container/.test(n)) return 'Cases';
  if (/skin|rifle|pistol|knife|glove|\|/.test(n)) return 'Skins';
  return 'Other';
}
