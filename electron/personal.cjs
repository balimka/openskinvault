'use strict';

const { markets } = require('./market-history.cjs');
const { translate, isLanguage } = require('./i18n.cjs');
const MAX_BYTES = 100 * 1024 * 1024;
const MAX_RECORDS = 1000000;
const asset = value => typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
const amount = value => Number.isSafeInteger(value) && value >= 0;
const validCost = value => amount(value) && value <= 10000000000000;
const unit = value => value === 'total' || asset(value);
const fail = () => { throw Error('Invalid or unsupported OpenSkinVault backup. No changes were made.'); };

// Prices paid are per Steam asset, in millionths of a euro to allow sub-cent FX conversion.
function createPersonal(db, transaction, onRestore) {
  db.exec('CREATE TABLE IF NOT EXISTS purchase_costs (account TEXT, asset TEXT, micros INTEGER NOT NULL, PRIMARY KEY(account, asset)) WITHOUT ROWID');
  const getCosts = db.prepare('SELECT asset, micros FROM purchase_costs WHERE account=?');
  const edit = db.prepare('INSERT OR REPLACE INTO purchase_costs VALUES(?,?,?)');
  const clear = db.prepare('DELETE FROM purchase_costs WHERE account=? AND asset=?');
  const tables = {
    listings: ['balances', 'unit,at,cents'],
    markets: ['market_balances', 'market,unit,at,source_at,cents,priced,quantity'],
    purchases: ['purchase_costs', 'asset,micros'],
    valuations: ['valuations', 'source,market,unit,at,original,realistic,priced,quantity,adjusted'],
  };
  const queries = Object.entries(tables).map(([field, [table, columns]]) => {
    const read = db.prepare('SELECT ' + columns + ' FROM ' + table + ' WHERE account=?');
    read.setReturnArrays(true);
    const insert = db.prepare('INSERT INTO ' + table + '(account,' + columns + ') VALUES(?,'
      + columns.split(',').map(() => '?').join(',') + ') ON CONFLICT DO NOTHING');
    return { field, read, insert, count: db.prepare('SELECT COUNT(*) AS n FROM ' + table + ' WHERE account=?') };
  });

  function costs(account) {
    return Object.fromEntries(getCosts.all(account).map(row => [row.asset, row.micros]));
  }
  function change(state, ids, micros) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 100000 || !ids.every(asset)
      || (micros !== null && !validCost(micros))) throw Error('Invalid purchase price or selection.');
    const owned = new Set(state.items.map(i => i.id));
    for (const group of state.units) if (group.loaded) for (const item of group.items) owned.add(item.id);
    if (!ids.every(id => owned.has(id))) throw Error('Inventory changed. Select these items again.');
    transaction(() => {
      for (const id of new Set(ids)) {
        if (micros === null) clear.run(state.account.id, id);
        else edit.run(state.account.id, id, micros);
      }
    });
  }
  function serialize(account) {
    const data = { format: 'OpenSkinVault', version: 1, account, savedAt: Date.now() };
    if (queries.reduce((sum, q) => sum + q.count.get(account).n, 0) > MAX_RECORDS)
      throw Error('History exceeds the one million record export limit.');
    for (const { field, read } of queries) data[field] = read.all(account);
    const text = JSON.stringify(data);
    if (Buffer.byteLength(text) > MAX_BYTES) throw Error('Backup exceeds 100 MB.');
    return text;
  }
  function preview(account, text) {
    if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_BYTES) fail();
    let data;
    try { data = JSON.parse(text); } catch { fail(); }
    const now = Date.now() + 300000;
    const time = value => Number.isSafeInteger(value) && value > 0 && value <= now;
    if (data?.format !== 'OpenSkinVault' || data.version !== 1 || !time(data.savedAt)) fail();
    if (data.account !== account) throw Error('This backup belongs to another Steam account.');
    const checks = {
      listings: r => r.length === 3 && unit(r[0]) && time(r[1]) && amount(r[2]),
      markets: r => r.length === 7 && markets.includes(r[0]) && unit(r[1]) && time(r[2]) && time(r[3])
        && amount(r[4]) && amount(r[5]) && amount(r[6]) && r[5] <= r[6],
      purchases: r => r.length === 2 && asset(r[0]) && validCost(r[1]),
      valuations: r => r.length === 9 && ['sales','hybrid','listings'].includes(r[0])
        && ['steam','csfloat','buff163','skinport','csmoney'].includes(r[1]) && unit(r[2]) && time(r[3])
        && r.slice(4).every(amount) && r[5] <= r[4] * 10 && r[8] <= r[6] && r[6] <= r[7],
    };
    // Older v1 files only contain the original market observations.
    if (!Object.hasOwn(data, 'valuations')) data.valuations = [];
    let count = 0;
    for (const { field } of queries) {
      const rows = data[field];
      if (!Array.isArray(rows) || (count += rows.length) > MAX_RECORDS ||
        !rows.every(row => Array.isArray(row) && checks[field](row))) fail();
    }
    return {
      count, savedAt: data.savedAt,
      merge() {
        let added = 0;
        transaction(() => {
          for (const { field, insert } of queries) {
            for (const row of data[field]) added += insert.run(account, ...row).changes;
          }
        });
        onRestore();
        return added;
      },
    };
  }
  return { costs, change, serialize, preview };
}

// Only the main process selects paths. No arbitrary file reads from the renderer.
async function historyFile({ dialog, win, account, restore, active, language }) {
  const fs = require('node:fs/promises');
  const tr = (key, values) => translate(language, key, values);
  const locale = isLanguage(language) && language !== 'en' ? language : 'en-GB';
  const options = { filters: [{ name: tr('OpenSkinVault history'), extensions: ['osv'] }] };
  if (restore === false) {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      ...options, title: tr('Back up price history'),
      buttonLabel: tr('Save'),
      defaultPath: 'OpenSkinVault-' + new Date().toISOString().slice(0, 10) + '.osv',
    });
    if (canceled || !filePath) return;
    if (!filePath.toLowerCase().endsWith('.osv')) throw Error('Choose a .osv filename.');
    const text = active().serialize(account);
    const temp = filePath + '.' + require('node:crypto').randomUUID() + '.tmp';
    try {
      await fs.writeFile(temp, text, { flag: 'wx', mode: 0o600, flush: true });
      await fs.rename(temp, filePath);
    } finally { await fs.rm(temp, { force: true }).catch(() => {}); }
    return { saved: true };
  }
  if (restore !== true) throw Error('Unknown archive action.');
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    ...options, properties: ['openFile'], title: tr('Restore price history'),
    buttonLabel: tr('Open'),
  });
  if (canceled || !filePaths[0]) return;
  const file = filePaths[0];
  const info = await fs.lstat(file);
  if (!file.toLowerCase().endsWith('.osv') || !info.isFile() || info.size > MAX_BYTES) fail();
  const text = await fs.readFile(file, 'utf8');
  const store = active();
  const plan = store.preview(account, text);
  const { response } = await dialog.showMessageBox(win, {
    type: 'question', buttons: [tr('Cancel'), tr('Merge history')], cancelId: 0, defaultId: 0,
    message: tr('Restore {count} records for Steam {account}?', { count: plan.count.toLocaleString(locale), account }),
    detail: tr('Backup from {date}. Only missing observations and purchase prices will be added. Existing entries are kept. Use only a backup you trust.',
      { date: new Date(plan.savedAt).toLocaleString(locale) }),
  });
  if (response !== 1) return;
  if (active() !== store) throw Error('The active account changed.');
  return { added: plan.merge() };
}

module.exports = { createPersonal, historyFile };
