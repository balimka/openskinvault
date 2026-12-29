import { empty, DAY, type Item, type State, type Quote } from './model';

// Self-contained sample portfolio. Nothing here goes through the desktop bridge.
const baskets: [string, number, [string, number, number][]][] = [
  [
    'Operation cases',
    0.128,
    [
      ['Operation Breakout Weapon Case', 412, 8.52],
      ['Operation Phoenix Weapon Case', 274, 5.91],
      ['Operation Wildfire Case', 156, 3.55],
    ],
  ],
  [
    'Premium skins',
    0.069,
    [
      ['AK-47 | Redline', 32, 52.37],
      ['AWP | Asiimov', 13, 154.84],
      ['M4A1-S | Decimator', 18, 23.41],
    ],
  ],
  [
    'Stockholm 2021',
    -0.032,
    [
      ['Stockholm 2021 Legends Sticker Capsule', 452, 3.71],
      ['Stockholm 2021 Challengers Sticker Capsule', 286, 4.14],
    ],
  ],
  [
    'Paris stickers',
    0.178,
    [
      ['Sticker | Paris 2023 Holo', 504, 3.15],
      ['Sticker | Paris 2023 Gold', 428, 2.38],
    ],
  ],
  [
    'Prisma collection',
    0.088,
    [
      ['Prisma Case', 495, 2.32],
      ['Prisma 2 Case', 210, 2.13],
    ],
  ],
  [
    'Trade-up reserve',
    -0.045,
    [
      ['Fracture Case', 120, 0.87],
      ['Revolution Case', 183, 0.64],
      ['Kilowatt Case', 96, 0.61],
    ],
  ],
];
function sampleSeries(value: number, rise: number, now: number, seed: number) {
  let r = seed * 1243 + 917;
  const rand = () => (r = (r * 16807) % 2147483647) / 2147483647 - 0.5;
  const path = [
    0, 0.05, 0.22, 0.13, 0.35, 0.29, 0.45, 0.25, 0.19, 0.38, 0.48, 0.41, 0.69, 0.68, 0.78, 0.63, 0.57, 0.74,
    0.85, 0.77, 0.94, 1,
  ];
  const points: Quote[] = [];
  let noise = 0;
  for (let i = 0; i <= 720; i++) {
    const t = i / 720;
    const ix = t * (path.length - 1);
    const a = path[Math.floor(ix)],
      b = path[Math.ceil(ix)];
    const trend = a + (b - a) * (ix % 1);
    noise = noise * 0.91 + rand() * 0.008;
    const wave =
      Math.sin(t * Math.PI) * (Math.sin(t * 31 + seed * 3) * 0.016 + Math.cos(t * 83 + seed) * 0.009);
    const offset = i === 0 || i === 720 ? 0 : noise + wave + 0.004 * Math.sin(t * 152);
    const v = value * (1 - ((1 - trend) * rise) / (1 + rise) + offset);
    points.push({ at: now - (720 - i) * 3600000, value: Math.round(v * 100) / 100 });
  }
  return points;
}
export function sample(now: number): State {
  const prices: State['prices'] = {},
    history: State['history'] = {};
  let next = 1;
  const make = (name: string, amount: number, price: number): Item[] => {
    prices[name] = { value: price, at: now - 120000 };
    return Array.from({ length: amount }, (_, i) => {
      const row: Item = { id: String(next++), name, marketName: name };
      if (name.includes(' | ') && !name.startsWith('Sticker')) {
        row.category = 'Skins';
        row.float = 0.174882 + i * 0.00368;
        row.seed = 134 + i;
        row.collection = name.startsWith('M4') ? 'The Spectrum Collection' : 'The Phoenix Collection';
        row.rarity = name.startsWith('AWP') ? 'Covert' : 'Classified';
        row.loadout = {
          type: 'Rifle',
          teams: name.startsWith('AK') ? [2] : name.startsWith('M4') ? [3] : [2, 3],
          slots: [14, 15, 16, 17, 18],
        };
        if (i % 2 === 0)
          row.stickers = [
            { name: 'Sticker | Paris 2023 Holo', slot: 0, wear: 0.14 },
            { name: 'Sticker | Paris 2023 Gold', slot: 1 },
          ];
      } else if (name.endsWith('Case')) {
        row.multiSell = true;
        row.rarity = 'Base Grade';
        row.container = { type: 'Case', keyDef: 1, keyName: name + ' Key' };
      }
      return row;
    });
  };
  const units = baskets.map(([name, rise, stock], i) => {
    const id = String(i + 1);
    const items = stock.flatMap((t) => make(...t));
    const value = stock.reduce((v, [, n, p]) => v + n * p, 0);
    history[id] = sampleSeries(value, rise, now, i);
    return { id, name, items, count: items.length, loaded: true };
  });
  history.total = history['1'].map(({ at }, i) => ({
    at,
    value: units.reduce((s, u) => s + Math.round(history[u.id][i].value * 100), 0) / 100,
  }));
  const items = [
    ...make('Kilowatt Case', 15, 0.61),
    ...make('AK-47 | Redline', 2, 52.37),
    ...make('Revolution Case', 43, 0.64),
    ...make('Prisma Case', 21, 2.32),
  ];
  // Illustrative prices for the offline demo only. Never sent to SQLite.
  function exampleMarket(factor: number) {
    const quotes = Object.fromEntries(
      Object.entries(prices).map(([name, q]) => [name, Math.round(q.value * factor * 100) / 100])
    );
    const series: State['history'] = {};
    for (const u of units) {
      const current = u.items.reduce((a, i) => a + Math.round(quotes[i.marketName!] * 100), 0) / 100;
      const ratio = current / history[u.id].at(-1)!.value;
      series[u.id] = history[u.id].map((p) => ({
        at: p.at,
        value: Math.round(p.value * ratio * 100) / 100,
        quantity: u.count,
        priced: u.count,
      }));
    }
    series.total = history.total.map(({ at }, i) => ({
      at,
      value: units.reduce((a, u) => a + Math.round(series[u.id][i].value * 100), 0) / 100,
    }));
    return { feed: { at: now, expires: now + DAY, prices: quotes }, series };
  }
  const cs = exampleMarket(0.82),
    buff = exampleMarket(0.75),
    skinport = exampleMarket(0.87),
    csmoney = exampleMarket(0.91);
  return {
    ...empty,
    prices,
    history,
    units,
    items,
    markets: { csfloat: cs.feed, buff163: buff.feed, skinport: skinport.feed, csmoney: csmoney.feed },
    marketHistory: { csfloat: cs.series, buff163: buff.series, skinport: skinport.series, csmoney: csmoney.series },
  };
}
