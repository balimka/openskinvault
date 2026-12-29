import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Boxes, LoaderCircle, ScanSearch } from 'lucide-react';
import { MarketSelect } from './Price';
import { tr } from './i18n';
import { count, percentLabel, type Market, type Catalog, type State } from './model';
import { poolNames, type Picked, type TradeIndex } from './trade';
import { feeLabels, feeSchedule, safeInput, selectMatches, type SearchResult } from './finder';
import { useCurrency } from './useCurrency';
import { demoQuote } from './tradeDemo';

type Props = {
  all: Picked[];
  index: TradeIndex;
  book: State['prices'];
  feed?: Catalog | null;
  market: Market;
  change: (market: Market) => void;
  load: (ids: string[]) => void;
  now: number;
  demo: boolean;
  busy: boolean;
  unique: boolean;
  setUnique: (value: boolean) => void;
};

function snapshot({ all, index, book, feed, market, now, demo }: Props, location: string, grade: string) {
  const pools = new Map<string, Picked>();
  const rows = all.filter(
    (x) =>
      (!location || (x.unit ?? 'loose') === location) &&
      (!grade || x.src.rarity === grade) &&
      safeInput(x, now)
  );
  const names = new Set<string>();
  for (const x of rows) {
    if (x.item.marketName) names.add(x.item.marketName);
    pools.set(x.src.pool + ':' + x.trade.st, x);
  }
  const prices: Record<string, number> = {};
  const outputs = new Set<string>();
  for (const x of pools.values())
    for (const name of poolNames(index, x)) {
      outputs.add(name);
      names.add(name);
    }
  for (const name of names) {
    const value = demo ? demoQuote(name, market) : book[name]?.value;
    if (value != null) prices[name] = value;
  }
  const active = !demo && feed && feed.expires > now ? feed : undefined;
  const missing = new Set<string>();
  if (active) for (const name of outputs) if (prices[name] == null) missing.add(name);
  // Only restart a scan for a change that can affect its inputs or valuation.
  const key = JSON.stringify([
    index.at,
    market,
    active?.at,
    active?.fetched,
    active?.expires,
    active?.eurPerUnit,
    rows.map((x) => [x.item.id, x.item.marketName, x.unit, x.trade.key, x.trade.wear, x.trade.st]),
    prices,
  ]);
  return { key, rows, prices, missing: [...missing], active };
}

