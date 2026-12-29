'use strict';

const fs = require('node:fs');
const { join } = require('node:path');
const valid = id => typeof id === 'string' && /^\d{17}$/.test(id);

// Only the selected profile participates in Steam login. Keep using the application's
// existing OS-backed storage for each profile. The index contains no login material.
function profiles(dir, createSession) {
  const index = join(dir, 'steam-accounts.json');
  const pending = createSession(dir);
  const location = id => join(dir, 'profiles', id);
  const slot = id => id ? createSession(location(id)) : pending;
  let names = new Map(), current = null;
  if (fs.existsSync(index)) {
    let data;
    try { data = JSON.parse(fs.readFileSync(index, 'utf8')); }
    catch (error) { if (!(error instanceof SyntaxError)) throw error; }
    for (const entry of Array.isArray(data?.accounts) ? data.accounts : []) {
      const { id, name } = entry || {};
      if (valid(id) && typeof name === 'string' && slot(id).exists()) names.set(id, name);
    }
    if (names.has(data?.current)) current = data.current;
  }
  // Recover saved accounts after an interrupted migration without auto-selecting one.
  if (fs.existsSync(join(dir, 'profiles'))) {
    for (const id of fs.readdirSync(join(dir, 'profiles'))) {
      if (valid(id) && !names.has(id) && slot(id).exists()) names.set(id, id);
    }
  }
  const list = () => [...names].map(([id, name]) => ({ id, name }));
  function write() {
    const temp = index + '.tmp';
    fs.writeFileSync(temp, JSON.stringify({ current, accounts: list() }), { mode: 0o600 });
    fs.renameSync(temp, index);
  }
  function select(id) {
    if (id !== null && (!names.has(id) || !slot(id).exists())) throw Error('Saved sign-in unavailable.');
    if (id === current) return;
    if (id && !current && pending.exists()) pending.save(null);
    const previous = current;
    current = id;
    try { write(); } catch (error) { current = previous; throw error; }
  }
  function identify({ id, name }) {
    if (!slot(current).exists()) return;
    if (!valid(id) || (current && current !== id)) throw Error('Check the selected Steam account.');
    if (!current) {
      // Migrate a legacy remembered login or a newly approved QR login only once
      // Steam supplies the identity. Never associate a token with a typed account ID.
      fs.mkdirSync(location(id), { recursive: true, mode: 0o700 });
      fs.renameSync(join(dir, 'steam-login.bin'), join(location(id), 'steam-login.bin'));
      current = id;
    } else if (names.get(id) === name) return;
    names.set(id, String(name || id).slice(0, 100));
    write();
  }
  function forget(id) {
    if (!names.has(id)) throw Error('Unknown Steam account.');
    slot(id).save(null);
    if (current === id) current = null;
    names.delete(id);
    write();
  }
  return {
    identify, select, list, forget,
    selected: () => current,
    load: () => slot(current).load(),
    exists: () => slot(current).exists(),
    save(value) {
      if (value === null && current) forget(current);
      else slot(current).save(value);
    },
  };
}

module.exports = { profiles };
