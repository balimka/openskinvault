'use strict';
const { LoginSession, EAuthTokenPlatformType } = require('steam-session');
const SteamUser = require('steam-user');
const GlobalOffensive = require('globaloffensive');
const { catalogReader, describeItem } = require('./catalog.cjs');
const { createMoveLog } = require('./move-log.cjs');

const { validateContract, submitContract } = require('./trades.cjs');
const { validId, validateAction, performAction } = require('./inventory-actions.cjs');
const notices = GlobalOffensive.ItemCustomizationNotification;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const defaultQR = () => new LoginSession(EAuthTokenPlatformType.SteamClient);
function defaultClient() {
  const user = new SteamUser({ renewRefreshTokens: true, dataDirectory: null });
  return { user, gc: new GlobalOffensive(user) };
}

const looseAsset = item => item.casket_id == null && validId(String(item.id));

function contents(gc, id) {
  return new Promise((resolve) => {
    gc.getCasketContents(id, (err, list) =>
      resolve(err || !Array.isArray(list) ? [] : list.filter(item => validId(String(item.id)))));
  });
}

function storageUnit(gc, id) {
  const row = gc.inventory.find(x => String(x.id) === id);
  return row?.def_index === 1201 && row.casket_id == null ? row : undefined;
}

function completeContents(gc, unit, rows) {
  const source = storageUnit(gc, unit);
  return !!source && rows.length === source.casket_contained_item_count &&
    rows.every(x => String(x.casket_id) === unit) &&
    new Set(rows.map(x => String(x.id))).size === rows.length;
}

// Wait for the GC acknowledgement for this unit. Never automatically repeat a move.
function transfer(gc, unit, item, deposit, signal, trace, verifyLocation = false) {
  return new Promise((resolve, reject) => {
    const expected = deposit ? notices.CasketAdded : notices.CasketRemoved;
    let acknowledged = false;
    let checkingStorage = false;
    let finished = false;
    const previousCount = verifyLocation && deposit ? storageUnit(gc, unit)?.casket_contained_item_count ?? 0 : 0;
    const updates = ['itemChanged', 'itemAcquired', 'itemRemoved'];
    function finish(reason) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', uncertain);
      gc.off('itemCustomizationNotification', onNotice);
      if (verifyLocation) for (const event of updates) gc.off(event, check);
      trace('result', { deposit, acknowledged, checkingStorage, aborted: signal.aborted,
        outcome: !reason ? 'confirmed' : reason === 'Destination is full.' ? 'full' : 'unknown' });
      if (reason) reject(Error(reason));
      else resolve();
    }
    function uncertain() {
      finish('Move not confirmed. Refresh and check both inventories before retrying.');
    }
    function check() {
      if (!acknowledged || finished || checkingStorage) return;
      if (verifyLocation) {
        // A unit notification does not identify a particular copy. Never substitute
        // a similar skin, even if a different item appears just after withdrawal.
        const rows = gc.inventory?.filter((x) => String(x.id) === item);
        // A successful deposit may remove the loose item from the GC cache.
        // Read the destination once after its count changes. The notification
        // and count alone cannot identify the exact deposited asset.
        if (deposit && rows?.length === 0 && storageUnit(gc, unit)?.casket_contained_item_count > previousCount) {
          checkingStorage = true;
          contents(gc, unit).then(list => {
            if (finished) return;
            const live = gc.inventory.filter(x => String(x.id) === item);
            if (!completeContents(gc, unit, list) || !list.some(x => String(x.id) === item) ||
              live.length !== 1 || live[0].def_index === 1201 || String(live[0].casket_id) !== unit)
              return uncertain();
            finish();
          }).catch(uncertain);
          return;
        }
        if (rows?.length !== 1 || rows[0].def_index === 1201) return;
        if (deposit ? String(rows[0].casket_id) !== unit : rows[0].casket_id != null) return;
      }
      finish();
    }
    function onNotice(ids, code) {
      if (String(ids[0]) !== unit) return;
      if (code === expected) {
        acknowledged = true;
        check();
      }
      else if ([notices.CasketInvFull, notices.CasketTooFull].includes(code)) finish('Destination is full.');
    }
    const timer = setTimeout(uncertain, 14000);
    gc.on('itemCustomizationNotification', onNotice);
    if (verifyLocation) for (const event of updates) gc.on(event, check);
    signal.addEventListener('abort', uncertain, { once: true });
    try {
      if (signal.aborted) return uncertain();
      trace('send', { deposit, verifyLocation });
      if (deposit) gc.addToCasket(unit, item);
      else gc.removeFromCasket(unit, item);
    } catch {
      uncertain();
    }
  });
}

