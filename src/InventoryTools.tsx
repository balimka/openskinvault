import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, ChevronDown, Download, LockKeyhole, Pencil, Store, X } from 'lucide-react';
import { ListingDialog } from './ListingDialog';
import { inventoryCsv } from './csv';
import { useCurrency } from './useCurrency';
import {
  type Item,
  type InventoryAction,
  type State,
  type Row,
  type Market,
  count,
  key,
  marketNames,
  timestamp,
} from './model';
import './inventory.css';
export type ManagerProps = {
  state: State;
  busy: boolean;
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
  { state, busy, act, quotes }: ManagerProps
) {
  const [collection, setCollection] = useState('');
  const currency = useCurrency();
  const [rarity, setRarity] = useState('');
  const [lockedOnly, setLockedOnly] = useState(false);
  const locks = useTradeLocks(items);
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
  const [progress, setProgress] = useState<number>();
  const [stopping, setStopping] = useState(false);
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
        (!collection || x.collection === collection) &&
        (!rarity || x.rarity === rarity) &&
        (!term ||
          [key(x), x.id, x.collection, x.rarity, x.float, ...(x.stickers || []).map((s) => s.name)]
            .join(' ')
            .toLowerCase()
            .includes(term))
    );
  }, [items, collection, rarity, query, lockedOnly, locks]);
  const chosen = new Set(selected);
  const picked = items.filter((x) => chosen.has(x.id));
  const exact = items.find((x) => x.id === target);
  const gear = exact?.loadout;
  const box = exact?.container;
  const keys = box?.keyDef ? state.items.filter((x) => x.keyDef === box.keyDef) : [];
  const to = unit || state.units.find((x) => x.id === dest);
  const room = unit ? 1000 - state.items.length - state.units.length : 1000 - (to?.count || 0);
  const current = state.items.find((i) => i.equipped?.some((x) => x.team === team && x.slot === slot));
  const canSend =
    connected &&
    !busy &&
    (panel === 'rename'
      ? !!unit && !!name.trim() && name.trim() !== unit.name
      : panel === 'batch'
      ? !!to?.loaded && picked.length === selected.length && picked.length > 0 && room >= picked.length
      : panel === 'equip'
      ? !!gear?.teams.includes(team) && gear.slots.includes(slot) && current?.id !== target
      : panel === 'open' && !!box && ack && (!box.keyDef || keys.some((x) => x.id === dest)));
  useEffect(() => {
    const el = ref.current;
    if (!panel || !el) return;
    el.showModal();
    return () => el.close();
  }, [panel]);
  useEffect(() => window.vault?.onBatch((done) => setProgress(done)), []);
  function show(next: Panel, item?: Item) {
    setReport('');
    setName(unit?.name || '');
    setTarget(item?.id || '');
    setAck(false);
    setDest('');
    setTeam(item?.loadout?.teams[0] || 0);
    setSlot(item?.loadout?.slots.length === 1 ? item.loadout.slots[0] : -1);
    setProgress(undefined);
    setStopping(false);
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
        ? { type: panel, unit: to!.id, direction: unit ? 'out' : 'in', ids: selected }
        : panel === 'equip'
        ? { type: panel, id: target, team, slot }
        : { type: panel, id: target, key: dest || undefined };
    void act(async () => {
      if (panel === 'batch') setProgress(0);
      try {
        const result = await window.vault!.manage(owner, action);
        setReport(result.message);
      } catch (e) {
        setReport(
          e instanceof Error
            ? e.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
            : 'Check your inventory.'
        );
      } finally {
        if (panel === 'batch') select([]);
        setProgress(undefined);
        setPanel(undefined);
      }
    });
  }
  const exportRows = selected.length ? picked : filtered;

  const toolbar = (
    <>
      <div className="inv-tools">
        <select
          aria-label="Filter by collection"
          value={collection}
          onChange={(e) => {
            setCollection(e.target.value);
            reset();
          }}
        >
          <option value="">All collections</option>
          {lists.collections.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          aria-label="Filter by rarity"
          value={rarity}
          onChange={(e) => {
            setRarity(e.target.value);
            reset();
          }}
        >
          <option value="">All rarities</option>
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
            <LockKeyhole size={14} /> Trade locked · {count(locks.size)}
          </button>
        )}
        <span>{count(filtered.length)} matching</span>
        {unit && (
          <button className="soft" disabled={busy} onClick={() => show('rename')}>
            <Pencil size={14} />
            Rename
          </button>
        )}
        <button
          className="soft"
          disabled={busy || !exportRows.length}
          onClick={() =>
            void act(async () => {
              if (await saveInventory(inventoryCsv(exportRows, unit?.name || 'Inventory', market, quotes, currency)))
                setReport('Exported ' + count(exportRows.length) + ' items · ' + marketNames[market] + '.');
            })
          }
        >
          <Download size={14} />
          {selected.length ? 'Export selected' : 'Export CSV'}
        </button>
      </div>
      {!!selected.length && (
        <div className="inv-selection">
          <strong>{count(selected.length)} selected</strong>
          <button className="link" disabled={busy} onClick={() => select([])}>
            Clear
          </button>
          <button className="soft" disabled={busy} onClick={() => show('batch')}>
            <ArrowLeftRight size={15} />
            {unit ? 'Move out' : 'Move in'} ({selected.length})
          </button>
          {!unit && (
            <button
              className="soft"
              disabled={busy || picked.length !== selected.length}
              onClick={() => setListing(picked)}
            >
              <Store size={15} /> Sell on Steam
            </button>
          )}
        </div>
      )}
      {listing && <ListingDialog items={listing} state={state} close={() => setListing(undefined)} />}
      {report && (
        <div className="inv-report" role="status">
          {report}
          <button aria-label="Dismiss result" onClick={() => setReport('')}>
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
                    batch: 'Move selected items',
                    rename: 'Rename storage unit',
                    equip: 'Equip skin',
                    open: 'Open container',
                  }[panel]
                }
              </h2>
              <button
                className="icon-btn"
                disabled={busy}
                aria-label="Close dialog"
                onClick={() => setPanel(undefined)}
              >
                <X size={18} />
              </button>
            </div>
            {(panel === 'open' || panel === 'equip') && (
              <div className="inv-target">
                <strong>{exact?.name || 'Item unavailable'}</strong>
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
                  New name{' '}
                  <input maxLength={20} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <small>{name.length}/20 · Changes the name in CS2.</small>
              </>
            )}
            {panel === 'batch' && (
              <>
                <p>
                  {selected.length} items from {unit?.name || 'Inventory'}
                  {unit ? ' to Inventory' : ''}
                </p>
                <div className="inv-batch-list">
                  {picked.map((x) => (
                    <div key={x.id}>
                      {x.name} <small>#{x.id}</small>
                    </div>
                  ))}
                </div>
                {!unit && (
                  <select
                    disabled={busy}
                    aria-label="Batch destination"
                    value={dest}
                    onChange={(e) => setDest(e.target.value)}
                  >
                    <option value="">Choose a storage unit</option>
                    {state.units.map((u) => (
                      <option key={u.id} value={u.id} disabled={!u.loaded || u.count + picked.length > 1000}>
                        {u.name} · {1000 - u.count} free
                      </option>
                    ))}
                  </select>
                )}
                {picked.length !== selected.length && (
                  <p role="alert">Selection changed. Clear the selection and try again.</p>
                )}
                {room < picked.length && <p role="alert">Not enough free slots.</p>}
                {progress == null ? (
                  <p>CS2 confirms each move separately. Stopping leaves completed moves in place.</p>
                ) : (
                  <>
                    <progress value={progress} max={selected.length} />
                    <p>
                      {progress} / {selected.length} confirmed
                    </p>
                    <button
                      className="soft"
                      disabled={stopping}
                      onClick={() => {
                        setStopping(true);
                        void window.vault!.stopBatch();
                      }}
                    >
                      {stopping ? 'Stopping…' : 'Stop after this item'}
                    </button>
                  </>
                )}
              </>
            )}
            {panel === 'equip' && gear && (
              <>
                <label>
                  Team
                  <select value={team} onChange={(e) => setTeam(+e.target.value)}>
                    {gear.teams.map((t) => (
                      <option key={t} value={t}>
                        {t === 2 ? 'Terrorists' : 'Counter-Terrorists'}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Loadout slot
                  <select value={slot} onChange={(e) => setSlot(+e.target.value)}>
                    {gear.slots.length > 1 && <option value={-1}>Select a slot</option>}
                    {gear.slots.map((x, i) => (
                      <option key={x} value={x}>
                        {gear.type}
                        {gear.slots.length > 1 ? ' ' + (i + 1) : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  {current?.id === target
                    ? 'Already equipped.'
                    : 'Replaces ' + (current?.name || 'the skin in this slot') + '.'}
                </p>
              </>
            )}
            {panel === 'open' && box && (
              <>
                {box.keyDef ? (
                  keys.length ? (
                    <select aria-label="Matching key" value={dest} onChange={(e) => setDest(e.target.value)}>
                      <option value="">Select a matching key</option>
                      {keys.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name} · #{x.id}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p role="alert">Requires {box.keyName} in Inventory. No keys will be purchased.</p>
                  )
                ) : (
                  <p>No key required.</p>
                )}
                <label className="inv-consent">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />I
                  understand the container{box.keyDef ? ' and key' : ''} will be permanently consumed for one
                  random result.
                </label>
              </>
            )}
            {demo ? (
              <p>Preview only. Connect Steam to manage items.</p>
            ) : (
              !connected && <p>Wait for a live CS2 connection.</p>
            )}
            {progress == null && (
              <button className="primary full" disabled={!canSend} onClick={submit}>
                {busy
                  ? 'Waiting for CS2…'
                  : {
                      rename: 'Confirm rename',
                      batch: 'Confirm moves',
                      equip: 'Confirm equip',
                      open: 'Review opening',
                    }[panel]}
              </button>
            )}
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
        aria-label={'Details for ' + title}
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
  function tradeLock(group: Item[]) {
    const dates = group.flatMap((x) => locks.get(x.id) ?? []);
    if (!dates.length) return null;
    const first = Math.min(...dates);
    const grouped = group.length > 1;
    const title = (grouped ? 'First unlock' : 'Trade lock ends') + ' · ' + new Date(first).toLocaleString();
    return (
      <span className="inv-lock" title={title}>
        <LockKeyhole size={12} strokeWidth={2.5} />
        {grouped
          ? count(dates.length) + ' of ' + count(group.length) + ' trade locked'
          : 'Trade locked until ' + timestamp(first)}
      </span>
    );
  }
  function details(group: Item[], move: (item: Item) => void) {
    if (expanded !== key(group[0])) return null;
    return (
      <div className="inv-details">
        {group.slice(0, limit).map((x) => (
          <div className="inv-asset" key={x.id}>
            {checkbox([x], 'Select item ' + x.id)}
            <div>
              <b>#{x.id}</b> {x.float != null && <strong>Float {x.float.toFixed(8)}</strong>}
              {x.seed != null && <span>Seed {x.seed}</span>}
              {tradeLock([x])}
              <small>
                {[
                  x.rarity,
                  x.collection,
                  ...(x.equipped || [])
                    .filter((y) => [2, 3].includes(y.team))
                    .map((y) => 'Equipped · ' + (y.team === 2 ? 'T' : 'CT')),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              {!!x.stickers?.length && (
                <div className="inv-stickers">
                  {x.stickers.map((s, i) => (
                    <span
                      key={i}
                      title={'Slot ' + s.slot + (s.wear != null ? ' · Wear ' + s.wear.toFixed(5) : '')}
                    >
                      {s.name.replace(/^Sticker \| /, '')}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {!unit && x.container && (
              <button className="soft" disabled={busy} onClick={() => show('open', x)}>
                Open
              </button>
            )}
            {!unit && x.loadout && (
              <button className="soft" disabled={busy} onClick={() => show('equip', x)}>
                Equip
              </button>
            )}
            <button className="link" disabled={busy} onClick={() => move(x)}>
              {unit ? 'Move out' : 'Move in'}
            </button>
          </div>
        ))}
        {group.length > limit && (
          <button className="soft" onClick={() => setLimit(limit + 25)}>
            Show more copies
          </button>
        )}
      </div>
    );
  }
  return { filtered, toolbar, checkbox, rowToggle, details, tradeLock };
}
