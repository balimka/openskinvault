import { desktopMessage, tr } from './i18n';
import { AccountTools, HistoryFiles } from './AccountTools';
import { ProfitLoss } from './ProfitLoss';
import type { Costs } from './profit';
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
import { useMoveProgress } from './MoveProgress';
import { CommandMenu, type Command } from './CommandMenu';
import { transitionPage } from './navigation';
import { RollingNumber } from './RollingNumber';
import { currencies, type Currency } from './currency';
import { CurrencyContext, useCurrency, useDisplayCurrency } from './useCurrency';
import { storageCsv } from './csv';
import { sample } from './demo';
import { UpdateNotice, UpdateSetting, useUpdates } from './Updates';
import {
  applyPrices,
  marketNames,
  type Market,
  type SteamSource,
  locale,
  percentLabel,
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
import { EstimateHelp, Price, PriceContext, MarketSelect, marketDisplayNames, saveMarket, savedMarket } from './Price';

import { TradeUps } from './TradeUps';
import { Markets } from './Markets';
import { Breakdown, InventoryList, UnitTable, type Transfer, Art } from './Portfolio';
import '@fontsource-variable/dm-sans';
import './app.css';
import { Support, SupportBubble, SponsorTile, supportPreview, licensePreview, useSponsor, useSupportBubble } from './Support';
import { LicenseReader } from './LicenseReader';
import { Welcome, savedStartupAnimation, saveStartupAnimation, type StartupAnimation } from './Welcome';
import { AppearanceSettings, useAppearance } from './Appearance';
import './theme.css';
import { StartScreen } from './StartScreen';
import { entryScreen, hasSeenTour, markTourSeen } from './entry';

type Page =
  | 'Overview'
  | 'Storage units'
  | 'Inventory'
  | 'Price history'
  | 'Markets'
  | 'Trade Ups'
  | 'Profit & loss'
  | 'Support'
  | 'Settings';
const pages = [
  ['Overview', LayoutGrid],
  ['Storage units', Boxes],
  ['Inventory', Box],
  ['Price history', ChartNoAxesCombined],
  ['Markets', Store],
  ['Trade Ups', FlaskConical],
  ['Profit & loss', Coins],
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
  return <>{seconds && seconds > 0 ? tr('Next check in ') + seconds + tr('s.') : tr('Preparing next check…')}</>;
}

function PriceProgress({ sync, hybrid }: { sync: PriceSync; hybrid: boolean }) {
  const { code } = useCurrency();
  const total = sync.done + sync.waiting.length;
  const percent = Math.floor((sync.done * 100) / total);
  const retry = sync.retryAt && new Date(sync.retryAt).toLocaleTimeString(locale('en-GB'));
  const label = hybrid
    ? retry ? tr('Steam checks paused') : tr('Checking Steam')
    : retry ? tr('Prices paused') : tr('Updating prices');
  const minutes = Math.ceil((sync.remainingMs ?? 0) / 60000);
  return (
    <div className={'price-progress' + (retry ? ' cooling' : '')}>
      <strong>{label}</strong>
      <div className="price-count">
        <span>
          {count(sync.done)} / {count(total)}
        </span>
        <b>{percentLabel(percent, 0)}</b>
      </div>
      <progress aria-label={tr('Steam prices checked')} max={total} value={sync.done} />
      {!retry && minutes > 0 && (
        <small>{minutes === 1 ? tr('Under a minute left') : tr('About ') + minutes + tr(' min left')}</small>
      )}
      <small title={sync.current} role="status">
        {retry
          ? tr('Retry at ') + retry
          : sync.current ||
            (sync.gapMs ? 'Steam · ' + (sync.gapMs / 1000).toLocaleString(locale('en-US'), {
              minimumFractionDigits: 1, maximumFractionDigits: 1,
            }) + tr('s interval') : 'Steam Market · ' + code)}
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
          <button className="icon-btn" onClick={close} aria-label={tr('Close dialog')}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function App() {
  const appearance = useAppearance();
  const [live, setLive] = useState<State>(empty);
  const liveMessage = live.message && desktopMessage(live.message);
  const [receivedState, setReceivedState] = useState(!api);
  const [animation, setAnimation] = useState(savedStartupAnimation);
  const [welcome, setWelcome] = useState<'cinematic' | 'classic' | false>(
    animation === 'disabled' || supportPreview || location.hash === '#background' ? false : animation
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
  const moves = useMoveProgress(act);
  const [notice, setNotice] = useState('');
  const [time, setTime] = useState(Date.now);
  const [seen, setSeen] = useState(hasSeenTour);
  const [demo, setDemo] = useState(supportPreview);
  const [replay, setReplay] = useState(false);
  const [options, setOptions] = useState(false);
  const [demoAt, setDemoAt] = useState(Date.now);
  const [demoCosts, setDemoCosts] = useState<Costs>();
  const entry = entryScreen(receivedState ? live : null, seen, demo);
  const workspace = entry === 'live' || entry === 'demo';
  function finishTour() {
    markTourSeen();
    setSeen(true);
    setReplay(false);
  }
  function changeDemo(show: boolean) {
    setDemoCosts(undefined);
    setUnit('');
    setPage('Overview');
    setDays(30);
    setSeries('total');
    setHistoryMarket(undefined);
    setTransfer(undefined);
    setDemoAt(Date.now());
    setDemo(show);
    window.scrollTo(0,0);
  }
  useLayoutEffect(() => {
    if (!receivedState) return;
    if (!seen && (live.account || live.remembered || live.profiles?.length || live.status !== 'offline')) {
      markTourSeen();
      setSeen(true);
    }
    if (live.account) {
      setDemo(false);
      setOptions(false);
    }
  }, [live.account, live.profiles, live.remembered, live.status, receivedState, seen]);
  const isDemo = entry === 'demo';
  const preview = useMemo(() => isDemo ? sample(demoAt) : null, [isDemo, demoAt]);
  const s = preview ?? live;
  const [realistic, saveRealistic] = useState(() => {
    try { return localStorage.getItem('openskinvault.realisticValuation') !== 'false'; } catch { return true; }
  });
  const setRealistic = (next: boolean) => {
    saveRealistic(next);
    try { localStorage.setItem('openskinvault.realisticValuation', String(next)); } catch { /* Session only. */ }
  };
  const valuationToggle = (
    <label className="valuation-toggle">
      <input className="realistic-toggle" type="checkbox" checked={realistic}
        onChange={event => setRealistic(event.target.checked)} />
      {tr('Realistic valuation')}
    </label>
  );
  const now = isDemo ? demoAt : time;
  const {
    rows,
    total,
    quantity,
    displayPrices,
    usablePrices,
    warnings,
    adjustments,
    rawBooks,
    history,
    books,
    overall,
    inventory,
    stored,
    estimateCount,
    confirmedShare,
    totalEstimated,
    inventoryValue,
    inventoryEstimated,
  } = useMemo(() => summarize(s, now, market, realistic), [s, now, market, realistic]);
  const steamView = market === 'steam' || page === 'Markets';
  const sales = s.steamSource === 'sales';
  const hybrid = s.steamSource === 'hybrid';
  const feed = steamView && (sales || hybrid) ? s.estimates : market === 'steam' ? undefined : s.markets?.[market];
  const coverage =
    page === 'Inventory'
      ? inventory
      : page === 'Price history'
      ? rows.find((r) => r.id === series) ?? overall
      : rows.find((r) => r.id === unitID) ?? overall;
  const itemSync = market === 'steam' && !isDemo && live.status === 'connected' ? live.priceSync : undefined;
  const estimateNote =
    estimateCount && s.estimates
      ? <>{tr('≈ CSGO Trader · Steam sales · ') +
        timestamp(s.estimates.at) +
        ' · ' +
        count(estimateCount) +
        (estimateCount === 1 ? tr(' estimate. ') : tr(' estimates. '))}<EstimateHelp />{' '}</>
      : '';
  const unit = rows.find((u) => u.id === unitID);
  const selected = rows.find((r) => r.id === series);
  const qtimes = Object.values(steamView && !sales ? hybrid ? usablePrices : s.prices : displayPrices).map((q) => q.at);
  const latest = Math.max(0, ...qtimes);
  const stale = qtimes.some((at) => now - at >= (s.valuationAge ?? 900000));
  const oldest = Math.min(...qtimes);
  const quoteWarning = stale ? tr('Last known prices · Oldest quote ') + timestamp(oldest) + '.' : '';
  const connected = live.status === 'connected';
  const priceSync = !isDemo && connected ? live.priceSync : undefined;
  const pricing = priceSync && priceSync.waiting.length > 0;
  const pending = live.status === 'connecting' || (connected && !live.account) || live.status === 'paused';
  const paused = live.status === 'paused';
  const canMove = entry === 'live' && connected;
  const unseen = rows.filter((u) => u.value === undefined).length;
  const selectedUnit = transfer?.unit
    ? rows.find((u) => u.id === transfer.unit?.id)
    : rows.find((u) => u.id === dest);
  const targetUnit = rows.find((u) => u.id === dest && u.id !== transfer?.unit?.id);
  const transitFull = !!transfer?.unit && s.items.length + s.units.length >= 1000;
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
        setNotice(tr('Desktop connection unavailable.'));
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
      if (location.hash === '#background' && document.hidden) { greeted.current = true; return; }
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
    if (!live.account) return;
    const t = setInterval(() => setTime(Date.now()), 30000);
    return () => clearInterval(t);
  }, [live.account?.id]);
  function go(p: Page, r?: Row) {
    if (busy && !moves.active && ['Trade Ups', 'Inventory', 'Storage units'].includes(page)) return;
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
      setNotice(e instanceof Error ? desktopMessage(e.message) : tr('Could not finish the request.'));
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
      sales ? tr('Inventory refreshed.') : tr('Inventory refreshed. Prices update in the background.')
    );
  }
  function closeLogin() {
    setLogin(false);
    if (pending && !live.account && api) {
      void act(() => live.selectedProfile && live.remembered ? api.switchProfile(null, null) : api.logout());
    }
  }
  function move(t: Transfer) {
    setDest('');
    setTransfer(t);
  }
  function confirm() {
    if (!transfer || !selectedUnit || !api || !canMove || busy) return;
    const direction = transfer.unit ? 'out' : 'in';
    setTransfer(undefined);
    moves.start({ items: [transfer.item], batch: false,
      from: transfer.unit?.name, to: transfer.unit ? targetUnit?.name : selectedUnit.name }, async () => {
      if (transfer.unit && dest) {
        if (!s.account || !targetUnit?.loaded || transitFull) throw Error(tr('Check the destination and inventory.'));
        return api.manage(s.account.id, {
          type: 'batch', direction: 'between', unit: selectedUnit.id,
          destination: targetUnit.id, ids: [transfer.item.id],
        });
      } else await api.move(selectedUnit.id, transfer.item.id, direction);
    });
  }
  const status = paused
    ? 'History paused'
    : live.status === 'error'
    ? 'Connection failed'
    : pending
    ? 'Connecting…'
    : isDemo
    ? 'Demo mode'
    : live.inventoryMode === 'syncing'
    ? 'Syncing with CS2…'
    : live.inventoryMode === 'cached'
    ? 'Cached inventory'
    : 'Connected';
  const chart = (r?: Row) => (
    <Trend
      points={r ? r.series : history.total || []}
      items={r?.items ?? stored}
      coverage={r ?? overall}
      title={r ? r.name + tr(' value') : tr('Total storage value')}
      value={r ? r.value : total}
      estimated={r ? r.estimated : totalEstimated}
      sales={sales || hybrid || (realistic && !!s.realisticHistory)}
      compare={page === 'Price history' && realistic && !!s.realisticHistory}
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
        label: tr(name),
        keywords: name === 'Support' ? 'OpenSkinVault donate donations sponsor feedback github contribute' : undefined,
        icon,
        current: name === page && !unit,
        run: () => go(name),
      })
    ),
    {
      id: 'license',
      section: 'Actions',
      label: tr('Review license'),
      keywords: 'commercial source available terms personal notices',
      icon: Scale,
      run: () => setLicenseOpen(true),
    },
    ...(isDemo || connected
      ? [
          {
            id: 'steam',
            section: 'Actions' as const,
            label: isDemo ? tr('Connect Steam') : tr('Refresh inventory'),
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
        label: tr('Price history · ') + (range === 1 ? tr('24 hours') : range + tr(' days')),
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
        detail: count(row.count) + tr(' items'),
        keywords: '#' + row.id,
        current: unit?.id === row.id,
        run: () => open(row),
      })
    ),
  ];
  const shell = workspace && !replay && (
    <div className="shell" inert={!!welcome}>
      <aside>
        {brand}
        <CommandMenu commands={commands} disabled={!!welcome || (busy && !moves.active) || !!login || !!transfer} />
        <nav>
          {pages.map(([name, Icon]) => (
            <button key={name} onClick={() => go(name)} aria-current={page === name ? 'page' : undefined}>
              <Icon />
              {tr(name)}
              {name === 'Storage units' && <small>{rows.length}</small>}
            </button>
          ))}
        </nav>
        <div className="rail-gap" />
        {sponsors.active && !login && !transfer && page !== 'Trade Ups' && (
          <SponsorTile sponsor={sponsors.active} open={() => go('Support')} hide={sponsors.hide} />
        )}
        {pricing ? (
          <PriceProgress sync={priceSync} hybrid={hybrid} />
        ) : (
          <div className="rail-status">
            <div>
              <i className={paused || live.status === 'error' ? 'dot warning' : 'dot'} />
              {status === 'Demo mode' ? tr('Local storage') : tr(status)}
            </div>
            <span>
              {status === 'Demo mode'
                ? tr('On this device')
                : connected
                ? sales
                  ? tr('Steam sales · ') + code
                  : (hybrid ? 'Smart Hybrid · ' : 'Steam Market · ') + code
                : tr('Waiting for Steam')}
            </span>
          </div>
        )}
        <nav aria-label={tr('Community')}>
          <button title={tr('Support OpenSkinVault')} aria-current={page === 'Support' ? 'page' : undefined} onClick={() => go('Support')}>
            <Heart />
            {tr('Support')}
          </button>
        </nav>
        <nav className="lower">
          <button aria-current={page === 'Settings' ? 'page' : undefined} onClick={() => go('Settings')}>
            <Settings2 />
            {tr('Settings')}
            {['available', 'ready'].includes(update.status) && (
              <small className="update-badge">{update.status === 'ready' ? tr('Ready') : tr('Update')}</small>
            )}
          </button>
        </nav>
        <div className="rail-account">
          <span className="avatar">
            {live.account?.avatar ? <img src={live.account.avatar} /> : <UserRound size={20} />}
          </span>
          <div>
            <strong>{live.account?.name || tr('Guest')}</strong>
            <span>{live.account ? tr('Steam account') : tr('Not signed in')}</span>
          </div>
          <button onClick={() => (isDemo ? showLogin() : go('Settings'))} aria-label={tr('Account options')}>
            <ChevronRight size={17} />
          </button>
        </div>
      </aside>
      {isDemo && <div className="demo-strip">
        <Eye size={16}/><strong>{tr('Demo mode')}</strong><span>{tr('Sample items and prices')}</span>
        <button className="demo-exit" onClick={() => changeDemo(false)}>{tr('Exit demo')} <LogOut size={14}/></button>
      </div>}
      <main>
        <header>
          <div>
            {unit && (
              <button className="link crumbs" onClick={() => go('Storage units')}>
                <ArrowLeft size={15} />
                {tr('Storage units')}
              </button>
            )}
            <h1>{unit?.name || (page === 'Support' ? tr('Support OpenSkinVault') : tr(page))}</h1>
            <div className="subtitle">
              {page === 'Overview' && (
                <>
                  {count(rows.length)} {tr('storage units')} <i /> {count(quantity)} {tr('stored items')}
                </>
              )}
              {page === 'Storage units' &&
                (unit
                  ? count(unit.count) + tr(' of 1,000 slots used')
                  : count(quantity) + tr(' items across ') + count(rows.length) + tr(' units'))}
              {page === 'Inventory' && count(s.items.length) + tr(' items outside storage')}
              {page === 'Price history' &&
                tr('Storage values in ') + code + (code === 'EUR' ? '' : tr(' at the current exchange rate'))}
              {page === 'Markets' && tr('Compare market prices in ') + code + tr(' before fees')}
              {page === 'Trade Ups' && tr('Build and review a CS2 trade-up contract')}
              {page === 'Profit & loss' && tr('Compare your purchase prices with current market quotes')}
              {page === 'Settings' && tr('Account, startup and local data')}
              {page === 'Support' && tr('Free for personal use · Source available')}
              {market === 'steam' && page !== 'Support' && page !== 'Settings' && page !== 'Markets' && page !== 'Trade Ups' && page !== 'Profit & loss' && (
                <span className="market-badge">
                  {marketNames[market]}
                  {code !== 'EUR' && ' · ' + code}
                </span>
              )}
              {realistic && adjustments?.size && !['Support', 'Settings', 'Markets', 'Price history'].includes(page)
                ? <span className="market-badge">{tr('Realistic valuation')}</span> : null}
            </div>
          </div>
          {page !== 'Support' && <div className="actions">
            {isDemo ? (
              <>
                <button className="primary" onClick={showLogin}>
                  <SteamIcon />
                  {pending ? tr('Steam connection') : tr('Connect Steam')}
                </button>
              </>
            ) : (
              <>
                <span className="last sync-times" role="status"
                  title={tr('CS2 disconnects after 2 minutes of inactivity. Prices keep updating. Refresh to see changes made elsewhere.')}>
                  {live.inventoryAt && <strong>{live.inventoryMode === 'syncing'
                    ? tr('Syncing with CS2…')
                    : (live.inventoryMode === 'cached' ? tr('Cached inventory') : tr('Inventory')) + ' · ' + timestamp(live.inventoryAt)}</strong>}
                  {latest ? tr('Prices') + ' · ' + timestamp(latest) : !live.inventoryAt && tr(status)}
                </span>
                <button
                  className="primary"
                  disabled={busy || !connected}
                  onClick={refreshInventory}
                >
                  <RefreshCw size={17} className={busy && !moves.active ? 'spin' : ''} />
                  {tr('Refresh')}
                </button>
              </>
            )}
          </div>}
        </header>
        {!isDemo && live.needsSync && !busy && <div className="banner" role="alert">
          {tr('Refresh your inventory to resume price history.')}
        </div>}
        {!isDemo && live.cacheError && <div className="banner" role="alert">
          {tr('Could not save the inventory cache.')}
        </div>}
        {page !== 'Settings' && (
          <UpdateNotice info={update} review={() => go('Settings')} disabled={busy} />
        )}
        {missingRate && page !== 'Settings' && page !== 'Support' && (
          <div className="banner" role="status">
            {fx.loading
              ? tr('Loading ') + fx.preference + tr(' rates.')
              : fx.preference + tr(' exchange rate unavailable.')}{' '}
            {tr('Showing EUR.')}
          </div>
        )}
        {page === 'Support' ? (
          <Support sponsors={sponsors} readTerms={() => setLicenseOpen(true)} />
        ) : page === 'Profit & loss' ? (
          <ProfitLoss key={s.account?.id || 'demo'} state={s} books={books} primary={primary}
            demo={demoCosts} setDemo={setDemoCosts} />
        ) : page === 'Trade Ups' ? (
          !isDemo &&
          !connected && <div className="banner">{liveMessage || tr('Reconnect to CS2 before trading up.')}</div>
        ) : hybrid && steamView ? (
          <div className="market-caption hybrid-caption" role="status">
            <div>
              <b>Smart Hybrid</b>
              {confirmedShare !== undefined && <> · <b>{percentLabel(confirmedShare, 1)}</b> {tr('of priced portfolio value confirmed by Steam')}</>}
              {pricing && (priceSync.retryAt && priceSync.retryAt > now
                ? <> · {tr('Steam checks paused')}{priceSync.pauseReason && ' (' + tr(priceSync.pauseReason) + ')'}{tr('. Next attempt ')}{timestamp(priceSync.retryAt)}</>
                : <> · {count(priceSync.waiting.length)} {tr('pending.')} {priceSync.current || <NextCheck at={priceSync.nextAt} />}</>)}
            </div>
            <div>
              {feed && now < feed.expires ? (
                <>
                  ≈ {count(estimateCount)} {tr('estimated prices')}<EstimateHelp /> · {tr('Catalog')} {timestamp(feed.at)}
                  {!!feed.fetched && <> · {tr('Downloaded')} {timestamp(feed.fetched)}</>}
                </>
              ) : feed === undefined && connected ? tr('Loading sales catalog…') : tr('No current sales catalog available.')}
              {market === 'steam' && page !== 'Markets' && coverage.partial &&
                ' · ' + count(coverage.priced) + ' / ' + count(coverage.quantity) + tr(' items priced. Missing prices excluded.')}
            </div>
            {liveMessage && <div>{liveMessage}</div>}
          </div>
        ) : sales && steamView ? (
          <div className="market-caption">
            {liveMessage && <span>{liveMessage} </span>}
            <b>{tr('Steam sales')}</b> ·{' '}
            {feed && now < feed.expires ? (
              <>
                CSGO Trader · {timestamp(feed.at)} · {count(estimateCount)} {tr('estimated prices')}<EstimateHelp />
                {market === 'steam' &&
                  page !== 'Markets' &&
                  coverage.partial &&
                  ' · ' +
                    count(coverage.priced) +
                    ' / ' +
                    count(coverage.quantity) +
                    tr(' items priced. Missing prices excluded.')}
              </>
            ) : feed === undefined && connected ? (
              tr('Loading sales catalog…')
            ) : (
              tr('No current sales catalog available.')
            )}
          </div>
        ) : !steamView && page !== 'Settings' ? (
          <div className="market-caption">
            {liveMessage && <span>{liveMessage} </span>}
            <b>{marketDisplayNames(isDemo)[market]}</b> ·{' '}
            {feed && now < feed.expires ? (
              <>
                {tr('Catalog')} {timestamp(feed.at)} · {count(coverage.priced)} / {count(coverage.quantity)} {tr('priced.')}{' '}
                {coverage.partial ? tr('* Partial value. Missing listings are excluded.') : ''}
              </>
            ) : feed === undefined && connected ? (
              tr('Loading public catalog…')
            ) : (
              tr('No current catalog available.')
            )}
          </div>
        ) : pricing && !priceSync.retryAt && !live.message ? (
          <div className="banner pricing-banner">
            <LoaderCircle className="spin" size={18} />
            <span>
              {estimateNote}Steam Market · {count(priceSync.waiting.length)} {tr('pending.')}{' '}
              {priceSync.current ? (
                <>
                  {tr('Fetching')} <strong>{priceSync.current}</strong>…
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
                {liveMessage ||
                  (live.retryAt && live.retryAt > now
                    ? tr('Steam checks paused') +
                      (priceSync?.pauseReason ? ' (' + tr(priceSync.pauseReason) + ')' : '') +
                      tr('. Next attempt ') +
                      timestamp(live.retryAt) +
                      '.'
                    : unseen
                    ? unseen +
                      ' ' +
                      (unseen === 1 ? tr('unit needs') : tr('units need')) +
                      tr(' complete prices or contents before the total can be shown. ') +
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
                label={tr('Storage value')}
                text={
                  <Price items={stored} quantity={quantity} partial={total !== undefined && overall.partial}>
                    {valuation(total, totalEstimated)}
                  </Price>
                }
                icon={<Layers3 />}
              />
              <Metric label={tr('Free slots')} text={count(rows.length * 1000 - quantity)} icon={<PackageOpen />} />
              <Metric
                label={tr('Capacity used')}
                text={percentLabel(quantity / (rows.length * 10 || 1), 1)}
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
                      if (await saveInventory(storageCsv(s.units, market, books[market], currency, isDemo)))
                        setNotice(tr('Exported ') + count(quantity) + tr(' items from all storage units.'));
                    })
                  }
                >
                  <Download size={15} />
                  {tr('Export all CSV')}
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
              tools={{ state: s, act, busy, quotes: books[market], startMove: moves.start }}
              unit={unit}
            />
          </>
        )}
        {page === 'Inventory' && (
          <>
            <div className="stats">
              <Metric
                label={tr('Inventory value')}
                text={
                  <Price items={s.items} partial={inventoryValue !== undefined && inventory.partial}>
                    {valuation(inventoryValue, inventoryEstimated)}
                  </Price>
                }
                icon={<Box />}
              />
              <Metric label={tr('Unique items')} text={count(new Set(s.items.map(key)).size)} icon={<Boxes />} />
              <Metric
                label={tr('Available storage slots')}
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
              tools={{ state: s, act, busy, quotes: books[market], startMove: moves.start }}
            />
          </>
        )}
        {page === 'Trade Ups' && (
          <TradeUps
            key={s.account?.id || 'demo'}
            state={s}
            primary={primary}
            realistic={realistic}
            books={books}
            now={now}
            demo={isDemo}
            busy={busy}
            act={act}
          />
        )}
        {page === 'Markets' && (
          <Markets key={s.account?.id || 'demo'} state={s} now={now} demo={isDemo} />
        )}
        {page === 'Price history' && (
          <>
            <div className="filterline">
              <label>
                {tr('Viewing')}{' '}
                <select
                  value={selected?.id || 'total'}
                  onChange={(e) => setSeries(e.target.value)}
                  aria-label={tr('History scope')}
                >
                  <option value="total">{tr('All storage units')}</option>
                  {rows.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {tr('Market')} <MarketSelect label={tr('History market')} market={market} change={setHistoryMarket} />
              </label>
              {valuationToggle}
              <span>{tr('Includes quantity changes')}</span>
            </div>
            {chart(selected)}
            <UnitTable rows={rows} now={now} days={days} open={open} compare />
          </>
        )}
        {page === 'Settings' && (
          <section className="panel settings">
            <UpdateSetting info={update} />
            <AppearanceSettings {...appearance} />
            <Setting icon={<Film />} name={tr('Quick tour')} description={tr('Inventory & prices') + ' · ' + tr('Storage transfers') + ' · ' + tr('Steam & privacy')}>
              <button className="soft settings-tour" disabled={busy || moves.visible} onClick={() => setReplay(true)}>{tr('Replay walkthrough')}</button>
            </Setting>
            <Setting icon={<Heart />} name={tr('Support OpenSkinVault')}
              description={tr('Contribute, share feedback or learn how the project is funded.')}>
              <button className="soft" onClick={() => go('Support')}>{tr('Support')} <ChevronRight size={16} /></button>
            </Setting>
            <Setting icon={<Heart />} name={tr('Support bubble')}
              description={bubble.temporary
                ? tr('This preference only applies until you close the app.')
                : tr('The heart in the bottom right opens on click. Choose how often it pulses or hide it.')}>
              <select aria-label={tr('Support bubble')} value={bubble.mode} onChange={e => bubble.change(e.target.value)}>
                <option value="5">{tr('Every 5 minutes')}</option>
                <option value="15">{tr('Every 15 minutes')}</option>
                <option value="60">{tr('Every 60 minutes')}</option>
                <option value="still">{tr('No animation')}</option>
                <option value="hidden">{tr('Hidden')}</option>
              </select>
            </Setting>
            <Setting icon={<EyeOff />} name={tr('Hide sponsored content')}
              description={sponsors.temporary
                ? tr('Storage is unavailable. This preference only applies until you close the app.')
                : sponsors.hidden
                ? tr('Hidden on this device. All features remain available.')
                : sponsors.available
                ? tr('Hide the sponsor in the sidebar and on the Support page.')
                : tr('No sponsors are active. You can opt out of future placements now.')}>
              <button role="switch" aria-label={tr('Hide sponsored content')} aria-checked={sponsors.hidden}
                className="switch" onClick={sponsors.toggle}><span /></button>
            </Setting>
            <Setting
              icon={<Coins />}
              name={tr('Display currency')}
              description={
                <>
                  {missingRate ? (
                    fx.loading ? (
                      tr('Loading exchange rates… Showing EUR.')
                    ) : (
                      <>
                        {tr('Rate unavailable. Showing EUR.')}{' '}
                        <button className="link" onClick={fx.retry}>
                          {tr('Retry')}
                        </button>
                      </>
                    )
                  ) : code === 'EUR' ? (
                    tr('Prices, charts and CSV exports use euros.')
                  ) : (
                    <>
                      1 EUR = {currency.rate.toFixed(4)} {code} · CSGO Trader · {timestamp(fx.at!)}
                      <br />
                      {tr('History uses this rate for all dates.')} {code === 'TRY' && tr('Steam uses USD in Türkiye. ')}
                    </>
                  )}{' '}
                  {tr('Your Steam Wallet currency stays the same.')}
                </>
              }
            >
              <select
                className="currency-select"
                aria-label={tr('Display currency')}
                value={fx.preference}
                onChange={(event) => {
                  try {
                    fx.choose(event.target.value as Currency);
                  } catch {
                    setNotice(tr('Could not save your currency preference.'));
                  }
                }}
              >
                {Object.entries(currencies).map(([id, name]) => (
                  <option key={id} value={id}>
                    {id} · {tr(name)}
                  </option>
                ))}
              </select>
            </Setting>
            <Setting
              icon={<ChartNoAxesCombined />}
              name={tr('Realistic valuation')}
              description={tr('Use adjusted values throughout the app. Listings and alerts use original prices. Both histories are saved.')}
            >
              <input type="checkbox" className="realistic-toggle" aria-label={tr('Realistic valuation')}
                checked={realistic} onChange={event => setRealistic(event.target.checked)} />
            </Setting>
            <Setting
              icon={<Store />}
              name={tr('Primary market')}
              description={tr('Use this market for item prices, totals and charts. Hover over a price to compare all markets.')}
            >
              <MarketSelect
                realSources
                label={tr('Primary market')}
                market={primary}
                change={(id) => {
                  try {
                    saveMarket(id);
                    setPrimary(id);
                    setHistoryMarket(undefined);
                  } catch {
                    setNotice(tr('Could not save your market preference.'));
                  }
                }}
              />
            </Setting>
            <Setting
              icon={<Activity />}
              name={tr('Steam price source')}
              description={tr('Smart Hybrid loads sales estimates first, then checks the largest holdings covering 80% of estimated inventory and storage value. Each mode has its own history.')}
            >
              <select
                aria-label={tr('Steam price source')}
                value={live.steamSource ?? 'hybrid'}
                disabled={!api || busy}
                onChange={(e) => {
                  const source = e.target.value as SteamSource;
                  void act(() => api!.setSteamSource(source));
                }}
              >
                <option value="hybrid">Smart Hybrid</option>
                <option value="sales">{tr('Bulk sales (fast)')}</option>
                <option value="listings">{tr('Lowest listings')}</option>
              </select>
            </Setting>
            <Setting
              icon={<UserRound />}
              name={tr('Steam account')}
              description={
                isDemo
                  ? tr('Connect to load your own inventory and start local history.')
                  : live.account!.name + ' · ' + (live.remembered ? tr('Remembered on this PC') : tr('Session only')) +
                    '. ' + tr('CS2 disconnects after 2 minutes of inactivity. Prices keep updating. Refresh to see changes made elsewhere.')
              }
            >
              {isDemo ? (
                <button className="primary" onClick={showLogin}>
                  {tr('Connect Steam')}
                </button>
              ) : (
                <button
                  className="soft"
                  disabled={busy}
                  onClick={() =>
                    void act(() => api!.logout(), tr('Signed out. Your stored history stays on this PC.'))
                  }
                >
                  <LogOut size={15} />
                  {tr('Sign out')}
                </button>
              )}
            </Setting>
            <AccountTools key={live.account?.id || 'guest'} live={live} busy={busy} act={act} add={showLogin} />
            <Setting
              icon={<MonitorCog />}
              name={tr(startupName)}
              description={
                live.canStartup ? tr(startupHelp) : tr('Available in the packaged desktop app on supported systems.')
              }
            >
              <button
                role="switch"
                aria-label={tr(startupName)}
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
              name={tr('Startup animation')}
              description={
                animation === 'cinematic'
                  ? tr('Play the vault opening before the welcome screen on the next launch.')
                  : animation === 'classic'
                  ? tr('Show the OpenSkinVault logo and greeting without the video.')
                  : tr('Open the dashboard directly and load your inventory in the background.')
              }
            >
              <select
                aria-label={tr('Startup animation')}
                value={animation}
                onChange={(e) => {
                  const mode = e.target.value as StartupAnimation;
                  try {
                    saveStartupAnimation(mode);
                    setAnimation(mode);
                  } catch {
                    setNotice(tr('Could not save your startup animation preference.'));
                  }
                }}
              >
                <option value="cinematic">{tr('Cinematic')}</option>
                <option value="classic">{tr('Classic')}</option>
                <option value="disabled">{tr('Disabled')}</option>
              </select>
            </Setting>
            <Setting
              icon={<Activity />}
              name={tr('Pause during gameplay')}
              description={tr('Steam automatically pauses monitoring while you play on this account. Tracking resumes after the session is free.')}
            >
              <span className="ok">
                <Check size={16} />
                {tr('Automatic')}
              </span>
            </Setting>
            <HistoryFiles key={live.account?.id || 'guest'} live={live} busy={busy} act={act} />
            <Setting
              icon={<Database />}
              name={tr('Price history')}
              description={tr('Each marketplace and Steam price source has a separate history. Missing catalog prices are excluded.')}
            >
              <span className="ok">{tr('Local only')}</span>
            </Setting>
            <Setting
              icon={<CircleHelp />}
              name="OpenSkinVault CS2"
              description={tr('Free for personal use · Source available · Independent of Valve')}
            >
              <button className="soft" onClick={() => setLicenseOpen(true)}>{tr('License')} <Scale size={16} /></button>
              <span>{update.version ? 'v' + update.version : tr('Web preview')}</span>
            </Setting>
          </section>
        )}
      </main>
      {moves.view}
      {!welcome && !login && !transfer && !licenseOpen && !busy && !moves.visible && (
        <SupportBubble mode={bubble.mode} open={() => go('Support')} hide={() => bubble.change('hidden')} />
      )}
      {licenseOpen && !welcome && (
        <Dialog close={() => setLicenseOpen(false)} title={tr('OpenSkinVault license')}>
          <LicenseReader />
        </Dialog>
      )}
      {transfer && (
        <Dialog title={tr('Move one item')} close={() => setTransfer(undefined)}>
          <div className="move-item">
            <Art item={transfer.item} index={0} />
            <div>
              <strong>{key(transfer.item)}</strong>
              <small>{tr('Asset ID')} {transfer.item.id}</small>
            </div>
          </div>
          {isDemo ? (
            <>
              <p>{tr('Transfers are disabled in demo mode. Connect your Steam account to manage your items.')}</p>
              <button
                className="primary full"
                onClick={() => {
                  setTransfer(undefined);
                  showLogin();
                }}
              >
                {tr('Connect Steam')}
              </button>
            </>
          ) : (
            <>
              <p>
                {transfer.unit
                  ? tr('Move from ') + transfer.unit.name + ' · #' + transfer.unit.id
                  : tr('Choose a destination for this inventory item.')}
              </p>
              <label>
                {tr('Destination')}
                <select aria-label={tr('Destination')} value={dest} onChange={(e) => setDest(e.target.value)}>
                  <option value="">{transfer.unit ? tr('Inventory') : tr('Select a storage unit')}</option>
                  {rows.filter((u) => u.id !== transfer.unit?.id).map((u) => (
                    <option key={u.id} disabled={u.count >= 1000 || !u.loaded} value={u.id}>
                      {u.name} · {u.count}/1,000 · #{u.id}
                    </option>
                  ))}
                </select>
              </label>
              {transitFull ? <p role="alert">{tr('Free one Inventory slot to continue.')}</p> :
                transfer.unit && dest && <p>{tr('The item passes through Inventory. If the second move fails, check Inventory and both units.')}</p>}
              <button disabled={busy || !canMove || !selectedUnit?.loaded || transitFull ||
                (!!dest && (!targetUnit?.loaded || targetUnit.count >= 1000))} className="primary full" onClick={confirm}>
                <ArrowLeftRight size={17} />
                {tr('Confirm transfer')}
              </button>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
  return (
    <PriceContext.Provider value={{ market, books, rawBooks, warnings, adjustments, demo: isDemo, realistic, setRealistic }}>
      {welcome && (
        <Welcome cinematic={welcome === 'cinematic'} live={live} received={receivedState} finish={setWelcome} />
      )}
      <CurrencyContext.Provider value={currency}>
        {workspace && !replay ? shell : entry !== 'waiting' && (
          <div inert={!!welcome}>
            <StartScreen disabled={!!welcome} key={replay ? 'replay' : entry} first={entry === 'welcome'} replay={replay}
              finish={finishTour} tour={() => setReplay(true)} signIn={showLogin} demo={() => changeDemo(true)}
              updateNotice={<UpdateNotice info={update} review={() => setOptions(true)} disabled={busy}/>}
              steamIcon={<SteamIcon/>} language={appearance.language}
              setLanguage={value => void appearance.change('language',value)}
              settings={() => setOptions(true)} busy={pending || busy}
              status={liveMessage || (pending ? tr('Connecting to Steam') : undefined)} />
          </div>
        )}
        {options && !welcome && <Dialog title={tr('Settings')} close={() => setOptions(false)}>
          <div className="start-options"><UpdateSetting info={update}/><AppearanceSettings {...appearance}/></div>
        </Dialog>}
        {login && !welcome && (
          <Dialog close={closeLogin} title={tr('Connect Steam')}>
            {live.qr ? (
              <>
                <div className="qr">
                  <QRCodeSVG size={224} value={live.qr} marginSize={3} />
                </div>
                <p>{tr('Scan this code in Steam Mobile. Approve only the sign-in you just requested.')}</p>
              </>
            ) : pending ? (
              <div className="waiting">
                <LoaderCircle className="spin" />
                {liveMessage || tr('Loading your inventory…')}
              </div>
            ) : (
              <>
                <p>
                  {tr('Use Steam Mobile to scan a QR code. OpenSkinVault will load your inventory and track the value of your storage units on this PC.')}
                </p>
                {live.status === 'error' && <p role="alert">{liveMessage}</p>}
                <AccountTools live={live} busy={busy} act={act} />
                <label className="remember">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  {tr('Remember me on this PC')}
                </label>
                {api ? (
                  <button
                    disabled={busy}
                    className="primary full"
                    onClick={() => void act(() => api.login(remember))}
                  >
                    <SteamIcon />
                    {tr('Get Steam QR code')}
                  </button>
                ) : (
                  <p>{tr('Open the desktop app to sign in.')}</p>
                )}
              </>
            )}
            <div className="safe">
              <LockKeyhole size={15} />
              {tr('Never enter a Steam password in OpenSkinVault.')}
            </div>
          </Dialog>
        )}
        {notice && (
          <div role="status" className="notice" onClick={() => setNotice('')}>
            {notice}
          </div>
        )}
      </CurrencyContext.Provider>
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
