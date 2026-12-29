import { desktopMessage, tr } from './i18n';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, RotateCcw, Store, X } from 'lucide-react';
import { count, group, type Item, type State } from './model';
import { useCurrency } from './useCurrency';
import { PriceContext } from './Price';
import { RollingNumber } from './RollingNumber';
import { steamPayout, payoutTotals } from './steamFees';
import './listings.css';

type Props = { items: Item[]; state: State; close: () => void };
const pageSize = 8;
type PriceLine = { item: Item; price: string; payout: ReturnType<typeof steamPayout> };

export function ListingDialog({ items, state, close }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  // Keep the rate and currency stable while the user is editing a batch.
  const currency = useCurrency();
  const { code, symbol, format, rate, decimal } = useRef(currency).current;
  const money = (cents: number) => format(cents / 100);
  const quotes = useContext(PriceContext)?.books.steam ?? {};
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const [opening, setOpening] = useState(false);
  const [message, setMessage] = useState('');
  const [opened, setOpened] = useState(new Set<string>());
  const groups = useMemo(() => group(items.filter((x) => x.marketName && x.multiSell)), [items]);
  function estimate(item: Item) {
    const quote = quotes[item.marketName!];
    const suggested = quote?.value === undefined ? '' : decimal(quote.value);
    const price = prices[item.id] ?? suggested;
    const source = price === suggested ? quote?.value : undefined;
    return { item, price, payout: steamPayout(price, rate, source) };
  }
  const singles = items
    .filter((x) => x.marketName && !x.multiSell)
    .map((item) => ({ ...estimate(item), quantity: 1 }));
  const unavailable = items.filter((x) => !x.marketName);
  const locks = items.filter((x) => (x.tradableAfter ?? 0) > Date.now()).length;
  const pages = Math.ceil(groups.length / pageSize);
  const allRows = groups.map((copies) => {
    const item = copies[0];
    const value = quantities[item.id] ?? String(copies.length);
    const n = Number(value);
    const valid = value !== '' && Number.isInteger(n) && n >= 0 && n <= copies.length;
    return { ...estimate(item), copies, value, valid, quantity: valid ? n : 0 };
  });
  const rows = allRows.slice(page * pageSize, (page + 1) * pageSize);
  const batch = rows.flatMap((r) => r.copies.slice(0, r.quantity));
  const subtotal = payoutTotals(rows);
  const total = payoutTotals([...allRows, ...singles]);
  const invalidQuantity = allRows.some((r) => !r.valid);
  const covered = total.priced > 0 && !invalidQuantity;
  const ready = !!state.account && state.status === 'connected' && !opening;
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  async function review(selection: Item[]) {
    if (!ready || !state.account || !selection.length) return;
    setOpening(true);
    setMessage('');
    try {
      await window.vault!.reviewListings(
        state.account.id,
        selection.map((x) => ({ id: x.id, name: x.marketName! }))
      );
      setOpened((prev) => new Set([...prev, ...selection.map((x) => x.id)]));
      setMessage(
        tr('Opened in your browser. Check the account, quantity and proceeds in Steam before confirming.')
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? desktopMessage(error.message)
          : tr('Could not open Steam.')
      );
    } finally {
      setOpening(false);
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
              onChange={(e) => setPrices({ ...prices, [item.id]: e.target.value })}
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
                setPrices(next);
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
    <dialog className="listing-dialog" ref={ref} aria-labelledby="listing-title" onCancel={close}>
      <div className="dialog-inner">
        <div className="section-title">
          <h2 id="listing-title">
            <Store size={22} /> {tr('Sell on Steam')}
          </h2>
          <button className="icon-btn" aria-label={tr('Close listing preview')} onClick={close}>
            <X size={18} />
          </button>
        </div>
        <p>
          {tr('Adjust buyer prices in')} {code} {tr('to estimate your Steam Wallet credit. Enter prices in your wallet currency and confirm in Steam as')}{' '}
          <b>{state.account?.name ?? tr('your account')}</b>.
        </p>
        {(!!groups.length || !!singles.length) && (
          <>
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
                        onChange={(e) => setQuantities({ ...quantities, [item.id]: e.target.value })}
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
                {tr('Open Steam MultiSell')} <ArrowUpRight size={16} />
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
                      {opened.has(x.id) ? tr('Open again') : tr('View in Steam')} <ArrowUpRight size={15} />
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
        {message && <p role="status">{message}</p>}
      </div>
    </dialog>
  );
}
