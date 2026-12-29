'use strict';
const { validId } = require('./asset-id.cjs');

// Generate a Steam review page only. MultiSell takes quantities by name, never asset IDs.
function listingUrl(state, owner, selection) {
  if (
    state.status !== 'connected' ||
    !owner ||
    state.account?.id !== owner ||
    !Array.isArray(selection) ||
    !selection.length ||
    selection.length > 1000
  )
    throw Error('Reconnect to Steam and review your inventory.');

  const loose = new Map(state.items.map((item) => [item.id, item]));
  const quantities = new Map();
  for (const row of selection) {
    const item = loose.get(row?.id);
    if (!item || !validId(item.id) || !item.marketName || item.marketName !== row.name)
      throw Error('Selection changed. Refresh your inventory before listing.');
    loose.delete(item.id);
    if (!item.multiSell) {
      if (selection.length !== 1) throw Error('Open individual items separately in Steam.');
      return 'https://steamcommunity.com/my/inventory/#730_2_' + item.id;
    }
    quantities.set(item.marketName, (quantities.get(item.marketName) || 0) + 1);
  }
  const link = new URL('https://steamcommunity.com/market/multisell?appid=730&contextid=2');
  let i = 0;
  for (const [name, quantity] of quantities) {
    link.searchParams.append('items[' + i + ']', name);
    link.searchParams.append('qty[' + i + ']', String(quantity));
    i++;
  }
  if (link.href.length > 2000) throw Error('This link is too long. Open groups individually.');
  return link.href;
}
module.exports = { listingUrl };
