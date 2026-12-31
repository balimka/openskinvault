import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, RefreshCw } from 'lucide-react';
import { currencies, type DisplayMoney } from './currency';
import { tr } from './i18n';
import { count, fullTimestamp, type Item } from './model';
import { stepPrice } from './steamFees';

type Row = { item: Item; price: string; override?: string; quantity: number };
type Progress = { total: number; checked: number; updated: number; current?: string;
  skipped: string[]; retryAt?: number; stopped?: boolean };

export function SteamLowest({ lines, currency, owner, wallet, edit, disabled }: {
  lines: Row[]; currency: DisplayMoney; owner?: string; wallet?: string;
  edit: (changes: Record<string, string>) => void; disabled?: boolean;
}) {
  const { code, rate } = currency;
  const [progress, setProgress] = useState<Progress>();
  const run = useRef<AbortController | null>(null);
  const latest = useRef(lines);
  latest.current = lines;
  const mismatch = !!wallet && wallet !== code;
  const walletWarning = wallet && !Object.hasOwn(currencies, wallet)
    ? tr('This wallet currency is not supported. Enter prices directly in Steam.')
    : tr('Change your display currency to match Steam.');
  const available = !!owner && !mismatch;

  function stop() {
    if (!run.current) return;
    run.current.abort();
    run.current = null;
    void window.vault?.cancelListingPrice().catch(() => {});
  }
  useEffect(() => {
    setProgress(undefined);
    return stop;
  }, [owner, available, code]);

  async function check() {
    if (run.current || disabled || !available || !owner || !window.vault) return;
    const groups = new Map<string, Row[]>();
    for (const row of lines) {
      const name = row.item.marketName;
      if (!name || !row.quantity) continue;
      const group = groups.get(name);
      if (group) group.push(row);
      else groups.set(name, [row]);
    }
    const job = new AbortController();
    run.current = job;
    const status: Progress = { total: groups.size, checked: 0, updated: 0, skipped: [] };
    // Live quote refreshes can change the suggested price, but only a user override should take precedence.
    const unchanged = (row: Row) => latest.current.some(next => next.item.id === row.item.id &&
      next.item.marketName === row.item.marketName && next.quantity > 0 && next.override === row.override);
    try {
      for (const [name, group] of groups) {
        const first = group.find(unchanged);
        if (!first) {
          status.skipped = [...status.skipped, name];
          status.checked++;
          continue;
        }
        setProgress({ ...status, current: name });
        const result = await window.vault.listingPrice(owner, first.item.id, code);
        if (job.signal.aborted) return;
        if (result.cancelled) { status.stopped = true; break; }
        if (result.retryAt) { status.retryAt = result.retryAt; break; }
        status.checked++;
        const changes: Record<string, string> = {};
        const cents = result.cents;
        if (cents !== undefined && Number.isSafeInteger(cents) && cents > 0) {
          const next = stepPrice((cents / 100).toFixed(2), -1, rate);
          if (next) {
            for (const row of group) {
              if (unchanged(row)) changes[row.item.id] = row.price.includes(',') ? next.replace('.', ',') : next;
            }
          }
        }
        if (Object.keys(changes).length) {
          edit(changes);
          status.updated++;
        } else status.skipped = [...status.skipped, name];
      }
    } catch { status.stopped = true; }
    finally {
      if (run.current === job) {
        run.current = null;
        setProgress({ ...status });
      }
    }
  }

  const busy = !!progress?.current;
  return <div className="steam-lowest">
    <button className="steam-lowest-button" type="button" disabled={!busy && (disabled || !available || !lines.some(r => r.quantity))}
      title={mismatch ? walletWarning : tr('Use fresh Steam listings. This may raise or lower your prices.')}
      onClick={() => {
        if (!busy) void check();
        else {
          stop();
          setProgress(p => p && { ...p, current: undefined, stopped: true });
        }
      }}>
      {busy ? <><LoaderCircle size={15} className="spin" />{tr('Cancel')} · {progress.checked} / {progress.total}</>
        : <><RefreshCw size={15} />{tr('Steam lowest')} −0.01</>}
    </button>
    {mismatch ? <span className="market-currency-warning">Steam Wallet · {wallet} — {walletWarning}</span> : progress &&
      <div className="steam-lowest-status" role="status">
        {progress.current ? <span className="steam-lowest-current" title={progress.current}>
          {tr('Checking Steam')} · {progress.current}</span> :
          <span>{progress.stopped && tr('Stopped.') + ' '}{tr('Updated')} {count(progress.updated)} / {count(progress.total)}</span>}
        {!!progress.retryAt && <span>{tr('Steam paused')} · {tr('Retry at')} {fullTimestamp(progress.retryAt)}</span>}
        {!!progress.skipped.length && <details>
          <summary>{tr('Unchanged')} · {count(progress.skipped.length)}</summary>
          {progress.skipped.map(name => <div key={name}>{name}</div>)}
        </details>}
      </div>}
  </div>;
}
