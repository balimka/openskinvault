'use strict';

// The CS2 coordinator can include faux items in its inventory. Their IDs
// encode 0xF0000000 followed by the paint kit and definition (16 bits each).
// A real copy of the same item has its own Steam asset ID. Don't use flags,
// trade restrictions or the market name to decide whether a copy exists.
function validId(id) {
  if (typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id)) return false;
  if (id.length < 20) return true;
  const value = BigInt(id);
  return value < 2n ** 64n && (value >> 32n) !== 0xf0000000n;
}

module.exports = { validId };