export function TradeFinder(props: Props) {
  const { all, index, market, change, load, busy, demo, unique, setUnique } = props;
  const { money, rate } = useCurrency();
  const [location, setLocation] = useState('');
  const [grade, setGrade] = useState('');
  const [minimum, setMinimum] = useState(0);
  const [sort, setSort] = useState('gain');
  const [deep, setDeep] = useState(false);
  const [progress, setProgress] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: SearchResult }>();
  const {
    key: snapshotKey,
    rows,
    prices,
    missing,
    active,
  } = useMemo(
    () => snapshot(props, location, grade),
    [all, index, props.book, props.feed, market, props.now, demo, location, grade]
  );
  const key = (deep ? 'deep:' : 'quick:') + snapshotKey;
  const current = result?.key === key ? result : undefined;
  const data = current?.data;
  useEffect(() => {
    setProgress(0);
    let stopped = false;
    let worker: Worker | undefined;
    function fail() {
      if (!stopped) setResult({ key });
      worker?.terminate();
    }
    async function run() {
      const quotes = { ...prices };
      const fees = feeSchedule(market, demo, active);
      if (market !== 'steam' && market !== 'skinport' && !fees.eurPerUnit) return fail();
      // Read only the existing local catalog. Never query Steam per combination.
      for (let i = 0; i < missing.length; i += 2048) {
        const batch = await window.vault!.tradePrices(market, missing.slice(i, i + 2048));
        if (stopped) return;
        if (
          !batch ||
          batch.fetched !== active?.fetched ||
          batch.at !== active?.at ||
          batch.expires <= Date.now()
        )
          throw Error('Price snapshot changed');
        Object.assign(quotes, batch.prices);
        if (fees.nativeCents) Object.assign(fees.nativeCents, batch.nativeCents);
      }
      worker = new Worker(new URL('./finder.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = fail;
      worker.onmessage = (event: MessageEvent<SearchResult | { progress: number }>) => {
        if (stopped) return;
        if ('progress' in event.data) {
          setProgress(event.data.progress);
          return;
        }
        setResult({ key, data: event.data });
        worker?.terminate();
      };
      worker.postMessage({
        rows,
        index: { pools: index.pools },
        prices: quotes,
        deep,
        fees,
      });
    }
    void run().catch(fail);
    return () => {
      stopped = true;
      worker?.terminate();
    };
  }, [key, retry]);
  const filtered = useMemo(
    () => selectMatches(data?.matches ?? [], minimum, sort, unique),
    [data, minimum, sort, unique]
  );
  const matches = filtered.slice(0, 50);
  const feeMoney = (v: number) => (v > 0 && v * rate < 0.005 ? '<' + money(0.01 / rate) : money(v));
  const byID = new Map(rows.map((x) => [x.item.id, x]));
  return (
    <>
      <section className="tu-summary finder-summary">
        <div className="tu-heading">
          <ScanSearch size={25} />
          <div>
            <h2>{tr('Profit finder')}</h2>
            <small>
              {market === 'steam'
                ? tr('Full input cost · Steam sale fee deducted')
                : tr('Sale fee deducted') + ' · ' + feeLabels[market]}
            </small>
          </div>
        </div>
        <div>
          <small>{tr('Eligible skins')}</small>
          <strong>{count(rows.length)}</strong>
        </div>
        <div>
          <small>{tr('Checked')}</small>
          <strong>{data ? count(data.checked) : deep && progress ? count(progress) : '—'}</strong>
        </div>
        <div>
          <small>{tr('Positive EV')}</small>
          <strong className="tu-up">{data ? count(data.matches.length) : '—'}</strong>
        </div>
        <MarketSelect label={tr('Trade-up market')} market={market} change={change} />
      </section>
      {demo && (
        <div className="tu-note">
          {tr(
            'Interactive example · Sample prices and a limited outcome pool. No real items can be moved or consumed.'
          )}
        </div>
      )}
      <section className="panel finder">
        <div className="finder-mode">
          <div className="tu-views" role="group" aria-label={tr('Scan mode')}>
            <button type="button" className="soft" aria-pressed={!deep} onClick={() => setDeep(false)}>
              {tr('Quick scan')}
            </button>
            <button
              type="button"
              className="soft finder-deep"
              aria-pressed={deep}
              onClick={() => setDeep(true)}
            >
              <ScanSearch size={16} /> {tr('Deep Scan')}
            </button>
          </div>
          <small>
            {deep
              ? tr('Optimizes collection mixes across wear ranges. Up to 60,000 combinations.')
              : tr('Quick scan by price and float.')}
          </small>
        </div>
        <div className="finder-tools">
          <select
            aria-label={tr('Item location')}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          >
            <option value="">{tr('All locations')}</option>
            <option value="loose">{tr('Inventory')}</option>
            {[...new Map(all.filter((x) => x.unit).map((x) => [x.unit, x.location]))].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <select aria-label={tr('Rarity')} value={grade} onChange={(e) => setGrade(e.target.value)}>
            <option value="">{tr('All rarities')}</option>
            {[...new Set(all.map((x) => x.src.rarity))].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select
            aria-label={tr('Chance of profit')}
            value={minimum}
            onChange={(e) => setMinimum(+e.target.value)}
          >
            {[0, 25, 50, 75, 90, 100].map((n) => (
              <option key={n} value={n}>
                {tr('Chance of profit')} ≥ {n}%
              </option>
            ))}
          </select>
          <select aria-label={tr('Sort by')} value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="gain">{tr('Expected profit')} ↓</option>
            <option value="chance">{tr('Chance of profit')} ↓</option>
            <option value="roi">ROI ↓</option>
          </select>
        </div>
        <div className="finder-distinct">
          <label>
            <input type="checkbox" checked={unique} onChange={(e) => setUnique(e.target.checked)} />
            {tr('No shared items')}
          </label>
          {data && (
            <small>
              {tr('Showing')} {count(matches.length)} / {count(filtered.length)}
            </small>
          )}
          {unique && matches.length > 0 && (
            <b>
              {tr('Combined expected profit')} +{feeMoney(matches.reduce((s, m) => s + m.gain, 0))}
            </b>
          )}
        </div>
        <p>
          {unique
            ? tr('Keeps the highest ranked contracts first. Each item is used at most once.')
            : tr('Contracts may share items.')}{' '}
          {tr(
            'Estimated after sale fees. Withdrawal fees excluded. Losses are possible. Loading replaces your selection only.'
          )}
        </p>
        <div role="status">
          {!current ? (
            <div className="finder-empty">
              <LoaderCircle className="spin" size={18} />
              {tr('Checking combinations…')}
            </div>
          ) : !data ? (
            <div className="finder-empty">
              {tr('Search unavailable.')}{' '}
              <button
                className="soft"
                onClick={() => {
                  setResult(undefined);
                  setRetry(retry + 1);
                }}
              >
                {tr('Retry')}
              </button>
            </div>
          ) : (
            !matches.length && (
              <div className="finder-empty">
                <ScanSearch size={20} />
                {tr('No positive matches found. Try other filters or another market.')}
              </div>
            )
          )}
        </div>
        {matches.map((m) => {
          const picks = m.ids.map((id) => byID.get(id)!);
          const first = picks[0];
          const stored = picks.filter((x) => x.unit);
          const mix = new Map<string, number>();
          for (const x of picks) mix.set(x.src.collection, (mix.get(x.src.collection) ?? 0) + 1);
          return (
            <article className="finder-row" key={m.ids.join(',')}>
              <div className="finder-name">
                <b>
                  {first.trade.st ? 'StatTrak™ ' : ''}
                  {first.src.rarity}
                </b>
                <small>
                  {[...mix].map(([c, n]) => n + ' × ' + c.replace(/^The | Collection$/g, '')).join(' · ')}
                </small>
                {!!stored.length && (
                  <small>
                    <Boxes size={14} /> {tr('In storage')} · {stored.length}
                  </small>
                )}
              </div>
              <div>
                <small>{tr('Input cost')}</small>
                <b>{money(m.cost)}</b>
              </div>
              <div>
                <small>{tr('Expected profit')}</small>
                <b className="finder-up">
                  +{m.gain * rate < 0.005 ? '<' + money(0.01 / rate) : money(m.gain)}
                </b>
                <small>
                  {tr('Avg. fee')} {feeMoney(m.fee)}
                </small>
                <small>ROI {percentLabel((100 * m.gain) / m.cost, 1)}</small>
              </div>
              <div>
                <small>{tr('Chance of profit')}</small>
                <b>{percentLabel(100 * m.chance, 2)}</b>
              </div>
              <div>
                <small>{tr('Worst result')}</small>
                <b className={m.worst < 0 ? 'finder-down' : ''}>{money(m.worst)}</b>
              </div>
              <button className="soft finder-load" disabled={busy} onClick={() => load(m.ids)}>
                {tr('Load in builder')} <ArrowUpRight size={15} />
              </button>
            </article>
          );
        })}
        <div className="finder-foot">
          {data && (
            <small>
              {tr('Missing prices')} · {tr('Items')} {count(data.unpriced)} · {tr('Contracts')}{' '}
              {count(data.missing)}
            </small>
          )}
          {data?.limited && <small>{tr('Limited search. Other combinations may exist.')}</small>}
          <small>
            {tr('Up to 50 results. Locked, equipped, customized and Souvenir items are excluded.')}
          </small>
        </div>
      </section>
    </>
  );
}
