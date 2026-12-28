import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  ChevronRight,
  ChevronLeft,
  Search,
  X,
  ArrowDownToLine,
  ArrowUpFromLine,
  PieChart,
  LoaderCircle,
  PauseCircle,
  PackageOpen,
} from 'lucide-react';
import {
  category,
  count,
  DAY,
  delta,
  marketNames,
  type Market,
  group,
  key,
  timestamp,
  type Item,
  type PriceSync,
  type Row,
  type State,
} from './model';
import { Spark, Change } from './Chart';
import { Price } from './Price';
import { useInventoryTools, type ManagerProps } from './InventoryTools';
import { Crate } from './Crate';
import { RollingNumber } from './RollingNumber';
import { useCurrency } from './useCurrency';

const colors = ['#b4ff00', '#002340', '#40c9b0', '#9299fa', '#ffbf62'];
export function Breakdown({ rows }: { rows: Row[] }) {
  const [active, setActive] = useState<number>();
  const sums = new Map<string, number>();
  for (const u of rows)
    for (const item of u.items) {
      const type = category(item);
      sums.set(type, (sums.get(type) ?? 0) + 1);
    }
  const sorted = Array.from(sums).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((n, [, qty]) => n + qty, 0);
  let pos = 0;
  return (
    <section className="panel breakdown">
      <h2>Item breakdown</h2>
      {!total ? (
        <div className="empty">
          <PieChart />
          No stored items yet
        </div>
      ) : (
        <>
          <div className="ring">
            <svg viewBox="0 0 124 124" role="img" aria-label="Items in storage by category">
              {sorted.map(([name, qty], i) => {
                const length = (qty / total) * 100;
                const offset = pos;
                pos += length;
                return (
                  <circle
                    key={name}
                    cx="62"
                    cy="62"
                    r="52"
                    pathLength="100"
                    fill="none"
                    stroke={colors[i]}
                    strokeWidth={active === i ? 17 : 14}
                    transform="rotate(-90 62 62)"
                    strokeDasharray={
                      Math.max(0.06, length - (length === 100 ? 0 : Math.min(0.8, length * 0.2))) + ' 100'
                    }
                    strokeDashoffset={-offset}
                    onMouseEnter={() => setActive(i)}
                    onMouseLeave={() => setActive(undefined)}
                  />
                );
              })}
            </svg>
            <div className="ring-label">
              <strong>
                <RollingNumber
                  value={count(active !== undefined && sorted[active] ? sorted[active][1] : total)}
                />
              </strong>
              <span>{active !== undefined && sorted[active] ? sorted[active][0] : 'Total items'}</span>
            </div>
          </div>
          <div className="legend">
            {sorted.map(([name, qty], i) => (
              <div key={name} onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(undefined)}>
                <i style={{ background: colors[i] }} />
                {name}
                <b>{((qty * 100) / total).toFixed(1)}%</b>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function SearchBox({
  value,
  set,
  placeholder,
}: {
  value: string;
  set: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div className="search">
      <Search size={17} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      {value && (
        <button aria-label="Clear search" onClick={() => set('')}>
          <X size={15} />
        </button>
      )}
    </div>
  );
}
export function Art({ index, item }: { index: number; item?: Item }) {
  const [missing, setMissing] = useState(false);
  return (
    <span className="art">
      {item?.image && !missing ? (
        <img loading="lazy" src={item.image} onError={() => setMissing(true)} alt="" />
      ) : (
        <Crate index={index} />
      )}
    </span>
  );
}
const match = (s: string, q: string) => s.toLowerCase().includes(q.trim().toLowerCase());
function useTableSort<Column extends string>(initial: Column, onChange?: () => void) {
  const [sort, setSort] = useState(initial);
  const [asc, setAsc] = useState(false);
  function header(id: Column, label: string) {
    const active = sort === id;
    return (
      <button
        className="sort"
        aria-label={`Sort by ${label}${active ? (asc ? ', ascending' : ', descending') : ''}`}
        onClick={() => {
          setAsc(active ? !asc : id === 'name');
          setSort(id);
          onChange?.();
        }}
      >
        {label}
        {active ? <span>{asc ? '↑' : '↓'}</span> : <ArrowUpDown size={12} />}
      </button>
    );
  }
  return { sort, asc, header };
}
function compareNumbers(x: number | undefined, y: number | undefined, asc: boolean) {
  if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined);
  return (asc ? 1 : -1) * (x - y);
}
export function UnitTable({
  rows,
  days,
  now,
  open,
  all,
  exportButton,
  compare = false,
}: {
  rows: Row[];
  days: number;
  now: number;
  open: (r: Row) => void;
  all?: () => void;
  compare?: boolean;
  exportButton?: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const { valuation } = useCurrency();
  const { sort, asc, header } = useTableSort<'value' | 'count' | 'name' | 'change'>('value');
  const data = rows
    .map((r, index) => ({
      ...r,
      index,
      change: r.estimated && !r.sales ? undefined : delta(r.series, days, r.value, now, r),
    }))
    .filter((r) => match(r.name + ' ' + r.id, query) || r.items.some((item) => match(item.name, query)));
  const metric = (row: (typeof data)[number]) =>
    sort === 'change' ? row.change?.percent : sort === 'name' ? 0 : row[sort];
  data.sort((a, b) =>
    sort === 'name' ? (asc ? 1 : -1) * a.name.localeCompare(b.name) : compareNumbers(metric(a), metric(b), asc)
  );
  return (
    <section className="panel list">
      <div className="section-title">
        <h2>
          {compare ? 'Unit performance' : 'Storage units'}
          <small>{rows.length}</small>
        </h2>
        {exportButton}
        {all ? (
          <button className="link" onClick={all}>
            View all <ArrowRight size={16} />
          </button>
        ) : (
          <SearchBox placeholder="Find a unit or item" value={query} set={setQuery} />
        )}
      </div>
      <div className="unit-grid columns">
        <span>{header('name', 'Unit name')}</span>
        <span>{header('count', 'Capacity')}</span>
        <span>{header('value', 'Market value')}</span>
        <span>{header('change', days === 1 ? '24h change' : days + 'd change')}</span>
        <span>Trend</span>
        <span />
      </div>
      {data.slice(0, all ? 5 : undefined).map((r) => (
        <button key={r.id} className="unit-grid unit-row" onClick={() => open(r)}>
          <span className="unit-title">
            <Art index={r.index} />
            <span>
              {r.name}
              {!r.loaded && <em>Awaiting contents</em>}
            </span>
          </span>
          <span className="capacity">
            <span>
              <RollingNumber value={count(r.count)} /> <i>/ 1,000</i>
            </span>
            <i className="meter">
              <i style={{ width: Math.min(100, r.count / 10) + '%' }} />
            </i>
          </span>
          <strong className={'price-cell' + (r.partial && r.value !== undefined ? ' with-coverage' : '')}>
            {r.pricing &&
              (r.pricingPaused ? (
                <PauseCircle size={15} aria-label="Price checks paused" />
              ) : (
                <LoaderCircle size={15} className="spin" aria-label="Checking item prices" />
              ))}
            <Price items={r.items} quantity={r.count} partial={r.partial && r.value !== undefined}>
              {valuation(r.value, r.estimated)}
            </Price>
            {r.partial && r.value !== undefined && (
              <small>
                {r.priced} / {r.count} priced
              </small>
            )}
          </strong>
          <span>
            <Change change={r.change} />
          </span>
          <span>
            <Spark
              points={r.series.filter((p) => p.at >= now - days * DAY)}
              up={(r.change?.diff ?? 0) >= 0}
            />
          </span>
          <ChevronRight className="chev" size={18} />
        </button>
      ))}
      {!data.length && (
        <div className="empty">
          <PackageOpen />
          {query ? 'No units match your search.' : 'No storage units found.'}
        </div>
      )}
    </section>
  );
}

export type Transfer = { item: Item; unit?: Row };
export function InventoryList({
  items,
  prices,
  market,
  sync,
  unit,
  transfer,
  tools,
  extras,
}: {
  items: Item[];
  prices: State['prices'];
  market: Market;
  sync?: PriceSync;
  unit?: Row;
  tools: ManagerProps;
  transfer: (v: Transfer) => void;
  extras?: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const { valuation } = useCurrency();
  const [page, setPage] = useState(0);
  const { sort, asc, header } = useTableSort<'quantity' | 'price' | 'value'>('value', () => setPage(0));
  const waiting = new Set(sync?.waiting);
  const unavailable = new Set(sync?.unavailable);
  const inv = useInventoryTools(items, unit, market, query, () => setPage(0), tools);
  const groups = useMemo(() => group(inv.filtered), [inv.filtered]);
  const results = useMemo(() => {
    function metric(rows: Item[]) {
      if (sort === 'quantity') return rows.length;
      const name = rows[0].marketName;
      const price = name ? prices[name]?.value : undefined;
      return sort === 'value' && price !== undefined ? price * rows.length : price;
    }
    return [...groups].sort((a, b) => compareNumbers(metric(a), metric(b), asc));
  }, [groups, prices, sort, asc]);
  const pages = Math.max(1, Math.ceil(results.length / 25));
  const current = Math.min(pages - 1, page);
  const visible = results.slice(current * 25, current * 25 + 25);
  const names =
    sync?.waiting.length &&
    JSON.stringify(
      visible
        .map((g) => g[0].marketName)
        .filter(Boolean)
        .sort()
    );
  useEffect(() => {
    const api = window.vault;
    if (!api || !names) return;
    const send = (list: string[]) => void api.prioritize(list).catch(() => {});
    const timer = setTimeout(() => send(JSON.parse(names)), 120);
    return () => {
      clearTimeout(timer);
      send([]);
    };
  }, [names]);
  return (
    <section className="panel list inv-list">
      <div className="section-title">
        <h2>
          {unit ? 'Stored items' : 'Loose items'}
          <small>{count(items.length)}</small>
        </h2>
        {extras}
        <SearchBox
          placeholder="Search items or ID"
          value={query}
          set={(s) => {
            setQuery(s);
            setPage(0);
          }}
        />
      </div>
      {inv.toolbar}
      <div className="item-grid columns">
        <div className="inv-first">
          {inv.checkbox(inv.filtered, 'Select all matching items')}
          <span>Item</span>
        </div>
        <span>{header('quantity', 'Quantity')}</span>
        <span>{header('price', 'Unit price')}</span>
        <span>{header('value', 'Market value')}</span>
        <span>Transfer</span>
      </div>
      {visible.map((g, index) => {
        const item = g.find((i) => query && match(i.id, query)) || g[0];
        const q = item.marketName ? prices[item.marketName] : undefined;
        const loading = !!item.marketName && waiting.has(item.marketName);
        const active = loading && item.marketName === sync?.current;
        const paused = loading && !!sync?.retryAt;
        const missing = !!item.marketName && unavailable.has(item.marketName);
        const action = paused
          ? 'Steam paused'
          : active
          ? q
            ? 'Updating price…'
            : 'Fetching price…'
          : loading
          ? 'Price queued'
          : missing
          ? q?.estimated
            ? 'No Steam listing'
            : 'No price available'
          : '';
        const stamp = q && (q.unavailable || Date.now() - q.at >= DAY ? 'Last known' : 'Updated');
        return (
          <Fragment key={key(item)}>
            <div className="item-grid item-row">
              <div className="inv-first">
                {inv.checkbox(g, 'Select all ' + key(item))}
                {inv.rowToggle(g)}
                <span className="unit-title">
                  <Art item={item} index={index} />
                  <span>
                    {key(item)}
                    {inv.tradeLock(g)}
                    {item.float != null && (
                      <em className="inv-float">
                        {g.length === 1
                          ? 'Float ' +
                            item.float.toFixed(7) +
                            (item.stickers?.length ? ' · ' + item.stickers.length + ' stickers' : '')
                          : g.length + ' copies · Expand for floats & stickers'}
                      </em>
                    )}
                    <em>
                      {market !== 'steam'
                        ? marketNames[market] + (q ? '' : ' · No listing')
                        : q?.estimated
                        ? 'CSGO Trader · ' + q.salesPeriod + ' sales'
                        : tools.state.steamSource === 'sales'
                        ? 'No sales price'
                        : action ||
                          stamp ||
                          (item.marketName ? 'Awaiting Steam price' : 'No market listing matched')}
                      {q && ' · ' + (action && !q.estimated ? 'Last ' : '') + timestamp(q.at)}
                    </em>
                  </span>
                </span>
              </div>
              <span>
                <RollingNumber value={count(g.length)} />
              </span>
              <span className={'price-cell' + (active ? ' fetching' : '')} aria-busy={loading}>
                {paused ? <PauseCircle size={15} /> : loading && <LoaderCircle size={15} className="spin" />}
                {(!loading || q) && <Price items={[item]}>{valuation(q?.value, q?.estimated)}</Price>}
              </span>
              <strong>
                <Price items={g}>{valuation(q && q.value * g.length, q?.estimated)}</Price>
              </strong>
              <button className="soft" disabled={tools.busy} onClick={() => transfer({ item, unit })}>
                {unit ? <ArrowUpFromLine size={15} /> : <ArrowDownToLine size={15} />}
                {unit ? 'Move out' : 'Move in'}
              </button>
            </div>
            {inv.details(g, (x) => transfer({ item: x, unit }))}
          </Fragment>
        );
      })}
      {!results.length && (
        <div className="empty">
          <PackageOpen />
          {query || items.length ? 'No matching items.' : 'No items here yet.'}
        </div>
      )}
      {pages > 1 && (
        <div className="pagination">
          <button aria-label="Previous page" disabled={!current} onClick={() => setPage(current - 1)}>
            <ChevronLeft />
          </button>
          {current + 1} / {pages}
          <button aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
            <ChevronRight />
          </button>
        </div>
      )}
    </section>
  );
}
