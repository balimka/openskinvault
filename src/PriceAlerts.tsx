import { tr } from './i18n';
import { useContext, useMemo, useState } from 'react';
import { Bell, ChevronDown, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { locale, timestamp, type AlertRequest, type Market, type PriceAlert, type State } from './model';
import { MarketSelect, PriceContext, useMarketNames } from './Price';
import { useCurrency } from './useCurrency';

export function PriceAlerts({ state, demo }: { state: State; demo: boolean }) {
  const sourceNames = { ...useMarketNames(), hybrid: 'Smart Hybrid', sales: 'Steam sales', listings: 'Steam listings' };
  const prices = useContext(PriceContext);
  const { code, rate, money } = useCurrency();
  const [open, setOpen] = useState(false);
  const [market, setMarket] = useState<Market>(prices?.market || 'steam');
  const [side, setSide] = useState<'above' | 'below'>('above');
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState('');
  const [amount, setAmount] = useState({ value: '', code });
  const [preview, setPreview] = useState<PriceAlert[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rules = demo ? preview : state.priceAlerts ?? [];
  const names = useMemo(() => {
    const set = new Set<string>();
    for (const item of state.items) if (item.marketName) set.add(item.marketName);
    for (const u of state.units) for (const item of u.items) if (item.marketName) set.add(item.marketName);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [state.items, state.units]);
  const query = filter.trim().toLowerCase();
  const matches = names.filter(name => name.toLowerCase().includes(query));
  const options = matches.slice(0, 100);
  const item = selected ? (matches.includes(selected) ? selected : '') : options[0] ?? '';
  if (item && !options.includes(item)) options.unshift(item);
  const steam = state.steamSource || 'listings';
  const source = market === 'steam' ? steam : market;
  const disabled = busy || (!demo && (!window.vault || state.status !== 'connected'));
  const value = amount.code === code ? amount.value : '';
  const target = Math.round(Number(value.replace(',', '.')) * 100 / rate);
  const euros = (cents: number) => (cents / 100).toLocaleString(locale('en-US'), { style: 'currency', currency: 'EUR' });
  const valid = /^\d{1,10}([.,]\d{1,2})?$/.test(value) && target > 0 && target <= 100000000;
  function quote(name: string, id: PriceAlert['source']) {
    if (id === 'sales' || id === 'listings' || id === 'hybrid') {
      if (id !== steam) return;
      const price = prices?.rawBooks.steam[name];
      return id === 'listings' && price?.estimated ? undefined : price?.value;
    }
    return prices?.rawBooks[id][name]?.value;
  }
  async function change(request: AlertRequest) {
    if (disabled) return;
    setError('');
    setBusy(true);
    try {
      if (request.action === 'add' && rules.some(r =>
        r.source === request.source && r.name === request.name &&
        r.side === request.side && r.target === request.target)) {
        setError(tr('This price alert already exists.'));
        return;
      }
      if (demo) {
        if (request.action === 'add') {
          setPreview([{ ...request, id: (preview[0]?.id ?? 0) + 1, enabled: true, firedAt: null }, ...preview]);
        } else if (request.action === 'remove') {
          setPreview(preview.filter(rule => rule.id !== request.id));
        } else {
          setPreview(preview.map(rule => rule.id === request.id ? { ...rule, enabled: request.enabled } : rule));
        }
      } else {
        await window.vault!.changeAlert(state.account!.id, request);
      }
      if (request.action === 'add') setAmount({ value: '', code });
    } catch {
      setError(tr('Could not update alerts. Check your connection and selected item.'));
    } finally {
      setBusy(false);
    }
  }
  const current = quote(item, source);
  return (
    <section className="panel price-alerts">
      <button type="button" className="alerts-toggle" aria-expanded={open} aria-controls="price-alert-editor"
        onClick={() => setOpen(!open)}>
        <Bell size={18} />
        {tr('Price alerts')} <span>{rules.length}</span>
        <ChevronDown size={18} />
      </button>
      <div id="price-alert-editor" hidden={!open}>
        <p className="alert-help">
          {demo
            ? tr('Preview only. Demo alerts disappear when you leave Markets and never send notifications.')
            : tr('Desktop alerts use new quotes for items you own while connected, even in the tray. Each target must be crossed again and can notify at most once per hour.')}
        </p>
        <form className="alert-form" onSubmit={event => {
          event.preventDefault();
          if (item && valid) void change({ action: 'add', source, side, target, name: item });
        }}>
          <label>{tr('Find an item')}
            <input type="search" value={filter} placeholder={tr('Search inventory and storage')}
              onChange={e => { setFilter(e.target.value); setSelected(''); setAmount({ value: '', code }); }} />
          </label>
          <label className="alert-item">{tr('Item')}
            <select value={item} onChange={e => setSelected(e.target.value)} disabled={!options.length}>
              {!item && <option disabled value="">{options.length ? tr('Select an item') : tr('No matches')}</option>}
              {options.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label>{tr('Market')}
            <MarketSelect label={tr('Alert market')} market={market} change={setMarket} />
          </label>
          <label>{tr('Condition')}
            <select value={side} onChange={e => setSide(e.target.value as 'above' | 'below')}>
              <option value="above">{tr('Rises to or above')}</option>
              <option value="below">{tr('Falls to or below')}</option>
            </select>
          </label>
          <label>{tr('Target (')}{code})
            <input type="text" inputMode="decimal" placeholder="0.00" maxLength={13} value={value}
              disabled={!item} onChange={e => { setSelected(item); setAmount({ value: e.target.value, code }); }} />
          </label>
          <button type="submit" className="primary" disabled={disabled || !valid || !item || rules.length >= 100}>
            <Plus size={16} />{tr('Add alert')}
          </button>
        </form>
        <p className="alert-help" aria-live="polite">
          {matches.length > 100 && tr('Showing the first 100 matches. ')}
          {tr(sourceNames[source])} · {current === undefined ? tr('Waiting for a price') : money(current)}
          {code !== 'EUR' && <> {tr('· Target fixed in EUR')} {valid && euros(target)}</>}
          {valid && current !== undefined &&
            (side === 'above' ? Math.round(current * 100) >= target : Math.round(current * 100) <= target) &&
            tr(' · Already at target. Alerts start on the next crossing.')}
          {rules.length >= 100 && tr(' · Limit of 100 alerts reached.')}
        </p>
        {error && <p role="alert">{error}</p>}
        {rules.map(rule => {
          const paused = (rule.source === 'listings' || rule.source === 'sales' || rule.source === 'hybrid') && rule.source !== steam;
          const price = quote(rule.name, rule.source);
          return (
            <div className="alert-row" key={rule.id}>
              <div>
                <b>{rule.name}</b>
                <small>
                  {tr(sourceNames[rule.source])} · {!rule.enabled ? tr('Paused') : paused ? tr('Inactive Steam source')
                    : !names.includes(rule.name) ? tr('Not in inventory') : price === undefined ? tr('Waiting for a price') : money(price)}
                  {rule.firedAt && <> {tr('· Last triggered')} {timestamp(rule.firedAt)}</>}
                </small>
              </div>
              <strong>{rule.side === 'above' ? '≥' : '≤'} {money(rule.target / 100)}
                {code !== 'EUR' && <small>{euros(rule.target)}</small>}
              </strong>
              <button type="button" className="soft" disabled={disabled}
                aria-label={(rule.enabled ? tr('Pause alert for ') : tr('Resume alert for ')) + rule.name}
                title={rule.enabled ? tr('Pause alert') : tr('Resume alert')}
                onClick={() => change({ action: 'enable', id: rule.id, enabled: !rule.enabled })}>
                {rule.enabled ? <Pause size={15} /> : <Play size={15} />}
              </button>
              <button type="button" className="soft" disabled={disabled}
                aria-label={tr('Remove alert for ') + rule.name} title={tr('Remove alert')}
                onClick={() => change({ action: 'remove', id: rule.id })}>
                <Trash2 size={15} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
