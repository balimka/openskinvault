import { tr } from './i18n';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BadgeCheck, Bug, Code2, Heart, Scale, ShieldCheck, Star, X } from 'lucide-react';
import { campaign, giving, resolveLink } from '../electron/support.mjs';
import './support.css';

const local = !window.vault && ['127.0.0.1', 'localhost'].includes(location.hostname);
export const licensePreview = local && location.hash === '#license';
export const supportPreview = licensePreview || (local && location.hash === '#support');
const preview = local && new URLSearchParams(location.search).get('preview') === 'sponsor';
const sponsor = preview ? { name: 'Example Market', affiliate: false } : campaign();
const hideKey = 'openvault.hideSponsoredContent';

export function useSponsor() {
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(hideKey) === 'true'; } catch { return true; }
  });
  const [temporary, setTemporary] = useState(false);
  function change(value: boolean) {
    setHidden(value);
    try {
      localStorage.setItem(hideKey, String(value));
      setTemporary(false);
    } catch { setTemporary(true); }
  }
  return { hidden, temporary, available: !!sponsor, active: hidden ? null : sponsor,
    hide: () => change(true), toggle: () => change(!hidden) };
}

type Sponsorship = ReturnType<typeof useSponsor>;

export function SponsorTile({ sponsor, open, hide }: {
  sponsor: NonNullable<Sponsorship['active']>; open: () => void; hide: () => void;
}) {
  return (
    <div className="support-tile">
      <button className="tile-open" onClick={open}>
        <small>{preview ? tr('Sponsor preview') : tr('Sponsored')}</small>
        <strong>{sponsor.name}</strong>
      </button>
      <button className="tile-hide" onClick={hide} aria-label={tr('Hide sponsored content')} title={tr('Hide sponsored content')}><X size={15} /></button>
    </div>
  );
}

const ways = [
  { id: 'repo', icon: Star, title: 'Star on GitHub', body: 'Help other CS2 players find OpenSkinVault.' },
  { id: 'feedback', icon: Bug, title: 'Share feedback', body: 'Report a bug or suggest a feature. Use demo mode for screenshots.' },
  { id: 'contribute', icon: Code2, title: 'Contribute code', body: 'Inspect the source, review changes or propose a fix.' },
];

