import { tr } from './i18n';
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';
import type { PriceWarnings } from './priceOutliers';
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
function usePriceTip() {
  const id = useId();
  const [box, setBox] = useState<DOMRect>();
  const hide = () => setBox(undefined);
  useEffect(() => {
    if (!box) return;
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    window.addEventListener('keydown', escape);
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('resize', hide);
      window.removeEventListener('scroll', hide, true);
    };
  }, [box]);
  return { id, box, setBox, hide };
}
export function EstimateHelp() {
  const { id, box, setBox, hide } = usePriceTip();
  return (
    <button className="estimate-help" type="button" aria-label={tr('What are estimated prices?')}
      aria-describedby={box ? id : undefined}
      onMouseEnter={e => setBox(e.currentTarget.getBoundingClientRect())}
      onFocus={e => setBox(e.currentTarget.getBoundingClientRect())}
      onClick={e => setBox(e.currentTarget.getBoundingClientRect())}
      onMouseLeave={hide} onBlur={hide}>
      <CircleHelp size={15} aria-hidden="true" />
      {box && createPortal(
        <span role="tooltip" className="estimate-tip" id={id} style={{
          left: Math.max(10, Math.min(innerWidth - 330, box.left - 150)),
          ...(box.bottom + 175 < innerHeight ? { top: box.bottom + 6 } : { bottom: innerHeight - box.top + 6 }),
        }}>
          {tr('Each distinct market name counts once, even if you own multiple copies. Estimates use past Steam sales and may differ from current listings.')}
        </span>, document.body)}
    </button>
  );
}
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
  realSources = false,
}: {
  market: Market;
  change: (market: Market) => void;
  label: string;
  realSources?: boolean;
}) {
  const names = useMarketNames();
  return (
    <select value={market} aria-label={label} onChange={(e) => change(e.target.value as Market)}>
      {marketIds.map((id) => (
        <option key={id} value={id}>
          {realSources ? marketNames[id] : names[id]}
        </option>
      ))}
    </select>
  );
}
type Context = {
  market: Market; books: Record<Market, State['prices']>; rawBooks: Record<Market, State['prices']>;
  warnings: PriceWarnings; demo: boolean; realistic: boolean; setRealistic: (value: boolean) => void;
  adjustments: ReturnType<typeof import('./priceOutliers').realisticPrices> | undefined;
};
export const PriceContext = createContext<Context | null>(null);
// Simulated prices do not represent actual offers from any external market.
export function useMarketNames(): Record<Market, string> {
  return marketDisplayNames(!!useContext(PriceContext)?.demo);
}
export function marketDisplayNames(demo: boolean): Record<Market, string> {
  if (!demo) return marketNames;
  const label = tr('Market') + ' ';
  return { steam: 'Steam', csfloat: label + 'A', buff163: label + 'B', skinport: label + 'C', csmoney: label + 'D' };
}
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
  const names = useMarketNames();
  const { valuation, money, code } = useCurrency();
  const { id, box, setBox, hide } = usePriceTip();
  const target = useRef<HTMLSpanElement>(null);
  const first = items[0]?.marketName;
  const flags = box && first && items.every(i => i.marketName === first) ? ctx?.warnings.get(first) : undefined;
  const tipHeight = 50 + marketIds.length * 48 + (flags?.length ?? 0) * 32;
  const show = () => setBox(target.current?.getBoundingClientRect());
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
      {partial && <sup aria-label={tr('Partial value')}>*</sup>}
      {box &&
        createPortal(
          <div
            role="tooltip"
            className="market-tip"
            id={id}
            style={{
              left: Math.max(8, Math.min(innerWidth - 288, box.left + box.width / 2 - 140)),
              top: box.bottom + tipHeight > innerHeight ? Math.max(tipHeight, box.top - 9) : box.bottom + 9,
              transform: box.bottom + tipHeight > innerHeight ? 'translateY(-100%)' : undefined,
            }}
          >
            <div className="tip-heading">
              {tr('Market prices')}{' '}
              <span>
                {count(quantity)} {quantity === 1 ? tr('item') : tr('items')} · {code}
              </span>
            </div>
            {marketIds.map((m) => {
              const flag = flags?.find(f => f.market === m);
              const book = ctx.books[m];
              const sum = priceSum(items, book, quantity);
              const name = quantity === 1 && items[0]?.marketName;
              const quote = name ? book[name] : undefined;
              const caption = quote
                ? timestamp(quote.at)
                : count(sum.priced) + ' / ' + count(quantity) + tr(' priced');
              return (
                <div key={m} className={m === ctx.market ? 'tip-active' : ''}>
                  <div>
                    {names[m]}
                    <small>
                      {quote?.salesPeriod
                        ? tr(quote.salesPeriod + ' sales') + ' · '
                        : sum.estimated
                        ? tr('Estimate · ')
                        : ''}
                      {caption}
                    </small>
                    {flag && <small className="tip-outlier">
                      {ctx.realistic ? tr('Original price') + ' ' + money(flag.price) : flag.ratio.toFixed(1) + '× · ' + tr('Peer median') + ' ' + money(flag.median, 3)}
                    </small>}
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
