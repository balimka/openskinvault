// EUR estimates only. Each copy incurs its own Steam and CS2 fees, in cents.
export function steamPayout(price: string) {
  const match = /^(\d{0,7})(?:[.,](\d{1,2}))?$/.exec(price.trim());
  if (!match) return;
  const gross = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (gross < 3) return;
  // Find the highest wallet credit covered by the buyer price. At fee steps
  // a buyer price can fall between two representable seller amounts.
  let low = 1,
    high = gross - 2;
  while (low < high) {
    const net = Math.ceil((low + high) / 2);
    const cost = net + Math.max(1, Math.floor(net / 20)) + Math.max(1, Math.floor(net / 10));
    if (cost <= gross) low = net;
    else high = net - 1;
  }
  return { gross, net: low, fees: gross - low };
}

type Line = { payout: ReturnType<typeof steamPayout>; quantity: number };
export function payoutTotals(lines: Line[]) {
  let gross = 0,
    net = 0,
    priced = 0,
    missing = 0;
  for (const { payout, quantity } of lines) {
    if (!payout) {
      missing += quantity;
      continue;
    }
    gross += payout.gross * quantity;
    net += payout.net * quantity;
    priced += quantity;
  }
  return { gross, net, fees: gross - net, priced, missing };
}
