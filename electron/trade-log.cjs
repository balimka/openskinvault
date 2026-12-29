'use strict';

const path = require('node:path');
const { validId } = require('./inventory-actions.cjs');

// Store a snapshot, not a reference into the current backpack. The items used
// in the contract are gone by the time the received item is displayed.
function describe({ id, name, float, seed, rarity, rarityColor, image, trade }) {
  if (!validId(id)) throw Error('Invalid trade-up item.');
  return { id, name, float: float ?? trade?.wear, seed, rarity, rarityColor, image };
}

function createTradeLog(dir) {
  let db;
  function open() {
    if (db) return db;
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    const storage = new DatabaseSync(dir ? path.join(dir, 'trade-ups.sqlite') : ':memory:');
    try {
      storage.exec(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS contracts (
          seq INTEGER PRIMARY KEY,
          owner TEXT NOT NULL,
          received TEXT NOT NULL,
          confirmed INTEGER NOT NULL,
          inputs TEXT NOT NULL,
          output TEXT NOT NULL,
          UNIQUE (owner, received)
        );
        CREATE INDEX IF NOT EXISTS contracts_by_owner ON contracts(owner, seq);
      `);
      db = storage;
      return db;
    } catch (e) {
      storage.close();
      throw e;
    }
  }

  return {
    append(account, inputs, output) {
      const result = describe(output);
      if (![5, 10].includes(inputs.length) || new Set(inputs.map((i) => i.id)).size !== inputs.length ||
        inputs.some((i) => i.id === result.id)) throw Error('Invalid contract.');
      const items = inputs.map(describe);
      open().prepare(`INSERT INTO contracts (owner, received, confirmed, inputs, output)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT (owner, received) DO NOTHING`)
        .run(account, result.id, Date.now(), JSON.stringify(items), JSON.stringify(result));
    },
    page(account, before = Number.MAX_SAFE_INTEGER) {
      if (!Number.isSafeInteger(before) || before < 1) throw Error('Invalid history cursor.');
      const rows = open().prepare(`SELECT seq, confirmed, inputs, output FROM contracts
        WHERE owner = ? AND seq < ? ORDER BY seq DESC LIMIT 21`).all(account, before);
      return {
        entries: rows.slice(0, 20).map(({ seq, confirmed, inputs, output }) => ({
          seq, confirmed, inputs: JSON.parse(inputs), output: JSON.parse(output),
        })),
        more: rows.length > 20,
      };
    },
    close() {
      db?.close();
      db = undefined;
    },
  };
}

module.exports = { createTradeLog };
