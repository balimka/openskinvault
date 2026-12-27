'use strict';
const P = require('globaloffensive/protobufs/generated/_load.js');
const Language = require('globaloffensive/language.js');
const { Writer } = require('protobufjs/minimal');
const { boxes } = require('./item-index.json');

function loadout(def) {
  const teams = [4, 7, 11, 13, 17, 29, 30, 39].includes(def)
    ? [2]
    : [3, 8, 10, 16, 27, 32, 34, 38, 60, 61].includes(def)
    ? [3]
    : [2, 3];
  if ([4, 32, 61].includes(def)) return { type: 'Starting pistol', teams, slots: [2] };
  if ([1, 2, 3, 30, 36, 63, 64].includes(def)) return { type: 'Pistol', teams, slots: [3, 4, 5, 6] };
  if ([14, 17, 19, 23, 24, 25, 26, 27, 28, 29, 33, 34, 35].includes(def))
    return { type: 'Mid-tier', teams, slots: [8, 9, 10, 11, 12] };
  if ([7, 8, 9, 10, 11, 13, 16, 38, 39, 40, 60].includes(def))
    return { type: 'Rifle', teams, slots: [14, 15, 16, 17, 18] };
  if (def >= 500 && def <= 526) return { type: 'Knife', teams, slots: [0] };
  if ([4725, 5027, 5030, 5031, 5032, 5033, 5034, 5035].includes(def))
    return { type: 'Gloves', teams, slots: [41] };
  if (def === 31) return { type: 'Zeus', teams, slots: [34] };
}
function validId(id) {
  return typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id) && BigInt(id) < 2n ** 64n;
}
function validateAction(snapshot, raw, a) {
  if (!snapshot || !validId(a?.id)) throw Error('Refresh your inventory.');
  const find = (id) => raw.find((x) => String(x.id) === id && x.casket_id == null);
  const item = find(a.id);
  if (!item) throw Error('Item is no longer in Inventory.');
  if (a.type === 'rename') {
    const unit = snapshot.units.find((x) => x.id === a.id);
    if (!unit || item.def_index !== 1201) throw Error('Unknown storage unit.');
    if (
      typeof a.name !== 'string' ||
      a.name !== a.name.trim() ||
      !a.name ||
      a.name.length > 20 ||
      /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(a.name) ||
      a.name === unit.name
    )
      throw Error('Enter a different name of 1–20 characters.');
    return { type: a.type, id: a.id, name: a.name };
  }
  const row = snapshot.items.find((x) => x.id === a.id);
  if (!row) throw Error('Refresh your inventory.');
  if (a.type === 'equip') {
    const gear = loadout(item.def_index);
    if (row.category !== 'Skins' || !gear?.teams.includes(a.team) || !gear.slots.includes(a.slot))
      throw Error('Invalid loadout slot.');
    return { type: a.type, id: a.id, team: a.team, slot: a.slot };
  }
  if (a.type !== 'open') throw Error('Unsupported inventory action.');
  const box = boxes[item.def_index];
  if (!box || box[0] !== row.name || !row.container || item.quantity > 1)
    throw Error('Unsupported container.');
  const lines = [{ id: a.id, name: row.name, role: 'Container' }];
  if (box[2]) {
    const key = validId(a.key) && find(a.key);
    const owned = snapshot.items.find((x) => x.id === a.key && x.keyDef === box[2]);
    if (!key || !owned || key.def_index !== box[2] || a.key === a.id)
      throw Error('A matching key in Inventory is required.');
    lines.push({ id: a.key, name: owned.name, role: 'Key' });
  } else if (a.key != null) throw Error('This container does not require a key.');
  return { type: 'open', id: a.id, key: a.key, lines };
}

// SteamDatabase/Protobufs csgo/base_gcmessages.proto: CMsgOpenCrate.
// globaloffensive 3.3.0 predates this message. Never use deprecated UnlockCrate or request a rental.
const OpenCrate = {
  encode({ key, id }) {
    return Writer.create()
      .uint32(8)
      .uint64(key || '0')
      .uint32(16)
      .uint64(id)
      .uint32(24)
      .bool(false);
  },
};
function sendAction(gc, a) {
  if (a.type === 'rename') return gc.nameItem('0', a.id, a.name);
  if (a.type === 'equip')
    return gc._send(P.EGCItemMsg.k_EMsgGCAdjustEquipSlotsManual, P.CMsgAdjustEquipSlots, {
      slots: [{ class_id: a.team, slot_id: a.slot, item_id: a.id }],
    });
  if (a.type === 'open') return gc._send(2534, OpenCrate, a);
  throw Error('Unknown inventory action.');
}

