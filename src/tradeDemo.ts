import type { Market } from './model';
import type { Picked, TradeIndex } from './trade';
const phoenix = {
  name: 'AK-47 | Redline',
  min: 0.1,
  max: 0.7,
  tier: 4,
  rarity: 'Classified',
  st: true,
  collection: 'The Phoenix Collection',
  pool: 'phoenix',
};
const nova = { ...phoenix, name: 'Nova | Antique', min: 0, max: 0.3 };
const trigon = { ...phoenix, name: 'P90 | Trigon', min: 0.08, max: 0.75 };
const covert = {
  name: 'AUG | Chameleon',
  min: 0,
  max: 0.5,
  tier: 5,
  rarity: 'Covert',
  st: true,
  collection: 'The Phoenix Collection',
  pool: 'gold',
};
export const example: TradeIndex = {
  at: 0,
  inputs: { phoenix, covert },
  pools: {
    phoenix: [covert, { name: 'AWP | Asiimov', min: 0.18, max: 1, st: true }],
    gold: [
      { name: '★ Bayonet', vanilla: true, min: 0, max: 1, st: true },
      { name: '★ Karambit | Fade', min: 0, max: 0.08, st: true },
    ],
  },
};
export const samples: Picked[] = Array.from({ length: 15 }, (_, i) => {
  const src = i < 10 ? [phoenix, nova, trigon][i % 3] : covert;
  const trade = {
    st: false,
    quality: 4,
    extras: false,
    rarity: src.tier + 1,
    key: src.pool,
    wear: 0.16 + i * 0.00419,
  };
  const name = src.name + ' (Field-Tested)';
  return {
    item: { name, id: 'demo-' + i, trade, marketName: name },
    trade,
    src,
    unit: i === 1 ? 'unit' : undefined,
    location: i === 1 ? 'Weekend picks' : 'Inventory',
  };
});
export function samplePrice(name: string) {
  return name.includes('Bayonet')
    ? 230
    : name.includes('Karambit')
    ? 580
    : name.includes('Asiimov')
    ? 142
    : name.includes('Redline')
    ? 19.5
    : name.includes('Trigon')
    ? 23
    : name.includes('Antique')
    ? 16
    : 65;
}

export function demoQuote(name: string, market: Market) {
  return Math.round(samplePrice(name) * {
    steam: 100, csfloat: 83, buff163: 77, skinport: 87, csmoney: 91,
  }[market]) / 100;
}
