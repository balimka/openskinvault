import { desktopMessage, tr } from './i18n';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, ChevronDown, Download, LockKeyhole, Pencil, Store, TriangleAlert, X } from 'lucide-react';
import { PriceContext, useMarketNames } from './Price';
import { ListingDialog } from './ListingDialog';
import type { StartMove } from './MoveProgress';
import { inventoryCsv } from './csv';
import { useCurrency } from './useCurrency';
import {
  type Item,
  type InventoryAction,
  type State,
  type Row,
  type Market,
  count,
  fullTimestamp,
  key,
  timestamp,
} from './model';
import './inventory.css';
export type ManagerProps = {
  state: State;
  busy: boolean;
  startMove: StartMove;
  act: (run: () => Promise<void>, success?: string) => Promise<void>;
  quotes: State['prices'];
};
type Panel = 'rename' | 'batch' | 'open' | 'equip';
const options = (items: Item[], prop: 'collection' | 'rarity') =>
  [...new Set(items.flatMap((x) => (x[prop] ? [x[prop]!] : [])))].sort();
export async function saveInventory(csv: string) {
  if (window.vault) return window.vault.saveCsv(csv);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'OpenSkinVault.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return true;
}
function useTradeLocks(items: Item[]) {
  const [revision, tick] = useState(0);
  const locks = useMemo(() => {
    const now = Date.now();
    const active = new Map<string, number>();
    for (const item of items) {
      if (item.tradableAfter && item.tradableAfter > now) active.set(item.id, item.tradableAfter);
    }
    return active;
  }, [items, revision]);
  useEffect(() => {
    if (!locks.size) return;
    // One wake-up for the entire inventory, even when hundreds of copies share a deadline.
    const delay = Math.min(...locks.values()) - Date.now();
    const timer = setTimeout(() => tick((n) => n + 1), Math.max(0, Math.min(delay, 2147483647)));
    return () => clearTimeout(timer);
  }, [locks]);
  return locks;
}

