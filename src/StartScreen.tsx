import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, ArrowRightLeft, Boxes, ChartNoAxesCombined, CirclePlay, Eye,
  Globe2, KeyRound, LoaderCircle, LockKeyhole, Settings2, ShieldCheck } from 'lucide-react';
import { languages } from './localization';
import { tr } from './i18n';
import { Crate } from './Crate';
import './start.css';

function VaultArt() {
  return (
    <svg className="start-vault" viewBox="0 0 430 430" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="sv-edge" x2=".6" y2="1">
          <stop stopColor="#92b3ca" /><stop offset=".37" stopColor="#345a76" />
          <stop offset=".53" stopColor="#0c253e" /><stop offset="1" stopColor="#315579" />
        </linearGradient>
        <linearGradient id="sv-door" x2=".76" y2="1">
          <stop stopColor="#39607c"/><stop offset=".45" stopColor="#173d5c"/><stop offset="1" stopColor="#081e35"/>
        </linearGradient>
        <linearGradient id="sv-rim" x1="0" x2="1" y1="0" y2="1">
          <stop stopColor="white"/><stop offset=".25" stopColor="#9bbed6"/><stop offset=".49" stopColor="#466583"/>
          <stop offset=".76" stopColor="#e2f5ff"/><stop offset="1" stopColor="#547896"/>
        </linearGradient>
        <linearGradient id="sv-accent" x2="1" y2="1">
          <stop stopColor="#edffb2"/><stop offset=".6" stopColor="#b4ff00"/><stop offset="1" stopColor="#80ce00"/>
        </linearGradient>
      </defs>
      <rect x="44" y="46" width="362" height="366" rx="76" fill="#041626"/>
      <rect x="41" y="36" width="364" height="364" rx="74" fill="url(#sv-edge)"/>
      <rect x="20" y="18" width="365" height="365" rx="68" fill="url(#sv-door)" stroke="url(#sv-edge)" strokeWidth="3"/>
      <rect x="34" y="32" width="337" height="337" rx="56" stroke="#001525" strokeWidth="5"/>
      <rect x="37" y="35" width="331" height="331" rx="53" stroke="#759cb9" strokeOpacity=".44" strokeWidth="2"/>
      {[109,240].map(y => <g key={y}>
        <rect x="16" y={y+6} width="40" height="63" rx="10" fill="#00182c"/>
        <rect x="14" y={y} width="40" height="61" rx="9" fill="url(#sv-edge)"/>
        <path d={'M15 '+(y+12)+'h38m-38 37h38'} stroke="#01162a" strokeWidth="3"/>
      </g>)}
      <g transform="translate(204 200)">
        {[45,135,225,315].map(a=><g key={a} transform={'rotate('+a+')'}>
          <circle cy="-184" r="8" fill="#001c31"/><circle cy="-185" r="6" fill="url(#sv-edge)"/>
          <path d="M-4 -185h8" stroke="#001624" strokeWidth="2"/>
        </g>)}
        <circle cy="6" r="142" fill="#00172b"/>
        <circle r="140" fill="url(#sv-edge)" stroke="#091b2f" strokeWidth="2"/>
        <circle r="132" fill="#041d34" stroke="url(#sv-rim)" strokeWidth="3"/>
        <circle r="119" stroke="#618198" strokeWidth="6" strokeDasharray="1.5 6.29"/>
        <circle r="118" stroke="#b4ff00" strokeWidth="11" strokeDasharray="2 59.79"/>
        <circle r="104" fill="url(#sv-door)" stroke="#2b5370" strokeWidth="3"/>
        <g className="start-dial">
          <circle cy="6" r="80" stroke="#001424" strokeWidth="16"/>
          <circle r="80" stroke="url(#sv-rim)" strokeWidth="13"/>
          {[0,60,120,180,240,300].map(angle=><g key={angle} transform={'rotate('+angle+')'}>
            <rect x="-7" y="-89" width="14" height="66" rx="7" fill="url(#sv-rim)"/>
            <rect x="-9" y="-93" width="18" height="29" rx="8" fill="url(#sv-accent)"/>
          </g>)}
        </g>
        <circle r="48" fill="#04192c" stroke="url(#sv-rim)" strokeWidth="4"/>
        <path fill="url(#sv-accent)" fillRule="evenodd" d="M0 -34 30 -17V17L0 34 -30 17V-17ZM0 -23 -20 -12V12L0 23 20 12V-12ZM-15 -11 0 -3 15 -11V10L0 18 -15 10Z"/>
        <circle cy="2" r="4" fill="#04192c"/><path d="M-1 3h2l2 8h-6Z" fill="#04192c"/>
      </g>
    </svg>
  );
}

