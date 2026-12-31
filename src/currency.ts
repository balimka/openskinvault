export const currencies = {
  EUR: 'Euro',
  USD: 'US dollar',
  GBP: 'British pound',
  PLN: 'Polish złoty',
  RUB: 'Russian ruble',
  TRY: 'Turkish lira',
  CNY: 'Chinese yuan',
  BRL: 'Brazilian real',
  CAD: 'Canadian dollar',
};
export type Currency = keyof typeof currencies;
export type ExchangeRates = { at: number; data: Partial<Record<Currency, number>> };
export const HOUR = 3600000;

export function displayMoney(preference: Currency, rates?: ExchangeRates, now = Date.now(), locale = 'en-US') {
  const eur = rates?.data?.EUR;
  const target = rates?.data?.[preference];
  const valid =
    rates &&
    Number.isFinite(rates.at) &&
    rates.at > now - 36 * HOUR &&
    rates.at <= now + 300000 &&
    rates.data?.USD === 1 &&
    typeof eur === 'number' &&
    eur > 0 &&
    eur <= 10 &&
    typeof target === 'number' &&
    target > 0 &&
    target <= 10000;
  const cross = valid ? target / eur : 0;
  const code = preference !== 'EUR' && cross >= 0.1 && cross <= 10000 ? preference : 'EUR';
  const rate = code === 'EUR' ? 1 : cross;
  const formatters = [0, 1, 2, 3].map(
    (digits) =>
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: code,
        // Distinguish Canadian dollars from USD and Chinese yuan from yen.
        currencyDisplay: code === 'CAD' || code === 'CNY' ? 'symbol' : 'narrowSymbol',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })
  );
  const symbol = formatters[2].formatToParts(0).find((part) => part.type === 'currency')!.value;
  function format(value: number, decimals = 2) {
    return formatters[decimals].format(value);
  }
  const money = (eurValue?: number, decimals = 2) =>
    eurValue === undefined ? '—' : format(eurValue * rate, decimals);
  const valuation = (value?: number, estimated?: boolean) =>
    (estimated && value !== undefined ? '≈ ' : '') + money(value);
  const plain = new Intl.NumberFormat('en-US', {
    useGrouping: false,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const decimal = (value: number) => plain.format(value * rate);
  return { code, rate, symbol, format, money, valuation, decimal };
}
export type DisplayMoney = ReturnType<typeof displayMoney>;