function performAction(gc, user, a, signal) {
  return new Promise((resolve, reject) => {
    const prior = new Set(gc.inventory.map((x) => String(x.id)));
    let gained;
    const mutations = ['itemAcquired', 'itemRemoved', 'itemChanged'];
    function finish(result, error) {
      clearTimeout(timer);
      for (const event of mutations) gc.off(event, check);
      gc.off('itemCustomizationNotification', notice);
      user.off('receivedFromGC', slotChanged);
      signal.removeEventListener('abort', uncertain);
      if (error) reject(error);
      else resolve(result);
    }
    function uncertain() {
      finish(null, Error('Result not confirmed. Check CS2 before continuing. Nothing was retried.'));
    }
    function notice(ids, code) {
      if (a.type === 'open' && code === 1007) {
        const fresh = ids.map(String).filter((id) => validId(id) && !prior.has(id));
        if (fresh.length === 1) gained = fresh[0];
      }
      check();
    }
    function check() {
      const item = gc.inventory.find((x) => String(x.id) === a.id);
      if (a.type === 'rename' && item?.custom_name === a.name)
        return finish({ message: 'Storage unit renamed.' });
      if (
        a.type === 'equip' &&
        item?.equipped_state?.some((x) => x.new_class === a.team && x.new_slot === a.slot)
      )
        return finish({ message: 'Skin equipped.' });
      if (a.type === 'open' && !item && (!a.key || !gc.inventory.some((x) => String(x.id) === a.key))) {
        const fresh = gc.inventory.filter((x) => x.casket_id == null && !prior.has(String(x.id)));
        if (gained && fresh.some((x) => String(x.id) === gained)) finish({ gained });
        else if (!gained && fresh.length === 1) finish({ gained: String(fresh[0].id) });
      }
    }
    // Some GC versions publish a separate slot update instead of item.equipped_state.
    function slotChanged(app, type, body) {
      if (app !== 730 || a.type !== 'equip') return;
      try {
        const data = Buffer.isBuffer(body) ? body : body.toBuffer();
        let objects = [];
        if (type === Language.SO_UpdateMultiple) {
          const msg = P.CMsgSOMultipleObjects.decode(data);
          objects = [...msg.objects_modified, ...msg.objects_added];
        } else if (type === Language.SO_Update || type === Language.SO_Create)
          objects = [P.CMsgSOSingleObject.decode(data)];
        for (const row of objects) {
          if (row.type_id === 1 || !row.object_data) continue;
          const slot = P.CSOEconEquipSlot.decode(row.object_data);
          if (
            slot.account_id === user.steamID.accountid &&
            slot.class_id === a.team &&
            slot.slot_id === a.slot &&
            String(slot.item_id) === a.id
          ) {
            // This message updates a slot instead of sending a new item snapshot.
            for (const entry of gc.inventory) {
              const next = (entry.equipped_state || []).filter(
                (s) => s.new_class !== a.team || s.new_slot !== a.slot
              );
              if (String(entry.id) === a.id) next.push({ new_class: a.team, new_slot: a.slot });
              if (next.length || entry.equipped_state?.length) entry.equipped_state = next;
            }
            return finish({ message: 'Skin equipped.' });
          }
        }
      } catch {
        /* Ignore unrelated shared objects. */
      }
    }
    const timer = setTimeout(uncertain, 18000);
    for (const event of mutations) gc.on(event, check);
    gc.on('itemCustomizationNotification', notice);
    if (a.type === 'equip') user.on('receivedFromGC', slotChanged);
    signal.addEventListener('abort', uncertain, { once: true });
    try {
      signal.throwIfAborted();
      if (sendAction(gc, a) === false) uncertain();
    } catch {
      uncertain();
    }
  });
}
module.exports = { loadout, validId, validateAction, sendAction, performAction };
