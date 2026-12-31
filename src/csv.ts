import type { Item, Market, State } from './model';
import type { DisplayMoney } from './currency';

const BOM = '\uFEFF';
const EOL = '\r\n';
const marketLabels: Record<Market, string> = {
  steam: 'Steam', csfloat: 'CSFloat', buff163: 'BUFF163', skinport: 'Skinport', csmoney: 'CS.MONEY',
};
const headers = (code: string) => [
  'Asset ID',
  'Location',
  'Name',
  'Market name',
  'Category',
  'Collection',
  'Rarity',
  'Exterior',
  'Float',
  'Pattern seed',
  'Stickers',
  'Market',
  'Price (' + code + ')',
  'Price status',
  'Price timestamp (UTC)',
];

// RFC 4180: every field is quoted and embedded quotes are doubled.
const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;

// A leading apostrophe stops spreadsheets from evaluating untrusted text as a formula,
// including full-width operators and operators hidden behind whitespace or control characters.
const text = (value = '') =>
  quote(/^(?:[\t\r\n]|[\s\u0000-\u001f]*[=+\-@＝＋－＠])/.test(value) ? `'${value}` : value);

// A leading tab keeps long IDs as text, avoiding rounding or scientific notation without a formula.
// Programs reading this file should trim the asset ID column.
const idText = (value: string) => (/^\d+$/.test(value) ? quote(`\t${value}`) : text(value));

const numeric = (value?: number) => quote(value !== undefined && Number.isFinite(value) ? String(value) : '');

function isoTime(at?: number): string {
  const date = new Date(at ?? NaN);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

const exterior = (name: string) =>
  /\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)\s*$/.exec(name)?.[1];

const stickerList = (stickers: Item['stickers']) =>
  [...(stickers ?? [])]
    .sort((a, b) => a.slot - b.slot)
    .map(({ name, slot, wear }) => `${name} (slot ${slot}${wear === undefined ? '' : `, wear ${wear}`})`)
    .join('; ');

export function inventoryCsv(
  items: Item[],
  location: string,
  market: Market,
  prices: State['prices'],
  currency?: DisplayMoney,
  demo = false
): string {
  const rows = items.map((item) => {
    const name = item.marketName;
    const price = name && Object.prototype.hasOwnProperty.call(prices, name) ? prices[name] : undefined;
    const usable = price && !price.unavailable && Number.isFinite(price.value) ? price : undefined;
    const status = usable ? (usable.original !== undefined ? 'Realistic valuation' : usable.estimated ? 'Estimated' : 'Priced') : price ? 'Unavailable' : 'No price';
    return [
      idText(item.id),
      text(location),
      text(item.name),
      text(name),
      text(item.category),
      text(item.collection),
      text(item.rarity),
      text(exterior(name ?? item.name)),
      numeric(item.float),
      numeric(item.seed),
      text(stickerList(item.stickers)),
      text(demo ? 'Demo' : usable?.salesPeriod ? 'Steam sales ' + usable.salesPeriod : marketLabels[market]),
      quote(usable ? (usable.original !== undefined ? (usable.value * (currency?.rate ?? 1)).toFixed(3)
        : currency ? currency.decimal(usable.value) : usable.value.toFixed(2)) : ''),
      text(status),
      text(isoTime(price?.at)),
    ].join(',');
  });
  return (
    BOM +
    [
      headers(currency?.code ?? 'EUR')
        .map(text)
        .join(','),
      ...rows,
    ].join(EOL) +
    EOL
  );
}

export function storageCsv(
  units: State['units'],
  market: Market,
  prices: State['prices'],
  currency?: DisplayMoney,
  demo = false
): string {
  if (!units.length || units.some((unit) => !unit.loaded || unit.count !== unit.items.length))
    throw Error('Wait for all storage units to load before exporting.');
  return units
    .map((unit, i) => {
      const csv = inventoryCsv(unit.items, unit.name + ' (#' + unit.id + ')', market, prices, currency, demo);
      return i === 0 ? csv : csv.slice(csv.indexOf(EOL) + EOL.length);
    })
    .join('');
}