export function useInventoryTools(
  items: Item[],
  unit: Row | undefined,
  market: Market,
  query: string,
  reset: () => void,
  { state, busy, act, quotes, startMove }: ManagerProps
) {
  const [collection, setCollection] = useState('');
  const currency = useCurrency();
  const [rarity, setRarity] = useState('');
  const [lockedOnly, setLockedOnly] = useState(false);
  const locks = useTradeLocks(items);
  const [highOnly, setHighOnly] = useState(false);
  const warnings = useContext(PriceContext)?.warnings;
  const markets = useMarketNames();
  const highCount = useMemo(() => items.filter(x => x.marketName && warnings?.has(x.marketName)).length, [items, warnings]);
  const [selected, select] = useState<string[]>([]);
  const [expanded, expand] = useState('');
  const [limit, setLimit] = useState(25);
  const [panel, setPanel] = useState<Panel>();
  const [listing, setListing] = useState<Item[]>();
  const [target, setTarget] = useState('');
  const [name, setName] = useState('');
  const [dest, setDest] = useState('');
  const [team, setTeam] = useState(0);
  const [slot, setSlot] = useState(-1);
  const [ack, setAck] = useState(false);
  const [report, setReport] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  const demo = !state.account;
  const connected = !demo && state.status === 'connected';
  const lists = useMemo(
    () => ({ collections: options(items, 'collection'), rarities: options(items, 'rarity') }),
    [items]
  );
  useEffect(() => {
    if (collection && !lists.collections.includes(collection)) setCollection('');
    if (rarity && !lists.rarities.includes(rarity)) setRarity('');
  }, [collection, rarity, lists]);
  useEffect(() => {
    if (panel || busy || !selected.length) return;
    const available = new Set(items.map((x) => x.id));
    if (selected.some((id) => !available.has(id))) select(selected.filter((id) => available.has(id)));
  }, [items, panel, busy, selected]);
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return items.filter(
      (x) =>
        (!lockedOnly || locks.has(x.id)) &&
        (!highOnly || (x.marketName && warnings?.has(x.marketName))) &&
        (!collection || x.collection === collection) &&
        (!rarity || x.rarity === rarity) &&
        (!term ||
          [key(x), x.id, x.collection, x.rarity, x.float, ...(x.stickers || []).map((s) => s.name)]
            .join(' ')
            .toLowerCase()
            .includes(term))
    );
  }, [items, collection, rarity, query, lockedOnly, locks, highOnly, warnings]);
  const chosen = new Set(selected);
  const picked = items.filter((x) => chosen.has(x.id));
  const exact = items.find((x) => x.id === target);
  const gear = exact?.loadout;
  const box = exact?.container;
  const keys = box?.keyDef ? state.items.filter((x) => x.keyDef === box.keyDef) : [];
  const to = state.units.find((x) => x.id === dest && x.id !== unit?.id);
  const between = !!unit && !!dest;
  const free = 1000 - state.items.length - state.units.length;
  const room = unit && !between ? free : 1000 - (to?.count || 0);
  const current = state.items.find((i) => i.equipped?.some((x) => x.team === team && x.slot === slot));
  const canSend =
    connected &&
    !busy &&
    (panel === 'rename'
      ? !!unit && !!name.trim() && name.trim() !== unit.name
      : panel === 'batch'
      ? (!unit || unit.loaded) && (unit && !between ? true : !!to?.loaded) &&
        (!between || free >= 1) && picked.length === selected.length && picked.length > 0 && room >= picked.length
      : panel === 'equip'
      ? !!gear?.teams.includes(team) && gear.slots.includes(slot) && current?.id !== target
      : panel === 'open' && !!box && ack && (!box.keyDef || keys.some((x) => x.id === dest)));
  useEffect(() => {
    const el = ref.current;
    if (!panel || !el) return;
    el.showModal();
    return () => el.close();
  }, [panel]);
  function show(next: Panel, item?: Item) {
    setReport('');
    setName(unit?.name || '');
    setTarget(item?.id || '');
    setAck(false);
    setDest('');
    setTeam(item?.loadout?.teams[0] || 0);
    setSlot(item?.loadout?.slots.length === 1 ? item.loadout.slots[0] : -1);
    setPanel(next);
  }
  function toggle(rows: Item[]) {
    const updated = new Set(selected);
    const remove = rows.every((x) => updated.has(x.id));
    for (const x of rows)
      if (remove) updated.delete(x.id);
      else updated.add(x.id);
    select([...updated]);
  }
  function submit() {
    if (!canSend || !state.account || !panel) return;
    const owner = state.account.id;
    const action: InventoryAction =
      panel === 'rename'
        ? { type: panel, id: unit!.id, name: name.trim() }
        : panel === 'batch'
        ? between
          ? { type: panel, unit: unit!.id, destination: to!.id, direction: 'between', ids: selected }
          : { type: panel, unit: (unit || to)!.id, direction: unit ? 'out' : 'in', ids: selected }
        : panel === 'equip'
        ? { type: panel, id: target, team, slot }
        : { type: panel, id: target, key: dest || undefined };
    if (action.type === 'batch') {
      const byId = new Map(picked.map(item => [item.id, item]));
      startMove({ items: action.ids.map(id => byId.get(id)!), from: unit?.name, to: to?.name, batch: true },
        () => window.vault!.manage(owner, action));
      select([]);
      setPanel(undefined);
      return;
    }
    void act(async () => {
      try {
        const result = await window.vault!.manage(owner, action);
        setReport(desktopMessage(result.message));
      } catch (e) {
        setReport(
          e instanceof Error
            ? desktopMessage(e.message)
            : tr('Check your inventory.')
        );
      } finally {
        setPanel(undefined);
      }
    });
  }
  const exportRows = selected.length ? picked : filtered;

  const toolbar = (
    <>
      <div className="inv-tools">
        <select
          aria-label={tr('Filter by collection')}
          value={collection}
          onChange={(e) => {
            setCollection(e.target.value);
            reset();
          }}
        >
          <option value="">{tr('All collections')}</option>
          {lists.collections.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          aria-label={tr('Filter by rarity')}
          value={rarity}
          onChange={(e) => {
            setRarity(e.target.value);
            reset();
          }}
        >
          <option value="">{tr('All rarities')}</option>
          {lists.rarities.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {(locks.size > 0 || lockedOnly) && (
          <button
            className="inv-lock-filter"
            aria-pressed={lockedOnly}
            onClick={() => {
              setLockedOnly(!lockedOnly);
              reset();
            }}
          >
            <LockKeyhole size={14} /> {tr('Trade locked ·')} {count(locks.size)}
          </button>
        )}
        {(highCount > 0 || highOnly) && (
          <button className="inv-high-filter" aria-pressed={highOnly}
            onClick={() => { setHighOnly(!highOnly); reset(); }}>
            <TriangleAlert size={14} /> {tr('High prices')} · {count(highCount)}
          </button>
        )}
        <span>{count(filtered.length)} {tr('matching')}</span>
        {unit && (
          <button className="soft" disabled={busy} onClick={() => show('rename')}>
            <Pencil size={14} />
            {tr('Rename')}
          </button>
        )}
        <button
          className="soft"
          disabled={busy || !exportRows.length}
          onClick={() =>
            void act(async () => {
              if (await saveInventory(inventoryCsv(exportRows, unit?.name || 'Inventory', market, quotes, currency, demo)))
                setReport(tr('Exported ') + count(exportRows.length) + tr(' items · ') + 'CSV.');
            })
          }
        >
          <Download size={14} />
          {selected.length ? tr('Export selected') : tr('Export CSV')}
        </button>
      </div>
      {!!selected.length && (
        <div className="inv-selection">
          <strong>{count(selected.length)} {tr('selected')}</strong>
          <button className="link" disabled={busy} onClick={() => select([])}>
            {tr('Clear')}
          </button>
          <button className="soft" disabled={busy} onClick={() => show('batch')}>
            <ArrowLeftRight size={15} />
            {unit ? tr('Move to…') : tr('Move in')} ({selected.length})
          </button>
          {!unit && (
            <button
              className="soft"
              disabled={busy || picked.length !== selected.length}
              onClick={() => setListing(picked)}
            >
              <Store size={15} /> {tr('Sell on Steam')}
            </button>
          )}
        </div>
      )}
      {listing && <ListingDialog items={listing} state={state} close={() => setListing(undefined)} />}
      {report && (
        <div className="inv-report" role="status">
          {report}
          <button aria-label={tr('Dismiss result')} onClick={() => setReport('')}>
            <X size={15} />
          </button>
        </div>
      )}
      {panel && (
        <dialog
          ref={ref}
          className="inv-dialog"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && busy) e.preventDefault();
          }}
          onClose={(e) => {
            if (e.currentTarget.open) return;
            if (busy && e.currentTarget.isConnected) e.currentTarget.showModal();
            else setPanel(undefined);
          }}
          onCancel={(e) => {
            e.preventDefault();
            if (!busy) setPanel(undefined);
          }}
        >
          <div className="dialog-inner">
            <div className="section-title">
              <h2>
                {
                  {
                    batch: tr('Move selected items'),
                    rename: tr('Rename storage unit'),
                    equip: tr('Equip skin'),
                    open: tr('Open container'),
                  }[panel]
                }
              </h2>
              <button
                className="icon-btn"
                disabled={busy}
                aria-label={tr('Close dialog')}
                onClick={() => setPanel(undefined)}
              >
                <X size={18} />
              </button>
            </div>
            {(panel === 'open' || panel === 'equip') && (
              <div className="inv-target">
                <strong>{exact?.name || tr('Item unavailable')}</strong>
                <small>
                  #{target}
                  {exact?.float != null ? ' · Float ' + exact.float.toFixed(8) : ''}
                </small>
              </div>
            )}
            {panel === 'rename' && (
              <>
                <p>
                  {unit?.name} · #{unit?.id}
                </p>
                <label>
                  {tr('New name')}{' '}
                  <input maxLength={20} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <small>{name.length}{tr('/20 · Changes the name in CS2.')}</small>
              </>
            )}
            {panel === 'batch' && (
              <>
                <p>
                  {selected.length} {tr('items from')} {unit?.name || tr('Inventory')}
                  {unit ? ' · #' + unit.id : ''}
                </p>
                <div className="inv-batch-list">
                  {picked.map((x) => (
                    <div key={x.id}>
                      {x.name} <small>#{x.id}</small>
                    </div>
                  ))}
                </div>
                <label>
                  {tr('Destination')}
                  <select
                    disabled={busy}
                    aria-label={tr('Batch destination')}
                    value={dest}
                    onChange={(e) => setDest(e.target.value)}
                  >
                    <option value="">{unit ? tr('Inventory · ') + free + tr(' free') : tr('Choose a storage unit')}</option>
                    {state.units.filter((u) => u.id !== unit?.id).map((u) => (
                      <option key={u.id} value={u.id} disabled={!u.loaded || u.count + picked.length > 1000}>
                        {u.name} · {1000 - u.count} {tr('free · #')}{u.id}
                      </option>
                    ))}
                  </select>
                </label>
                {between && (
                  <p role={free < 1 ? 'alert' : undefined}>
                    {free < 1 ? tr('Free one Inventory slot to continue. ') : ''}
                    {tr('Each item passes through Inventory. If a move stops halfway, check Inventory and both units.')}
                  </p>
                )}
                {picked.length !== selected.length && (
                  <p role="alert">{tr('Selection changed. Clear the selection and try again.')}</p>
                )}
                {room < picked.length && <p role="alert">{tr('Not enough free slots.')}</p>}
                <p>{tr('CS2 confirms each move separately. Stopping leaves completed moves in place.')}</p>
              </>
            )}
            {panel === 'equip' && gear && (
              <>
                <label>
                  {tr('Team')}
                  <select value={team} onChange={(e) => setTeam(+e.target.value)}>
                    {gear.teams.map((t) => (
                      <option key={t} value={t}>
                        {t === 2 ? tr('Terrorists') : tr('Counter-Terrorists')}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {tr('Loadout slot')}
                  <select value={slot} onChange={(e) => setSlot(+e.target.value)}>
                    {gear.slots.length > 1 && <option value={-1}>{tr('Select a slot')}</option>}
                    {gear.slots.map((x, i) => (
                      <option key={x} value={x}>
                        {tr(gear.type)}
                        {gear.slots.length > 1 ? ' ' + (i + 1) : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  {current?.id === target
                    ? tr('Already equipped.')
                    : tr('Replaces ') + (current?.name || tr('the skin in this slot')) + '.'}
                </p>
              </>
            )}
            {panel === 'open' && box && (
              <>
                {box.keyDef ? (
                  keys.length ? (
                    <select aria-label={tr('Matching key')} value={dest} onChange={(e) => setDest(e.target.value)}>
                      <option value="">{tr('Select a matching key')}</option>
                      {keys.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name} · #{x.id}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p role="alert">{tr('Requires')} {box.keyName} {tr('in Inventory. No keys will be purchased.')}</p>
                  )
                ) : (
                  <p>{tr('No key required.')}</p>
                )}
                <label className="inv-consent">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />{tr('I understand the container')}{box.keyDef ? tr(' and key') : ''} {tr('will be permanently consumed for one random result.')}
                </label>
              </>
            )}
            {demo ? (
              <p>{tr('Preview only. Connect Steam to manage items.')}</p>
            ) : (
              !connected && <p>{tr('Wait for a live CS2 connection.')}</p>
            )}
            <button className="primary full" disabled={!canSend} onClick={submit}>
                {busy
                  ? tr('Waiting for CS2…')
                  : {
                      rename: tr('Confirm rename'),
                      batch: tr('Confirm moves'),
                      equip: tr('Confirm equip'),
                      open: tr('Review opening'),
                    }[panel]}
            </button>
          </div>
        </dialog>
      )}
    </>
  );
  function checkbox(rows: Item[], label: string) {
    const checked = rows.length > 0 && rows.every((x) => chosen.has(x.id));
    return (
      <input
        type="checkbox"
        className="inv-check"
        checked={checked}
        aria-label={label}
        disabled={!rows.length || busy}
        ref={(el) => {
          if (el) el.indeterminate = !checked && rows.some((x) => chosen.has(x.id));
        }}
        onChange={() => toggle(rows)}
      />
    );
  }
  function rowToggle(group: Item[]) {
    const title = key(group[0]);
    return (
      <button
        className="inv-expand"
        aria-label={tr('Details for ') + title}
        aria-expanded={expanded === title}
        onClick={() => {
          expand(expanded === title ? '' : title);
          setLimit(25);
        }}
      >
        <ChevronDown size={16} />
      </button>
    );
  }
  function priceWarning(item: Item) {
    if (!item.marketName) return null;
    return warnings?.get(item.marketName)?.map(flag => {
      const label = markets[flag.market] + ' · ' + flag.ratio.toFixed(1) + '×';
      const detail = tr('High prices') + ' · ' + label + ' · ' + currency.money(flag.price) +
        ' · ' + tr('Peer median') + ' ' + currency.money(flag.median, 3);
      return <span key={flag.market} className="inv-high" title={detail} aria-label={detail}>
        <TriangleAlert size={13} /> {label}
      </span>;
    });
  }
  function tradeLock(group: Item[]) {
    const dates = group.flatMap((x) => locks.get(x.id) ?? []);
    if (!dates.length) return null;
    const first = Math.min(...dates);
    const grouped = group.length > 1;
    const title = (grouped ? tr('First unlock') : tr('Trade lock ends')) + ' · ' + fullTimestamp(first);
    return (
      <span className="inv-lock" title={title}>
        <LockKeyhole size={12} strokeWidth={2.5} />
        {grouped
          ? count(dates.length) + tr(' of ') + count(group.length) + tr(' trade locked')
          : tr('Trade locked until ') + timestamp(first)}
      </span>
    );
  }
  function details(group: Item[], move: (item: Item) => void) {
    if (expanded !== key(group[0])) return null;
    return (
      <div className="inv-details">
        {group.slice(0, limit).map((x) => (
          <div className="inv-asset" key={x.id}>
            {checkbox([x], tr('Select item ') + x.id)}
            <div>
              <b>#{x.id}</b> {x.float != null && <strong>Float {x.float.toFixed(8)}</strong>}
              {x.seed != null && <span>{tr('Seed')} {x.seed}</span>}
              {tradeLock([x])}
              <small>
                {[
                  x.rarity,
                  x.collection,
                  ...(x.equipped || [])
                    .filter((y) => [2, 3].includes(y.team))
                    .map((y) => tr('Equipped · ') + (y.team === 2 ? 'T' : 'CT')),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              {!!x.stickers?.length && (
                <div className="inv-stickers">
                  {x.stickers.map((s, i) => (
                    <span
                      key={i}
                      title={tr('Slot ') + s.slot + (s.wear != null ? tr(' · Wear ') + s.wear.toFixed(5) : '')}
                    >
                      {s.name.replace(/^Sticker \| /, '')}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {!unit && x.container && (
              <button className="soft" disabled={busy} onClick={() => show('open', x)}>
                {tr('Open')}
              </button>
            )}
            {!unit && x.loadout && (
              <button className="soft" disabled={busy} onClick={() => show('equip', x)}>
                {tr('Equip')}
              </button>
            )}
            <button className="link" disabled={busy} onClick={() => move(x)}>
              {unit ? tr('Move out') : tr('Move in')}
            </button>
          </div>
        ))}
        {group.length > limit && (
          <button className="soft" onClick={() => setLimit(limit + 25)}>
            {tr('Show more copies')}
          </button>
        )}
      </div>
    );
  }
  return { filtered, toolbar, checkbox, rowToggle, details, tradeLock, priceWarning };
}
