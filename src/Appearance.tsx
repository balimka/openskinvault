import { useLayoutEffect, useRef, useState } from 'react';
import { Languages, Palette } from 'lucide-react';
import { languages, loadLanguage, readLanguage, readTheme, resolvedTheme } from './localization';
import { tr } from './i18n';
import { MarketSetting } from './MarketSetting';

function read(key: string) {
  try {
    return localStorage.getItem('openvault.' + key);
  } catch {
    return null;
  }
}

const media = window.matchMedia('(prefers-color-scheme: dark)');

function apply(theme: ReturnType<typeof readTheme>, language: ReturnType<typeof readLanguage>) {
  document.documentElement.lang = language;
  document.documentElement.dataset.theme = resolvedTheme(theme, media.matches);
}

const initial = { theme: readTheme(read('theme')), language: readLanguage(read('language')) };
try {
  await loadLanguage(initial.language);
} catch {
  initial.language = 'en';
}
apply(initial.theme, initial.language);

export function useAppearance() {
  const [values, setValues] = useState(initial);
  const [temporary, setTemporary] = useState({ theme: false, language: false });
  const [failedLanguage, setFailedLanguage] = useState(false);
  const request = useRef(0);
  const { theme, language } = values;

  useLayoutEffect(() => {
    void window.vault?.setLanguage?.(language).catch(() => {});
  }, [language]);

  useLayoutEffect(() => {
    if (theme !== 'system') return;
    const update = () => apply(theme, language);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [theme, language]);

  async function change(key: keyof typeof values, value: string) {
    const selected = key === 'theme' ? readTheme(value) : readLanguage(value);
    if (key === 'language') {
      const current = ++request.current;
      try {
        await loadLanguage(readLanguage(value));
      } catch {
        if (request.current === current) setFailedLanguage(true);
        return;
      }
      if (request.current !== current) return;
      setFailedLanguage(false);
      document.documentElement.lang = selected;
    } else {
      document.documentElement.dataset.theme = resolvedTheme(readTheme(value), media.matches);
    }
    setValues(previous => ({ ...previous, [key]: selected }));
    let failed = false;
    try {
      localStorage.setItem('openvault.' + key, selected);
    } catch {
      failed = true;
    }
    setTemporary((previous) => ({ ...previous, [key]: failed }));
  }
  return { theme, language, temporary, failedLanguage, change };
}

export function AppearanceSettings({ theme, language, temporary, failedLanguage, change }: ReturnType<typeof useAppearance>) {
  const warning = tr('This preference only applies until you close the app.');
  return (
    <>
      <div className="setting">
        <Palette />
        <div>
          <strong>{tr('Theme')}</strong>
          <p>{temporary.theme ? warning : tr('Follow the system theme or choose a fixed appearance.')}</p>
        </div>
        <select aria-label={tr('Theme')} value={theme} onChange={(e) => change('theme', e.target.value)}>
          <option value="light">{tr('Light')}</option>
          <option value="dark">{tr('Dark')}</option>
          <option value="system">{tr('System')}</option>
        </select>
      </div>
      <div className="setting">
        <Languages />
        <div>
          <strong>{tr('Language')}</strong>
          <p>{temporary.language ? warning : tr('Change the interface language. Item and storage names stay unchanged.')}</p>
          {failedLanguage && <p role="alert">{tr('Language')} · {tr('Unavailable')}</p>}
        </div>
        <select className="language-select" aria-label={tr('Language')} value={language} onChange={(e) => change('language', e.target.value)}>
          {Object.entries(languages).map(([code, name]) =>
            <option key={code} value={code} lang={code}>{name}</option>
          )}
        </select>
      </div>
      <MarketSetting />
    </>
  );
}
