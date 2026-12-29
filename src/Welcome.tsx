import { tr } from './i18n';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowRight } from 'lucide-react';
import type { State } from './model';
import './motion.css';

const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const animationKey = 'openvault.startupAnimation';
export type StartupAnimation = 'cinematic' | 'classic' | 'disabled';

export function savedStartupAnimation(): StartupAnimation {
  try {
    const saved = localStorage.getItem(animationKey);
    if (saved === 'classic' || saved === 'disabled') return saved;
  } catch {
    // Storage may be unavailable in the web preview.
  }
  return 'cinematic';
}

export function saveStartupAnimation(mode: StartupAnimation) {
  localStorage.setItem(animationKey, mode);
}

function Greeting({ label }: { label: string }) {
  // Animate whole graphemes so emoji, accents and joined characters stay intact.
  const letters = useMemo(() => Array.from(segments.segment(label), (v) => v.segment), [label]);
  return (
    <h1
      className="greeting"
      aria-label={label}
      style={{ '--length': Math.max(15, Math.min(letters.length, 32)) } as CSSProperties}
    >
      <span aria-hidden="true">
        {letters.map((letter, i) => (
          <span
            key={i}
            className={letter === ' ' ? 'space' : undefined}
            style={{ '--progress': i / letters.length } as CSSProperties}
          >
            {letter}
          </span>
        ))}
      </span>
    </h1>
  );
}

function Contours() {
  return (
    <svg viewBox="-520 -520 1040 1040" fill="none" stroke="currentColor" aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => (
        <path
          key={i}
          d="M0 -490 430 -246V246L0 490 -430 246V-246Z"
          transform={'scale(' + (1 - i * 0.049) + ')'}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

export function Welcome({
  cinematic,
  live,
  received,
  finish,
}: {
  cinematic: boolean;
  live: State;
  received: boolean;
  finish: (visible: false) => void;
}) {
  const brand = useRef<HTMLSpanElement>(null);
  const [docked, setDocked] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [slow, setSlow] = useState(false);
  const [shown, setShown] = useState('');
  const ready = received && (!!live.account || (live.status === 'offline' && !live.remembered));
  const name = live.account?.name || live.preparing?.name || '';
  const { read = 0, total = 0 } = live.preparing || {};
  const measured = total > 0;
  const label = name ? tr('Welcome, ') + name : tr('Welcome');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [intro, setIntro] = useState(cinematic && window.location.hash === '#intro' && !reduced);
  const skip = (ready && !live.account && !intro) || live.status === 'paused' || live.status === 'error' || !!live.qr;
  useEffect(() => {
    if (!intro) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIntro(false);
    };
    // Continue into the normal greeting even if the decoder stalls.
    const timeout = setTimeout(() => setIntro(false), 5500);
    window.addEventListener('keydown', escape);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener('keydown', escape);
    };
  }, [intro]);
  useEffect(() => {
    if (intro) return;
    if (reduced || !brand.current?.getAnimations().length) {
      setDocked(true);
      return;
    }
    // Hidden tray windows can delay animation events.
    const fallback = setTimeout(() => setDocked(true), 1700);
    return () => clearTimeout(fallback);
  }, [intro, reduced]);
  useEffect(() => {
    if (!docked) return;
    const minimum = setTimeout(() => setShown(label), reduced ? 0 : 1150);
    return () => clearTimeout(minimum);
  }, [docked, label, reduced]);
  useEffect(() => {
    if (skip) finish(false);
    else if (ready && shown === label) setLeaving(true);
    else {
      setLeaving(false);
      setRevealing(false);
    }
  }, [ready, shown, label, skip, finish]);
  useEffect(() => {
    // A disconnected coordinator must never trap the user behind the splash.
    const hint = setTimeout(() => setSlow(true), 7000);
    const limit = setTimeout(() => finish(false), 30000);
    return () => {
      clearTimeout(hint);
      clearTimeout(limit);
    };
  }, [finish]);
  useEffect(() => {
    if (!leaving) return;
    const fallback = setTimeout(() => finish(false), reduced ? 0 : 1350);
    return () => clearTimeout(fallback);
  }, [leaving, reduced, finish]);
  if (intro)
    return (
      <div className="welcome vault-intro">
        <video
          src="./vault-open.webm"
          muted
          playsInline
          autoPlay
          aria-hidden="true"
          onEnded={() => setIntro(false)}
          onError={() => setIntro(false)}
        />
        <button type="button" onClick={() => setIntro(false)} aria-keyshortcuts="Escape">
          {tr('Skip intro')} <ArrowRight size={16} />
        </button>
      </div>
    );
  if (skip) return null;
  const status = ready
    ? tr('Opening overview')
    : measured
    ? tr('Reading storage units')
    : live.status === 'connected'
    ? tr('Loading inventory')
    : received
    ? tr('Connecting to Steam')
    : tr('Starting OpenSkinVault');
  return (
    <div
      className={'welcome' + (leaving ? ' leaving' : '') + (revealing ? ' revealing' : '')}
      onAnimationStart={(e) => {
        if (e.animationName === 'vault-swipe') setRevealing(true);
      }}
      onAnimationEnd={(e) => {
        if (e.animationName === 'vault-dock') setDocked(true);
        if (e.animationName === 'vault-swipe') finish(false);
      }}
    >
      <div className="welcome-art" aria-hidden="true">
        <Contours />
        <Contours />
      </div>
      <span ref={brand} className={docked ? 'brand' : 'brand arriving'}>
        <img src="./vault.svg" alt="" />
        OpenSkinVault
      </span>
      {docked && (
        <div className="welcome-center">
          <Greeting key={label} label={label} />
          <div className="welcome-loading" role="status">
            <div className="welcome-track" aria-hidden="true">
              {ready || measured ? (
                <i style={{ transform: 'scaleX(' + (ready ? 1 : read / total) + ')' }} />
              ) : (
                <i className="scanning" />
              )}
            </div>
            <div>
              {status}
              {!ready && measured && (
                <b>
                  {read} / {total}
                </b>
              )}
            </div>
          </div>
        </div>
      )}
      {slow && !ready && (
        <button className="welcome-skip" onClick={() => finish(false)}>
          {tr('Continue in background')} <ArrowRight size={17} />
        </button>
      )}
    </div>
  );
}
