import { feeSchedule, type MarketSheet } from './finder';
import { marketIds, type Market, type State, type Catalog } from './model';
import { demoQuote } from './tradeDemo';

export type Sources = {
  books: Record<Market, State['prices']>;
  state: State;
  market: Market;
  demo: boolean;
  realistic: boolean;
  now: number;
};

type Sheet = MarketSheet & { missing: string[]; active?: Catalog };
export function quoteSnapshot(
  { books, state, market, demo, now, realistic }: Sources,
  input: string[],
  outputs: string[],
  cross: boolean,
  wallet: boolean
) {
  const sources = cross ? marketIds.filter((id) => wallet || id !== 'steam' || id === market) : [market];
  const sheets: Sheet[] = [];
  for (const id of sources) {
    const feed = id === 'steam' ? state.estimates : state.markets?.[id];
    const active = !demo && feed && feed.expires > now ? feed : undefined;
    const prices: Record<string, number> = Object.create(null);
    for (const name of id === market ? [...input, ...outputs] : outputs) {
      const value = demo ? demoQuote(name, id) : books[id][name]?.value;
      if (value != null) prices[name] = value;
    }
    const missing = active ? outputs.filter((name) => prices[name] == null) : [];
    const fees = feeSchedule(id, demo, active);
    if (fees.nativeCents && realistic) {
      for (const name in prices) if (books[id][name]?.original !== undefined) delete fees.nativeCents[name];
    }
    sheets.push({ prices, fees, missing, active });
  }
  const key = JSON.stringify([
    market,
    cross,
    wallet,
    realistic, realistic && [state.skinportSales?.at, state.estimates?.fetched, ...Object.values(state.markets ?? {}).map(m => m?.fetched)],
    sheets.map((s) => [
      s.fees.market,
      s.active?.at,
      s.active?.fetched,
      s.active?.expires,
      s.fees.eurPerUnit,
      s.prices,
      s.missing,
    ]),
  ]);
  return { key, sheets, market, cross, wallet, realistic };
}

export async function readSheets(snapshot: ReturnType<typeof quoteSnapshot>, stopped: () => boolean) {
  const { sheets, market, cross, wallet } = snapshot;
  const full = await Promise.all(
    sheets.map(async (sheet) => {
      const { active, missing } = sheet;
      const prices = { ...sheet.prices };
      const fees = { ...sheet.fees, nativeCents: { ...sheet.fees.nativeCents } };
      const id = fees.market;
      if (id !== 'steam' && id !== 'skinport' && !fees.eurPerUnit) return;
      // Only the local price catalog is queried, with one consistent revision per market.
      for (let i = 0; i < missing.length; i += 2048) {
        if (stopped()) return;
        const batch = await window.vault!.tradePrices(id, missing.slice(i, i + 2048), snapshot.realistic);
        if (
          !batch ||
          batch.fetched !== active?.fetched ||
          batch.at !== active?.at ||
          batch.expires <= Date.now()
        )
          throw Error('Price snapshot changed');
        Object.assign(prices, batch.prices);
        Object.assign(fees.nativeCents, batch.nativeCents);
      }
      if (!Object.keys(prices).length && cross && id !== market) return;
      return { fees, prices };
    })
  );
  const base = full.find((s) => s?.fees.market === market);
  if (!base) throw Error('Missing input market');
  const exits = full.filter((s) => s && (wallet || s.fees.market !== 'steam')) as MarketSheet[];
  if (cross && !exits.length) throw Error('Missing exit prices');
  return { ...base, sheets: cross ? exits : undefined };
}
