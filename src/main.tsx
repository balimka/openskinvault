import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QRCodeSVG } from 'qrcode.react';
import {
  Activity,
  ArrowLeft,
  ArrowLeftRight,
  Box,
  Boxes,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
  CircleAlert,
  CircleHelp,
  Coins,
  Database,
  Download,
  Eye,
  Film,
  FlaskConical,
  Heart,
  EyeOff,
  Layers3,
  LayoutGrid,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  MonitorCog,
  PackageOpen,
  RefreshCw,
  Scale,
  Settings2,
  Store,
  UserRound,
  X,
} from 'lucide-react';
import { saveInventory } from './InventoryTools';
import { CommandMenu, type Command } from './CommandMenu';
import { transitionPage } from './navigation';
import { RollingNumber } from './RollingNumber';
import { currencies, type Currency } from './currency';
import { CurrencyContext, useCurrency, useDisplayCurrency } from './useCurrency';
import { storageCsv } from './csv';
import { sample } from './demo';
import { UpdateSetting, useUpdates } from './Updates';
import {
  applyPrices,
  marketNames,
  type Market,
  type SteamSource,
  count,
  empty,
  key,
  summarize,
  timestamp,
  type PriceSync,
  type State,
  type Row,
} from './model';
import { Trend } from './Chart';
import { Price, PriceContext, MarketSelect, saveMarket, savedMarket } from './Price';
import { TradeUps } from './TradeUps';
import { Markets } from './Markets';
import { Breakdown, InventoryList, UnitTable, type Transfer, Art } from './Portfolio';
import '@fontsource-variable/dm-sans';
import './app.css';
import { Support, SupportBubble, SponsorTile, supportPreview, licensePreview, useSponsor, useSupportBubble } from './Support';
import { LicenseReader } from './LicenseReader';
import { Welcome, savedStartupAnimation, saveStartupAnimation, type StartupAnimation } from './Welcome';

type Page =
  | 'Overview'
  | 'Storage units'
  | 'Inventory'
  | 'Price history'
  | 'Markets'
  | 'Trade Ups'
  | 'Support'
  | 'Settings';
const pages = [
  ['Overview', LayoutGrid],
  ['Storage units', Boxes],
  ['Inventory', Box],
  ['Price history', ChartNoAxesCombined],
  ['Markets', Store],
  ['Trade Ups', FlaskConical],
] as const;
const api = window.vault;
const startupName = api?.platform === 'win32' ? 'Start with Windows' : 'Start at login';
const startupHelp =
  api?.platform === 'linux'
    ? 'Start minimized. Use Minimize to keep tracking in the background. Closing the window quits OpenSkinVault.'
    : api?.platform === 'darwin'
    ? 'Start in the menu bar. Click the Dock icon to reopen OpenSkinVault.'
    : 'Launch in the system tray. Remember your Steam login to resume tracking automatically.';
function NextCheck({ at }: { at?: number }) {
  // Keep the 1s clock local. Recomputing a full inventory every tick is expensive.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!at || at <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(1000, Math.max(1, at - now)));
    return () => clearTimeout(timer);
  }, [now, at]);
  const seconds = at && Math.ceil((at - now) / 1000);
  return <>{seconds && seconds > 0 ? 'Next check in ' + seconds + 's.' : 'Preparing next check…'}</>;
}

function PriceProgress({ sync }: { sync: PriceSync }) {
  const { code } = useCurrency();
  const total = sync.done + sync.waiting.length;
  const percent = Math.floor((sync.done * 100) / total);
  const retry = sync.retryAt && new Date(sync.retryAt).toLocaleTimeString('en-GB');
  const label = retry ? 'Prices paused' : 'Updating prices';
  const minutes = Math.ceil((sync.remainingMs ?? 0) / 60000);
  return (
    <div className={'price-progress' + (retry ? ' cooling' : '')}>
      <strong>{label}</strong>
      <div className="price-count">
        <span>
          {count(sync.done)} / {count(total)}
        </span>
        <b>{percent}%</b>
      </div>
      <progress aria-label="Steam prices checked" max={total} value={sync.done} />
      {!retry && minutes > 0 && (
        <small>{minutes === 1 ? 'Under a minute left' : 'About ' + minutes + ' min left'}</small>
      )}
      <small title={sync.current} role="status">
        {retry
          ? 'Retry at ' + retry
          : sync.current ||
            (sync.gapMs ? 'Steam · ' + (sync.gapMs / 1000).toFixed(1) + 's interval' : 'Steam Market · ' + code)}
      </small>
    </div>
  );
}

