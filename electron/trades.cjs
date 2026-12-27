'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const rarities = [
  'Consumer Grade',
  'Industrial Grade',
  'Mil-Spec Grade',
  'Restricted',
  'Classified',
  'Covert',
];

function buildIndex(skins, crates) {
  const inputs = {},
    pools = {};
  const byId = new Map(skins.map((x) => [x.id, x]));
  function add(key, skin) {
    const vanilla = skin.paint_index == null && skin.category.name === 'Knives';
    const min = skin.min_float,
      max = skin.max_float;
    if (!vanilla && !(min >= 0 && max <= 1 && min < max)) throw Error('Invalid wear limits.');
    const pool = (pools[key] ||= []);
    // Doppler phases share one market listing. Do not count phases as separate finishes.
    if (!pool.some((x) => x.name === skin.name))
      pool.push({ name: skin.name, min, max, vanilla, st: skin.stattrak === true });
  }
  for (const skin of skins) {
    const tier = rarities.indexOf(skin.rarity.name);
    if (tier < 0 || skin.name.startsWith('★') || skin.collections.length !== 1) continue;
    const collection = skin.collections[0];
    const pool = collection.id + '/' + tier;
    if (tier > 0) add(collection.id + '/' + (tier - 1), skin);
    if (tier === 5) {
      for (const crate of crates) {
        if (!crate.contains_rare?.length || !crate.contains.some((x) => x.id === skin.id)) continue;
        for (const entry of crate.contains_rare) {
          const output = byId.get(entry.id);
          if (!output || !['Knives', 'Gloves'].includes(output.category.name))
            throw Error('Incomplete rare pool.');
          add(pool, output);
        }
      }
    }
    inputs[skin.weapon.weapon_id + '/' + skin.paint_index] = {
      name: skin.name,
      min: skin.min_float,
      max: skin.max_float,
      st: skin.stattrak === true,
      rarity: rarities[tier],
      tier,
      collection: collection.name,
      pool,
    };
  }
  for (const [key, input] of Object.entries(inputs)) if (!pools[input.pool]?.length) delete inputs[key];
  return { inputs, pools };
}

// Only fetch public metadata on demand. No item or account identifiers in either URL.
function tradeReader(fetch, dir) {
  const file = dir && path.join(dir, 'trade-pools-v1.json');
  let cached, pending;
  const fresh = (data) =>
    data?.inputs && data?.pools && Date.now() >= data.at && Date.now() - data.at < 86400000;
  async function read() {
    if (!cached && file) {
      try {
        cached = JSON.parse(await fs.readFile(file, 'utf8'));
      } catch {
        /* cold start */
      }
    }
    if (fresh(cached)) return cached;
    try {
      const [skins, crates] = await Promise.all(
        ['skins', 'crates'].map(async (name) => {
          const res = await fetch(
            'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/' + name + '.json',
            { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(30000) }
          );
          if (!res.ok) throw Error();
          const data = await res.json();
          if (!Array.isArray(data) || !data.length) throw Error();
          return data;
        })
      );
      cached = { ...buildIndex(skins, crates), at: Date.now() };
    } catch {
      throw Error('Trade-up catalog unavailable. Check your connection and retry.');
    }
    if (file) {
      try {
        await fs.writeFile(file + '.tmp', JSON.stringify(cached));
        await fs.rename(file + '.tmp', file);
      } catch {
        /* in-memory only */
      }
    }
    return cached;
  }
  return () =>
    (pending ||= read().finally(() => {
      pending = undefined;
    }));
}

function validateContract(snapshot, raw, index, account, ids) {
  if (
    !snapshot ||
    snapshot.account.id !== account ||
    !Array.isArray(ids) ||
    ![5, 10].includes(ids.length) ||
    new Set(ids).size !== ids.length ||
    !ids.every((x) => typeof x === 'string' && /^[1-9]\d{0,19}$/.test(x) && BigInt(x) < 2n ** 64n)
  )
    throw Error('Invalid trade-up selection.');
  let recipe;
  const lines = ids.map((id) => {
    const item = snapshot.items.find((x) => x.id === id);
    const live = raw.find((x) => String(x.id) === id && x.casket_id == null);
    const trade = item?.trade;
    const src = trade && index.inputs[trade.key];
    if (
      !live ||
      !src ||
      !item.name.includes(src.name) ||
      ![4, 9, 12].includes(live.quality) ||
      (live.quality === 9) !== trade.st ||
      !Number.isFinite(trade.wear) ||
      live.def_index + '/' + live.paint_index !== trade.key ||
      live.paint_wear !== trade.wear ||
      live.quality !== trade.quality ||
      live.rarity !== src.tier + 1 ||
      trade.wear < src.min - 1e-6 ||
      trade.wear > src.max + 1e-6 ||
      live.quantity > 1 ||
      live.flags & 8 ||
      (trade.st && (!src.st || live.kill_eater_score_type > 0)) ||
      !index.pools[src.pool]?.some((x) => !trade.st || x.st)
    )
      throw Error('Ineligible item. Refresh your inventory.');
    const code = src.tier + (trade.st ? 10 : 0);
    if ((recipe != null && code !== recipe) || ids.length !== (src.tier === 5 ? 5 : 10))
      throw Error('Incompatible trade-up items.');
    recipe = code;
    return item.name + ' · ' + trade.wear.toFixed(7) + ' · #' + id + (trade.extras ? ' · customized' : '');
  });
  return { recipe, lines };
}

function submitContract(gc, ids, recipe, signal) {
  return new Promise((resolve, reject) => {
    const prior = new Set(gc.inventory.map((x) => String(x.id)));
    let gained;
    function finish(error) {
      clearTimeout(timer);
      signal.removeEventListener('abort', uncertain);
      gc.off('craftingComplete', complete);
      gc.off('itemAcquired', check);
      gc.off('itemRemoved', check);
      if (error) reject(error);
      else resolve(gained);
    }
    function uncertain() {
      finish(Error('Trade-up result unknown. Check CS2, then sign out and reconnect. No automatic retry.'));
    }
    function check() {
      if (!gained) return;
      if (gc.inventory.some((x) => ids.includes(String(x.id)))) return;
      if (gc.inventory.some((x) => String(x.id) === gained && x.casket_id == null)) finish();
    }
    function complete(code, items) {
      if (code === -1)
        return finish(
          Object.assign(Error('CS2 rejected the trade-up. Check your inventory.'), { rejected: true })
        );
      if (code !== recipe || items?.length !== 1 || prior.has(String(items[0]))) return;
      gained = String(items[0]);
      check();
    }
    const timer = setTimeout(uncertain, 20000);
    gc.on('craftingComplete', complete);
    gc.on('itemAcquired', check);
    gc.on('itemRemoved', check);
    signal.addEventListener('abort', uncertain, { once: true });
    try {
      signal.throwIfAborted();
      gc.craft(ids, recipe);
    } catch {
      uncertain();
    }
  });
}
module.exports = { buildIndex, tradeReader, validateContract, submitContract };
