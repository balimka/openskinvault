import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { RollingNumber } from './RollingNumber';
import {
  count,
  marketIds,
  marketNames,
  priceSum,
  timestamp,
  type Market,
  type Item,
  type State,
} from './model';
import './price.css';
import { useCurrency } from './useCurrency';

const storageKey = 'openvault.primaryMarket';
export function savedMarket(): Market {
  try {
    const id = localStorage.getItem(storageKey);
    if (id && Object.hasOwn(marketNames, id)) return id as Market;
  } catch {
    /* Storage can be disabled in web previews. */
  }
  return 'steam';
}
export function saveMarket(id: Market) {
  localStorage.setItem(storageKey, id);
}
export function MarketSelect({
  market,
  change,
  label,
}: {
  market: Market;
  change: (market: Market) => void;
  label: string;
}) {
  return (
    <select value={market} aria-label={label} onChange={(e) => change(e.target.value as Market)}>
      {marketIds.map((id) => (
        <option key={id} value={id}>
          {marketNames[id]}
        </option>
      ))}
    </select>
  );
}
type Context = { market: Market; books: Record<Market, State['prices']> };
export const PriceContext = createContext<Context | null>(null);
export function Price({
  items,
  quantity = items.length,
  children,
  partial = false,
}: {
  items: Item[];
  quantity?: number;
  children: ReactNode;
  partial?: boolean;
}) {
  const ctx = useContext(PriceContext);
  const { valuation, code } = useCurrency();
  const id = useId();
  const target = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<DOMRect>();
  const show = () => setBox(target.current?.getBoundingClientRect());
  const hide = () => setBox(undefined);
  useEffect(() => {
    if (!box) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    window.addEventListener('keydown', escape);
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('resize', hide);
      window.removeEventListener('scroll', hide, true);
    };
  }, [box]);
  if (!ctx) return <>{children}</>;
  return (
    <span
      className="price-target"
      ref={target}
      tabIndex={0}
      aria-describedby={box ? id : undefined}
      onMouseEnter={show}
      onFocus={show}
      onMouseLeave={hide}
      onBlur={hide}
    >
      {typeof children === 'string' ? <RollingNumber value={children} /> : children}
      {partial && <sup aria-label="Partial value">*</sup>}
      {box &&
        createPortal(
          <div
            role="tooltip"
            className="market-tip"
            id={id}
            style={{
              left: Math.max(8, Math.min(innerWidth - 288, box.left + box.width / 2 - 140)),
              top: box.bottom + 178 > innerHeight ? box.top - 9 : box.bottom + 9,
              transform: box.bottom + 178 > innerHeight ? 'translateY(-100%)' : undefined,
            }}
          >
            <div className="tip-heading">
              Market prices{' '}
              <span>
                {count(quantity)} {quantity === 1 ? 'item' : 'items'} · {code}
              </span>
            </div>
            {marketIds.map((m) => {
              const book = ctx.books[m];
              const sum = priceSum(items, book, quantity);
              const name = quantity === 1 && items[0]?.marketName;
              const quote = name ? book[name] : undefined;
              const caption = quote
                ? timestamp(quote.at)
                : count(sum.priced) + ' / ' + count(quantity) + ' priced';
              return (
                <div key={m} className={m === ctx.market ? 'tip-active' : ''}>
                  <div>
                    {marketNames[m]}
                    <small>
                      {quote?.salesPeriod
                        ? quote.salesPeriod + ' sales · '
                        : sum.estimated
                        ? 'Estimate · '
                        : ''}
                      {caption}
                    </small>
                  </div>
                  <b>
                    {valuation(sum.value, sum.estimated)}
                    {sum.partial && sum.priced > 0 ? '*' : ''}
                  </b>
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </span>
  );
}
