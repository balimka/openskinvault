// Shared by the renderer, the trade catalog and background SQLite history.
// Values are EUR. Preserve half-cent medians until totals are formatted.
export function highQuotes(values) {
  const quotes = [];
  for (const [market, value] of Object.entries(values)) {
    const cents = Math.round(value * 100);
    if (Number.isSafeInteger(cents) && cents > 0) quotes.push({ market, cents });
  }
  const flags = [];
  if (quotes.length < 3) return flags;
  quotes.sort((a, b) => a.cents - b.cents);
  for (const quote of quotes) {
    const peers = quotes.filter(other => other !== quote);
    const median = (peers[peers.length >> 1].cents + peers[(peers.length - 1) >> 1].cents) / 2;
    if (quote.cents >= 3 * median && quote.cents - median >= 10)
      flags.push({ market: quote.market, price: quote.cents / 100, median: median / 100, ratio: quote.cents / median });
  }
  return flags.reverse();
}

export function adjustment(flag, name, snapshot, now) {
  const row = flag.market === 'skinport' && snapshot && snapshot.at <= now && now - snapshot.at < 3600000
    ? snapshot.sales?.[name] : undefined;
  const reliable = row && Number.isSafeInteger(row.volume) && row.volume >= 3 &&
    Number.isFinite(row.median) && row.median >= .01 && row.median < flag.price;
  return reliable ? { value: row.median, volume: row.volume } : { value: flag.median };
}