function SteamIcon() {
  return (
    <svg viewBox="0 0 32 32" width={21} height={21} aria-hidden="true" fill="none" stroke="currentColor">
      <circle cx="16" cy="16" r="15" fill="currentColor" />
      <g fill="#002340" stroke="#002340">
        <path d="M1 16 11 20 21 9 23 13 14 25 1 19Z" />
        <circle cx="22" cy="11" r="6" />
        <circle cx="11" cy="22" r="4.3" />
      </g>
      <circle cx="22" cy="11" r="3.9" strokeWidth="1.6" />
      <circle cx="11" cy="22" r="3.2" strokeWidth="1.1" />
    </svg>
  );
}
function Dialog({ close, title, children }: { close: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
      aria-label={title}
    >
      <div className="dialog-inner">
        <div className="section-title">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={close} aria-label="Close dialog">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function App() {
  const [live, setLive] = useState<State>(empty);
  const [receivedState, setReceivedState] = useState(!api);
  const [animation, setAnimation] = useState(savedStartupAnimation);
  const [welcome, setWelcome] = useState<'cinematic' | 'classic' | false>(
    animation === 'disabled' || supportPreview ? false : animation
  );
  const greeted = useRef(false);
  const [page, setPage] = useState<Page>('Overview');
  const sponsors = useSponsor();
  const bubble = useSupportBubble();
  const [licenseOpen, setLicenseOpen] = useState(licensePreview);
  const [unitID, setUnit] = useState('');
  const update = useUpdates();
  const [days, setDays] = useState(30);
  const [primary, setPrimary] = useState<Market>(savedMarket);
  const fx = useDisplayCurrency();
  const { currency } = fx;
  const { code, valuation } = currency;
  const missingRate = fx.preference !== code;
  const [historyMarket, setHistoryMarket] = useState<Market>();
  const market = page === 'Price history' ? historyMarket ?? primary : primary;
  const [series, setSeries] = useState('total');
  const [login, setLogin] = useState(false);
  const [remember, setRemember] = useState(false);
  const [transfer, setTransfer] = useState<Transfer>();
  const [dest, setDest] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [time, setTime] = useState(Date.now);
  const [demoAt] = useState(Date.now);
  const preview = useMemo(() => sample(demoAt), [demoAt]);
  const isDemo = !live.account;
  const s = isDemo ? preview : live;
  const now = isDemo ? demoAt : time;
  const {
    rows,
    total,
    quantity,
    displayPrices,
    usablePrices,
    history,
    books,
    overall,
    inventory,
    stored,
    estimateCount,
    totalEstimated,
    inventoryValue,
    inventoryEstimated,
  } = useMemo(() => summarize(s, now, market), [s, now, market]);
  const steamView = market === 'steam' || page === 'Markets';
  const sales = s.steamSource === 'sales';
  const feed = steamView && sales ? s.estimates : market === 'steam' ? undefined : s.markets?.[market];
  const coverage =
    page === 'Inventory'
      ? inventory
      : page === 'Price history'
      ? rows.find((r) => r.id === series) ?? overall
      : rows.find((r) => r.id === unitID) ?? overall;
  const itemSync = market === 'steam' && !isDemo && live.status === 'connected' ? live.priceSync : undefined;
  const estimateNote =
    estimateCount && s.estimates
      ? '≈ CSGO Trader · Steam sales · ' +
        timestamp(s.estimates.at) +
        ' · ' +
        count(estimateCount) +
        (estimateCount === 1 ? ' estimate. ' : ' estimates. ')
      : '';
  const unit = rows.find((u) => u.id === unitID);
  const selected = rows.find((r) => r.id === series);
  const qtimes = Object.values(steamView && !sales ? s.prices : displayPrices).map((q) => q.at);
  const latest = Math.max(0, ...qtimes);
  const stale = qtimes.some((at) => now - at >= (s.valuationAge ?? 900000));
  const oldest = Math.min(...qtimes);
  const quoteWarning = stale ? 'Last known prices · Oldest quote ' + timestamp(oldest) + '.' : '';
  const connected = live.status === 'connected';
  const priceSync = !isDemo && connected ? live.priceSync : undefined;
  const pricing = priceSync && priceSync.waiting.length > 0;
  const pending = live.status === 'connecting' || (connected && isDemo) || live.status === 'paused';
  const paused = live.status === 'paused';
  const canMove = !isDemo && connected;
  const unseen = rows.filter((u) => u.value === undefined).length;
  const selectedUnit = transfer?.unit
    ? rows.find((u) => u.id === transfer.unit?.id)
    : rows.find((u) => u.id === dest);
  useEffect(() => {
    if (!api) return;
    let received = false;
    const off = api.onState((state) => {
      received = true;
      setReceivedState(true);
      setLive(state);
      setTime(Date.now());
    });
    const offPrices = api.onPrices((priceSync, patch) => {
      setLive((prev) => applyPrices(prev, priceSync, patch));
      if (patch) setTime(Date.now());
    });
    api
      .getState()
      .then((state) => {
        if (!received) setLive(state);
        setReceivedState(true);
      })
      .catch(() => {
        setReceivedState(true);
        setNotice('Desktop connection unavailable.');
      });
    return () => {
      off();
      offPrices();
    };
  }, []);
  useLayoutEffect(() => {
    if (live.status === 'offline' || live.status === 'error') greeted.current = false;
    const autoLogin = live.remembered && !login && live.status === 'connecting';
    if (!greeted.current && (live.account || live.preparing || autoLogin)) {
      greeted.current = true;
      // Signing in later can show the greeting, but never replay the opening movie.
      if (animation !== 'disabled') setWelcome((current) => current || 'classic');
    }
  }, [live.account, live.preparing, live.status, live.remembered, login, animation]);
  useEffect(() => {
    if (live.account) {
      setLogin(false);
      setRemember(false);
    }
  }, [live.account]);
  useEffect(() => {
    setUnit('');
    setHistoryMarket(undefined);
    setSeries('total');
    setTransfer(undefined);
    setPage(supportPreview ? 'Support' : 'Overview');
  }, [live.account?.id]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (isDemo) return;
    const t = setInterval(() => setTime(Date.now()), 30000);
    return () => clearInterval(t);
  }, [isDemo]);
  function go(p: Page, r?: Row) {
    if (busy && ['Trade Ups', 'Inventory', 'Storage units'].includes(page)) return;
    const target = r?.id || '';
    if (p === page && unitID === target) {
      window.scrollTo(0, 0);
      return;
    }
    const order: readonly Page[] = [...pages.map(([name]) => name), 'Support', 'Settings'];
    transitionPage(() => {
      if (p !== 'Price history') setHistoryMarket(undefined);
      setPage(p);
      setUnit(target);
      window.scrollTo(0, 0);
    }, p === page ? !r : order.indexOf(p) < order.indexOf(page));
  }
  function open(r: Row) {
    go('Storage units', r);
  }
  async function act(run: () => Promise<void>, success?: string) {
    if (busy) return;
    setBusy(true);
    try {
      await run();
      if (success) setNotice(success);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not finish the request.');
    } finally {
      setBusy(false);
    }
  }
  function showLogin() {
    setRemember(false);
    setLogin(true);
  }
  function refreshInventory() {
    if (!api || !connected || busy) return;
    void act(
      () => api.refresh(),
      sales ? 'Inventory refreshed.' : 'Inventory refreshed. Prices update in the background.'
    );
  }
  function closeLogin() {
    setLogin(false);
    if (pending && !live.account && api) void act(() => api.logout());
  }
  function move(t: Transfer) {
    setDest('');
    setTransfer(t);
  }
  function confirm() {
    if (!transfer || !selectedUnit || !api || !canMove) return;
    const direction = transfer.unit ? 'out' : 'in';
    void act(async () => {
      setTransfer(undefined);
      await api.move(selectedUnit.id, transfer.item.id, direction);
    }, 'Transfer confirmed by CS2.');
  }
  const status = paused
    ? 'History paused'
    : live.status === 'error'
    ? 'Connection failed'
    : pending
    ? 'Connecting…'
    : isDemo
    ? 'Demo mode'
    : 'Connected';
  const chart = (r?: Row) => (
    <Trend
      points={r ? r.series : history.total || []}
      items={r?.items ?? stored}
      coverage={r ?? overall}
      title={r ? r.name + ' value' : 'Total storage value'}
      value={r ? r.value : total}
      estimated={r ? r.estimated : totalEstimated}
      sales={sales}
      now={now}
      days={days}
      select={setDays}
    />
  );
  const brand = (
    <span className="brand">
      <img src="./vault.svg" alt="" />
      OpenSkinVault
    </span>
  );
  const commands: Command[] = [
    ...([...pages, ['Support', Heart], ['Settings', Settings2]] as const).map(
      ([name, icon]): Command => ({
        id: name,
        section: 'Pages',
        label: name,
        keywords: name === 'Support' ? 'OpenSkinVault donate donations sponsor feedback github contribute' : undefined,
        icon,
        current: name === page && !unit,
        run: () => go(name),
      })
    ),
    {
      id: 'license',
      section: 'Actions',
      label: 'Review license',
      keywords: 'commercial source available terms personal notices',
      icon: Scale,
      run: () => setLicenseOpen(true),
    },
    ...(isDemo || connected
      ? [
          {
            id: 'steam',
            section: 'Actions' as const,
            label: isDemo ? 'Connect Steam' : 'Refresh inventory',
            icon: isDemo ? UserRound : RefreshCw,
            run: isDemo ? showLogin : refreshInventory,
          },
        ]
      : []),
    ...[1, 7, 30].map(
      (range): Command => ({
        id: 'history-' + range,
        section: 'Actions',
        icon: ChartNoAxesCombined,
        label: 'Price history · ' + (range === 1 ? '24 hours' : range + ' days'),
        keywords: range === 1 ? '24h 1d' : range + 'd',
        run: () => {
          setDays(range);
          setSeries('total');
          go('Price history');
        },
      })
    ),
    ...rows.map(
      (row): Command => ({
        id: 'unit-' + row.id,
        section: 'Storage units',
        icon: Box,
        label: row.name,
        detail: count(row.count) + ' items',
        keywords: '#' + row.id,
        current: unit?.id === row.id,
        run: () => open(row),
      })
    ),
  ];
  const shell = (
    <div className="shell" inert={!!welcome}>
      <aside>
        {brand}
        <CommandMenu commands={commands} disabled={!!welcome || busy || !!login || !!transfer} />
        <nav>
          {pages.map(([name, Icon]) => (
            <button key={name} onClick={() => go(name)} aria-current={page === name ? 'page' : undefined}>
              <Icon />
              {name}
              {name === 'Storage units' && <small>{rows.length}</small>}
            </button>
          ))}
        </nav>
        <div className="rail-gap" />
        {sponsors.active && !login && !transfer && page !== 'Trade Ups' && (
          <SponsorTile sponsor={sponsors.active} open={() => go('Support')} hide={sponsors.hide} />
        )}
        {pricing ? (
          <PriceProgress sync={priceSync} />
        ) : (
          <div className="rail-status">
            <div>
              <i className={paused || live.status === 'error' ? 'dot warning' : 'dot'} />
              {status === 'Demo mode' ? 'Local storage' : status}
            </div>
            <span>
              {status === 'Demo mode'
                ? 'On this device'
                : connected
                ? sales
                  ? 'Steam sales · ' + code
                  : 'Steam Market · ' + code
                : 'Waiting for Steam'}
            </span>
          </div>
        )}
        <nav aria-label="Community">
          <button title="Support OpenSkinVault" aria-current={page === 'Support' ? 'page' : undefined} onClick={() => go('Support')}>
            <Heart />
            Support
          </button>
        </nav>
        <nav className="lower">
          <button aria-current={page === 'Settings' ? 'page' : undefined} onClick={() => go('Settings')}>
            <Settings2 />
            Settings
            {['available', 'ready'].includes(update.status) && (
              <small className="update-badge">{update.status === 'ready' ? 'Ready' : 'Update'}</small>
            )}
          </button>
        </nav>
        <div className="rail-account">
          <span className="avatar">
            {live.account?.avatar ? <img src={live.account.avatar} /> : <UserRound size={20} />}
          </span>
          <div>
            <strong>{live.account?.name || 'Guest'}</strong>
            <span>{live.account ? 'Steam account' : 'Not signed in'}</span>
          </div>
          <button onClick={() => (isDemo ? showLogin() : go('Settings'))} aria-label="Account options">
            <ChevronRight size={17} />
          </button>
        </div>
      </aside>
      <main>
        <header>
          <div>
            {unit && (
              <button className="link crumbs" onClick={() => go('Storage units')}>
                <ArrowLeft size={15} />
                Storage units
              </button>
            )}
            <h1>{unit?.name || (page === 'Support' ? 'Support OpenSkinVault' : page)}</h1>
            <div className="subtitle">
              {page === 'Overview' && (
                <>
                  {count(rows.length)} storage units <i /> {count(quantity)} stored items
                </>
              )}
              {page === 'Storage units' &&
                (unit
                  ? count(unit.count) + ' of 1,000 slots used'
                  : count(quantity) + ' items across ' + count(rows.length) + ' units')}
              {page === 'Inventory' && count(s.items.length) + ' items outside storage'}
              {page === 'Price history' &&
                'Storage values in ' + code + (code === 'EUR' ? '' : ' at the current exchange rate')}
              {page === 'Markets' && 'Compare market prices in ' + code + ' before fees'}
              {page === 'Trade Ups' && 'Build and review a CS2 trade-up contract'}
              {page === 'Settings' && 'Account, startup and local data'}
              {page === 'Support' && 'Free for personal use · Source available'}
              {page !== 'Support' && page !== 'Settings' && page !== 'Markets' && page !== 'Trade Ups' && (
                <span className="market-badge">
                  {marketNames[market]}
                  {code !== 'EUR' && ' · ' + code}
                </span>
              )}
            </div>
          </div>
          {page !== 'Support' && <div className="actions">
            {isDemo ? (
              <>
                <span className="demo">
                  <Eye size={16} />
                  Demo mode
                </span>
                <button className="primary" onClick={showLogin}>
                  <SteamIcon />
                  {pending ? 'Steam connection' : 'Connect Steam'}
                </button>
              </>
            ) : (
              <>
                <span className="last">{latest ? 'Updated ' + timestamp(latest) : status}</span>
                <button
                  className="primary"
                  disabled={busy || !connected}
                  onClick={refreshInventory}
                >
                  <RefreshCw size={17} className={busy ? 'spin' : ''} />
                  Refresh
                </button>
              </>
            )}
          </div>}
        </header>
        {missingRate && page !== 'Settings' && page !== 'Support' && (
          <div className="banner" role="status">
            {fx.loading
              ? 'Loading ' + fx.preference + ' rates.'
              : fx.preference + ' exchange rate unavailable.'}{' '}
            Showing EUR.
          </div>
        )}
        {page === 'Support' ? (
          <Support sponsors={sponsors} readTerms={() => setLicenseOpen(true)} />
        ) : page === 'Trade Ups' ? (
          !isDemo &&
          !connected && <div className="banner">{live.message || 'Reconnect to CS2 before trading up.'}</div>
        ) : sales && steamView ? (
          <div className="market-caption">
            {live.message && <span>{live.message} </span>}
            <b>Steam sales</b> ·{' '}
            {feed && now < feed.expires ? (
              <>
                CSGO Trader · {timestamp(feed.at)} · {count(estimateCount)} estimated prices
                {market === 'steam' &&
                  page !== 'Markets' &&
                  coverage.partial &&
                  ' · ' +
                    count(coverage.priced) +
                    ' / ' +
                    count(coverage.quantity) +
                    ' items priced. Missing prices excluded.'}
              </>
            ) : feed === undefined && connected ? (
              'Loading sales catalog…'
            ) : (
              'No current sales catalog available.'
            )}
          </div>
        ) : !steamView && page !== 'Settings' ? (
          <div className="market-caption">
            {live.message && <span>{live.message} </span>}
            <b>{marketNames[market]}</b> ·{' '}
            {feed && now < feed.expires ? (
              <>
                Catalog {timestamp(feed.at)} · {count(coverage.priced)} / {count(coverage.quantity)} priced.{' '}
                {coverage.partial ? '* Partial value. Missing listings are excluded.' : ''}
              </>
            ) : feed === undefined && connected ? (
              'Loading public catalog…'
            ) : (
              'No current catalog available.'
            )}
          </div>
        ) : pricing && !priceSync.retryAt && !live.message ? (
          <div className="banner pricing-banner">
            <LoaderCircle className="spin" size={18} />
            <span>
              {estimateNote}Steam Market · {count(priceSync.waiting.length)} pending.{' '}
              {priceSync.current ? (
                <>
                  Fetching <strong>{priceSync.current}</strong>…
                </>
              ) : (
                <NextCheck at={priceSync.nextAt} />
              )}
            </span>
          </div>
        ) : (
          (live.message ||
            estimateNote ||
            (live.retryAt && live.retryAt > now) ||
            (!isDemo && (unseen || stale))) && (
            <div className="banner">
              <CircleAlert size={18} />
              <span>
                {estimateNote}
                {live.message ||
                  (live.retryAt && live.retryAt > now
                    ? 'Steam checks paused' +
                      (priceSync?.pauseReason ? ' (' + priceSync.pauseReason + ')' : '') +
                      '. Next attempt ' +
                      timestamp(live.retryAt) +
                      '.'
                    : unseen
                    ? unseen +
                      ' ' +
                      (unseen === 1 ? 'unit needs' : 'units need') +
                      ' complete prices or contents before the total can be shown. ' +
                      quoteWarning
                    : quoteWarning)}
              </span>
            </div>
          )
        )}
        {page === 'Overview' && (
          <>
            <div className="pair">
              {chart()}
              <Breakdown rows={rows} />
            </div>
            <UnitTable rows={rows} now={now} days={days} open={open} all={() => go('Storage units')} />
          </>
        )}
        {page === 'Storage units' && !unit && (
          <>
            <div className="stats">
              <Metric
                label="Storage value"
                text={
                  <Price items={stored} quantity={quantity} partial={total !== undefined && overall.partial}>
                    {valuation(total, totalEstimated)}
                  </Price>
                }
                icon={<Layers3 />}
              />
              <Metric label="Free slots" text={count(rows.length * 1000 - quantity)} icon={<PackageOpen />} />
              <Metric
                label="Capacity used"
                text={(quantity / (rows.length * 10 || 1)).toFixed(1) + '%'}
                icon={<Activity />}
              />
            </div>
            <UnitTable
              rows={rows}
              now={now}
              days={days}
              open={open}
              exportButton={
                <button
                  className="soft"
                  disabled={busy || !s.units.length || s.units.some((u) => !u.loaded)}
                  onClick={() =>
                    void act(async () => {
                      if (await saveInventory(storageCsv(s.units, market, books[market], currency)))
                        setNotice('Exported ' + count(quantity) + ' items from all storage units.');
                    })
                  }
                >
                  <Download size={15} />
                  Export all CSV
                </button>
              }
            />
          </>
        )}
        {page === 'Storage units' && unit && (
          <>
            <div className="pair">
              {chart(unit)}
              <Breakdown rows={[unit]} />
            </div>
            <InventoryList
              key={(s.account?.id || 'demo') + unit.id}
              items={unit.items}
              prices={displayPrices}
              market={market}
              sync={itemSync}
              transfer={move}
              tools={{ state: s, act, busy, quotes: books[market] }}
              unit={unit}
            />
          </>
        )}
        {page === 'Inventory' && (
          <>
            <div className="stats">
              <Metric
                label="Inventory value"
                text={
                  <Price items={s.items} partial={inventoryValue !== undefined && inventory.partial}>
                    {valuation(inventoryValue, inventoryEstimated)}
                  </Price>
                }
                icon={<Box />}
              />
              <Metric label="Unique items" text={count(new Set(s.items.map(key)).size)} icon={<Boxes />} />
              <Metric
                label="Available storage slots"
                text={count(1000 * rows.length - quantity)}
                icon={<PackageOpen />}
              />
            </div>
            <InventoryList
              key={s.account?.id || 'demo'}
              items={s.items}
              prices={displayPrices}
              market={market}
              sync={itemSync}
              transfer={move}
              tools={{ state: s, act, busy, quotes: books[market] }}
            />
          </>
        )}
        {page === 'Trade Ups' && (
          <TradeUps
            key={s.account?.id || 'demo'}
            state={s}
            primary={primary}
            books={books}
            now={now}
            demo={isDemo}
            busy={busy}
            act={act}
          />
        )}
        {page === 'Markets' && (
          <Markets key={s.account?.id || 'demo'} state={s} prices={usablePrices} now={now} demo={isDemo} />
        )}
        {page === 'Price history' && (
          <>
            <div className="filterline">
              <label>
                Viewing{' '}
                <select
                  value={selected?.id || 'total'}
                  onChange={(e) => setSeries(e.target.value)}
                  aria-label="History scope"
                >
                  <option value="total">All storage units</option>
                  {rows.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Market <MarketSelect label="History market" market={market} change={setHistoryMarket} />
              </label>
              <span>Includes quantity changes</span>
            </div>
            {chart(selected)}
            <UnitTable rows={rows} now={now} days={days} open={open} compare />
          </>
        )}
        {page === 'Settings' && (
          <section className="panel settings">
            <UpdateSetting info={update} />
            <Setting icon={<Heart />} name="Support OpenSkinVault"
              description="Contribute, share feedback or learn how the project is funded.">
              <button className="soft" onClick={() => go('Support')}>Support <ChevronRight size={16} /></button>
            </Setting>
            <Setting icon={<Heart />} name="Support bubble"
              description={bubble.temporary
                ? 'This preference only applies until you close the app.'
                : 'The heart in the bottom right opens on click. Choose how often it pulses or hide it.'}>
              <select aria-label="Support bubble" value={bubble.mode} onChange={e => bubble.change(e.target.value)}>
                <option value="5">Every 5 minutes</option>
                <option value="15">Every 15 minutes</option>
                <option value="60">Every 60 minutes</option>
                <option value="still">No animation</option>
                <option value="hidden">Hidden</option>
              </select>
            </Setting>
            <Setting icon={<EyeOff />} name="Hide sponsored content"
              description={sponsors.temporary
                ? 'Storage is unavailable. This preference only applies until you close the app.'
                : sponsors.hidden
                ? 'Hidden on this device. All features remain available.'
                : sponsors.available
                ? 'Hide the sponsor in the sidebar and on the Support page.'
                : 'No sponsors are active. You can opt out of future placements now.'}>
              <button role="switch" aria-label="Hide sponsored content" aria-checked={sponsors.hidden}
                className="switch" onClick={sponsors.toggle}><span /></button>
            </Setting>
            <Setting
              icon={<Coins />}
              name="Display currency"
              description={
                <>
                  {missingRate ? (
                    fx.loading ? (
                      'Loading exchange rates… Showing EUR.'
                    ) : (
                      <>
                        Rate unavailable. Showing EUR.{' '}
                        <button className="link" onClick={fx.retry}>
                          Retry
                        </button>
                      </>
                    )
                  ) : code === 'EUR' ? (
                    'Prices, charts and CSV exports use euros.'
                  ) : (
                    <>
                      1 EUR = {currency.rate.toFixed(4)} {code} · CSGO Trader · {timestamp(fx.at!)}
                      <br />
                      History uses this rate for all dates. {code === 'TRY' && 'Steam uses USD in Türkiye. '}
                    </>
                  )}{' '}
                  Your Steam Wallet currency stays the same.
                </>
              }
            >
              <select
                aria-label="Display currency"
                value={fx.preference}
                onChange={(event) => {
                  try {
                    fx.choose(event.target.value as Currency);
                  } catch {
                    setNotice('Could not save your currency preference.');
                  }
                }}
              >
                {Object.entries(currencies).map(([id, name]) => (
                  <option key={id} value={id}>
                    {id} · {name}
                  </option>
                ))}
              </select>
            </Setting>
            <Setting
              icon={<Store />}
              name="Primary market"
              description="Use this market for item prices, totals and charts. Hover over a price to compare all three."
            >
              <MarketSelect
                label="Primary market"
                market={primary}
                change={(id) => {
                  try {
                    saveMarket(id);
                    setPrimary(id);
                    setHistoryMarket(undefined);
                  } catch {
                    setNotice('Could not save your market preference.');
                  }
                }}
              />
            </Setting>
            <Setting
              icon={<Activity />}
              name="Steam price source"
              description="Use a single sales catalog for all items or check lowest listings individually. Each source has its own history."
            >
              <select
                aria-label="Steam price source"
                value={live.steamSource ?? 'sales'}
                disabled={!api || busy}
                onChange={(e) => {
                  const source = e.target.value as SteamSource;
                  void act(() => api!.setSteamSource(source));
                }}
              >
                <option value="sales">Bulk sales (fast)</option>
                <option value="listings">Lowest listings</option>
              </select>
            </Setting>
            <Setting
              icon={<UserRound />}
              name="Steam account"
              description={
                isDemo
                  ? 'Connect to load your own inventory and start local history.'
                  : live.account!.name + ' · ' + (live.remembered ? 'Remembered on this PC' : 'Session only')
              }
            >
              {isDemo ? (
                <button className="primary" onClick={showLogin}>
                  Connect Steam
                </button>
              ) : (
                <button
                  className="soft"
                  disabled={busy}
                  onClick={() =>
                    void act(() => api!.logout(), 'Signed out. Your stored history stays on this PC.')
                  }
                >
                  <LogOut size={15} />
                  Sign out
                </button>
              )}
            </Setting>
            <Setting
              icon={<MonitorCog />}
              name={startupName}
              description={
                live.canStartup ? startupHelp : 'Available in the packaged desktop app on supported systems.'
              }
            >
              <button
                role="switch"
                aria-label={startupName}
                aria-checked={live.startup}
                className="switch"
                disabled={!live.canStartup || busy}
                onClick={() => void act(() => api!.setStartup(!live.startup))}
              >
                <span />
              </button>
            </Setting>
            <Setting
              icon={<Film />}
              name="Startup animation"
              description={
                animation === 'cinematic'
                  ? 'Play the vault opening before the welcome screen on the next launch.'
                  : animation === 'classic'
                  ? 'Show the OpenSkinVault logo and greeting without the video.'
                  : 'Open the dashboard directly and load your inventory in the background.'
              }
            >
              <select
                aria-label="Startup animation"
                value={animation}
                onChange={(e) => {
                  const mode = e.target.value as StartupAnimation;
                  try {
                    saveStartupAnimation(mode);
                    setAnimation(mode);
                  } catch {
                    setNotice('Could not save your startup animation preference.');
                  }
                }}
              >
                <option value="cinematic">Cinematic</option>
                <option value="classic">Classic</option>
                <option value="disabled">Disabled</option>
              </select>
            </Setting>
            <Setting
              icon={<Activity />}
              name="Pause during gameplay"
              description="Steam automatically pauses monitoring while you play on this account. Tracking resumes after the session is free."
            >
              <span className="ok">
                <Check size={16} />
                Automatic
              </span>
            </Setting>
            <Setting
              icon={<Database />}
              name="Price history"
              description="Steam sales, confirmed Steam listings, CSFloat and BUFF163 have separate histories. Missing catalog prices are excluded."
            >
              <span className="ok">Local only</span>
            </Setting>
            <Setting
              icon={<CircleHelp />}
              name="OpenSkinVault CS2"
              description="Free for personal use · Source available · Independent of Valve"
            >
              <button className="soft" onClick={() => setLicenseOpen(true)}>License <Scale size={16} /></button>
              <span>{update.version || 'Web preview'}</span>
            </Setting>
          </section>
        )}
      </main>
      {!welcome && !login && !transfer && !licenseOpen && !busy && (
        <SupportBubble mode={bubble.mode} open={() => go('Support')} hide={() => bubble.change('hidden')} />
      )}
      {licenseOpen && !welcome && (
        <Dialog close={() => setLicenseOpen(false)} title="OpenSkinVault license">
          <LicenseReader />
        </Dialog>
      )}
      {login && !welcome && (
        <Dialog close={closeLogin} title="Connect Steam">
          {live.qr ? (
            <>
              <div className="qr">
                <QRCodeSVG size={224} value={live.qr} marginSize={3} />
              </div>
              <p>Scan this code in Steam Mobile. Approve only the sign-in you just requested.</p>
            </>
          ) : pending ? (
            <div className="waiting">
              <LoaderCircle className="spin" />
              {live.message || 'Loading your inventory…'}
            </div>
          ) : (
            <>
              <p>
                Use Steam Mobile to scan a QR code. OpenSkinVault will load your inventory and track the value of
                your storage units on this PC.
              </p>
              {live.status === 'error' && <p role="alert">{live.message}</p>}
              <label className="remember">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                Remember me on this PC
              </label>
              {api ? (
                <button
                  disabled={busy}
                  className="primary full"
                  onClick={() => void act(() => api.login(remember))}
                >
                  <SteamIcon />
                  Get Steam QR code
                </button>
              ) : (
                <p>Open the desktop app to sign in.</p>
              )}
            </>
          )}
          <div className="safe">
            <LockKeyhole size={15} />
            Never enter a Steam password in OpenSkinVault.
          </div>
        </Dialog>
      )}
      {transfer && (
        <Dialog title="Move one item" close={() => setTransfer(undefined)}>
          <div className="move-item">
            <Art item={transfer.item} index={0} />
            <div>
              <strong>{key(transfer.item)}</strong>
              <small>Asset ID {transfer.item.id}</small>
            </div>
          </div>
          {isDemo ? (
            <>
              <p>Transfers are disabled in demo mode. Connect your Steam account to manage your items.</p>
              <button
                className="primary full"
                onClick={() => {
                  setTransfer(undefined);
                  showLogin();
                }}
              >
                Connect Steam
              </button>
            </>
          ) : (
            <>
              <p>
                {transfer.unit
                  ? 'Move this item from ' + transfer.unit.name + ' to your inventory?'
                  : 'Choose a destination for this inventory item.'}
              </p>
              {!transfer.unit && (
                <select aria-label="Destination" value={dest} onChange={(e) => setDest(e.target.value)}>
                  <option value="">Select a storage unit</option>
                  {rows.map((u) => (
                    <option key={u.id} disabled={u.count >= 1000 || !u.loaded} value={u.id}>
                      {u.name} · {u.count}/1,000
                    </option>
                  ))}
                </select>
              )}
              <button disabled={busy || !canMove || !selectedUnit} className="primary full" onClick={confirm}>
                <ArrowLeftRight size={17} />
                Confirm transfer
              </button>
            </>
          )}
        </Dialog>
      )}
      {notice && (
        <div role="status" className="notice" onClick={() => setNotice('')}>
          {notice}
        </div>
      )}
    </div>
  );
  return (
    <PriceContext.Provider value={{ market, books }}>
      {welcome && (
        <Welcome cinematic={welcome === 'cinematic'} live={live} received={receivedState} finish={setWelcome} />
      )}
      <CurrencyContext.Provider value={currency}>{shell}</CurrencyContext.Provider>
    </PriceContext.Provider>
  );
}
function Metric({ icon, label, text }: { icon: ReactNode; label: string; text: ReactNode }) {
  return (
    <div className="panel metric">
      <span>{icon}</span>
      <div>
        <small>{label}</small>
        <strong>{typeof text === 'string' ? <RollingNumber value={text} /> : text}</strong>
      </div>
    </div>
  );
}
function Setting({
  icon,
  name,
  description,
  children,
}: {
  icon: ReactNode;
  name: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="setting">
      {icon}
      <div>
        <strong>{name}</strong>
        <p>{description}</p>
      </div>
      {children}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
