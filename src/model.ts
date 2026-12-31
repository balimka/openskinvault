import type { TradeIndex, TradeItem } from './trade';
import { highPrices, realisticPrices, type SalesSnapshot } from './priceOutliers.ts';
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
export const marketNames = {
  steam: 'Steam', csfloat: 'CSFloat', buff163: 'BUFF163', skinport: 'Skinport', csmoney: 'CS.MONEY',
} as const;
export type Market = keyof typeof marketNames;
export type ComparisonMarket = Exclude<Market, 'steam'>;
export type SteamSource = 'hybrid' | 'sales' | 'listings';
export type AlertTarget = {
  name: string;
  source: ComparisonMarket | SteamSource;
  side: 'above' | 'below';
  target: number;
};
export type PriceAlert = AlertTarget & { id: number; enabled: boolean; firedAt: number | null };
export type AlertRequest =
  | ({ action: 'add' } & AlertTarget)
  | { action: 'enable'; id: number; enabled: boolean }
  | { action: 'remove'; id: number };
type SalesPeriod = '24h' | '7d' | '30d' | '90d';
export const marketIds = Object.keys(marketNames) as Market[];
export const comparisonMarkets = marketIds.filter((id): id is ComparisonMarket => id !== 'steam');
export type Coverage = { priced: number; quantity: number };
export type Quote = {
  original?: number;
  adjusted?: number;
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
  eurPerUnit?: number;
  nativeCents?: Record<string, number>;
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
  inventoryMode?: 'live' | 'cached' | 'syncing';
  inventoryAt?: number;
  needsSync?: boolean;
  cacheError?: boolean;
  qr?: string;
  account?: { id: string; name: string; avatar?: string; walletCurrency?: string };
  profiles?: { id: string; name: string }[];
  selectedProfile?: string | null;
  preparing?: { name?: string; read?: number; total?: number };
  units: Unit[];
  items: Item[];
  prices: Record<string, Quote>;
  estimates?: Catalog | null;
  steamSource?: SteamSource;
  priceAlerts?: PriceAlert[];
  markets?: Partial<Record<ComparisonMarket, Catalog | null>>;
  marketHistory?: Partial<Record<ComparisonMarket, Record<string, Quote[]>>>;
  realisticHistory?: Partial<Record<Market, Record<string, Quote[]>>>;
  skinportSales?: SalesSnapshot | null;
  priceSync?: PriceSync;
  history: Record<string, Quote[]>;
  retryAt?: number;
  startup: boolean;
  canStartup: boolean;
  remembered: boolean;
  valuationAge?: number;
};
export type Direction = 'in' | 'out';
export type TradeEntry = { seq: number; confirmed: number; inputs: Item[]; output: Item };
export type AppUpdate = {
  version: string;
  automatic?: boolean;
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
  | { type: 'batch'; unit: string; destination: string; ids: string[]; direction: 'between' }
  | { type: 'batch'; unit: string; ids: string[]; direction: Direction };
export interface Vault {
  setLanguage(language: import('./localization').Language): Promise<void>;
  exchangeRates(): Promise<import('./currency').ExchangeRates | undefined>;

  listingPrice(owner: string, id: string, code: string): Promise<{ cents?: number; retryAt?: number; cancelled?: boolean }>;
  cancelListingPrice(): Promise<void>;
  reviewListings(owner: string, rows: { id: string; name: string }[], target: 'embedded' | 'external'):
    Promise<'external' | 'closed' | 'cancelled' | 'failed'>;
  closeMarket(): Promise<void>;
  fitMarket(sidebar: boolean): Promise<void>;
  copyMarketPrice(value: string, currency: string): Promise<boolean>;
  onMarketStatus(callback: (host: string, loading: boolean) => void): () => void;
  manage(account: string, action: InventoryAction): Promise<{ message: string; done?: number }>;
  onBatch(callback: (done: number, total: number) => void): () => void;
  stopBatch(): Promise<void>;
  saveCsv(content: string): Promise<boolean>;
  platform: 'win32' | 'darwin' | 'linux';
  onPrices(callback: (sync?: PriceSync, patch?: PricePatch) => void): () => void;
  getUpdate(): Promise<AppUpdate>;
  setAutomaticDownloads(enabled: boolean): Promise<void>;
  onUpdate(callback: (info: AppUpdate) => void): () => void;
  checkUpdate(): Promise<void>;
  downloadUpdate(): Promise<void>;
  installUpdate(): Promise<void>;
  getState(): Promise<State>;
  onState(callback: (s: State) => void): () => void;
  login(remember: boolean): Promise<void>;
  logout(): Promise<void>;
  switchProfile(owner: string | null, id: string | null): Promise<void>;
  forgetProfile(id: string): Promise<void>;
  costs(owner: string): Promise<Record<string, number>>;
  saveCost(owner: string, ids: string[], micros: number | null): Promise<void>;
  historyFile(owner: string, restore: boolean): Promise<{ saved?: boolean; added?: number } | undefined>;
  refresh(): Promise<void>;
  prioritize(names: string[]): Promise<void>;
  tradeCatalog(): Promise<TradeIndex>;
  tradeHistory(account: string, before?: number): Promise<{ entries: TradeEntry[]; more: boolean }>;
  tradePrices(market: Market, names: string[], realistic?: boolean): Promise<Catalog | undefined>;
  craft(
    account: string,
    ids: string[],
    catalogAt: number
  ): Promise<{ cancelled: true } | { cancelled?: false; id: string; name?: string; historyWarning?: boolean }>;
  move(unit: string, item: string, direction: Direction): Promise<void>;
  setStartup(enabled: boolean): Promise<void>;
  openSupport(id: string): Promise<void>;
  setSteamSource(source: SteamSource): Promise<void>;
  changeAlert(account: string, request: AlertRequest): Promise<PriceAlert[]>;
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
export function locale(fallback: string) {
  const lang = typeof document === 'undefined' ? '' : document.documentElement.lang;
  return !lang || lang === 'en' ? fallback : lang;
}
export const count = (v: number) => v.toLocaleString(locale('en-US'));
// The portfolio and chart models expose percentage points, not fractions.
export const percentLabel = (points: number, digits = 2) =>
  (points / 100).toLocaleString(locale('en-US'), {
    style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
export const fullTimestamp = (v: number) => new Date(v).toLocaleString(locale('en-GB'));
export const timestamp = (v: number) =>
  new Date(v).toLocaleString(locale('en-GB'), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const key = (i: Item) => i.marketName || i.name;
export function priceSum(items: Item[], prices: State['prices'], quantity = items.length) {
  let mills = 0,
    priced = 0,
    estimated = false;
  for (const item of items) {
    const q = item.marketName && prices[item.marketName];
    if (!q || !Number.isFinite(q.value)) continue;
    priced++;
    mills += Math.round(q.value * 1000);
    if (q.estimated) estimated = true;
  }
  return {
    value: priced || !quantity ? mills / 1000 : undefined,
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
export function summarize(s: State, now: number, market: Market = 'steam', realistic = true) {
  const sales = s.steamSource === 'sales';
  const hybrid = s.steamSource === 'hybrid';
  const catalogHistory = sales || hybrid;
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
  function catalogPrices(name: ComparisonMarket): State['prices'] {
    const feed = s.markets?.[name];
    if (!feed || now >= feed.expires) return {};
    return Object.fromEntries(
      Object.entries(feed.prices)
        .filter(([, v]) => Number.isFinite(v) && v > 0)
        .map(([n, value]) => [n, { value, at: feed.at }])
    );
  }
  const rawBooks = Object.fromEntries(
    marketIds.map(id => [id, id === 'steam' ? prices : catalogPrices(id)])
  ) as Record<Market, State['prices']>;
  const stored = s.units.flatMap((u) => u.items);
  const warnings = highPrices(rawBooks, [...s.items, ...stored]);
  const adjustments = realistic ? realisticPrices(warnings, s.skinportSales ?? undefined, now) : undefined;
  const books = { ...rawBooks };
  if (adjustments?.size) {
    for (const [name, overrides] of adjustments) {
      for (const [id, override] of overrides) {
        if (books[id] === rawBooks[id]) books[id] = { ...rawBooks[id] };
        const quote = rawBooks[id][name];
        books[id][name] = { ...quote, original: quote.value, value: override.value, estimated: true };
      }
    }
  }
  const isSteam = market === 'steam';
  const displayPrices =
    isSteam && !catalogHistory ? { ...s.prices, ...books.steam } : books[market];
  const rawHistory = isSteam ? s.history : s.marketHistory?.[market] ?? {};
  const history = realistic && s.realisticHistory ? s.realisticHistory[market] ?? {} : rawHistory;
  const waiting = new Set(isSteam ? s.priceSync?.waiting : []);
  const sum = (items: Item[], quantity = items.length, loaded = true) => {
    const result = priceSum(items, books[market], quantity);
    if (!loaded || (isSteam && !catalogHistory && result.partial)) result.value = undefined;
    return result;
  };
  const rows = s.units.map((unit) => ({
    ...unit,
    sales: catalogHistory || realistic,
    ...sum(unit.items, unit.count, unit.loaded && unit.count === unit.items.length),
    pricing: waiting.size > 0 && unit.items.some((i) => i.marketName && waiting.has(i.marketName)),
    pricingPaused: !!s.priceSync?.retryAt,
    series: history[unit.id] || [],
  }));
  const overall = sum(
    stored,
    rows.reduce((n, u) => n + u.count, 0),
    rows.every((u) => u.loaded && u.count === u.items.length)
  );
  const inventory = sum(s.items);
  let confirmed = 0, valued = 0;
  if (hybrid) {
    for (const items of [stored, s.items]) {
      for (const item of items) {
        const q = item.marketName && prices[item.marketName];
        if (!q || !Number.isFinite(q.value)) continue;
        const cents = Math.round(q.value * 100);
        valued += cents;
        if (!q.estimated) confirmed += cents;
      }
    }
  }
  return {
    confirmedShare: valued ? (100 * confirmed) / valued : undefined,
    rows,
    overall,
    inventory,
    stored,
    history,
    books,
    displayPrices,
    rawBooks,
    warnings,
    adjustments,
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
