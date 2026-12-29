import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Boxes, Layers, LoaderCircle, ScanSearch } from 'lucide-react';
import { MarketSelect, useMarketNames } from './Price';
import { tr } from './i18n';
import { count, percentLabel, type Market } from './model';
import { poolNames, forecast, type Picked, type TradeIndex } from './trade';
import { feeLabels, safeInput, selectMatches, type Match } from './finder';
import type { PortfolioResult as SearchResult, Strategy } from './optimizeTrades';
import { useCurrency } from './useCurrency';
import { quoteSnapshot, readSheets, type Sources } from './marketSheets';

type Props = Sources & {
  all: Picked[];
  index: TradeIndex;
  change: (market: Market) => void;
  load: (ids: string[], cross: boolean, wallet: boolean) => void;
  busy: boolean;
  unique: boolean;
  setUnique: (value: boolean) => void;
};

function snapshot(props: Props, location: string, grade: string, cross: boolean, wallet: boolean) {
  const { all, index, now } = props;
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
  const outputs = new Set<string>();
  for (const x of pools.values())
    for (const name of poolNames(index, x)) {
      outputs.add(name);
    }
  const catalog = quoteSnapshot(props, [...names], [...outputs], cross, wallet);
  const key = JSON.stringify([
    index.at,
    catalog.key,
    rows.map((x) => [x.item.id, x.item.marketName, x.unit, x.trade.key, x.trade.wear, x.trade.st]),
  ]);
  return { key, rows, catalog };
}

const strategies: Strategy[] = ['profit', 'roi', 'risk'];
function stats(group: Match[]) {
  const gain = group.reduce((sum, m) => sum + m.gain, 0);
  const cost = group.reduce((sum, m) => sum + m.cost, 0);
  const risk = 1 - group.reduce((p, m) => p * (1 - m.loss), 1);
  return { gain, cost, roi: cost ? gain / cost : 0, risk };
}

