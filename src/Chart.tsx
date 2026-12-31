import { tr } from './i18n';
import { useId, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Eye, EyeOff, Minus } from 'lucide-react';
import {
  DAY,
  locale,
  percentLabel,
  delta,
  ranges,
  timestamp,
  type Quote,
  type Item,
  type Coverage,
} from './model';

import { Price } from './Price';
import { RollingNumber } from './RollingNumber';
import { useCurrency } from './useCurrency';

function coordinates(
  points: Quote[],
  w: number,
  h: number,
  from: number,
  to: number,
  low: number,
  high: number
) {
  return points.map((p) => ({
    x: ((p.at - from) * w) / (to - from || 1),
    y: h - ((p.value - low) * h) / (high - low || 1),
    p,
  }));
}
function path(coords: { x: number; y: number }[]) {
  return coords.map(({ x, y }, i) => (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2)).join('');
}
function thin(list: Quote[], limit: number) {
  if (list.length <= limit) return list;
  return Array.from({ length: limit }, (_, i) => list[Math.round((i * (list.length - 1)) / (limit - 1))]);
}
export function Spark({ points, up }: { points: Quote[]; up: boolean }) {
  if (points.length < 2) return <span className="muted">—</span>;
  const id = points.map((p) => p.value);
  const low = Math.min(...id),
    high = Math.max(...id);
  const coords = coordinates(thin(points, 55), 105, 25, points[0].at, points.at(-1)!.at, low, high);
  return (
    <svg className="spark" viewBox="-1 -2 107 29" aria-hidden="true">
      <path
        d={path(coords)}
        fill="none"
        stroke={up ? '#00a56a' : '#e86661'}
        strokeWidth="1.85"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
export function Change({ change, large = false }: { change: ReturnType<typeof delta>; large?: boolean }) {
  const { money } = useCurrency();
  if (!change) return <span className="muted">{large ? tr('Waiting for a baseline') : '—'}</span>;
  const { diff, percent } = change;
  const Icon = diff > 0 ? ArrowUpRight : diff < 0 ? ArrowDownRight : Minus;
  const sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
  return (
    <span
      className={'change ' + (diff < 0 ? 'neg' : diff === 0 ? 'flat' : 'pos')}
      title={sign + money(Math.abs(diff))}
    >
      <Icon size={large ? 17 : 15} strokeWidth={2.25} />
      {(large || percent === undefined) && <RollingNumber value={sign + money(Math.abs(diff))} />}
      {percent !== undefined && (
        <RollingNumber value={(large ? ' (' : sign) + percentLabel(Math.abs(percent)) + (large ? ')' : '')} />
      )}
    </span>
  );
}
export function Trend({
  points,
  compare,
  days,
  select,
  value,
  estimated,
  sales,
  items,
  coverage,
  title,
  now,
}: {
  points: Quote[];
  compare?: boolean;
  days: number;
  select: (d: number) => void;
  value?: number;
  estimated?: boolean;
  sales?: boolean;
  items: Item[];
  coverage: Coverage;
  title: string;
  now: number;
}) {
  const [cursor, setCursor] = useState<number>();
  const { valuation, money, rate, code } = useCurrency();
  const [mask, setMask] = useState(false);
  const id = useId();
  const from = now - days * DAY;
  const filtered = thin(
    points.filter((p) => p.at >= from && p.at <= now),
    225
  );
  const originals = compare ? filtered.flatMap(p => p.original === undefined ? [] : [{ ...p, value: p.original }]) : [];
  const vals = [...filtered, ...originals].map((p) => p.value);
  const min = Math.min(...vals),
    max = Math.max(...vals);
  const gap = max - min || Math.max(1, min * 0.03);
  const padding = Math.max(0.03, gap * 0.12);
  const low = Math.max(0, min - padding),
    high = max + padding;
  const span = (high - low) * rate;
  const decimals = span < 0.3 ? 2 : span < 3 ? 1 : 0;
  const coords = coordinates(filtered, 700, 160, from, now, low, high);
  const rawCoords = coordinates(originals, 700, 160, from, now, low, high);
  const focus =
    cursor !== undefined && coords.length > 0
      ? coords.reduce((best, c) => (Math.abs(c.x - cursor) < Math.abs(best.x - cursor) ? c : best))
      : undefined;
  const point = focus || coords.at(-1);
  const d = path(coords);
  const stamp = (at: number) =>
    new Date(at).toLocaleString(
      locale('en-GB'),
      days === 1 ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }
    );
  const baseline = estimated && !sales ? undefined : delta(points, days, value, now, coverage);
  return (
    <section className="trend panel" data-currency={code}>
      <div className="trend-top">
        <div>
          <div className="eyeline">
            {title}
            <button
              className="eye"
              aria-label={mask ? tr('Show chart values') : tr('Hide chart values')}
              onClick={() => setMask(!mask)}
            >
              {mask ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <div className="hero-value">
            {mask ? (
              '••••••'
            ) : (
              <Price
                items={items}
                quantity={coverage.quantity}
                partial={value !== undefined && coverage.priced < coverage.quantity}
              >
                {valuation(value, estimated)}
              </Price>
            )}
          </div>
          <div className="gain">
            {!mask &&
              (estimated && !sales ? <span>{tr('Awaiting Steam prices')}</span> : <Change large change={baseline} />)}
            <span>{days === 1 ? tr('Past 24 hours') : tr('Past ') + days + tr(' days')}</span>
          </div>
        </div>
        <div className="segments" aria-label={tr('Time range')}>
          {ranges.map((r) => (
            <button
              key={r}
              onClick={() => {
                select(r);
                setCursor(undefined);
              }}
              aria-pressed={days === r}
            >
              {r === 1 ? tr('24H') : r + tr('D')}
            </button>
          ))}
        </div>
      </div>
      {compare && point && point.p.original !== undefined && (
        <div className="paired-values">
          <span>{timestamp(point.p.at)}</span>
          <span className="paired-adjusted">{tr('Realistic valuation')} <b>{mask ? '•••' : money(point.p.value)}</b></span>
          <span className="paired-original">{tr('Original price')} <b>{mask ? '•••' : money(point.p.original)}</b></span>
          <span>{tr('Difference')} <b>{mask ? '•••' : money(point.p.value - point.p.original)}</b></span>
        </div>
      )}
      {point && coords.length > 1 ? (
        <div className="graph">
          <div
            className="plot"
            onPointerLeave={() => setCursor(undefined)}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setCursor(((e.clientX - rect.x) * 700) / rect.width);
            }}
          >
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="gridline" style={{ top: (i * 100) / 3 + '%' }}>
                <span>
                  {mask
                    ? '•••'
                    : money(high - ((high - low) * i) / 3, decimals)}
                </span>
              </div>
            ))}
            <svg viewBox="0 0 700 160" preserveAspectRatio="none" aria-label={tr('Portfolio value over time')}>
              <defs>
                <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="#b4ff00" stopOpacity=".33" />
                  <stop offset="1" stopColor="#b4ff00" stopOpacity=".008" />
                </linearGradient>
              </defs>
              <path
                d={d + ' L' + coords.at(-1)!.x + ' 160 L' + coords[0].x + ' 160 Z'}
                fill={'url(#' + id + ')'}
              />
              <path
                vectorEffect="non-scaling-stroke"
                d={d}
                stroke="#b4ff00"
                strokeWidth="2.8"
                fill="none"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {rawCoords.length > 1 && <path className="original-series" d={path(rawCoords)}
                vectorEffect="non-scaling-stroke" stroke="#ffbf62" strokeWidth="2"
                strokeDasharray="6 5" fill="none" />}
            </svg>
            <div className="plot-dot" style={{ left: point.x / 7 + '%', top: point.y / 1.6 + '%' }} />
            {focus && (
              <div
                className="plot-tip"
                style={{
                  left: 'clamp(72px,' + focus.x / 7 + '%, calc(100% - 72px))',
                  top: 'clamp(5px,' + focus.y / 1.6 + '%, 100%)',
                }}
              >
                {timestamp(focus.p.at)}
                {!mask && focus.p.priced !== undefined && (
                  <div>
                    {focus.p.priced} / {focus.p.quantity} {tr('priced')}
                  </div>
                )}
                <strong>{mask ? '••••' : money(focus.p.value)}</strong>
                {compare && !mask && focus.p.original !== undefined &&
                  <div>{tr('Original price')} · {money(focus.p.original)}</div>}
              </div>
            )}
            <div className="ticks">
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i}>{stamp(from + (days * DAY * i) / 5)}</span>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="graph-empty">{tr('The chart appears after two recorded values.')}</div>
      )}
    </section>
  );
}