function Illustration({ step }: {step: number}) {
  return <div className="start-art" aria-hidden="true">
    <div className="start-orbit" />
    {step === 1 ? <div className="start-chart">
      <ChartNoAxesCombined size={38} />
      <svg viewBox="0 0 320 150" fill="none">
        <defs><linearGradient id="sv-plot" x2="0" y2="1"><stop stopColor="#b4ff00" stopOpacity=".4"/><stop offset="1" stopColor="#b4ff00" stopOpacity="0"/></linearGradient></defs>
        <path d="M4 123H316M4 83H316M4 43H316" stroke="#ffffff30" strokeDasharray="3 4"/>
        <path d="M4 126 36 96 69 102 87 76 129 88 159 56 194 74 226 53 246 62 281 29 310 15V150H4Z" fill="url(#sv-plot)"/>
        <path className="sv-trace" pathLength="1" d="M4 126 36 96 69 102 87 76 129 88 159 56 194 74 226 53 246 62 281 29 310 15" stroke="#b4ff00" strokeWidth="4" strokeLinejoin="round"/>
        <circle cx="310" cy="15" r="7" fill="#b4ff00" />
      </svg>
    </div> : step===2 ? <div className="start-crates"><Crate/><ArrowRightLeft/><Crate index={2}/></div> :
      step===3 ? <div className="start-shield"><ShieldCheck strokeWidth={1.3}/></div> : <VaultArt/>}
    <span className="start-tile top">{step===3 ? <KeyRound/> : <Boxes/>}</span>
    <span className="start-tile bottom">{step===1 ? <Eye/> : step===2 ? <ArrowRight/> : <LockKeyhole/>}</span>
  </div>;
}

type Props = {
  disabled: boolean;
  first: boolean;
  replay: boolean;
  finish: () => void;
  tour: () => void;
  demo: () => void;
  signIn: () => void;
  settings: () => void;
  steamIcon: ReactNode;
  updateNotice: ReactNode;
  status?: string;
  busy: boolean;
  language: string;
  setLanguage: (language: string) => void;
};

export function StartScreen({ disabled, first, replay, finish, tour, demo, signIn, settings, steamIcon, updateNotice, status, busy, language, setLanguage }: Props) {
  const [step, setStep] = useState(replay ? 1 : 0);
  const title = useRef<HTMLHeadingElement>(null);
  const home = !first && !replay;
  const slides = [
    [tr('Welcome to'), tr('Find your skins, manage storage units and track the value of your CS2 inventory.')],
    [tr('Inventory & prices'), tr('Search every storage unit at once. Compare five markets and follow price changes over 24 hours, 7 days or 30 days.')],
    [tr('Storage transfers'), tr('Select items and choose Move to… to send them to another unit. Keep one inventory slot free and check the destination before confirming.')],
    [tr('Steam & privacy'), tr('Scan a QR code with Steam Mobile. Your price history stays on this device. Only approve a sign-in you requested.')],
  ];
  useEffect(() => {
    if (disabled) return;
    title.current?.focus({ preventScroll: true });
    window.scrollTo(0,0);
  }, [step,home,disabled]);
  return <section className="start-screen" onKeyDown={e => {
    if (e.key === 'Escape' && !home && !(e.target instanceof HTMLSelectElement)) finish();
  }}>
    <div className="start-bar">
      <span className="brand"><img src="./vault.svg" alt="" />OpenSkinVault</span>
      <div>
        <label className="start-language"><Globe2 size={17} />
          <select aria-label={tr('Language')} value={language} onChange={e => setLanguage(e.target.value)}>
            {Object.entries(languages).map(([code,name])=><option key={code} value={code} lang={code}>{name}</option>)}
          </select>
        </label>
        {home ? <button className="start-tools" aria-label={tr('Settings')} onClick={settings}><Settings2 size={20}/></button> :
          <button className="start-skip" onClick={finish}>{tr('Skip')} <ArrowRight size={17}/></button>}
      </div>
    </div>
    <div className="start-body" key={home ? 'home' : step}>
      <div className="start-copy">
        {step > 0 && <div className="start-steps">
          <span>0{step} / 03</span>{[1,2,3].map(i=><i key={i} className={i<=step?'on':''}/>)}
        </div>}
        <h1 ref={title} tabIndex={-1}>{home ? tr('Ready to get started?') : step ? slides[step][0] :
          <>{slides[0][0]}<br/><strong>OpenSkinVault</strong></>}</h1>
        <p>{home ? tr('Connect Steam to load your inventory or explore the app with sample items.') : slides[step][1]}</p>
        {home && updateNotice}
        {home && status && <div role="status" className="start-status">{busy && <LoaderCircle className="spin" size={18}/>}{status}</div>}
        <div className="start-buttons">
          {home ? <>
            <button className="start-main start-login" onClick={signIn}>{steamIcon}{busy ? tr('Steam connection') : tr('Sign in with Steam')}</button>
            <button className="start-demo" onClick={demo} disabled={busy}><Eye size={19}/>{tr('Explore demo')}</button>
          </> : <>
            {step > 0 && <button className="start-back" onClick={()=>step===1 && replay ? finish() : setStep(step-1)}><ArrowLeft size={18}/>{tr('Back')}</button>}
            <button className="start-main start-next" onClick={()=>step===3 ? finish() : setStep(step+1)}>
              {step===0 ? tr('Get started') : step===3 ? tr('Finish') : tr('Next')} <ArrowRight size={19}/>
            </button>
          </>}
        </div>
        {home && <button className="start-replay" onClick={tour}><CirclePlay size={18}/>{tr('Replay walkthrough')}</button>}
      </div>
      <Illustration step={step}/>
    </div>
    <div className="start-foot"><ShieldCheck size={16}/>{tr('Independent app. Not affiliated with Valve.')}</div>
  </section>;
}
