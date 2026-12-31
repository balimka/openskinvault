import { tr } from './i18n';
import { useContext, useState } from 'react';
import { ChevronRight, LoaderCircle } from 'lucide-react';
import { comparisonMarkets, count, group, key, marketIds, timestamp, type Item, type State } from './model';
import { PriceContext, useMarketNames } from './Price';
import { compareValues, priceImpacts } from './priceOutliers';
import { PriceAlerts } from './PriceAlerts';
import { useCurrency } from './useCurrency';
import './markets.css';
import { RollingNumber } from './RollingNumber';

export function Markets({ state, now, demo }: { state: State; now: number; demo: boolean }) {
  const [scope, setScope] = useState('all');
  const names = useMarketNames();
  const labels = marketIds.map(id => names[id]);
  const { valuation, money } = useCurrency();
  const context = useContext(PriceContext)!;
  const { realistic, setRealistic, adjustments, rawBooks } = context;
  const [shared, setShared] = useState(false);
  const [query, setQuery] = useState('');
  const connected = !demo && state.status === 'connected';
  const feeds = comparisonMarkets.map(id => state.markets?.[id]).map((f) =>
    f && now >= f.expires ? null : f
  );
  const ready = feeds.every(Boolean);
  const paired = shared && ready;
  const unit = state.units.find((u) => u.id === scope);
  const all = !unit && scope !== 'loose';
  const items = all ? state.units.flatMap((u) => u.items) : unit ? unit.items : state.items;
  const size = all ? state.units.reduce((n, u) => n + u.count, 0) : unit?.count ?? items.length;
  const impacts = priceImpacts(items, context.warnings, paired ? rawBooks : undefined);
  const needSales = realistic && !demo && impacts.some(row => row.market === 'skinport');
  const snapshot = state.skinportSales;
  const evaluate = (rows: Item[]) => compareValues(rows, rawBooks, paired, adjustments);
  const totals = evaluate(items);
  const rows = all
    ? state.units.map((u) => ({ title: u.name, id: u.id, n: u.count, sums: evaluate(u.items) }))
    : group(items).map((g) => ({ title: key(g[0]), id: g[0].id, n: g.length, sums: evaluate(g) }));
  const entries = rows
    .filter(
      (r) =>
        (all || !paired || r.sums[0].qty > 0) && r.title.toLowerCase().includes(query.trim().toLowerCase())
    )
    .sort((a, b) => b.sums[0].mills - a.sums[0].mills);
  const change = (id: string) => {
    setScope(id);
    setQuery('');
  };
  function cell(s: (typeof totals)[number], i: number, n: number, animate = false) {
    const feed = feeds[i - 1];
    if (i && !feed)
      return feed === undefined && connected ? (
        <span className="market-loading">
          <LoaderCircle className="spin" size={14} />
          {tr('Loading')}
        </span>
      ) : (
        <span>{tr('Unavailable')}</span>
      );
    const text = valuation(s.qty || !n ? s.mills / 1000 : undefined, s.estimated || !!s.adjusted);
    return (
      <>
        <b>{animate ? <RollingNumber value={text} /> : text}</b>
        {s.adjusted > 0 && <small className="market-adjustment">
          <s>{money(s.cents / 100)}</s> · −{money((s.cents * 10 - s.mills) / 1000)}
        </small>}
        <small>
          {count(s.qty)} / {count(n)} {tr('priced')}
        </small>
      </>
    );
  }
  return (
    <section className="markets">
      <PriceAlerts state={state} demo={demo} />
      <div className="market-tools">
        <select
          aria-label={tr('Market scope')}
          value={all ? 'all' : scope}
          onChange={(e) => change(e.target.value)}
        >
          <option value="all">{tr('All storage units')}</option>
          <option value="loose">{tr('Loose inventory')}</option>
          {state.units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={paired}
            disabled={!ready}
            onChange={(e) => setShared(e.target.checked)}
          />{' '}
          {tr('Only items priced on all markets')}
        </label>
        <label>
          <input className="realistic-toggle" type="checkbox" checked={realistic}
            onChange={event => setRealistic(event.target.checked)} />
          {tr('Realistic valuation')}
        </label>
      </div>
      {realistic && <p className="market-help realistic-help" role="status">
        {tr('Only high prices change. We use a lower 30-day Skinport median with 3+ sales, otherwise the median of other markets. Both histories are saved.')}{' '}
        {needSales && (snapshot ? tr('30d sales') + ' · ' + timestamp(snapshot.at)
          : snapshot === null ? tr('Sales unavailable. Using peer medians.') : tr('Loading') + '…')}
      </p>}
      <div className="market-totals">
        {labels.map((label, i) => (
          <div className="panel" key={label}>
            <strong>{label}</strong>
            <div>{cell(totals[i], i, size, true)}</div>
            <small>
              {!i
                ? state.steamSource === 'sales'
                  ? tr('Steam sales (≈)')
                  : state.steamSource === 'hybrid' ? 'Smart Hybrid' : tr('Steam + sales estimates (≈)')
                : feeds[i - 1]
                ? tr('Catalog · ') + timestamp(feeds[i - 1]!.at)
                : tr('Public catalog')}
            </small>
          </div>
        ))}
      </div>
      <p className="market-help">
        {paired
          ? tr('All totals use the same items.')
          : tr('Partial totals include priced items only. Check coverage before comparing.')}{' '}
        {demo ? tr('Illustrative prices only. Connect Steam to compare actual items.')
          : tr('Public price snapshots are converted from USD. Each market has its own history.')}
      </p>
      {impacts.length > 0 && (
        <details className="panel market-outliers">
          <summary>{tr('High prices')} · {count(impacts.length)}</summary>
          <p className="market-help">{tr('At least 3× the median of two or more other markets and €0.10 higher. Difference includes all copies.')}</p>
          <div className="market-table">
            <table>
              <thead><tr>
                <th>{tr('Item')}</th><th>{tr('Market')}</th><th>{tr('Quantity')}</th>
                <th>{tr('Unit price')}</th><th>{tr('Peer median')}</th>
                {realistic && <th>{tr('Realistic valuation')}</th>}<th>{tr('Difference')}</th>
              </tr></thead>
              <tbody>
                {impacts.map(row => {
                  const estimate = adjustments?.get(row.name)?.get(row.market);
                  const excess = estimate ? Math.round((row.price - estimate.value) * 1000) * row.quantity / 1000 : row.excess;
                  return (
                  <tr key={row.market + ':' + row.name}>
                    <th scope="row">{row.name}</th>
                    <td>{names[row.market]} · {row.ratio.toFixed(1)}×</td>
                    <td>{count(row.quantity)}</td><td>{money(row.price)}</td>
                    <td>{money(row.median, 3)}</td>
                    {estimate && <td>{money(estimate.value, 3)}
                      <small>{estimate.volume ? tr('30d sales') + ' · ' + count(estimate.volume) : tr('Peer median')}</small>
                    </td>}
                    <td><strong>+{money(excess)}</strong></td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <div className="panel market-list">
        <div className="section-title">
          <h2>{all ? tr('Storage units') : tr('Item totals')}</h2>
          <input
            aria-label={tr('Filter markets')}
            placeholder={all ? tr('Find a unit') : tr('Find an item')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="market-table">
        <table>
          <thead>
            <tr>
              <th>{all ? tr('Storage unit') : tr('Item')}</th>
              {labels.map((l) => (
                <th key={l}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries.map((r) => (
              <tr key={r.id}>
                <th>
                  {all ? (
                    <button onClick={() => change(r.id)}>
                      {r.title}
                      <ChevronRight size={16} />
                    </button>
                  ) : (
                    r.title
                  )}
                  <small>
                    {count(r.n)} {r.n === 1 ? tr('item') : tr('items')}
                  </small>
                </th>
                {r.sums.map((s, i) => (
                  <td key={i}>{cell(s, i, r.n)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {!entries.length && <div className="empty">{tr('No matches')}</div>}
      </div>
    </section>
  );
}
