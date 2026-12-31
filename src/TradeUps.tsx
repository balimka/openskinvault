import { desktopMessage, tr } from './i18n';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpFromLine, ArrowUpRight, Check, FlaskConical, ImageOff, Plus, Search, X } from 'lucide-react';
import { type State, type Market, type Catalog, type Item, marketNames, timestamp, percentLabel } from './model';
import { useCurrency } from './useCurrency';
import { MarketSelect, useMarketNames } from './Price';
import { RollingNumber } from './RollingNumber';
import { TradeFinder } from './TradeFinder';
import { quoteSnapshot, readSheets } from './marketSheets';
import { bestExits, type ExitBook, feeLabels, feeSchedule, outcomePrice } from './finder';
import { TradeHistory, TradeViews, type TradeView } from './TradeHistory';
import { forecast, valueContract, candidates, size, fits, type TradeIndex, type Picked } from './trade';
import { example, demoQuote, samples } from './tradeDemo';
import './trade.css';

type Props = {
  state: State;
  primary: Market;
  realistic: boolean;
  books: Record<Market, State['prices']>;
  now: number;
  demo: boolean;
  busy: boolean;
  act: (run: () => Promise<void>) => Promise<void>;
};
const errorText = (e: unknown) =>
  e instanceof Error
    ? desktopMessage(e.message)
    : tr('Check your inventory before continuing.');
