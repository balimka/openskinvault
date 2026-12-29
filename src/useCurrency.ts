import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { currencies, displayMoney, HOUR, type Currency, type ExchangeRates } from './currency';
import { locale } from './model';

const preferenceKey = 'openvault.currency';
const cacheKey = 'openvault.exchangeRates.v1';
export const CurrencyContext = createContext(displayMoney('EUR'));
export const useCurrency = () => useContext(CurrencyContext);

function readPreference(): Currency {
  try {
    const code = localStorage.getItem(preferenceKey);
    if (code && Object.hasOwn(currencies, code)) return code as Currency;
  } catch {
    /* Local storage may be disabled. */
  }
  return 'EUR';
}

function readCache(): ExchangeRates | undefined {
  try {
    return JSON.parse(localStorage.getItem(cacheKey) || 'null') ?? undefined;
  } catch {
    return undefined;
  }
}

export function useDisplayCurrency() {
  const [preference, setPreference] = useState(readPreference);
  const [rates, setRates] = useState(readCache);
  const [loading, setLoading] = useState(false);
  const [attempt, retry] = useState(0);
  const [now, setNow] = useState(Date.now);
  const region = locale('en-US');
  const currency = useMemo(() => displayMoney(preference, rates, now, region), [preference, rates, now, region]);

  useEffect(() => {
    if (preference === 'EUR') return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      setLoading(true);
      let delay = HOUR / 4;
      try {
        const next = await window.vault?.exchangeRates();
        if (cancelled || !next || displayMoney(preference, next).code !== preference) return;
        setRates(next);
        delay = Math.min(HOUR, next.at + 36 * HOUR - Date.now());
        try {
          localStorage.setItem(cacheKey, JSON.stringify(next));
        } catch {
          /* Use in-memory rates. */
        }
      } catch {
        /* Continue with an unexpired cache or explicitly show EUR. */
      } finally {
        if (!cancelled) {
          setNow(Date.now());
          setLoading(false);
          timer = setTimeout(refresh, Math.max(delay, 60000));
        }
      }
    }
    void refresh();
    const clock = setInterval(() => setNow(Date.now()), 60000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearInterval(clock);
    };
  }, [preference, attempt]);

  function choose(code: Currency) {
    localStorage.setItem(preferenceKey, code);
    setNow(Date.now());
    setPreference(code);
  }

  return { preference, currency, at: rates?.at, loading, choose, retry: () => retry((n) => n + 1) };
}