function createSteam({ emit, load, save, fetch, dir, trace = createMoveLog(dir), makeQR = defaultQR, makeClient = defaultClient }) {
  const catalog = catalogReader(fetch, dir);
  let challenge, active;
  const status = (status, message) => emit({ type: 'status', status, message });

  function close() {
    const qr = challenge;
    challenge = undefined;
    qr?.cancelLoginAttempt();
    const previous = active;
    active = undefined;
    if (previous) {
      previous.stop();
      previous.user.logOff();
    }
  }

  function fail(message) {
    close();
    status('error', message);
  }

  function connect(token, remember, sleeping = false) {
    const { user, gc } = makeClient();
    const live = () => active?.user === user;
    let timer, scanTimer, scan, controller, snapshot, itemData;
    let blocked = false,
      online = false,
      moving = false,
      requested = false;
    let attempt = 0,
      inventoryRevision = 0;
    function clearInventory() {
      clearTimeout(scanTimer);
      controller?.abort();
      controller = snapshot = scan = undefined;
    }
    function stop() {
      clearTimeout(timer);
      requested = false;
      clearInventory();
    }
    let unresolved = false,
      confirming = false,
      deferredScan = false;
    const ready = Promise.withResolvers();
    function suspend() {
      sleeping = true;
      const release = requested && online;
      stop();
      if (release) user.gamesPlayed([]);
    }
    function wake(owner) {
      if (blocked || !live() || (online && user.steamID?.getSteamID64() !== owner)) return false;
      sleeping = false;
      if (online) scheduleJoin(0);
      return true;
    }
    active = { user, stop() { ready.resolve(false); stop(); }, refresh, move, craft, manage, signInMarket,
      suspend, wake, ready: ready.promise };
    // Request a Steam Community session from this connected client only when
    // the user opens Market. No credentials enter the renderer or app state.
    async function signInMarket(owner, target, signal) {
      const current = () => live() && online && !blocked && !signal.aborted &&
        user.steamID?.getSteamID64() === owner;
      if (!current() || target.isPersistent()) return;
      const login = await new Promise(resolve => {
        function finish(value) {
          clearTimeout(timer);
          signal.removeEventListener('abort', cancel);
          user.off('disconnected', cancel);
          user.off('webSession', receive);
          resolve(value);
        }
        function cancel() { finish(); }
        function receive(id, cookies) {
          if (!current() || !id || !Array.isArray(cookies)) return cancel();
          const pair = cookies.find(c => typeof c === 'string' && c.startsWith('steamLoginSecure='));
          const value = pair?.slice('steamLoginSecure='.length);
          if (!value?.startsWith(encodeURIComponent(owner + '||')) || !cookies.includes('sessionid=' + id))
            return cancel();
          finish({ id, value });
        }
        const timer = setTimeout(cancel, 8000);
        user.once('webSession', receive);
        user.once('disconnected', cancel);
        signal.addEventListener('abort', cancel, { once: true });
        try { user.webLogOn(); } catch { cancel(); }
      });
      if (!login || !current()) return;
      const scope = { url: 'https://steamcommunity.com/', path: '/', secure: true, sameSite: 'lax' };
      await target.cookies.set({ ...scope, name: 'sessionid', value: login.id });
      if (!current()) return;
      await target.cookies.set({ ...scope, name: 'steamLoginSecure', value: login.value, httpOnly: true });
      return current();
    }
    let initialScan = true;
    function preparing(read, total) {
      if (initialScan && live() && online && !blocked)
        emit({ type: 'preparing', name: user.accountInfo?.name, read, total });
    }
    user.on('accountInfo', () => {
      if (!controller) preparing();
    });

    function scheduleJoin(delay) {
      clearTimeout(timer);
      if (sleeping || !online || blocked || !live()) return;
      timer = setTimeout(() => {
        if (sleeping || !live() || !online || blocked) return;
        requested = false;
        user.gamesPlayed([]);
        scheduleJoin(Math.min(180000, 45000 * 2 ** attempt++));
        requested = true;
        user.gamesPlayed([730]);
      }, delay);
    }

    function store(value) {
      if (!remember || !live()) return;
      try {
        save(value);
      } catch {
        fail('Unable to remember this account. Sign in without remembering it.');
      }
    }
    user.on('refreshToken', (value) => {
      token = value;
      store(value);
    });
    user.on('loggedOn', () => {
      if (!live()) return;
      online = true;
      store(token);
      ready.resolve(true);
      if (sleeping) return;
      preparing();
      scheduleJoin(3000);
    });
    user.on('playingState', (busy) => {
      if (!live() || !!busy === blocked) return;
      blocked = !!busy;
      if (sleeping) return;
      if (blocked) {
        stop();
        status('paused', 'A game is running. History will resume automatically.');
        if (online) user.gamesPlayed([]);
      } else {
        status('connecting', 'Reconnecting to CS2…');
        scheduleJoin(5000);
      }
    });
    user.on('disconnected', () => {
      if (!live()) return;
      online = blocked = false;
      stop();
      if (!sleeping) status('connecting', 'Waiting for Steam…');
    });
    user.on('error', () => {
      if (live()) fail('Steam sign-in failed. Check your connection and sign in again.');
    });
    gc.on('disconnectedFromGC', () => {
      if (!live() || blocked || !online || !requested) return;
      clearInventory();
      status('connecting', 'Waiting for CS2…');
      scheduleJoin(45000);
    });
    gc.on('error', () => {
      // Fatal logon errors stop the library's hello loop until a new client is created.
      if (live() && !sleeping) fail('CS2 could not connect. Please sign in again.');
    });
    gc.on('connectedToGC', () => {
      if (!live() || !online || !requested || blocked) return;
      const reconnecting = !controller;
      clearTimeout(timer);
      // The coordinator can replace its inventory with a new welcome without disconnecting.
      clearInventory();
      attempt = 0;
      controller = new AbortController();
      if (reconnecting) status('connected');
      backgroundRefresh();
    });

    function backgroundRefresh() {
      if (confirming) {
        deferredScan = true;
        return;
      }
      const current = controller;
      const revision = inventoryRevision;
      refresh().catch(() => {
        if (live() && current === controller && revision === inventoryRevision) queue(30000);
      });
    }
    function queue(delay) {
      clearTimeout(scanTimer);
      scanTimer = setTimeout(backgroundRefresh, delay);
    }
    function changed(before, after) {
      // Ignore the per-item notifications generated by loading a casket.
      if (!live() || !controller || moving) return;
      if (![before, after].some((item) => item && looseAsset(item))) return;
      inventoryRevision++;
      snapshot = undefined;
      if (!scan) queue(700);
    }
    for (const event of ['itemChanged', 'itemAcquired', 'itemRemoved']) gc.on(event, changed);

    async function read(isCurrent) {
      const data = await catalog();
      if (!isCurrent()) return;
      const id = user.steamID.getSteamID64();
      const currency = user.wallet?.hasWallet && SteamUser.ECurrencyCode[user.wallet.currency];
      const account = {
        id,
        name: user.accountInfo?.name || 'Steam user',
        avatar: user.users?.[id]?.avatar_url_medium,
        ...(typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? { walletCurrency: currency } : {}),
      };
      const loose = gc.inventory.filter(looseAsset);
      const excluded = initialScan ? gc.inventory.filter(x => x.casket_id == null).length - loose.length : 0;
      const items = loose.filter((item) => item.def_index !== 1201).map((item) => describeItem(item, data));
      const units = [];
      const storage = loose.filter((raw) => raw.def_index === 1201);
      preparing(0, storage.length);
      for (const raw of storage) {
        const key = String(raw.id);
        const count = raw.casket_contained_item_count ?? 0;
        const list = count ? await contents(gc, key) : [];
        if (!isCurrent()) return;
        const loaded = list.length === count && list.every((x) => String(x.casket_id) === key);
        units.push({
          id: key,
          name: raw.custom_name || 'Storage Unit ' + (units.length + 1),
          count,
          loaded,
          items: loaded ? list.map((item) => describeItem(item, data)) : [],
        });
        preparing(units.length, storage.length);
      }
      account.name = user.accountInfo?.name || account.name;
      itemData = data;
      snapshot = { type: 'inventory', account, units, items };
      if (initialScan) {
        trace('inventory-ready', { units: units.length, loaded: units.filter(x => x.loaded).length,
          loose: items.length, excluded, stored: units.reduce((sum, x) => sum + x.items.length, 0) });
        initialScan = false;
      }
      emit(snapshot);
      if (isCurrent() && units.some((unit) => !unit.loaded)) queue(60000);
    }
    async function refresh() {
      if (!controller || confirming || moving || !live()) return;
      if (scan) return scan;
      clearTimeout(scanTimer);
      const current = controller;
      const revision = inventoryRevision;
      try {
        scan = read(() => !current.signal.aborted && revision === inventoryRevision);
        await scan;
      } finally {
        if (current === controller) {
          scan = undefined;
          if (revision !== inventoryRevision) queue(700);
        }
      }
    }

    async function craft(account, ids, index, confirm, onSubmit, onConfirmed) {
      if (confirming) throw Error('Another confirmation is open.');
      const before = snapshot,
        current = controller;
      function review() {
        if (unresolved)
          throw Error('Check your inventory in CS2 and reconnect before starting another contract.');
        if (
          !current ||
          current !== controller ||
          !live() ||
          moving ||
          scan ||
          !gc.haveGCSession ||
          before !== snapshot
        )
          throw Error('Inventory changed. Refresh and review your selection.');
        return validateContract(before, gc.inventory, index, account, ids);
      }
      const contract = review();
      // Keep listening to inventory events while the modal is open. Only defer scheduled reads.
      confirming = true;
      try {
        if ((await confirm(contract.lines)) !== true) return { cancelled: true };
      } finally {
        confirming = false;
        if (deferredScan && live() && controller) queue(500);
        deferredScan = false;
      }
      if (JSON.stringify(review()) !== JSON.stringify(contract)) throw Error('Items changed. Review again.');
      onSubmit();
      moving = true;
      snapshot = undefined;
      unresolved = true;
      let gained, historyWarning;
      try {
        gained = await submitContract(gc, ids, contract.recipe, current.signal);
        unresolved = false;
        // Save before the potentially long inventory refresh. A local disk
        // error must never turn a completed contract into a failed operation.
        if (onConfirmed) {
          try {
            const raw = gc.inventory?.find((x) => String(x.id) === gained);
            const output = raw ? describeItem(raw, itemData) : { id: gained, name: 'New item' };
            onConfirmed(ids.map((id) => before.items.find((x) => x.id === id)), output);
          } catch {
            historyWarning = true;
          }
        }
      } catch (error) {
        if (error.rejected) unresolved = false;
        throw error;
      } finally {
        moving = false;
        if (controller) queue(500);
      }
      if (!current.signal.aborted) await refresh().catch(() => queue(5000));
      return { id: gained, name: snapshot?.items.find((i) => i.id === gained)?.name,
        ...(historyWarning ? { historyWarning } : {}) };
    }

    async function manage(account, request, confirm, batch, progress, onStart) {
      const current = controller,
        before = snapshot;
      function guard() {
        if (
          !current ||
          controller !== current ||
          !live() ||
          !gc.haveGCSession ||
          moving ||
          confirming ||
          scan ||
          !snapshot ||
          snapshot !== before ||
          before.account.id !== account
        )
          throw Error('Refresh your inventory and try again.');
      }
      guard();
      const many = request?.type === 'batch';
      let action, unit, deposit, destination;
      if (many) {
        const { ids, direction } = request;
        unit = before.units.find((x) => x.id === request.unit);
        deposit = direction === 'in';
        if (
          !unit?.loaded ||
          !['in', 'out', 'between'].includes(direction) ||
          !Array.isArray(ids) ||
          !ids.length ||
          ids.length > 1000 ||
          new Set(ids).size !== ids.length ||
          !ids.every(validId)
        )
          throw Error('Invalid batch.');
        const source = new Set((deposit ? before.items : unit.items).map((x) => x.id));
        if (!ids.every((id) => source.has(id))) throw Error('Some selected items are no longer available.');
        if (deposit && unit.count + ids.length > 1000) throw Error('Not enough space in this storage unit.');
        if (direction === 'between') {
          destination = before.units.find((x) => x.id === request.destination);
          if (!destination?.loaded || destination.id === unit.id || !validId(destination.id) || !validId(unit.id))
            throw Error('Choose a different, fully loaded storage unit.');
          if (destination.count + ids.length > 1000) throw Error('Not enough space in the destination unit.');
        }
        if (!deposit && before.items.length + before.units.length + (destination ? 1 : ids.length) > 1000)
          throw Error('Not enough free inventory slots.');
      } else {
        action = validateAction(before, gc.inventory, request);
        if (action.type === 'open') {
          confirming = true;
          try {
            if ((await confirm(action.lines)) !== true) return { message: 'Cancelled. No container opened.' };
          } finally {
            confirming = false;
            if (deferredScan && live() && controller) queue(500);
            deferredScan = false;
          }
          guard();
          if (JSON.stringify(validateAction(snapshot, gc.inventory, request)) !== JSON.stringify(action))
            throw Error('Selection changed.');
        }
      }
      onStart();
      moving = true;
      snapshot = undefined;
      let result, done = 0;
      try {
        if (many) {
          const total = request.ids.length;
          trace('batch', { direction: request.direction, total, unitCount: unit.count, destinationCount: destination?.count });
          progress(0, total);
          function checkSession() {
            if (current.signal.aborted || current !== controller || !live() || !gc.haveGCSession)
              throw Error('Disconnected after ' + done + ' confirmed moves. Check your inventory.');
            if (user.steamID.getSteamID64() !== account) throw Error('Steam connection changed.');
          }
          for (const id of request.ids) {
            if (batch.aborted) break;
            checkSession();
            let matches = gc.inventory.filter(x => String(x.id) === id);
            // The UI retains a snapshot of every unit. The GC can discard stored
            // rows while reading other units. Reload only an absent source, never
            // override a conflicting live location or repeat a transfer.
            if (!deposit && !matches.length && storageUnit(gc, unit.id)) {
              trace('source-reload', { done });
              const rows = await contents(gc, unit.id);
              trace('source-read', { done, rows: rows.length, expected: storageUnit(gc, unit.id)?.casket_contained_item_count,
                selectedPresent: rows.some(x => String(x.id) === id) });
              if (batch.aborted) break;
              checkSession();
              if (!completeContents(gc, unit.id, rows))
                throw Error(done + ' of ' + total + ' moves confirmed. Source unit or item changed. Refresh your inventory.');
              matches = gc.inventory.filter(x => String(x.id) === id);
              if (!rows.some(x => String(x.id) === id)) matches = [];
              if (gc.inventory.filter(looseAsset).length >= 1000)
                throw Error(done + ' of ' + total + ' moves confirmed. Need one free Inventory slot.');
            }
            const raw = matches.length === 1 && matches[0];
            if (!raw || raw.def_index === 1201 || (deposit ? raw.casket_id != null : String(raw.casket_id) !== unit.id)) {
              const reason = !matches.length ? 'missing' : matches.length > 1 ? 'duplicate' :
                raw.def_index === 1201 ? 'unit' : raw.casket_id == null ? 'loose' :
                String(raw.casket_id) === unit.id ? 'already-stored' : 'other-unit';
              trace('location-mismatch', { done, reason, matches: matches.length,
                loose: matches.filter(x => x.casket_id == null).length,
                inUnit: matches.filter(x => String(x.casket_id) === unit.id).length,
                sourcePresent: !!storageUnit(gc, unit.id) });
              throw Error('Item location changed after ' + done + ' confirmed moves.');
            }
            try {
              if (!deposit && !storageUnit(gc, unit.id))
                throw Error('Source unit or item changed. Refresh your inventory.');
              if (!destination) {
                await transfer(gc, unit.id, id, deposit, current.signal, trace);
              } else {
                function checkDestination() {
                  if (current.signal.aborted || !live() || !gc.haveGCSession ||
                    user.steamID.getSteamID64() !== account)
                    throw Error('Steam connection changed.');
                  const target = storageUnit(gc, destination.id);
                  if (!target ||
                    (target.casket_contained_item_count ?? 0) + total - done > 1000)
                    throw Error('Destination unavailable or full.');
                }
                checkDestination();
                if (gc.inventory.filter(looseAsset).length >= 1000)
                  throw Error('Need one free Inventory slot.');
                try {
                  await transfer(gc, unit.id, id, false, current.signal, trace, true);
                } catch (e) {
                  throw Error('Withdrawal of #' + id + ' stopped. ' + e.message +
                    ' Check the source unit and Inventory. No deposit sent.');
                }
                // Stop applies between complete pairs. A disconnect cancels the second step.
                await wait(400);
                try {
                  checkDestination();
                  const loose = gc.inventory.filter((x) => String(x.id) === id);
                  if (loose.length !== 1 || loose[0].casket_id != null || loose[0].def_index !== raw.def_index)
                    throw Error('Item location changed.');
                  await transfer(gc, destination.id, id, true, current.signal, trace, true);
                } catch (e) {
                  throw Error('Withdrawal of #' + id + ' confirmed. Deposit unconfirmed. ' + e.message +
                    ' Check Inventory and destination #' + destination.id + '. No automatic retry.');
                }
              }
            } catch (e) {
              throw Error(done + ' of ' + total + ' moves confirmed. ' + e.message);
            }
            progress(++done, total);
            await wait(400);
          }
          result = {
            done,
            message: done + ' of ' + total + ' moves confirmed.' + (done < total ? ' Stopped.' : ''),
          };
        } else result = await performAction(gc, user, action, current.signal);
      } finally {
        if (many) trace('batch-end', { done, total: request.ids.length, stopped: batch.aborted,
          connected: !!gc.haveGCSession && !current.signal.aborted, failed: !result });
        moving = false;
        if (controller) queue(500);
      }
      if (!current.signal.aborted) await refresh().catch(() => queue(5000));
      if (result.gained) {
        const item = snapshot?.items.find((i) => i.id === result.gained);
        return {
          message: 'Container opened. Received ' + (item?.name || 'item') + ' #' + result.gained + '.',
        };
      }
      return result;
    }

    async function move(unitId, itemId, direction) {
      if (!controller || !live() || confirming || moving || scan || !gc.haveGCSession)
        throw Error('Wait for a live inventory.');
      const unit = snapshot?.units.find((row) => row.id === unitId);
      const deposit = direction === 'in';
      if (!unit?.loaded || (!deposit && direction !== 'out')) throw Error('Invalid storage selection.');
      if (deposit && unit.count >= 1000) throw Error('Storage unit is full.');
      if (!(deposit ? snapshot.items : unit.items).some((row) => row.id === itemId))
        throw Error('Refresh your inventory.');
      const current = controller;
      moving = true;
      snapshot = undefined;
      try {
        await transfer(gc, unitId, itemId, deposit, current.signal, trace);
        await wait(400);
      } finally {
        moving = false;
        if (controller) queue(500);
      }
      if (!current.signal.aborted)
        await refresh().catch(() => {
          if (current === controller) queue(5000);
        });
    }
    try {
      user.logOn({ refreshToken: token });
    } catch {
      fail('Steam sign-in failed. Request a new QR code.');
    }
  }

  async function login(remember = false) {
    close();
    status('connecting', 'Requesting a Steam QR code…');
    const qr = (challenge = makeQR());
    qr.once('authenticated', () => {
      if (challenge !== qr) return;
      challenge = undefined;
      emit({ type: 'qr', url: '' });
      status('connecting', 'Connecting to Steam…');
      try {
        if (!remember) save(null);
        connect(qr.refreshToken, remember);
      } catch {
        fail('Steam sign-in could not be completed. Please try again.');
      }
    });
    const issue = () => {
      if (challenge === qr) fail('Steam QR code unavailable or expired. Please try again.');
    };
    qr.once('timeout', issue);
    qr.on('error', issue);
    try {
      const result = await qr.startWithQR();
      if (challenge === qr) emit({ type: 'qr', url: result.qrChallengeUrl });
      else qr.cancelLoginAttempt();
    } catch {
      issue();
    }
  }
  function resume(sleeping = false) {
    if (active || challenge) return false;
    let token;
    try {
      token = load();
    } catch {
      status('error', 'Saved sign-in is unavailable. Please sign in again.');
      return false;
    }
    if (!token) return false;
    if (!sleeping) status('connecting', 'Connecting to Steam…');
    connect(token, true, sleeping);
    return !!active;
  }
  return {
    login,
    resume,
    close,
    suspend() { active?.suspend(); },
    wake(owner) { return active ? active.wake(owner) : resume(); },
    logout() {
      close();
      save(null);
      status('offline');
    },
    async refresh() {
      await active?.refresh();
    },
    async signInMarket(owner, target, signal) {
      // A cold start from disk needs Steam Community, not a CS2 session.
      if (signal.aborted) return;
      if (active) return active.signInMarket(owner, target, signal);
      if (!resume(true)) return;
      const client = active;
      let timeout;
      try {
        const ready = await Promise.race([client.ready, new Promise(resolve => {
          timeout = setTimeout(() => resolve(false), 12000);
        })]);
        if (ready && active === client && !signal.aborted)
          return await client.signInMarket(owner, target, signal);
      } finally { clearTimeout(timeout); }
    },
    async manage(...args) {
      if (!active) throw Error('Sign in before managing items.');
      return active.manage(...args);
    },
    async craft(...args) {
      if (!active) throw Error('Sign in before trading up.');
      return active.craft(...args);
    },
    async move(...args) {
      if (!active) throw Error('Sign in before moving items.');
      await active.move(...args);
    },
  };
}

module.exports = { createSteam };