export function useSupportLinks() {
  const [error, setError] = useState('');
  async function visit(id: string) {
    setError('');
    try {
      if (window.vault) await window.vault.openSupport(id);
      else {
        const url = resolveLink(id);
        if (!url) throw Error();
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch { setError(tr('Could not open this link in your browser.')); }
  }

  return { error, visit };
}

function SupportButtons({ visit }: Pick<ReturnType<typeof useSupportLinks>, 'visit'>) {
  const methods = giving.length ? giving : [{ id: 'support', label: 'the website' }];
  return <div className="support-links">{methods.map(item => (
    <button key={item.id} className="primary" onClick={() => visit(item.id)}>
      {item.id === 'github' ? tr('Sponsor on GitHub') : tr('Support on ') + item.label}
      <ArrowUpRight size={17} aria-hidden="true" />
    </button>
  ))}</div>;
}

const bubbleKey = 'openvault.supportBubble';
const modes = ['5', '15', '60', 'still', 'hidden'];

export function useSupportBubble() {
  const [mode, setMode] = useState(() => {
    try {
      const saved = localStorage.getItem(bubbleKey);
      if (saved && modes.includes(saved)) return saved;
    } catch { /* Continue with the default. */ }
    return '15';
  });
  const [temporary, setTemporary] = useState(false);
  function change(value: string) {
    if (!modes.includes(value)) return;
    setMode(value);
    try {
      localStorage.setItem(bubbleKey, value);
      setTemporary(false);
    } catch { setTemporary(true); }
  }
  return { mode, change, temporary };
}

export function SupportBubble({ mode, open, hide }: {
  mode: string; open: () => void; hide: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { visit, error } = useSupportLinks();
  useEffect(() => {
    const minutes = Number(mode);
    if (!minutes) return;
    const timer = window.setInterval(() => {
      const el = button.current;
      if (!el || document.hidden || !document.hasFocus() ||
          document.querySelector('dialog[open], :popover-open, select:open') ||
          el.matches(':hover, :focus-visible') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      el.classList.add('pulse');
    }, minutes * 60_000);
    return () => clearInterval(timer);
  }, [mode]);

  if (mode === 'hidden') return null;
  return <>
    <button className="support-bubble" aria-label={tr('Support OpenSkinVault')} title={tr('Support OpenSkinVault')}
      ref={button} popoverTarget="support-options"
      onAnimationEnd={e => e.currentTarget.classList.remove('pulse')}>
      <Heart size={21} fill="currentColor" aria-hidden="true" />
    </button>
    <div className="support-pop" ref={panel} id="support-options" popover="auto"
      role="group" aria-label={tr('Support options')}>
      <div>
        <strong>{tr('Support OpenSkinVault')}</strong>
        <button popoverTarget="support-options" popoverTargetAction="hide" aria-label={tr('Close support menu')}><X size={17} /></button>
      </div>
      <p>{tr('A star, a bug report or an optional tip helps keep OpenSkinVault free.')}</p>
      <SupportButtons visit={visit} />
      {error && <p role="alert">{error}</p>}
      <div>
        <button className="link" onClick={() => { panel.current?.hidePopover(); open(); }}>{tr('More ways to help')}</button>
        <button className="link" onClick={hide}>{tr('Hide bubble')}</button>
      </div>
    </div>
  </>;
}

export function Support({ sponsors, readTerms }: { sponsors: Sponsorship; readTerms: () => void }) {
  const { visit, error } = useSupportLinks();
  return (
    <div className="support-view">
      <section className="support-hero">
        <div>
          <h2>{tr('Keep OpenSkinVault free.')}</h2>
          <p>{tr('Give the project a star, tell us what broke or help test the next release. Every feature is free for personal use.')}</p>
          <SupportButtons visit={visit} />
          <button className="link support-social" onClick={() => visit('x')} aria-label="X · @OpenSkinVault">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M2 2h6.4l5.1 7.3L19.8 2H22l-7.5 8.7L22.4 22H16l-5.5-7.9L3.7 22H1.5l8-9.3L2 2Zm3.1 1.6 11.7 16.8h2.5L7.6 3.6Z" fillRule="evenodd" />
            </svg>
            @OpenSkinVault <ArrowUpRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="support-art" aria-hidden="true">
          <svg viewBox="0 0 180 190">
            <path fill="currentColor" d="M90 5 168 50v90l-78 45-78-45V50Z" />
            <path fill="none" stroke="#396074" strokeWidth="2" d="M90 16 158 56v78l-68 40-68-40V56Z"/>
            <path fill="var(--lime)" d="M90 137 52 99C22 67 67 39 90 69 113 39 158 67 128 99Z" />
          </svg>
        </div>
      </section>
      {error && <p role="alert">{error}</p>}
      <div className="support-ways">
        {ways.map(({ id, icon: Icon, title, body }) => (
          <button key={id} className="panel" onClick={() => visit(id)}>
            <span><Icon size={22} /><ArrowUpRight size={19} /></span>
            <strong>{tr(title)}</strong>
            <span>{tr(body)}</span>
          </button>
        ))}
      </div>
      {sponsors.active && (
        <section className="panel support-partner">
          <div>
            <small>{preview ? tr('Sponsored · Local preview') : tr('Sponsored')}</small>
            <h2>{sponsors.active.name}</h2>
            <p>{preview ? tr('Fictional example. No external link or tracking.') : sponsors.active.affiliate
              ? tr('OpenSkinVault may earn a commission if you use this link.') : tr('This partner helps fund OpenSkinVault.')}</p>
          </div>
          {!preview && <button className="soft" onClick={() => visit('sponsor')}>{tr('Visit partner')} <ArrowUpRight size={16}/></button>}
          <button className="link" onClick={sponsors.hide}>{tr('Hide sponsor')}</button>
        </section>
      )}
      <section className="panel support-policy">
        <h2><ShieldCheck size={22} /> {tr('Our commitments')}</h2>
        <p><BadgeCheck size={18} /> {tr('We never sell your inventory data or share it with sponsors.')}</p>
        <p><Scale size={18} /> {tr('Sponsors cannot change prices, market rankings or trade-up odds.')}</p>
        <p><Heart size={18} /> {tr('Hide sponsored content at any time in Settings, free of charge.')}</p>
        <p><Code2 size={18} /> {tr('Inspect the source and propose fixes. Reusing covered code in another project requires written permission.')}</p>
        <button className="link" onClick={readTerms}>{tr('Read the license')} <ArrowUpRight size={16} /></button>
      </section>
    </div>
  );
}
