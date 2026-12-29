import { tr } from './i18n';
import { useState } from 'react';
import { ChevronRight, LoaderCircle } from 'lucide-react';
import { comparisonMarkets, count, group, key, marketIds, timestamp, type Catalog, type Item, type State } from './model';
import { useMarketNames } from './Price';
import { PriceAlerts } from './PriceAlerts';
import { useCurrency } from './useCurrency';
import './markets.css';
import { RollingNumber } from './RollingNumber';

function compare(
  items: Item[],
  prices: State['prices'],
  feeds: (Catalog | null | undefined)[],
  shared: boolean
) {
  const sums = marketIds.map(() => ({ cents: 0, qty: 0, estimated: false }));
  for (const item of items) {
    const name = item.marketName;
    if (!name) continue;
    const steam = prices[name];
    const values = [steam?.value, ...feeds.map((feed) => feed?.prices[name])];
    if (shared && !values.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)) continue;
    values.forEach((v, i) => {
      if (!v || !Number.isFinite(v) || v <= 0) return;
      sums[i].cents += Math.round(v * 100);
      sums[i].qty++;
      if (!i && steam?.estimated) sums[i].estimated = true;
    });
  }
  return sums;
}

export function Markets({
  state,
  prices,
  now,
  demo,
}: {
  state: State;
  prices: State['prices'];
  now: number;
  demo: boolean;
}) {
  const [scope, setScope] = useState('all');
  const names = useMarketNames();
  const labels = marketIds.map(id => names[id]);
  const { valuation } = useCurrency();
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
  const evaluate = (rows: Item[]) => compare(rows, prices, feeds, paired);
  const totals = evaluate(items);
  const rows = all
    ? state.units.map((u) => ({ title: u.name, id: u.id, n: u.count, sums: evaluate(u.items) }))
    : group(items).map((g) => ({ title: key(g[0]), id: g[0].id, n: g.length, sums: evaluate(g) }));
  const entries = rows
    .filter(
      (r) =>
        (all || !paired || r.sums[0].qty > 0) && r.title.toLowerCase().includes(query.trim().toLowerCase())
    )
    .sort((a, b) => b.sums[0].cents - a.sums[0].cents);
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
    const text = valuation(s.qty || !n ? s.cents / 100 : undefined, s.estimated);
    return (
      <>
        <b>{animate ? <RollingNumber value={text} /> : text}</b>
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
      </div>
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