export function TradeFinder(props: Props) {
  const { all, index, market, change, load, busy, demo, unique, setUnique } = props;
  const { money, rate } = useCurrency();
  const [location, setLocation] = useState('');
  const [grade, setGrade] = useState('');
  const [minimum, setMinimum] = useState(0);
  const [sort, setSort] = useState('gain');
  const [mode, setMode] = useState<'quick' | 'deep' | 'portfolio'>('quick');
  const [pageSize, setPageSize] = useState(50);
  const portfolio = mode === 'portfolio';
  const deep = mode !== 'quick';
  const [progress, setProgress] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: SearchResult }>();
  const [strategy, setStrategy] = useState<Strategy>('profit');
  const [across, setAcross] = useState(false);
  const [wallet, setWallet] = useState(false);
  const cross = portfolio && across;
  const labels = useMarketNames();
  const {
    key: snapshotKey,
    rows,
    catalog,
  } = useMemo(
    () => snapshot(props, location, grade, cross, wallet),
    [all, index, props.books, props.state, market, props.now, demo, location, grade, cross, wallet]
  );
  const key = (portfolio ? 'portfolio:' + minimum + ':' : mode + ':') + snapshotKey;
  const current = result?.key === key ? result : undefined;
  const data = current?.data;
  useEffect(() => {
    setPageSize(50);
    setProgress(0);
    let stopped = false;
    let worker: Worker | undefined;
    function fail() {
      if (!stopped) setResult({ key });
      worker?.terminate();
    }
    async function run() {
      const quoteData = await readSheets(catalog, () => stopped);
      if (stopped) return;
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
        ...quoteData,
        deep,
        portfolioMinimum: portfolio ? minimum : undefined,
      });
    }
    void run().catch(fail);
    return () => {
      stopped = true;
      worker?.terminate();
    };
  }, [key, retry]);
  const filtered = useMemo(
    () => selectMatches(data?.portfolio?.plans[strategy] ?? data?.matches ?? [], minimum, sort, unique),
    [data, minimum, sort, unique, strategy]
  );
  const matches = filtered.slice(0, portfolio ? pageSize : 50);
  const comparison = data?.portfolio;
  const combined = (portfolio ? filtered : matches).reduce((s, m) => s + m.gain, 0);
  const reference = data?.cross ? stats(data.cross.single[strategy]).gain : comparison?.baseline ?? 0;
  const delta = combined - reference;
  const summary = stats(filtered);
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
              {cross
                ? tr('Input cost') + ' · ' + labels[market]
                : market === 'steam'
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
          <strong className="tu-up">
            {data ? count(comparison?.candidates ?? data.matches.length) : '—'}
          </strong>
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
            <button type="button" className="soft" aria-pressed={!deep} onClick={() => setMode('quick')}>
              {tr('Quick scan')}
            </button>
            <button
              type="button"
              className="soft finder-deep"
              aria-pressed={mode === 'deep'}
              onClick={() => setMode('deep')}
            >
              <ScanSearch size={16} /> {tr('Deep Scan')}
            </button>
            <button
              type="button"
              className="soft finder-portfolio"
              aria-pressed={portfolio}
              onClick={() => {
                setUnique(true);
                setMode('portfolio');
              }}
            >
              <Layers size={16} /> {tr('Portfolio Optimizer')}
            </button>
          </div>
          <small>
            {portfolio
              ? tr('Each item is used at most once. Risk is the chance of at least one losing contract.')
              : deep
              ? tr('Optimizes collection mixes across wear ranges. Up to 60,000 combinations.')
              : tr('Quick scan by price and float.')}
          </small>
        </div>
        {portfolio && (
          <div className="plan-options">
            <label>
              <input
                className="cross-toggle"
                type="checkbox"
                checked={across}
                onChange={(e) => setAcross(e.target.checked)}
              />
              {tr('Cross-Market Optimizer')}
            </label>
            {cross && (
              <label>
                <input type="checkbox" checked={wallet} onChange={(e) => setWallet(e.target.checked)} />
                {tr('Include Steam Wallet credit')}
              </label>
            )}
            {cross && (
              <small>
                {tr('Best net sale per outcome')} ·{' '}
                {data?.cross?.sources.map((id) => labels[id as Market]).join(' / ') ?? '…'}
              </small>
            )}
          </div>
        )}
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
            <input
              type="checkbox"
              checked={portfolio || unique}
              disabled={portfolio}
              onChange={(e) => setUnique(e.target.checked)}
            />
            {tr('No shared items')}
          </label>
          {data && (
            <small>
              {tr('Showing')} {count(matches.length)} / {count(filtered.length)}
            </small>
          )}
          {!portfolio && unique && matches.length > 0 && (
            <b>
              {tr('Combined expected profit')} +{feeMoney(combined)}
            </b>
          )}
        </div>
        {portfolio && (
          <div className="plan-choices" role="group" aria-label={tr('Strategy')}>
            {strategies.map((s, i) => {
              const plan = comparison?.plans[s];
              const t = plan?.length ? stats(plan) : undefined;
              return (
                <button
                  type="button"
                  className="soft"
                  key={s}
                  aria-pressed={strategy === s}
                  onClick={() => {
                    setStrategy(s);
                    setPageSize(50);
                  }}
                >
                  <span>{[tr('Max Profit'), tr('Max ROI'), tr('Low Risk')][i]}</span>
                  <b>
                    {!t
                      ? '—'
                      : s === 'profit'
                      ? feeMoney(t.gain)
                      : percentLabel(100 * (s === 'roi' ? t.roi : t.risk), 2)}
                  </b>
                  <small>
                    {plan
                      ? count(plan.length) +
                        ' ' +
                        tr('Contracts') +
                        ' · ' +
                        tr('Expected profit') +
                        ' ' +
                        feeMoney(t?.gain ?? 0)
                      : '…'}
                  </small>
                </button>
              );
            })}
          </div>
        )}
        {comparison && (
          <div className="finder-comparison">
            <div>
              <small>{cross ? labels[market] : tr('Deep Scan') + ' · ' + tr('No shared items')}</small>
              <b>{feeMoney(reference)}</b>
            </div>
            <div>
              <small>
                {tr('Combined expected profit')} · {count(filtered.length)} {tr('Contracts')}
              </small>
              <b className="finder-up">{feeMoney(combined)}</b>
            </div>
            <div>
              <small>{tr('Difference')}</small>
              <b className={delta < 0 ? 'finder-down' : 'finder-up'}>
                {delta < 0 ? '−' : ''}
                {feeMoney(Math.abs(delta))}
              </b>
            </div>
            <div>
              <small>{tr('Input cost')}</small>
              <b>{money(summary.cost)}</b>
              {!!summary.cost && (
                <small>
                  ROI {percentLabel(100 * summary.roi, 2)} · {tr('Risk')}{' '}
                  {percentLabel(100 * summary.risk, 2)}
                </small>
              )}
            </div>
          </div>
        )}
        <p>
          {portfolio
            ? comparison &&
              (comparison.limited
                ? tr('Optimization limit reached. Showing the best group found.')
                : tr('Best group among the combinations checked.'))
            : unique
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
              <button className="soft finder-load" disabled={busy} onClick={() => load(m.ids, cross, wallet)}>
                {tr('Load in builder')} <ArrowUpRight size={15} />
              </button>
              {data?.cross && (
                <details className="plan-exits">
                  <summary>{tr('Best net sale per outcome')}</summary>
                  {forecast(picks, index).map((o) => {
                    const exit = data.cross!.exits[o.name];
                    return (
                      <div key={o.name}>
                        <span>
                          {percentLabel(100 * o.chance, 2)} · {o.name}
                        </span>
                        <b>
                          {labels[exit.market]} · {money(exit.net)}
                        </b>
                      </div>
                    );
                  })}
                </details>
              )}
            </article>
          );
        })}
        {portfolio && matches.length < filtered.length && (
          <button type="button" className="soft" onClick={() => setPageSize(pageSize + 50)}>
            {tr('Show more')}
          </button>
        )}
        <div className="finder-foot">
          {data && (
            <small>
              {tr('Missing prices')} · {tr('Items')} {count(data.unpriced)} · {tr('Contracts')}{' '}
              {count(data.missing)}
            </small>
          )}
          {data?.limited && <small>{tr('Limited search. Other combinations may exist.')}</small>}
          <small>
            {portfolio
              ? tr('Locked, equipped, customized and Souvenir items are excluded.')
              : tr('Up to 50 results. Locked, equipped, customized and Souvenir items are excluded.')}
          </small>
        </div>
      </section>
    </>
  );
}
