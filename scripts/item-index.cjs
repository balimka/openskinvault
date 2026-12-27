'use strict';
// Rebuild from the public, English ByMykel/CSGO-API metadata. No images or inventory files.
const fs = require('node:fs/promises');
async function read(name) {
  if (process.argv[2])
    return JSON.parse(await fs.readFile(require('node:path').join(process.argv[2], name + '.json'), 'utf8'));
  const r = await fetch(
    'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/' + name + '.json'
  );
  if (!r.ok) throw Error('Missing ' + name);
  return r.json();
}
async function generate() {
  const [skins, keys, crates] = await Promise.all(['skins', 'keys', 'crates'].map(read));
  const sets = {},
    boxes = {};
  for (const s of skins) {
    if (s.collections?.length !== 1 || !s.paint_index) continue;
    (sets[s.collections[0].name] ??= []).push(s.weapon.weapon_id + '/' + s.paint_index);
  }
  const supported = [
    'Case',
    'Sticker Capsule',
    'Autograph Capsule',
    'Music Kit Box',
    'Graffiti',
    'Patch Capsule',
    'Souvenir',
    'Pins',
  ];
  for (const c of crates) {
    if (!supported.includes(c.type) || !c.contains?.length || !/^\d+$/.test(c.def_index)) continue;
    const matches = keys.filter((k) => k.crates?.some((x) => x.id === c.id));
    if (matches.length > 1 || (c.type === 'Case' && !matches.length))
      throw Error('Ambiguous key for ' + c.name);
    boxes[c.def_index] = [c.name, c.type, matches.length ? Number(matches[0].def_index) : 0];
  }
  if (!Object.keys(sets).length || !Object.keys(boxes).length) throw Error('Incomplete data');
  await fs.writeFile('electron/item-index.json', JSON.stringify({ sets, boxes }) + '\n');
}
generate();
