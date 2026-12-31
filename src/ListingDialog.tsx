import { desktopMessage, tr } from './i18n';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowUpRight, Check, ChevronLeft, ChevronRight, Copy, LoaderCircle, PanelRight, RotateCcw, Store, X } from 'lucide-react';
import { marketTarget } from './MarketSetting';
import { SteamLowest } from './SteamLowest';
import { count, group, type Item, type State } from './model';
import { reconcileListings, validQuantity, type ListingDraft } from './listingDraft';
import { useCurrency } from './useCurrency';
import { PriceContext } from './Price';
import { RollingNumber } from './RollingNumber';
import { discountPrices, stepPrice, steamPayout, payoutTotals } from './steamFees';
import './listings.css';

type Props = { items: Item[]; state: State; close: () => void };
const pageSize = 8;
type PriceLine = { item: Item; price: string; override?: string; payout: ReturnType<typeof steamPayout> };
type MarketLine = PriceLine & { quantity: number };
type MarketGroup = { copies: Item[]; quoteEUR?: number };
type PriceEdits = Record<string, string>;

function MarketPrices({ lines, currency, wallet, owner, money, edit }: {
  lines: MarketLine[]; currency: ReturnType<typeof useCurrency>; wallet?: string; owner?: string;
  money: (cents: number) => string; edit: (changes: PriceEdits) => void;
}) {
  const { code, symbol, rate } = currency;
  const [feedback, setFeedback] = useState<{ id: string; price: string; ok: boolean }>();
  const mismatch = !!wallet && wallet !== code;
  const totals = payoutTotals(lines);
  const discounts = discountPrices(lines, rate);
  function change(changes: PriceEdits) {
    setFeedback(undefined);
    edit(changes);
  }
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(undefined), 2200);
    return () => clearTimeout(timer);
  }, [feedback]);
  async function copy({ item, payout, price }: MarketLine) {
    if (!payout || mismatch) return;
    const value = (payout.gross / 100).toFixed(2);
    const text = price.includes(',') ? value.replace('.', ',') : value;
    const ok = await window.vault!.copyMarketPrice(text, code).catch(() => false);
    setFeedback({ id: item.id, price, ok });
  }
  return (
    <section className="market-prices" id="market-prices" aria-label={tr('Buyer pays')}>
      <div className="market-prices-head">
        <strong>{tr('Buyer pays')} · {code}</strong>
        <p>{tr('Paste the unit price into Buyer pays in Steam.')}</p>
        <SteamLowest lines={lines} currency={currency} owner={owner} wallet={wallet} edit={change} />
        {lines.length > 1 && <button className="market-discount" disabled={!Object.keys(discounts).length}
          onClick={() => change(discounts)}>
          <span>−0.01</span> {tr('This batch')}
        </button>}
        {!wallet && <div className="market-currency-warning" role="status">
          <AlertTriangle size={16} />
          <span>{tr('Check your Steam Wallet currency before pasting.')}</span>
        </div>}
      </div>
      <div className="market-price-list">
        {lines.map(line => {
          const { item, quantity, price, payout } = line;
          const feedbackHere = feedback?.id === item.id && feedback.price === price ? feedback : undefined;
          function step(delta: -1 | 1) {
            const next = payout && stepPrice(price, delta, rate);
            const text = delta === 1 ? '+0.01' : '−0.01';
            return <button className="market-step" disabled={next === undefined}
              aria-label={text + ' ' + code + ' · ' + item.name}
              onClick={() => { if (next !== undefined) change({ [item.id]: next }); }}>
              {text}
            </button>;
          }
          return <div key={item.id} className="market-price-row">
            <div className="market-item">
              {item.image && <img alt="" src={item.image} />}
              <strong>{item.name}</strong>
              <span>×{count(quantity)}</span>
            </div>
            <div className="market-price-action">
              {step(-1)}
              <label className="market-price-field">
                {symbol}
                <input type="text" inputMode="decimal" autoComplete="off" placeholder={tr('Price')}
                  aria-label={tr('Buyer pays for ') + item.name + ' · ' + code}
                  aria-invalid={!!price && !payout} value={price}
                  onChange={event => change({ [item.id]: event.target.value })} />
              </label>
              {step(1)}
            </div>
            <div className="market-price-result">
              {payout ? <div className="market-line-totals">
                <div><span>{tr('Steam + CS2 fees')}</span><span>−{money(payout.fees * quantity)}</span></div>
                <div><span>{tr('Net total')}</span><b>≈ {money(payout.net * quantity)}</b></div>
              </div> : <small className="market-price-error">
                {price ? tr('Min ') + money(Math.round(3 * rate)) + tr(' · 2 decimals') : tr('Enter a price')}
              </small>}
              <button disabled={!payout || mismatch} aria-label={tr('Copy price') + ' · ' + item.name}
                className={feedbackHere?.ok ? 'copied' : ''} onClick={() => void copy(line)}>
                {feedbackHere?.ok ? <Check size={14} /> : <Copy size={14} />}
                <span aria-live="polite">{feedbackHere?.ok ? tr('Copied') : tr('Copy price')}</span>
              </button>
            </div>
            {feedbackHere && !feedbackHere.ok && <small role="alert">{tr('Copy failed')}</small>}
          </div>;
        })}
      </div>
      <div className="market-price-footer" aria-live="polite" aria-atomic="true">
        {!!totals.missing && <small>{tr('Excludes ')}{count(totals.missing)}{tr(' without a valid price.')}</small>}
        <div><span>{tr('Buyers pay')}</span><span>{totals.priced ? money(totals.gross) : '—'}</span></div>
        <div><span>{tr('Steam + CS2 fees')}</span><span>{totals.priced ? '−' + money(totals.fees) : '—'}</span></div>
        <div>
          <span>{totals.missing ? tr('You receive · subtotal') : tr('Net total')}</span>
          <strong>{totals.priced ? '≈ ' + money(totals.net) : '—'}</strong>
        </div>
      </div>
    </section>
  );
}

