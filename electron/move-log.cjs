'use strict';
const fs = require('node:fs');
const path = require('node:path');
const version = require('../package.json').version;

// Keep only the current and previous 1 MiB locally. Callers supply event codes
// and counts, never request bodies, raw Steam errors, names or account IDs.
function createMoveLog(dir) {
  if (!dir) return () => {};
  const file = path.join(dir, 'moves.log');
  return (event, details) => {
    try {
      if (fs.statSync(file, { throwIfNoEntry: false })?.size >= 1024 * 1024)
        fs.renameSync(file, file + '.1');
      const line = JSON.stringify({ at: new Date().toISOString(), version, event, ...details });
      fs.appendFileSync(file, line + '\n', { mode: 0o600 });
    } catch { /* A logging failure must never affect a move. */ }
  };
}
module.exports = { createMoveLog };
