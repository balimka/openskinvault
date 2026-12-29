'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const Language = require('globaloffensive/language.js');
const { Writer } = require('protobufjs/minimal');
const { validId } = require('./asset-id.cjs');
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
  const invalid = new Set();
  const byId = new Map(skins.filter((x) => x?.id).map((x) => [x.id, x]));
  const validRange = (skin) =>
    Number.isFinite(skin.min_float) &&
    Number.isFinite(skin.max_float) &&
    skin.min_float >= 0 &&
    skin.max_float <= 1 &&
    skin.min_float < skin.max_float;
  function add(key, skin) {
    const vanilla = skin?.paint_index == null && skin?.category?.name === 'Knives';
    if (typeof skin?.name !== 'string' || !skin.name || (!vanilla && !validRange(skin))) {
      // Removing just this finish would redistribute its probability among the others.
      invalid.add(key);
      return;
    }
    const pool = (pools[key] ||= []);
    if (!pool.some((x) => x.name === skin.name))
      pool.push({
        name: skin.name,
        min: skin.min_float,
        max: skin.max_float,
        vanilla,
        st: skin.stattrak === true,
      });
  }
  for (const skin of skins) {
    const tier = rarities.indexOf(skin?.rarity?.name);
    if (
      !Array.isArray(skin?.collections) ||
      skin.category?.name === 'Knives' ||
      skin.category?.name === 'Gloves' ||
      (typeof skin.name === 'string' && skin.name.startsWith('★'))
    )
      continue;
    const collections = skin.collections.filter((c) => typeof c?.id === 'string' && c.id);
    for (const collection of collections) {
      if (tier < 0) {
        if (skin.rarity?.name !== 'Contraband')
          for (let t = 0; t < 6; t++) invalid.add(collection.id + '/' + t);
        continue;
      }
      const pool = collection.id + '/' + tier;
      // A shared finish is an outcome in each collection. An input needs one unambiguous origin.
      if (tier > 0) add(collection.id + '/' + (tier - 1), skin);
      if (tier === 5) {
        for (const crate of crates) {
          if (!Array.isArray(crate?.contains) || !crate.contains.some((x) => x?.id === skin.id)) continue;
          if (!Array.isArray(crate.contains_rare)) {
            if (crate.contains_rare != null) invalid.add(pool);
            continue;
          }
          for (const entry of crate.contains_rare) {
            const output = byId.get(entry?.id);
            if (!['Knives', 'Gloves'].includes(output?.category?.name)) invalid.add(pool);
            else add(pool, output);
          }
        }
      }
      if (
        skin.collections.length !== 1 ||
        !validRange(skin) ||
        !skin.weapon?.weapon_id ||
        !skin.paint_index ||
        typeof skin.name !== 'string' ||
        !skin.name ||
        typeof collection.name !== 'string'
      )
        continue;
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
  }
  for (const key of invalid) delete pools[key];
  for (const [key, input] of Object.entries(inputs)) if (!pools[input.pool]?.length) delete inputs[key];
  return { inputs, pools, excluded: invalid.size };
}

// Only fetch public metadata on demand. No item or account identifiers in either URL.
function tradeReader(fetch, dir) {
  const file = dir && path.join(dir, 'trade-pools-v2.json');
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
    let skins, crates;
    try {
      [skins, crates] = await Promise.all(
        ['skins', 'crates'].map(async (name) => {
          const res = await fetch(
            'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/' + name + '.json',
            { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(30000) }
          );
          if (!res.ok) throw Error();
          return res.json();
        })
      );
    } catch (error) {
      if (error instanceof SyntaxError) throw Error('Invalid trade-up catalog data. Try again later.');
      throw Error('Trade-up catalog unavailable. Check your connection and retry.');
    }
    if (!Array.isArray(skins) || !Array.isArray(crates) || !crates.length)
      throw Error('Invalid trade-up catalog data. Try again later.');
    const built = buildIndex(skins, crates);
    if (!Object.keys(built.inputs).length)
      throw Error('No usable trade-up collections in this catalog. Try again later.');
    cached = { ...built, at: Date.now() };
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
    !ids.every(validId)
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
    return { name: item.name, wear: trade.wear, id, customized: trade.extras };
  });
  return { recipe, lines };
}

// CS2 base_gcmessages.proto: CMsgCraftItemsRequest. globaloffensive 3.3.0's
// craft() sends the retired binary format. Only the response is still binary.
const CraftItemsRequest = {
  encode({ recipe, ids }) {
    const writer = Writer.create().uint32(8).uint32(recipe);
    for (const id of ids) writer.uint32(16).uint64(id);
    return writer;
  },
};

function submitContract(gc, ids, recipe, signal) {
  return new Promise((resolve, reject) => {
    const prior = new Set(gc.inventory.map((x) => String(x.id)));
    let gained;
    function finish(error) {
      clearTimeout(timer);
      signal.removeEventListener('abort', interrupted);
      gc.off('craftingComplete', complete);
      gc.off('itemAcquired', check);
      gc.off('itemRemoved', check);
      if (error) reject(error);
      else resolve(gained);
    }
    function interrupted() {
      uncertain('Connection interrupted before confirmation.');
    }
    function uncertain(reason) {
      const detail = gained ? `CS2 returned item #${gained}, but inventory changes are unconfirmed.` : reason;
      finish(
        Error(
          `Trade-up result unknown. ${detail} Check CS2, then sign out and reconnect. No automatic retry.`
        )
      );
    }
    function check() {
      if (!gained) return;
      if (gc.inventory.some((x) => ids.includes(String(x.id)))) return;
      if (gc.inventory.some((x) => String(x.id) === gained && x.casket_id == null)) finish();
    }
    function complete(code, items) {
      if (gained) return;
      if (code === -1)
        return finish(
          Object.assign(Error('CS2 rejected the trade-up. Check your inventory.'), { rejected: true })
        );
      if (code !== recipe || items?.length !== 1 || !validId(String(items[0])) || prior.has(String(items[0]))) return;
      gained = String(items[0]);
      check();
    }
    const timer = setTimeout(() => uncertain('No matching response from CS2 within 20 seconds.'), 20000);
    gc.on('craftingComplete', complete);
    gc.on('itemAcquired', check);
    gc.on('itemRemoved', check);
    signal.addEventListener('abort', interrupted, { once: true });
    try {
      if (signal.aborted || gc._send(Language.Craft, CraftItemsRequest, { recipe, ids }) === false) {
        finish(Object.assign(Error('Trade-up not sent. Reconnect to Steam.'), { rejected: true }));
      }
    } catch {
      uncertain('Could not verify delivery to CS2.');
    }
  });
}
module.exports = { buildIndex, tradeReader, validateContract, submitContract };