const colors = ['#8193a1', '#3387bb', '#425be2', '#8945d9', '#c53191', '#dc4841'];
function Skin({ row }: { row: Picked }) {
  return (
    <span className="tu-skin" style={{ borderColor: colors[row.src.tier] }}>
      <b>{row.item.name}</b>
      <small>
        {row.trade.wear.toFixed(7)} · {row.unit ? row.location : tr('Inventory')} · {row.src.collection.replace(/^The | Collection$/g, '')}
        {row.trade.extras ? tr(' · Customized') : ''}
      </small>
    </span>
  );
}
type Receipt = { id: string; name?: string; historyWarning?: boolean };
function TradeResult({ receipt, item, dismiss }: { receipt: Receipt; item?: Item; dismiss: () => void }) {
  const card = useRef<HTMLElement>(null);
  const [failed, setFailed] = useState<string>();
  const name = item?.name ?? receipt.name ?? tr('New item');
  const wear = item?.float;
  useEffect(() => {
    card.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <section
      className="panel tu-receipt"
      style={{ '--grade': item?.rarityColor ?? 'var(--ink)' } as CSSProperties}
      ref={card}
    >
      <div className="tu-art">
        {item?.image && failed !== item.image ? (
          <img alt={name} src={item.image} onError={() => setFailed(item.image)} />
        ) : (
          <ImageOff size={28} aria-label={tr('Preview unavailable')} />
        )}
      </div>
      <div role="status" aria-atomic="true" className="tu-received">
        <div className="tu-confirmed">
          <Check size={17} strokeWidth={3} /> {tr('Trade-up confirmed')}
        </div>
        <h2>{name}</h2>
        {receipt.historyWarning && <p role="alert">{tr('Contract confirmed, but local history could not be saved.')}</p>}
        <small>
          {item?.rarity && <b>{item.rarity}</b>}
          {!item && tr('Waiting for inventory · ')}#{receipt.id}
        </small>
      </div>
      <div className="tu-wear">
        <small>Float</small>
        {wear == null ? (
          <strong>{item ? '—' : '…'}</strong>
        ) : (
          <>
            <strong title={String(wear)}>{wear.toFixed(8)}</strong>
            <div className="tu-scale" aria-hidden="true">
              <i style={{ left: wear * 100 + '%' }} />
            </div>
          </>
        )}
      </div>
      <button className="tu-dismiss" aria-label={tr('Dismiss trade-up result')} onClick={dismiss}>
        <X size={18} />
      </button>
    </section>
  );
}
export function TradeUps({ state, primary, books, now, demo, busy, act, realistic }: Props) {
  const { money } = useCurrency();
  const [index, setIndex] = useState<TradeIndex | undefined>(demo ? example : undefined);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState<string | Receipt>('');
  const [view, setView] = useState<TradeView>('builder');
  const [unique, setUnique] = useState(false);
  const [routeMode,setRouteMode]=useState<'off'|'cash'|'wallet'>('off');
  const [routes,setRoutes]=useState<{key:string;exits:ExitBook}>();
  const labels=useMarketNames();
  const [deductFees, setDeductFees] = useState(false);
  const [market, setMarket] = useState(primary);
  const [ids, setIds] = useState<string[]>(demo ? samples.slice(0, 10).map((x) => x.item.id) : []);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [grade, setGrade] = useState('');
  const [order, setOrder] = useState('Price');
  const [limit, setLimit] = useState(60);
  const [quotes, setQuotes] = useState<{ key: string; data: Catalog }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState('');
  const [consent, setConsent] = useState(false);
  const account = state.account?.id;
  useEffect(() => {
    if (demo) return;
    let active = true;
    setError('');
    window
      .vault!.tradeCatalog()
      .then((data) => {
        if (active) setIndex(data);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [demo, attempt]);
  useEffect(() => {
    if (!index || demo || now - index.at < 86400000) return;
    dialog.current?.close();
    setIndex(undefined);
    setAttempt((n) => n + 1);
  }, [now, index, demo]);
  const all = useMemo(
    () => (demo ? samples : index ? candidates(state, index) : []),
    [demo, index, state.items, state.units]
  );
  const byId = useMemo(() => new Map(all.map((x) => [x.item.id, x])), [all]);
  const picks = ids.flatMap((id) => byId.get(id) ?? []);
  const changed = ids.length !== picks.length;
  const first = picks[0];
  const required = first ? size(first) : grade === 'Covert' ? 5 : 10;
  const stored = picks.filter((x) => x.unit);
  const outcomes = index && !changed ? forecast(picks, index) : [];
  const names = JSON.stringify(outcomes.map((x) => x.name));
  const feed = market === 'steam' ? state.estimates : state.markets?.[market];
  const quoteKey = JSON.stringify([market, realistic, feed?.at, feed?.fetched, names,
    realistic && [state.skinportSales?.at, state.estimates?.fetched, ...Object.values(state.markets ?? {}).map(m => m?.fetched)]]);
  useEffect(() => {
    if (demo || names === '[]') return;
    let active = true;
    window
      .vault!.tradePrices(market, JSON.parse(names), realistic)
      .then((data) => {
        if (active) setQuotes(data && data.fetched === feed?.fetched ? { data, key: quoteKey } : undefined);
      })
      .catch(() => {
        if (active) setQuotes(undefined);
      });
    return () => {
      active = false;
    };
  }, [market, quoteKey, demo, names, feed?.fetched]);
  function price(name: string) {
    if (demo) return demoQuote(name, market);
    return (
      books[market][name]?.value ??
      (quotes?.key === quoteKey && quotes.data.expires > now ? quotes.data.prices[name] : undefined)
    );
  }
  const inputPrice = (x: Picked) => (x.item.marketName ? price(x.item.marketName) : undefined);
  const net = deductFees;
  const cross = net && routeMode!=='off';
  const snapshot = cross && outcomes.length ? quoteSnapshot({books,state,market,demo,now,realistic},[],outcomes.map(o=>o.name),true,routeMode==='wallet') : undefined;
  useEffect(()=>{
    if(!snapshot)return;
    let stopped=false;
    void readSheets(snapshot,()=>stopped).then(data=>{
      if(!stopped && data.sheets)setRoutes({key:snapshot.key,exits:bestExits(data.sheets)});
    }).catch(()=>{if(!stopped)setRoutes(undefined)});
    return ()=>{stopped=true};
  },[snapshot?.key]);
  const exits=snapshot && routes?.key===snapshot.key?routes.exits:undefined;
  const basis = cross ? tr('Best net sale per outcome')+' · '+tr('Input cost')+' '+labels[market] : !net ? tr('before fees') : market === 'steam' ? tr('Full input cost · Steam sale fee deducted')
    : tr('Sale fee deducted') + ' · ' + feeLabels[market];
  const fees = net ? feeSchedule(market, demo, feed, quotes?.key===quoteKey && quotes.data.expires>now ? quotes.data : undefined) : null;
  if (fees?.nativeCents && realistic) {
    for (const { name } of outcomes) if (books[market][name]?.original !== undefined) delete fees.nativeCents[name];
  }
  const priced = outcomes.map((x) => ({ ...x, exit:exits?.[x.name]?.market, price: cross ? exits?.[x.name]?.net : outcomePrice(price(x.name), fees, x.name) }));
  const { cost, expected, gain } = valueContract(picks.map(inputPrice), priced);
  const ready = !!outcomes.length;
  const canAct = !demo && !!account && state.status === 'connected' && !busy;
  const stamp = JSON.stringify([
    index?.at,
    market,
    net,
    picks.map((x) => [x.item.id, x.unit, x.item.name, x.trade, inputPrice(x)]),
    priced,
    net && outcomes.map(x=>price(x.name)),
  ]);
  const validReview = stamp === review && ready && canAct && !stored.length;
  const filtered = all
    .filter(
      (x) =>
        (!source || (x.unit ?? 'loose') === source) &&
        (!grade || x.src.rarity === grade) &&
        (!first || fits(first, x)) &&
        [x.item.name, x.location, x.src.collection, x.item.id]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase())
    )
    .sort((a, b) =>
      order === 'Float'
        ? a.trade.wear - b.trade.wear
        : order === 'Name'
        ? a.item.name.localeCompare(b.item.name)
        : (inputPrice(a) ?? Infinity) - (inputPrice(b) ?? Infinity)
    );
  function toggle(id: string) {
    setIds(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);
    setResult('');
  }
  function withdraw(row: Picked) {
    if (!canAct || !row.unit) return;
    void act(async () => {
      setResult('');
      try {
        await window.vault!.move(row.unit!, row.item.id, 'out');
        setResult(
          tr('Withdrawal acknowledged. Verify the item in Inventory. If its ID changed, select it again.')
        );
      } catch (e) {
        setResult(errorText(e));
      }
    });
  }
  function submit() {
    if (!validReview || !consent || !index) return;
    const catalogAt = index.at;
    dialog.current?.close();
    void act(async () => {
      setResult(tr('Waiting for confirmation and CS2…'));
      try {
        const response = await window.vault!.craft(account!, ids, catalogAt);
        if (response.cancelled) {
          setResult(tr('Cancelled. No contract sent.'));
          return;
        }
        setIds([]);
        setResult(response);
      } catch (e) {
        setResult(errorText(e));
      }
    });
  }
  const tabs = <TradeViews view={view} busy={busy} onChange={setView} />;
  if (view === 'history')
    return <div className="tu">{tabs}<TradeHistory account={account} demo={demo} /></div>;
  if (!index)
    return (
      <div className="tu">
      {tabs}
      <div className="panel tu-loading">
        {error || tr('Loading collection and wear data…')}{' '}
        {error && (
          <button className="soft" onClick={() => setAttempt(attempt + 1)}>
            {tr('Retry')}
          </button>
        )}
      </div>
      </div>
    );
  if (view === 'finder') return <div className="tu">
    {tabs}
    <TradeFinder realistic={realistic} unique={unique} setUnique={setUnique} all={all} index={index} books={books} state={state} now={now}
      busy={busy} demo={demo} market={market} change={setMarket}
      load={(selection,across,wallet) => {
        setRouteMode(across?(wallet?'wallet':'cash'):'off');
        setIds(selection);
        setSource('');
        setGrade('');
        setQuery('');
        setResult('');
        setConsent(false);
        setReview('');
        setDeductFees(true);
        setView('builder');
        window.scrollTo(0,0);
      }}/>
  </div>;
  return (
    <div className="tu">
      {tabs}
      <section className="tu-summary">
        <div className="tu-heading">
          <FlaskConical size={22} />
          <div>
            <h2>
              {first ? (first.trade.st ? 'StatTrak™ ' : '') + first.src.rarity + tr(' contract') : tr('New contract')}
            </h2>
            <small>
              {first?.src.tier === 5
                ? first.trade.st
                  ? tr('StatTrak™ knife')
                  : tr('Knife or gloves')
                : tr('10 matching skins · 5 for Covert')}
            </small>
          </div>
        </div>
        <div>
          <small>{tr('Input cost')}</small>
          <strong>
            <RollingNumber value={money(cost)} />
          </strong>
        </div>
        <div>
          <small>{tr('Expected value')}</small>
          <strong>
            <RollingNumber value={money(expected)} />
          </strong>
        </div>
        <div>
          <small>{tr('Expected profit')}</small>
          <strong className={gain == null ? '' : gain < 0 ? 'tu-down' : 'tu-up'}>
            {gain != null && gain > 0 ? '+' : ''}
            <RollingNumber value={money(gain)} />
          </strong>
        </div>
        <MarketSelect label={tr('Trade-up market')} market={market} change={setMarket} />
      </section>
      {cross ? <label className="tu-fees"><input type="checkbox" checked disabled={busy} onChange={()=>setRouteMode('off')}/>
        {tr('Cross-Market Optimizer')} · {basis}{routeMode==='wallet'?' · '+tr('Include Steam Wallet credit'):''}</label>
      : <label className="tu-fees"><input type="checkbox" checked={deductFees} disabled={busy}
        onChange={e=>setDeductFees(e.target.checked)}/>
        {market==='steam' ? tr('Deduct Steam sale fee from outcomes') : tr('Deduct sale fee')+' · '+feeLabels[market]}</label>}
      {!!index.excluded && (
        <div className="tu-note" role="status">
          {tr('Some collections are unavailable because their outcome data is incomplete. Only complete contracts are shown.')}
        </div>
      )}
      {demo && (
        <div className="tu-note">
          {tr('Interactive example · Sample prices and a limited outcome pool. No real items can be moved or consumed.')}
        </div>
      )}
      {typeof result !== 'string' ? (
        <TradeResult
          key={result.id}
          receipt={result}
          item={state.items.find((item) => item.id === result.id)}
          dismiss={() => setResult('')}
        />
      ) : (
        result && (
          <div className="tu-note" role="status">
            {result}
          </div>
        )
      )}
      <div className="tu-grid">
        <section className="panel tu-picker">
          <div className="tu-head">
            <h2>
              {tr('Eligible skins')} <small>{filtered.length}</small>
            </h2>
            <select aria-label={tr('Sort eligible skins')} value={order} onChange={(e) => setOrder(e.target.value)}>
              {['Price', 'Float', 'Name'].map((x) => (
                <option key={x} value={x}>{tr(x)}</option>
              ))}
            </select>
          </div>
          <label className="tu-search">
            <Search size={16} />
            <input
              aria-label={tr('Find skins')}
              placeholder={tr('Search skin, collection or ID')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="tu-filters">
            <select aria-label={tr('Item location')} value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">{tr('All locations')}</option>
              <option value="loose">{tr('Inventory')}</option>
              {[...new Map(all.filter((x) => x.unit).map((x) => [x.unit, x.location]))].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <select
              aria-label={tr('Rarity')}
              disabled={!!first}
              value={first?.src.rarity ?? grade}
              onChange={(e) => setGrade(e.target.value)}
            >
              <option value="">{tr('All rarities')}</option>
              {[...new Set(all.map((x) => x.src.rarity))].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          <div className="tu-list">
            {filtered.slice(0, limit).map((x) => {
              const picked = ids.includes(x.item.id);
              return (
                <button
                  key={x.item.id}
                  type="button"
                  className="tu-row"
                  aria-pressed={picked}
                  title={x.src.collection + ' · #' + x.item.id}
                  onClick={() => toggle(x.item.id)}
                  disabled={busy || (!picked && ids.length >= required)}
                >
                  {x.item.image && <img alt="" loading="lazy" src={x.item.image} />}
                  <Skin row={x} />
                  <b>{money(inputPrice(x))}</b>
                  {picked ? <Check size={17} /> : <Plus size={17} />}
                </button>
              );
            })}
            {!filtered.length && (
              <p>
                {tr('No matching skins. Try another location or rarity. Only loaded collections with an eligible upgrade are listed.')}
              </p>
            )}
            {filtered.length > limit && (
              <button className="soft" onClick={() => setLimit(limit + 60)}>
                {tr('Show more')}
              </button>
            )}
          </div>
        </section>
        <div className="tu-right">
          <section className="panel">
            <div className="tu-head">
              <h2>
                {tr('Selected')}{' '}
                <small>
                  {picks.length} / {required}
                </small>
              </h2>
              <button
                className="link"
                disabled={!ids.length || busy}
                onClick={() => {
                  setIds([]);
                  setGrade('');
                  setResult('');
                }}
              >
                {tr('Clear all')}
              </button>
            </div>
            <div className="tu-progress">
              {Array.from({ length: required }, (_, i) => (
                <i key={i} className={i < picks.length ? 'filled' : ''} />
              ))}
            </div>
            {!picks.length && (
              <p>
                {tr('Select a skin to set the rarity and StatTrak type. Combine collections to change the odds.')}
              </p>
            )}
            {changed && (
              <p role="alert">
                {tr('Selection changed.')}{' '}
                <button className="link" onClick={() => setIds(picks.map((x) => x.item.id))}>
                  {tr('Remove missing items')}
                </button>
              </p>
            )}
            <div className="tu-selected">
              {picks.map((x) => (
                <div className="tu-row" key={x.item.id} title={x.src.collection + ' · #' + x.item.id}>
                  <Skin row={x} />
                  {x.unit && (
                    <button className="soft" disabled={!canAct} onClick={() => withdraw(x)}>
                      <ArrowUpFromLine size={14} />
                      {tr('Withdraw')}
                    </button>
                  )}
                  <button
                    disabled={busy}
                    aria-label={tr('Remove ') + x.item.id}
                    onClick={() => toggle(x.item.id)}
                  >
                    <X size={16} />
                  </button>
                </div>
              ))}
            </div>
            {stored.length > 0 && (
              <p>{tr('Withdraw each stored skin to Inventory before confirming. Withdrawals are separate moves.')}</p>
            )}
            <button
              className="primary tu-review"
              disabled={!ready || !!stored.length || !canAct}
              onClick={() => {
                setConsent(false);
                setReview(stamp);
                dialog.current?.showModal();
              }}
            >
              {tr('Review trade-up')} <ArrowUpRight size={17} />
            </button>
          </section>
          <section className="panel">
            <div className="tu-head">
              <h2>
                {tr('Possible outcomes')} <small>{priced.length}</small>
              </h2>
              {ready && <small>{priced.filter((x) => x.price != null).length} {tr('priced')}</small>}
            </div>
            {!ready ? (
              <p>{net ? tr('Complete the selection to see estimated profit after sale fees.') : tr('Complete the selection to see estimated odds, output floats and profit before fees.')}</p>
            ) : (
              <>
                {gain != null && cost != null && (
                  <p>
                    {tr('Estimated chance of profit')}{' '}
                    <b>
                      {percentLabel(
                        100 * priced.reduce((total, x) => total + (x.price! > cost ? x.chance : 0), 0)
                      )}
                    </b>{' '}
                    {basis}
                  </p>
                )}
                <div className="tu-results">
                  {priced.map((x) => (
                    <div key={x.name} className="tu-row">
                      <strong>{percentLabel(x.chance * 100)}</strong>
                      <span>
                        <b>{x.name}</b>{x.exit && <small>{labels[x.exit]}</small>}
                        <small>{x.float == null ? 'Vanilla' : 'Float ≈ ' + x.float.toFixed(7)}</small>
                      </span>
                      <b>
                        {money(x.price)}
                        <small>{cost != null && x.price != null ? money(x.price - cost) : '—'}</small>
                      </b>
                    </div>
                  ))}
                </div>
                {(cost == null || expected == null) && (
                  <p>{tr('Missing quotes. Profit requires every input and outcome price.')}</p>
                )}
              </>
            )}
            <p>
              {net ? basis : tr('Estimates before fees. Each input has equal weight, split across its collection’s eligible finishes. Phases share a listing. Rare odds, float boundaries and prices may differ in CS2.')}
            </p>
            {!demo && (
              <small>
                {tr('Catalog')} {timestamp(index.at)} · {marketNames[market]}{' '}
                {feed && feed.expires > now ? timestamp(feed.at) : tr('· limited prices')}
              </small>
            )}
          </section>
        </div>
      </div>
      <dialog ref={dialog} className="tu-dialog" aria-label={tr('Review trade-up')}>
        <div className="tu-head">
          <h2>{tr('Review trade-up')}</h2>
          <button onClick={() => dialog.current?.close()} aria-label={tr('Close review')}>
            <X />
          </button>
        </div>
        <p>
          {state.account?.name} · {marketNames[market]} {tr('· Input cost')} {money(cost)} {tr('· Expected profit')}{' '}
          {money(gain)} · {basis}
        </p>
        <div className="tu-confirm-list">
          {picks.map((x) => (
            <div className="tu-row" key={x.item.id}>
              <Skin row={x} />
              <small>#{x.item.id}</small>
              <b>{money(inputPrice(x))}</b>
            </div>
          ))}
        </div>
        <p>
          {tr('One random result. Prices and outcomes are estimates. Stickers, customizations and Souvenir status will be lost.')}
        </p>
        <label>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> {tr('I understand that all')} {required} {tr('items will be permanently consumed.')}
        </label>
        {!validReview && <p>{tr('Selection, prices or connection changed. Close and review again.')}</p>}
        <button className="primary tu-review" disabled={!consent || !validReview} onClick={submit}>
          {tr('Continue to final confirmation')}
        </button>
      </dialog>
    </div>
  );
}
