// The fee model is in EUR cents. Convert each copy before summing so that
// the displayed buyer price, fees and net balance exactly in the chosen currency.
export function steamPayout(price: string, rate = 1, sourceEUR?: number) {
  const match = /^(\d{0,7})(?:[.,](\d{1,2}))?$/.exec(price.trim());
  if (!match) return;
  const gross = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (!Number.isFinite(rate) || rate <= 0 || gross < Math.max(1, Math.round(3 * rate))) return;
  // Use the original quote when available. Rounding GBP to pennies can lose a euro cent.
  const euroCents =
    sourceEUR === undefined ? Math.max(3, Math.round(gross / rate)) : Math.round(sourceEUR * 100);
  if (!Number.isSafeInteger(euroCents) || euroCents < 3) return;
  // Find the highest wallet credit covered by the buyer price. At fee steps
  // a buyer price can fall between two representable seller amounts.
  let low = 1,
    high = euroCents - 2;
  while (low < high) {
    const net = Math.ceil((low + high) / 2);
    const cost = net + Math.max(1, Math.floor(net / 20)) + Math.max(1, Math.floor(net / 10));
    if (cost <= euroCents) low = net;
    else high = net - 1;
  }
  const net = Math.round(low * rate);
  if (net > gross) return;
  return { gross, net, fees: gross - net };
}

type Line = { payout: ReturnType<typeof steamPayout>; quantity: number };

// Step the unit price in the displayed currency, not the EUR estimate or the row total.
export function stepPrice(price: string, delta: -1 | 1, rate = 1) {
  const current = steamPayout(price, rate);
  if (!current) return;
  const cents = current.gross + delta;
  if (cents <= 0) return;
  const decimal = price.includes(',') ? ',' : '.';
  const next = Math.floor(cents / 100) + decimal + String(cents % 100).padStart(2, '0');
  return steamPayout(next, rate) ? next : undefined;
}

export function discountPrices(lines: (Line & { item: { id: string }; price: string })[], rate = 1) {
  const changes: Record<string, string> = {};
  for (const { item, quantity, price, payout } of lines) {
    if (!payout || quantity <= 0) continue;
    const next = stepPrice(price, -1, rate);
    if (next !== undefined) changes[item.id] = next;
  }
  return changes;
}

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
