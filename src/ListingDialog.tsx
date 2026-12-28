import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Store, X } from 'lucide-react';
import { count, euro, group, type Item, type State, valuation } from './model';
import { PriceContext } from './Price';
import './listings.css';

type Props = { items: Item[]; state: State; close: () => void };
const pageSize = 8;

export function ListingDialog({ items, state, close }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const quotes = useContext(PriceContext)?.books.steam ?? {};
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const [opening, setOpening] = useState(false);
  const [message, setMessage] = useState('');
  const [opened, setOpened] = useState(new Set<string>());
  const groups = useMemo(() => group(items.filter((x) => x.marketName && x.multiSell)), [items]);
  const singles = items.filter((x) => x.marketName && !x.multiSell);
  const unavailable = items.filter((x) => !x.marketName);
  const locks = items.filter((x) => (x.tradableAfter ?? 0) > Date.now()).length;
  const pages = Math.ceil(groups.length / pageSize);
  const rows = groups.slice(page * pageSize, (page + 1) * pageSize).map((copies) => {
    const item = copies[0];
    const value = quantities[item.id] ?? String(copies.length);
    const n = Number(value);
    const valid = value !== '' && Number.isInteger(n) && n >= 0 && n <= copies.length;
    return { item, copies, value, valid, selected: valid ? copies.slice(0, n) : [] };
  });
  const batch = rows.flatMap((r) => r.selected);
  const complete = batch.every((x) => quotes[x.marketName!]?.value != null);
  const total = complete ? batch.reduce((sum, x) => sum + quotes[x.marketName!].value, 0) : undefined;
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
        'Opened in your browser. Check the account, quantity and proceeds in Steam before confirming.'
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
          : 'Could not open Steam.'
      );
    } finally {
      setOpening(false);
    }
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
            <Store size={22} /> Sell on Steam
          </h2>
          <button className="icon-btn" aria-label="Close listing preview" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <p>
          Set prices and confirm in your browser. Check that Steam is signed in as{' '}
          <b>{state.account?.name ?? 'your account'}</b>. OpenVault only opens the review page.
        </p>
        {!!locks && (
          <p className="listing-warning">
            {count(locks)} trade locked. Steam checks market eligibility separately.
          </p>
        )}
        {!!groups.length && (
          <>
            <div className="listing-head">
              <strong>Steam MultiSell</strong>
              {pages > 1 && (
                <div>
                  <button aria-label="Previous batch" disabled={!page} onClick={() => changePage(page - 1)}>
                    <ChevronLeft size={17} />
                  </button>
                  Batch {page + 1} / {pages}
                  <button
                    aria-label="Next batch"
                    disabled={page + 1 >= pages}
                    onClick={() => changePage(page + 1)}
                  >
                    <ChevronRight size={17} />
                  </button>
                </div>
              )}
            </div>
            <small>
              Steam chooses copies by name. Enter 0 to skip a group. Use ↗ to open one group at a time.
            </small>
            <div className="listing-grid listing-labels">
              <span>Item</span>
              <span>Steam price</span>
              <span>Quantity</span>
            </div>
            <div className="listing-lines" key={page}>
              {rows.map(({ item, copies, value, valid, selected }) => {
                const quote = quotes[item.marketName!];
                return (
                  <div key={item.id} className="listing-grid">
                    <div className="listing-name">
                      {item.image && <img alt="" src={item.image} />}
                      <div>
                        {item.name}
                        {opened.has(item.id) && <small>Opened in Steam</small>}
                      </div>
                    </div>
                    <span>{valuation(quote?.value, quote?.estimated)}</span>
                    <label>
                      <input
                        type="number"
                        min={0}
                        max={copies.length}
                        step={1}
                        value={value}
                        aria-label={'Quantity for ' + item.name}
                        aria-invalid={!valid}
                        onChange={(e) => setQuantities({ ...quantities, [item.id]: e.target.value })}
                      />
                      / {count(copies.length)}
                    </label>
                    <button
                      className="icon-btn"
                      title={'Open only ' + item.name + ' in Steam'}
                      disabled={!ready || !selected.length}
                      onClick={() => review(selected)}
                    >
                      <ArrowUpRight size={17} />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="listing-summary">
              <div>
                <small>{count(batch.length)} items · Estimate before fees</small>
                <strong>{complete ? euro(total) : 'Missing prices'}</strong>
              </div>
              <button
                className="primary"
                disabled={!ready || !batch.length || rows.some((r) => !r.valid)}
                onClick={() => review(batch)}
              >
                Open Steam MultiSell <ArrowUpRight size={16} />
              </button>
            </div>
          </>
        )}
        {!!singles.length && (
          <>
            <div className="listing-head">
              <strong>Individual items · {count(singles.length)}</strong>
            </div>
            <small>Open the exact copy in your Steam inventory and choose Sell if available.</small>
            <div className="listing-lines">
              {singles.map((x) => (
                <div className="listing-single" key={x.id}>
                  <div>
                    {x.name}
                    <small>
                      #{x.id}
                      {x.float != null && ' · Float ' + x.float.toFixed(8)}
                      {x.stickers?.length ? ' · Stickers ' + count(x.stickers.length) : ''}
                    </small>
                  </div>
                  <button className="soft" disabled={!ready} onClick={() => review([x])}>
                    {opened.has(x.id) ? 'Open again' : 'View in Steam'} <ArrowUpRight size={15} />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        {!!unavailable.length && (
          <details>
            <summary>{count(unavailable.length)} skipped · No market name</summary>
            {unavailable.map((x) => (
              <small key={x.id}>
                {x.name} · #{x.id}
              </small>
            ))}
          </details>
        )}
        {!state.account ? (
          <p>Preview only. Connect Steam to continue.</p>
        ) : (
          state.status !== 'connected' && <p>Reconnect before opening Steam.</p>
        )}
        {message && <p role="status">{message}</p>}
      </div>
    </dialog>
  );
}
