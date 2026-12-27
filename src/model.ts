export type Item = { id: string; name: string; marketName?: string; image?: string; category?: string };
export type Unit = { id: string; name: string; count: number; loaded: boolean; items: Item[] };
export type Quote = { value: number; at: number; unavailable?: boolean; estimated?: boolean };
export type Catalog = { prices: Record<string, number>; at: number; expires: number };
export type PriceSync = {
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
  units: Unit[];
  items: Item[];
  prices: Record<string, Quote>;
  estimates?: Catalog;
  markets?: Partial<Record<'csfloat' | 'buff163', Catalog | null>>;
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
export interface Vault {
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
  loadMarkets(): Promise<void>;
  move(unit: string, item: string, direction: Direction): Promise<void>;
  setStartup(enabled: boolean): Promise<void>;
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
export function value(items: Item[], prices: State['prices']): number | undefined {
  let sum = 0;
  for (const item of items) {
    const q = item.marketName && prices[item.marketName];
    if (!q) return undefined;
    sum += Math.round(q.value * 100);
  }
  return sum / 100;
}
export function delta(points: Quote[], days: number, current: number | undefined, now: number) {
  const cutoff = now - days * DAY;
  const base = points.findLast((p) => p.at <= cutoff);
  if (!base || cutoff - base.at > Math.min((days * DAY) / 6, DAY) || current === undefined) return;
  const diff = current - base.value;
  return { diff, percent: base.value ? (diff * 100) / base.value : undefined };
}
export function summarize(s: State, now: number) {
  // Keep the source maps separate. A confirmed Steam quote wins even if
  // the public snapshot finishes downloading after the direct request.
  const prices = Object.fromEntries(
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
        value: { value: amount, at: estimates.at, estimated: true },
        enumerable: true,
      });
      estimateCount++;
    }
  }
  const displayPrices = estimateCount ? { ...s.prices, ...prices } : s.prices;
  const includesEstimate = (items: Item[]) =>
    estimateCount > 0 && items.some((i) => i.marketName && prices[i.marketName]?.estimated);
  const waiting = new Set(s.priceSync?.waiting);
  const rows = s.units.map((unit) => ({
    ...unit,
    pricing: waiting.size > 0 && unit.items.some((i) => i.marketName && waiting.has(i.marketName)),
    pricingPaused: !!s.priceSync?.retryAt,
    estimated: includesEstimate(unit.items),
    value: unit.loaded && unit.count === unit.items.length ? value(unit.items, prices) : undefined,
    series: s.history[unit.id] || [],
  }));
  const total = rows.some((u) => u.value === undefined)
    ? undefined
    : rows.reduce((n, u) => n + Math.round((u.value ?? 0) * 100), 0) / 100;
  return {
    rows,
    total,
    quantity: rows.reduce((n, u) => n + u.count, 0),
    displayPrices,
    usablePrices: prices,
    estimateCount,
    totalEstimated: rows.some((r) => r.estimated),
    inventoryEstimated: includesEstimate(s.items),
    inventoryValue: value(s.items, prices),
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