export function ListingDialog({ items: original, state, close }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  // Keep the rate and currency stable while the user is editing a batch.
  const currency = useRef(useCurrency()).current;
  const { code, symbol, format, rate, decimal } = currency;
  const money = (cents: number) => format(cents / 100);
  const quotes = useContext(PriceContext)?.rawBooks.steam ?? {};
  const [draft, setDraft] = useState<ListingDraft>({ items: original, quantities: {}, prices: {} });
  const current = useMemo(() => reconcileListings(draft, state.items), [draft, state.items]);
  // Persist removals before presenting another review, even if an asset returns later.
  if (current !== draft) setDraft(current);
  const { items, prices, quantities } = current;
  const remaining = useMemo(() => new Set(items.map(item => item.id)), [items]);
  const [requestedPage, setPage] = useState(0);
  const [opening, setOpening] = useState<ReturnType<typeof marketTarget>>();
  const [host, setHost] = useState('steamcommunity.com');
  const [loading, setLoading] = useState(false);
  const [fallback, setFallback] = useState<Item[]>();
  const [marketBatch, setMarketBatch] = useState<MarketGroup[]>([]);
  const [sidebar, setSidebar] = useState(true);
  const embedded = opening === 'embedded';
  const back = () => void window.vault?.closeMarket().catch(() => {});
  const [message, setMessage] = useState('');
  const [opened, setOpened] = useState(new Set<string>());
  const groups = useMemo(() => group(items.filter((x) => x.marketName && x.multiSell)), [items]);
  function editPrices(changes: PriceEdits) {
    setDraft(previous => ({ ...previous, prices: { ...previous.prices, ...changes } }));
  }
  function estimate(item: Item, quoteEUR: number | undefined) {
    const suggested = quoteEUR === undefined ? '' : decimal(quoteEUR);
    const price = prices[item.id] ?? suggested;
    const source = price === suggested ? quoteEUR : undefined;
    return { item, price, override: prices[item.id], payout: steamPayout(price, rate, source) };
  }
  const marketLines = marketBatch.flatMap(({ copies, quoteEUR }) => {
    const live = copies.filter(item => remaining.has(item.id));
    return live.length ? [{ ...estimate(live[0], quoteEUR), quantity: live.length }] : [];
  });
  const singles = items
    .filter((x) => x.marketName && !x.multiSell)
    .map((item) => ({ ...estimate(item, quotes[item.marketName!]?.value), quantity: 1 }));
  const unavailable = items.filter((x) => !x.marketName);
  const locks = items.filter((x) => (x.tradableAfter ?? 0) > Date.now()).length;
  const pages = Math.ceil(groups.length / pageSize);
  const page = Math.min(requestedPage, Math.max(0, pages - 1));
  const allRows = groups.map((copies) => {
    const item = copies[0];
    const value = quantities[item.id] ?? String(copies.length);
    const n = Number(value);
    const valid = validQuantity(value, copies.length);
    return { ...estimate(item, quotes[item.marketName!]?.value), copies, value, valid, quantity: valid ? n : 0 };
  });
  const rows = allRows.slice(page * pageSize, (page + 1) * pageSize);
  const batch = rows.flatMap((r) => r.copies.slice(0, r.quantity));
  const subtotal = payoutTotals(rows);
  const selected = [...allRows, ...singles];
  const total = payoutTotals(selected);
  const invalidQuantity = allRows.some((r) => !r.valid);
  const covered = total.priced > 0 && !invalidQuantity;
  const ready = !!state.account && state.status === 'connected' && !opening;
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const off = window.vault?.onMarketStatus((domain, busy) => {
      setHost(domain);
      setLoading(busy);
    });
    return () => {
      off?.();
      back();
      dialog.close();
    };
  }, []);
  useEffect(() => {
    if (!embedded) return;
    const fit = () => void window.vault?.fitMarket(sidebar).catch(() => {});
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [embedded, sidebar]);
  async function review(selection: Item[], target = marketTarget()) {
    if (!ready || !state.account || !selection.length) return;
    if (target === 'embedded') {
      // Keep the original market suggestions stable, but share user edits with the review.
      setMarketBatch(group(selection).map(copies => ({
        copies, quoteEUR: quotes[copies[0].marketName!]?.value,
      })));
      setSidebar(true);
    }
    setOpening(target);
    setHost('steamcommunity.com');
    setLoading(true);
    setFallback(undefined);
    setMessage('');
    try {
      const result = await window.vault!.reviewListings(
        state.account.id,
        selection.map((x) => ({ id: x.id, name: x.marketName! })),
        target
      );
      if (result === 'failed') {
        setFallback(selection);
        setMessage(tr('Could not open Steam.'));
        return;
      }
      if (result === 'cancelled') {
        setMessage(tr('Steam connection changed.'));
        return;
      }
      setOpened((prev) => new Set([...prev, ...selection.map((x) => x.id)]));
      if (result === 'external')
        setMessage(tr('Opened in your browser. Check the account, quantity and proceeds in Steam before confirming.'));
    } catch (error) {
      setMessage(
        error instanceof Error
          ? desktopMessage(error.message)
          : tr('Could not open Steam.')
      );
    } finally {
      setOpening(undefined);
    }
  }
  function amounts({ item, price, payout }: PriceLine) {
    const custom = prices[item.id] !== undefined;
    const label = item.name + ' #' + item.id;
    return (
      <>
        <div className="listing-price">
          <label>
            {symbol}
            <input
              type="text"
              inputMode="decimal"
              aria-label={tr('Buyer pays for ') + label}
              placeholder={tr('Price')}
              autoComplete="off"
              value={price}
              aria-invalid={!!price && !payout}
              onChange={(e) => editPrices({ [item.id]: e.target.value })}
            />
          </label>
          {!payout && (
            <small>{price ? tr('Min ') + money(Math.round(3 * rate)) + tr(' · 2 decimals') : tr('Enter a price')}</small>
          )}
          {custom ? (
            <button
              className="link"
              aria-label={tr('Reset price for ') + label}
              onClick={() => {
                const next = { ...prices };
                delete next[item.id];
                setDraft({ ...current, prices: next });
              }}
            >
              <RotateCcw size={11} /> {tr('Reset')}
            </button>
          ) : payout && (
            <small>{quotes[item.marketName!]?.estimated ? tr('Estimate') : 'Steam'}</small>
          )}
        </div>
        <div className="listing-net">
          <strong>{payout ? money(payout.net) : '—'}</strong>
          <small>{payout && money(payout.fees) + tr(' fees')}</small>
        </div>
      </>
    );
  }
  function changePage(next: number) {
    setPage(next);
    setMessage('');
  }
  return (
    <dialog className={embedded ? 'market-panel' : 'listing-dialog'} ref={ref} aria-labelledby="listing-title"
      onClose={e => { if (!e.currentTarget.open) close(); }}
      onCancel={e => { e.preventDefault(); if (embedded) back(); else close(); }}>
      {embedded ? <><div className="market-bar">
        <button className="soft" onClick={back}><ChevronLeft size={17} />{tr('Back to review')}</button>
        <div>
          <strong id="listing-title" aria-live="polite">
            {loading ? <LoaderCircle className="spin" size={18} /> : <Store size={18} />}
            Steam Market · {host}
          </strong>
          <p>{tr('Check your Steam account, quantity and proceeds before confirming.')}</p>
        </div>
        <button className="soft market-toggle" aria-controls="market-prices" aria-expanded={sidebar}
          onClick={() => setSidebar(!sidebar)}>
          <PanelRight size={17} />{tr('Prices')}
        </button>
        <button className="icon-btn" title={tr('Close')} aria-label={tr('Close')}
          onClick={() => { back(); close(); }}><X size={20} /></button>
      </div>
      <div hidden={!sidebar}><MarketPrices lines={marketLines} currency={currency} wallet={state.account?.walletCurrency}
        owner={state.status === 'connected' ? state.account?.id : undefined} money={money} edit={editPrices} /></div>
      </> :
      <div className="dialog-inner">
        <div className="section-title">
          <h2 id="listing-title">
            <Store size={22} /> {tr('Sell on Steam')}
          </h2>
          {selected.length > 1 && <button className="market-discount" disabled={invalidQuantity || !selected.some(
            line => line.quantity > 0 && line.payout && stepPrice(line.price, -1, rate)
          )} onClick={() => editPrices(discountPrices(selected, rate))}>
            <span>−0.01</span> {tr('All selected')}
          </button>}
          <button className="icon-btn" aria-label={tr('Close listing preview')} onClick={close}>
            <X size={18} />
          </button>
        </div>
        <p>
          {tr('Adjust buyer prices in')} {code} {tr('to estimate your Steam Wallet credit. Enter prices in your wallet currency and confirm in Steam as')}{' '}
          <b>{state.account?.name ?? tr('your account')}</b>.
        </p>
        {items.length < original.length && <p className="listing-warning" role="alert">
          {tr('Some selected items are no longer available.')}
        </p>}
        {(!!groups.length || !!singles.length) && (
          <>
            <SteamLowest lines={selected} currency={currency} owner={state.account?.id}
              wallet={state.account?.walletCurrency} disabled={!ready || invalidQuantity} edit={editPrices} />
            <div className="listing-totals" aria-live="polite">
              <div>
                <small>{tr('Buyers pay')}</small>
                <strong>
                  <RollingNumber value={covered ? money(total.gross) : '—'} />
                </strong>
              </div>
              <div>
                <small>{tr('Steam + CS2 fees')}</small>
                <strong>
                  <RollingNumber value={covered ? '−' + money(total.fees) : '—'} />
                </strong>
              </div>
              <div>
                <small>{total.missing ? tr('You receive · subtotal') : tr('You receive · all items')}</small>
                <strong>
                  <RollingNumber value={covered ? money(total.net) : '—'} />
                </strong>
              </div>
            </div>
            <small className="listing-coverage">
              {invalidQuantity
                ? tr('Check the quantities before calculating the total.')
                : count(total.priced) +
                  tr(' of ') +
                  count(total.priced + total.missing) +
                  tr(' priced across all batches and individual items.')}
              {!!total.missing &&
                !invalidQuantity &&
                tr(' Excludes ') + count(total.missing) + tr(' without a valid price.')}{' '}
              {code !== 'EUR' && <>1 EUR = {rate.toFixed(4)} {code}{tr('. Converted estimates only.')} </>}
              {tr('Fees estimated in EUR · 5% Steam + 10% CS2, minimum €0.01 each per item.')}
            </small>
          </>
        )}
        {!!locks && (
          <p className="listing-warning">
            {count(locks)} {tr('trade locked. Steam checks market eligibility separately.')}
          </p>
        )}
        {!!groups.length && (
          <>
            <div className="listing-head">
              <strong>Steam MultiSell</strong>
              {pages > 1 && (
                <div>
                  <button aria-label={tr('Previous batch')} disabled={!page} onClick={() => changePage(page - 1)}>
                    <ChevronLeft size={17} />
                  </button>
                  {tr('Batch')} {page + 1} / {pages}
                  <button
                    aria-label={tr('Next batch')}
                    disabled={page + 1 >= pages}
                    onClick={() => changePage(page + 1)}
                  >
                    <ChevronRight size={17} />
                  </button>
                </div>
              )}
            </div>
            <small>
              {tr('Steam chooses copies by name. Enter 0 to skip a group. Use ↗ to open one group at a time.')}
            </small>
            <div className="listing-grid listing-labels">
              <span>{tr('Item')}</span>
              <span>{tr('Quantity')}</span>
              <span>{tr('Buyer pays')}</span>
              <span>{tr('Net each')}</span>
              <span>{tr('Net total')}</span>
            </div>
            <div className="listing-lines" key={page}>
              {rows.map((row) => {
                const { item, copies, value, valid, quantity, payout } = row;
                return (
                  <div key={item.id} className="listing-grid">
                    <div className="listing-name">
                      {item.image && <img alt="" src={item.image} />}
                      <div>
                        {item.name}
                        {opened.has(item.id) && <small>{tr('Opened in Steam')}</small>}
                      </div>
                    </div>
                    <label>
                      <input
                        type="number"
                        min={0}
                        max={copies.length}
                        step={1}
                        value={value}
                        aria-label={tr('Quantity for ') + item.name}
                        aria-invalid={!valid}
                        onChange={(e) => {
                          setFallback(undefined);
                          setMessage('');
                          setDraft({ ...current, quantities: { ...quantities, [item.id]: e.target.value } });
                        }}
                      />
                      / {count(copies.length)}
                    </label>
                    {amounts(row)}
                    <strong>
                      {!valid || (!payout && quantity) ? '—' : money((payout?.net ?? 0) * quantity)}
                    </strong>
                    <button
                      className="icon-btn"
                      title={tr('Open only ') + item.name + tr(' in Steam')}
                      disabled={!ready || !quantity}
                      onClick={() => review(copies.slice(0, quantity))}
                    >
                      <ArrowUpRight size={17} />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="listing-summary">
              <div>
                <small>{tr('This batch ·')} {count(batch.length)} {tr('items')}</small>
                <strong>
                  {rows.some((r) => !r.valid)
                    ? tr('Check quantity')
                    : subtotal.missing
                    ? tr('Missing prices')
                    : money(subtotal.net) + tr(' after fees')}
                </strong>
              </div>
              <button
                className="primary"
                disabled={!ready || !batch.length || rows.some((r) => !r.valid)}
                onClick={() => review(batch)}
              >
                {tr('Open Steam MultiSell')} {marketTarget() === 'external' ? <ArrowUpRight size={16} /> : <ChevronRight size={16} />}
              </button>
            </div>
          </>
        )}
        {!!singles.length && (
          <>
            <div className="listing-head">
              <strong>{tr('Individual items ·')} {count(singles.length)}</strong>
            </div>
            <small>{tr('Open the exact copy in your Steam inventory and choose Sell if available.')}</small>
            <div className="listing-single listing-labels">
              <span>{tr('Item')}</span>
              <span>{tr('Buyer pays')}</span>
              <span>{tr('Net each')}</span>
            </div>
            <div className="listing-lines">
              {singles.map((line) => {
                const x = line.item;
                return (
                  <div className="listing-single" key={x.id}>
                    <div>
                      {x.name}
                      <small>
                        #{x.id}
                        {x.float != null && ' · Float ' + x.float.toFixed(8)}
                        {x.stickers?.length ? tr(' · Stickers ') + count(x.stickers.length) : ''}
                      </small>
                    </div>
                    {amounts(line)}
                    <button className="soft" disabled={!ready} onClick={() => review([x])}>
                      {opened.has(x.id) ? tr('Open again') : tr('View in Steam')}
                      {marketTarget() === 'external' ? <ArrowUpRight size={15} /> : <ChevronRight size={15} />}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
        {!!unavailable.length && (
          <details>
            <summary>{count(unavailable.length)} {tr('skipped · No market name')}</summary>
            {unavailable.map((x) => (
              <small key={x.id}>
                {x.name} · #{x.id}
              </small>
            ))}
          </details>
        )}
        {!state.account ? (
          <p>{tr('Preview only. Connect Steam to continue.')}</p>
        ) : (
          state.status !== 'connected' && <p>{tr('Reconnect before opening Steam.')}</p>
        )}
        {message && <p role="status">{message} {fallback?.every(item => remaining.has(item.id)) && <button className="link" disabled={!ready}
          onClick={() => review(fallback, 'external')}>{tr('External browser')} ↗</button>}</p>}
      </div>}
    </dialog>
  );
}
