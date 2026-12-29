import { tr } from './i18n';
import { useEffect, useState } from 'react';
import { ChevronDown, FlaskConical, History, ImageOff, ScanSearch } from 'lucide-react';
import { fullTimestamp, type Item, type TradeEntry } from './model';
import { example, samples } from './tradeDemo';
import { forecast } from './trade';

function sample(): TradeEntry {
  const skins = samples.slice(0, 10);
  const output = forecast(skins, example)[1];
  return {
    seq: 1,
    confirmed: Date.now() - 3_600_000,
    inputs: skins.map(({ item, trade, src }) => ({ ...item, float: trade.wear, rarity: src.rarity })),
    output: { id: 'demo-result', name: output.name, float: output.float, rarity: 'Covert', rarityColor: '#dc4841' },
  };
}

function Asset({ item }: { item: Item }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="tu-log-asset" style={{ borderColor: item.rarityColor ?? 'var(--rule)' }}>
      {item.image && !failed ? (
        <img src={item.image} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : <ImageOff size={20} aria-hidden="true" />}
      <span>
        <b>{item.name}</b>
        <small>
          {item.rarity && <>{item.rarity} · </>}
          {item.float != null && <>Float {item.float.toFixed(8)} · </>}
          {item.seed != null && <>{tr('Seed')} {item.seed} · </>}
          #{item.id}
        </small>
      </span>
    </span>
  );
}

export function TradeHistory({ account, demo }: { account?: string; demo: boolean }) {
  const [rows, setRows] = useState<TradeEntry[]>(() => demo ? [sample()] : []);
  const [cursor, setCursor] = useState<number>();
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(!demo);
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (demo || !account) return;
    let active = true;
    setLoading(true);
    setError(false);
    window.vault!.tradeHistory(account, cursor).then((page) => {
      if (!active) return;
      setRows((current) => cursor ? [...current, ...page.entries] : page.entries);
      setMore(page.more);
    }).catch(() => {
      if (active) setError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [demo, account, cursor, attempt]);

  return (
    <section className="panel tu-history">
      <h2>{tr('Trade-up history')}</h2>
      <p>{demo
        ? tr('Example contract · No real items were used.')
        : tr('Only contracts confirmed through OpenSkinVault on this device are recorded. Open a result to see the items used.')}</p>
      {rows.map(({ seq, inputs, output, confirmed }) => (
        <details key={seq}>
          <summary>
            <Asset item={output} />
            <span>
              <time dateTime={new Date(confirmed).toISOString()}>{fullTimestamp(confirmed)}</time>
              <small>{inputs.length} {tr('items consumed')}</small>
            </span>
            <ChevronDown size={18} />
          </summary>
          <div className="tu-log-inputs">{inputs.map((item) => <Asset key={item.id} item={item} />)}</div>
        </details>
      ))}
      {!rows.length && !error && !loading && <p>{tr('No confirmed contracts for this account yet.')}</p>}
      {loading && <p role="status">{tr('Loading contracts…')}</p>}
      {error && <p role="alert">{tr('Could not read the local trade-up history.')} <button className="link" onClick={() => retry(attempt + 1)}>{tr('Retry')}</button></p>}
      {more && !error && !loading && (
        <button className="soft" onClick={() => setCursor(rows.at(-1)?.seq)}>{tr('Show older contracts')}</button>
      )}
    </section>
  );
}

export type TradeView = 'builder' | 'finder' | 'history';
export function TradeViews({ view, busy, onChange }: { view: TradeView; busy: boolean; onChange: (value: TradeView) => void }) {
  return (
    <div className="tu-views" role="group" aria-label={tr('Trade-up view')}>
      <button className="soft" aria-pressed={view==='builder'} disabled={busy} onClick={() => onChange('builder')}>
        <FlaskConical size={15} /> {tr('Builder')}
      </button>
      <button className="soft" aria-pressed={view==='finder'} disabled={busy} onClick={() => onChange('finder')}>
        <ScanSearch size={15} /> {tr('Profit finder')}
      </button>
      <button className="soft" aria-pressed={view==='history'} disabled={busy} onClick={() => onChange('history')}>
        <History size={15} /> {tr('History')}
      </button>
    </div>
  );
}
