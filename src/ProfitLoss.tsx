import { tr } from './i18n';
import { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Pencil, Search, X } from 'lucide-react';
import { group, key, count, percentLabel, type State, type Item, type Market } from './model';
import { useCurrency } from './useCurrency';
import { MarketSelect } from './Price';
import { Art } from './Portfolio';
import { RollingNumber } from './RollingNumber';
import { profit, parsePurchase, SCALE, type Costs } from './profit';
import './personal.css';

function CostEditor({ items, costs, onSave, close }: {
  items: Item[];
  costs: Costs;
  onSave: (ids: string[], micros: number | null) => Promise<void>;
  close: () => void;
}) {
  const { code, rate, decimal } = useCurrency();
  const [reviewed] = useState(() => new Set(items.map(item => item.id)));
  const [scope, setScope] = useState(items.length === 1 ? items[0].id :
    items.some(i => !Object.hasOwn(costs, i.id)) ? 'missing' : 'all');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (items.length !== reviewed.size || items.some(item => !reviewed.has(item.id))) {
    return <div className="cost-editor" role="alert">
      <p>{tr('Inventory changed. Reopen the editor to review the items.')}</p>
      <button type="button" className="soft" onClick={close}>{tr('Close editor')}</button>
    </div>;
  }
  const selected = items.filter(i => scope === 'all' || (scope === 'missing' ? !Object.hasOwn(costs, i.id) : i.id === scope));
  const price = parsePurchase(amount, rate);
  async function save(next: number | null) {
    if (saving || !selected.length) return;
    setSaving(true);
    try {
      await onSave(selected.map(i => i.id), next);
      close();
    } catch { setError(tr('Could not save. Check the inventory and try again.')); }
    finally { setSaving(false); }
  }
  return (
    <form className="cost-editor" onSubmit={event => {
      event.preventDefault();
      if (price !== undefined) void save(price);
    }}>
      <label>{tr('Apply to')}
        <select value={scope} onChange={event => { setScope(event.target.value); setAmount(''); }}>
          <option value="all">{tr('All copies in this row')}</option>
          {items.some(i => !Object.hasOwn(costs, i.id)) && <option value="missing">{tr('Only missing costs')}</option>}
          {items.map(i => <option key={i.id} value={i.id}>
            #{i.id} {i.float !== undefined && ' · ' + i.float.toFixed(7)} {Object.hasOwn(costs, i.id) && ' · ' + decimal(costs[i.id] / SCALE) + ' ' + code}
          </option>)}
        </select>
      </label>
      <label>{tr('Paid per item (')}{code})
        <input aria-label={tr('Purchase price per item')} autoFocus autoComplete="off" inputMode="decimal" value={amount}
          placeholder="0.00" maxLength={15} onChange={e => setAmount(e.target.value)}/>
      </label>
      <button className="primary" type="submit" disabled={saving || !selected.length || price === undefined}>{tr('Save ·')} {count(selected.length)}</button>
      {selected.some(item => Object.hasOwn(costs, item.id)) &&
        <button type="button" className="soft" disabled={saving} onClick={() => void save(null)}>{tr('Clear cost')}</button>}
      <button type="button" className="icon-btn" aria-label={tr('Close editor')} disabled={saving} onClick={close}><X size={18}/></button>
      <p>{amount && price === undefined ? tr('Use a non-negative amount with up to two decimals.') :
        tr('Saving replaces the cost for the selected copies. Non-EUR prices use the current rate and are stored in EUR.')}</p>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function ProfitLoss({ state, books, primary, demo, setDemo }: {
  state: State;
  books: Record<Market, State['prices']>;
  primary: Market;
  demo: Costs | undefined;
  setDemo: (prices: Costs) => void;
}) {
  const owner = state.account?.id;
  const { money, valuation, code } = useCurrency();
  const [market, setMarket] = useState(primary);
  const [location, setLocation] = useState('all');
  const [search, setSearch] = useState('');
  const [paidFilter, setPaidFilter] = useState('all');
  const [editing, setEditing] = useState('');
  const [limit, setLimit] = useState(50);
  const [error, setError] = useState(false);
  const [costs, setCosts] = useState<Costs | undefined>(() => {
    if (owner) return;
    if (demo) return demo;
    const initial: Costs = {};
    for (const [index, item] of [...state.items, ...state.units.flatMap(u => u.items)].entries()) {
      if (index % 10 === 0 || !item.marketName) continue;
      const price = books.steam[item.marketName]?.value;
      if (price) initial[item.id] = Math.round(price * (item.name.length % 3 ? 0.82 : 1.06) * 100) * 10000;
    }
    return initial;
  });
  useEffect(() => {
    if (!owner) return;
    let active = true;
    window.vault!.costs(owner).then(data => { if (active) setCosts(data); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [owner]);
  const prices = books[market];
  const items = useMemo(() => {
    const query = search.trim().toLowerCase();
    const available = location === 'all' || location === 'inventory' ? [...state.items] : [];
    for (const unit of state.units) {
      if (unit.loaded && (location === 'all' || location === unit.id)) {
        for (const item of unit.items) available.push(item);
      }
    }
    return query ? available.filter(i => key(i).toLowerCase().includes(query) || i.id.includes(query)) : available;
  }, [location, search, state.items, state.units]);
  const rows = useMemo(() => group(items).map(copies => ({
    copies, name: key(copies[0]), ...profit(copies, costs ?? {}, prices),
  })).filter(row => paidFilter === 'all' || (paidFilter === 'with' ? row.tracked > 0 : row.tracked === 0))
    .sort((a,b) => Math.abs(b.difference ?? 0) - Math.abs(a.difference ?? 0) || b.copies.length - a.copies.length),
    [items, costs, prices, paidFilter]);
  if (error) return <p role="alert">{tr('Could not load purchase prices.')}</p>;
  if (!costs) return <p role="status">{tr('Loading purchase prices…')}</p>;
  const visible = paidFilter === 'all' ? items : rows.flatMap(row=>row.copies);
  const totals = profit(visible, costs, prices);
  const change = (v?: number) => v !== undefined && v > 0 ? '+' + money(v) : money(v);
  const color = (v?: number) => !v ? '' : v < 0 ? 'profit-down' : 'profit-up';
  const reset = () => { setEditing(''); setLimit(50); };
  return (
    <div className="profit-page">
      <section className="profit-summary panel">
        <div>
          <span>{tr('Unrealized P/L')}</span>
          <strong className={color(totals.difference)}><RollingNumber value={change(totals.difference)}/></strong>
          {totals.percent !== undefined && <span className={color(totals.difference)}>
            {totals.percent < 0 ? <ArrowDownRight size={17}/> : <ArrowUpRight size={17}/>}
            {percentLabel(totals.percent)}
          </span>}
        </div>
        <div><span>{tr('Cost basis')}</span><strong><RollingNumber value={money(totals.cost)}/></strong></div>
        <div><span>{tr('Market value')}</span><strong><RollingNumber value={valuation(totals.value, totals.estimated)}/></strong></div>
        <div><span>{tr('Items compared')}</span><strong>{count(totals.matched)} / {count(visible.length)}</strong></div>
      </section>
      <section className="panel profit-ledger">
        <div className="profit-tools">
          <h2>{tr('Purchase prices')}</h2>
          <label><Search size={16}/><input aria-label={tr('Find purchase')} placeholder={tr('Search items or ID')}
            value={search} onChange={e => { setSearch(e.target.value); reset(); }}/></label>
          <select aria-label={tr('Profit location')} value={location} onChange={e => { setLocation(e.target.value); reset(); }}>
            <option value="all">{tr('All locations')}</option>
            <option value="inventory">{tr('Inventory')}</option>
            {state.units.map(u => <option key={u.id} value={u.id} disabled={!u.loaded}>{u.name}</option>)}
          </select>
          <select className="profit-paid" aria-label={tr('Avg. paid')} value={paidFilter}
            onChange={e => { setPaidFilter(e.target.value); reset(); }}>
            <option value="all">{tr('All items')}</option>
            <option value="with">{tr('With avg. paid')}</option>
            <option value="without">{tr('Without avg. paid')}</option>
          </select>
          <MarketSelect label={tr('Profit market')} market={market} change={setMarket}/>
        </div>
        <p>{tr('Before fees. Totals include only loaded items with both a cost and a current quote.')}</p>
        <p>{count(visible.length - totals.tracked)} {tr('without cost ·')} {count(totals.tracked - totals.matched)} {tr('without a quote for comparison')}</p>
        {!owner && <p>{tr('Sample costs are temporary. Sign in to save your purchase prices.')}</p>}
        <div className="profit-row profit-labels">
          <span>{tr('Item')}</span><span>{tr('Cost entered')}</span><span>{tr('Avg. paid')}</span><span>{tr('Unit price')}</span><span>{tr('Est. P/L')}</span><span/>
        </div>
        {!rows.length && <p>{tr('No matching items.')}</p>}
        {rows.slice(0,limit).map((r, i) => {
          const quote = r.copies[0].marketName ? prices[r.copies[0].marketName] : undefined;
          const paid = r.tracked ? r.copies.reduce((sum, item) => sum + (costs[item.id] ?? 0), 0) / r.tracked / SCALE : undefined;
          return <div key={r.name} className="profit-entry">
            <div className="profit-row">
              <div><Art item={r.copies[0]} index={i}/><b>{r.name}</b></div>
              <span>{count(r.tracked)} / {count(r.copies.length)}</span>
              <span>{money(paid)}</span>
              <span>{valuation(quote?.value, quote?.estimated)}</span>
              <b className={color(r.difference)}>{change(r.difference)}</b>
              <button className="soft" aria-expanded={editing === r.name} title={r.name}
                disabled={!!owner && state.status !== 'connected'}
                onClick={() => setEditing(editing === r.name ? '' : r.name)}>
                <Pencil size={14}/>{r.tracked ? tr('Edit') : tr('Add')}
              </button>
            </div>
            {editing === r.name && <CostEditor key={code} items={r.copies} costs={costs} close={() => setEditing('')}
              onSave={async (ids, micros) => {
                if (owner) await window.vault!.saveCost(owner, ids, micros);
                const next = { ...costs };
                for (const id of ids) {
                  if (micros === null) delete next[id];
                  else next[id] = micros;
                }
                setCosts(next);
                if (!owner) setDemo(next);
              }}/>}
          </div>;
        })}
        {rows.length > limit && <button className="soft profit-more" onClick={() => setLimit(limit + 50)}>{tr('Show more')}</button>}
      </section>
    </div>
  );
}
