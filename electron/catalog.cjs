'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

// Public metadata only. The account ID and inventory never leave the Steam client.
const source = 'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/inventory.json';
const lifetime = 6 * 60 * 60 * 1000;

function catalogReader(fetch, dir) {
  const file = dir && path.join(dir, 'catalog-en.json');
  let cache,
    expires = 0,
    pending;
  async function read() {
    if (!cache && file) {
      try {
        const { mtimeMs } = await fs.stat(file);
        const stored = JSON.parse(await fs.readFile(file, 'utf8'));
        if (stored?.crates && stored?.skins) {
          cache = stored;
          expires = mtimeMs + lifetime;
        }
      } catch {
        /* Missing or incomplete cache. */
      }
    }
    if (Date.now() >= expires) {
      try {
        const response = await fetch(source, { signal: AbortSignal.timeout(18000) });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!data?.crates || !data?.skins) throw Error();
        cache = data;
        expires = Date.now() + lifetime;
        if (file) {
          const tmp = file + '.tmp';
          await fs.mkdir(dir, { recursive: true });
          await fs.writeFile(tmp, JSON.stringify(cache));
          await fs.rename(tmp, file);
        }
      } catch {
        expires = Date.now() + 60000;
      }
    }
    return cache || {};
  }
  return () =>
    (pending ||= read().finally(() => {
      pending = undefined;
    }));
}

function field(item, id) {
  const bytes = item.attribute?.find((x) => x.def_index === id)?.value_bytes;
  return bytes?.length >= 4 ? Buffer.from(bytes).readUInt32LE(0) : undefined;
}

function wear(value) {
  if (!Number.isFinite(value) || value < 0 || value > 1) return '';
  if (value < 0.07) return 'Factory New';
  if (value < 0.15) return 'Minimal Wear';
  if (value < 0.38) return 'Field-Tested';
  if (value < 0.45) return 'Well-Worn';
  return 'Battle-Scarred';
}

const direct = {
  crates: 'Cases',
  keys: 'Keys',
  agents: 'Agents',
  tools: 'Tools',
  collectibles: 'Collectibles',
  base_weapons: 'Weapons',
};

function describeItem(item, data) {
  const id = String(item.id);
  const def = item.def_index;
  function result(row, category, name = row.name, known = true) {
    const out = { id, category, name };
    if (row.marketable === true && known) out.marketName = name;
    if (typeof row.image === 'string' && /^https:\/\/[\w.-]+\.steamstatic\.com\//.test(row.image))
      out.image = row.image;
    return out;
  }

  const skin = data.skins?.[def]?.[item.paint_index || 'null'];
  if (skin) {
    const star = skin.name.startsWith('★ ') ? '★ ' : '';
    const prefix =
      item.kill_eater_value != null || field(item, 80) != null
        ? 'StatTrak™ '
        : item.quality === 12 || field(item, 140) != null
        ? 'Souvenir '
        : item.quality === 1
        ? 'Genuine '
        : '';
    const tier = item.paint_index && wear(item.paint_wear);
    const name = star + prefix + skin.name.slice(star.length) + (tier ? ' (' + tier + ')' : '');
    const out = result(skin, 'Skins', name, !item.paint_index || !!tier);
    const st = item.quality === 9;
    if (
      !star &&
      tier &&
      [4, 9, 12].includes(item.quality) &&
      item.rarity >= 1 &&
      item.rarity <= 6 &&
      !(item.flags & 8) &&
      !(item.quantity > 1) &&
      st === (prefix === 'StatTrak™ ') &&
      (!st || !item.kill_eater_score_type)
    ) {
      out.trade = {
        key: def + '/' + item.paint_index,
        wear: item.paint_wear,
        quality: item.quality,
        rarity: item.rarity,
        st,
        extras: !!(item.custom_name || item.stickers?.length || item.keychains?.length),
      };
    }
    return out;
  }
  const sticker = item.stickers?.[0]?.sticker_id;
  if (def === 1209 && data.stickers?.[sticker]) return result(data.stickers[sticker], 'Stickers');
  if (def === 4609 && data.patches?.[sticker]) return result(data.patches[sticker], 'Patches');
  if (def === 1348 || def === 1349) {
    const graffiti = data.graffiti?.[sticker + '_' + field(item, 233)] || data.graffiti?.[sticker];
    if (graffiti)
      return result(
        graffiti,
        'Graffiti',
        def === 1348 ? graffiti.name : graffiti.name.replace(/^Sealed /, ''),
        def === 1348
      );
  }
  if (def === 1355) {
    const slab = data.sticker_slabs?.[field(item, 321) || sticker];
    if (slab) return result(slab, 'Sticker slabs');
    const charm = data.highlights?.[field(item, 314)] || data.keychains?.[field(item, 299)];
    if (charm) return result(charm, 'Charms');
  }
  const music = field(item, 166);
  if (music) {
    const kit = data.music_kits?.[music + (item.kill_eater_value != null ? '_st' : '')];
    if (kit) return result(kit, 'Music kits');
  }
  for (const [table, category] of Object.entries(direct)) {
    const row = data[table]?.[def];
    if (row && !(table === 'base_weapons' && item.paint_index)) return result(row, category);
  }
  return { id, name: item.custom_name || 'CS2 item #' + def, category: 'Other' };
}

module.exports = { describeItem, catalogReader };
