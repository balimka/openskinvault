const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'openvault-smoke-'));
app.setPath('userData', temp);
// The hosted Intel Mac has no usable EGL display for offscreen captures.
if (process.env.GITHUB_ACTIONS && process.platform === 'darwin' && process.arch === 'x64') {
  app.disableHardwareAcceleration();
}
app.commandLine.appendSwitch('force-device-scale-factor', '1');
if (!process.argv.includes('--smoke')) throw Error('Missing isolated smoke flag');
const base = process.argv.find((arg) => arg.endsWith('.asar'));
const folder = path.resolve('screens');
fs.mkdirSync(folder, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (error) => {
  console.error(error);
  app.exit(1);
};
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
setTimeout(() => fail(Error('Timeout')), 150000);
app.once('browser-window-created', (_, win) => {
  const web = win.webContents;
  web.on('preload-error', (_e, _path, error) => fail(error));
  web.on('console-message', (event) => {
    if (event.level === 'error') fail(Error(event.message));
  });
  const js = (source) => web.executeJavaScript(source);
  async function frame(contents) {
    // Windows can briefly invalidate the backing surface while resizing a hidden window.
    for (let i = 0; ; i++) {
      try {
        return await contents.capturePage();
      } catch (e) {
        if (!String(e).includes('UnknownVizError') || i >= 4) throw e;
        contents.invalidate();
        await sleep(350);
      }
    }
  }
  const capture = async (name) => {
    await frame(web);
    await sleep(650);
    assert(await js('document.documentElement.scrollWidth <= innerWidth'), 'horizontal overflow at ' + name);
    fs.writeFileSync(path.join(folder, name + '.png'), (await frame(web)).toPNG());
  };
  async function waitForNavigation() {
    // Hidden test windows can defer the snapshot and React's page update until the next frame.
    if (await js("document.documentElement.matches(':active-view-transition')")) {
      await frame(web);
      await js('document.activeViewTransition?.updateCallbackDone.then(() => true) ?? true');
    }
  }
  const click = async (sel) => {
    // A newly mounted page may still be loading data over IPC, e.g. the trade catalog.
    const target = 'document.querySelector(' + JSON.stringify(sel) + ')';
    for (let i = 0; !await js('!!' + target); i++) {
      if (i >= 20) throw Error('Missing click target ' + sel + ' on ' + await js("document.querySelector('main h1')?.innerText"));
      await sleep(100);
    }
    await js(target + '.click()');
    await sleep(130);
    await waitForNavigation();
  };
  async function waitForElement(selector) {
    for(let i=0;i<50;i++) {
      if (await js('!!document.querySelector('+JSON.stringify(selector)+')')) return;
      await sleep(100);
    }
    throw Error('Timed out waiting for '+selector);
  }
  const check = async (text) =>
    assert(await js('document.body.innerText.includes(' + JSON.stringify(text) + ')'), text);
  async function openMenu(selector) {
    const target = 'document.querySelector(' + JSON.stringify(selector) + ')';
    await web.executeJavaScript(target + '.showPicker()', true);
    await frame(web);
    await sleep(220);
    assert(await js(target + ".matches(':open')"));
    assert.equal(await js("getComputedStyle(" + target + ", '::picker(select)').borderRadius"), '16px');
    assert.equal(await js("getComputedStyle(" + target + ".selectedOptions[0]).backgroundColor"), 'rgb(180, 255, 0)');
  }
  const commandKey = [process.platform === 'darwin' ? 'meta' : 'control'];
  async function press(keyCode, modifiers = []) {
    web.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    web.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await sleep(150);
    await waitForNavigation();
  }
  async function waitForOverview() {
    for (let i = 0; i < 70 && await js("!!document.querySelector('.welcome')"); i++) await sleep(100);
    assert(await js("!document.querySelector('.shell').inert && document.querySelector('main h1').textContent === 'Overview'"));
  }
  web.once('did-finish-load', async () => {
    await sleep(700);
    await js('document.fonts.ready.then(()=>true)');
    assert.equal(await js('window.vault.getState().then(s=>s.status)'), 'offline');
    for (let i=0; i<70 && await js("!!document.querySelector('.welcome')"); i++) await sleep(100);
    const noInventory = async () => assert(await js("!document.querySelector('.shell, .hero-value, .demo-strip')"));
    // Let GitHub previews show the entire table without scrollbars or mid-transition frames.
    const still = '*, ::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { transition: none !important; animation: none !important }';
    const freeze = await web.insertCSS(still);
    await noInventory();
    await check('Get started');
    win.setContentSize(1440, 900);
    await capture('start-welcome');
    await click('.start-next');
    await check('Inventory & prices');
    await capture('start-tour');
    await click('.start-next');
    await check('Storage transfers');
    await capture('start-storage');
    await click('.start-back');
    await check('Inventory & prices');
    await click('.start-skip');
    await noInventory();
    assert.equal(await js("localStorage.getItem('openvault.tourSeen')"), '1');
    await capture('start-home');
    const beforeLogin = await js('window.vault.getState()');
    web.send('vault:changed', {...beforeLogin, status:'error', message:'Saved sign-in is unavailable. Please sign in again.'});
    await sleep(180);
    await noInventory();
    await check('Saved sign-in is unavailable.');
    web.send('vault:changed', beforeLogin);
    await sleep(180);
    await click('.start-tools');
    await check('App updates');
    await capture('start-options');
    await click('dialog .icon-btn');
    await click('.start-login');
    await check('Get Steam QR code');
    await click('dialog .icon-btn');
    await noInventory();
    await click('.start-replay');
    await click('.start-next');
    await click('.start-next');
    await check('Finish');
    win.setContentSize(1024, 700);
    await capture('start-security');
    await click('.start-next');
    await click('.start-demo');
    await waitForOverview();
    await check('Demo mode');
    await click('.demo-exit');
    await noInventory();
    await check('Explore demo');
    await click('.start-demo');
    await waitForOverview();
    win.setContentSize(1440, 1060);
    await capture('overview');
    assert.equal(await js("document.querySelector('aside .brand').textContent.trim()"), 'OpenSkinVault');
    assert(await js("Array.from(document.querySelectorAll('aside .brand')).every(el => el.scrollWidth <= el.clientWidth + 1)"), 'Brand overflow');
    await click('.support-bubble');
    assert(await js("!!document.querySelector('.support-pop:popover-open')"));
    const supportLabels = ['Support on Ko-fi', 'Sponsor on GitHub', 'Support on PayPal'];
    assert.deepEqual(await js("Array.from(document.querySelectorAll('.support-pop .primary'), b => b.textContent.trim())"), supportLabels);
    await capture('support-bubble');
    await click('.support-pop .link');
    assert(await js("!document.querySelector('.support-pop:popover-open')"));
    await check('Support OpenSkinVault');
    await check('Keep OpenSkinVault free.');
    assert.deepEqual(await js("Array.from(document.querySelectorAll('.support-hero .primary'), b => b.textContent.trim())"), supportLabels);
    assert(await js("!document.querySelector('.support-partner, .support-tile')"));
    await capture('support');
    await click('.support-policy .link');
    await check('OpenSkinVault Source Available License');
    await check('Commercial use requires a separate written commercial license');
    assert(await js("!document.querySelector('.license-reader details').open"));
    await capture('license');
    await click('.license-reader summary');
    await check('Permission is hereby granted');
    await click('dialog .icon-btn');
    await click('nav button:nth-child(5)');
    await click('.alerts-toggle');
    await check('Demo alerts');
    await js("document.querySelector('.alert-form input[inputmode=decimal]').focus()");
    await web.insertText('9.32');
    await sleep(100);
    await click('.alert-form button[type=submit]');
    await check('≥ €9.32');
    await capture('price-alerts');
    await click('.alert-row [title="Pause alert"]');
    await check('Paused');
    await click('.alert-row [title="Resume alert"]');
    await click('.alert-row [title="Remove alert"]');
    assert.equal(await js("document.querySelectorAll('.alert-row').length"), 0);
    await click('nav.lower button');
    const bubble = 'select[aria-label="Support bubble"]';
    assert.equal(await js(`document.querySelector('${bubble}').value`), '15');
    await click('.support-bubble');
    await click('.support-pop .link:last-child');
    assert(await js("!document.querySelector('.support-bubble')"));
    for (const mode of ['still', '5', '60', '15']) {
      await js(`(() => {const el = document.querySelector('${bubble}'); el.value = '${mode}';
        el.dispatchEvent(new Event('change', {bubbles:true}));})()`);
      assert.equal(await js("localStorage.getItem('openvault.supportBubble')"), mode);
      assert(await js("!!document.querySelector('.support-bubble')"));
    }
    const hideSponsor = 'button[aria-label="Hide sponsored content"][role="switch"]';
    await click(hideSponsor);
    assert.equal(await js("localStorage.getItem('openvault.hideSponsoredContent')"), 'true');
    await click(hideSponsor);
    await click('nav button:first-child');
    await sleep(350);
    assert(await js("document.querySelector('.hero-value .rolling').getAttribute('aria-label') === document.querySelector('.hero-value').innerText"));
    await press('K', commandKey);
    assert(await js("document.activeElement.matches('.commands[open] [role=combobox]')"));
    await press('Down');
    assert.equal(await js("document.querySelector('.command-option[aria-selected=true] span').innerText"), 'Storage units');
    await press('Escape');
    assert(await js("!document.querySelector('.commands[open]')"));
    await click('.command-trigger');
    await web.insertText('premium');
    await sleep(100);
    assert.equal(await js("document.querySelector('.command-option[aria-selected=true] span').innerText"), 'Premium skins');
    await press('Enter');
    await check('Premium skins');
    await check('Stored items');
    await click('nav button:first-child');
    await click('.segments button:nth-child(2)');
    await check('Past 7 days');
    await click('.unit-row');
    await check('Stored items');
    win.setContentSize(1440, 940);
    await capture('unit');
    await click('.inv-tools button:first-of-type');
    await check('Rename storage unit');
    await check('Preview only');
    await click('dialog[open] .icon-btn');
    await click('.item-row button.soft');
    await check('Transfers are disabled');
    await click('dialog .icon-btn');
    await click('nav button:nth-child(2)');
    await capture('storage');
    await js(
      "const el=document.querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'Prisma');el.dispatchEvent(new Event('input',{bubbles:true}));true"
    );
    await sleep(220);
    assert.equal(await js("document.querySelectorAll('.unit-row').length"), 1);
    await click('nav button:nth-child(3)');
    await check('Loose items');
    await capture('inventory');
    await click('.item-row .inv-expand');
    await check('Seed 134');
    await check('Paris 2023 Holo');
    await click('.inv-asset button.soft');
    await check('Equip skin');
    await press('K', commandKey);
    assert(await js("!!document.querySelector('.inv-dialog[open]') && !document.querySelector('.commands[open]')"));
    assert(await js("document.querySelector('.inv-dialog .primary').disabled"));
    await click('.inv-dialog .icon-btn');
    await click('.inv-asset input');
    await check('1 selected');
    await click('.inv-selection .soft');
    await check('Move selected items');
    await openMenu('dialog[open] select');
    await press('Escape');
    assert(await js("!!document.querySelector('dialog[open] select:not(:open)')"));
    await click('.inv-dialog .icon-btn');
    await capture('asset-tools');
    await click('.inv-selection .link');
    await js("const f=document.querySelector('.inv-tools select:nth-child(2)'); f.value='Base Grade'; f.dispatchEvent(new Event('change',{bubbles:true}));true");
    await sleep(220);
    await check('79 matching');
    await click('.item-row .inv-expand');
    await click('.inv-asset button.soft');
    await check('Open container');
    await check('No keys will be purchased');
    await click('.inv-dialog .icon-btn');
    win.setContentSize(1024,700);
    await capture('inventory-compact');
    assert(await js("Array.from(document.querySelectorAll('.item-grid .sort')).every(b => b.offsetWidth <= b.parentElement.clientWidth)"));
    win.setContentSize(1440,940);
    await click('nav button:nth-child(4)');
    await check('Unit performance');
    win.setContentSize(1440, 1270);
    await capture('history');
    await click('nav button:nth-child(7)');
    await check('Purchase prices');
    await capture('profit-loss');
    await click('.profit-entry .soft');
    await js(`(() => {
      const el = document.querySelector('.cost-editor input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '3.25');
      el.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    await click('.cost-editor .primary');
    assert(await js("!document.querySelector('.cost-editor')"), 'demo cost was not saved');
    const preference = async (label, value) => {
      await js(`(() => {
        const el = document.querySelector('select[aria-label="${label}"]');
        el.value = '${value}';
        el.dispatchEvent(new Event('change', {bubbles:true}));
      })()`);
      await sleep(120);
    };
    // Demo groups can all have partial costs. Make one demo row fully unpriced.
    await click('.profit-entry .soft');
    await js("const scope=document.querySelector('.cost-editor select');scope.value='all';scope.dispatchEvent(new Event('change',{bubbles:true}));true");
    await click('.cost-editor .soft');
    for (const mode of ['with','without','all']) {
      await preference('Avg. paid', mode);
      const values = await js("Array.from(document.querySelectorAll('.profit-entry .profit-row'),row=>row.children[2].innerText)");
      assert(values.length > 0, 'No demo rows for '+ mode);
      if (mode!=='all') assert(values.every(value=>(value==='—')===(mode==='without')), 'Avg. paid row filter');
      if(mode==='without') await capture('profit-no-average');
    }
    await click('nav.lower button');
    await preference('Theme', 'dark');
    const languages = require('../electron/languages.json');
    const selectLanguage = async (code) => {
      await js(`(() => {
        const el = document.querySelector('.language-select');
        el.value = ${JSON.stringify(code)};
        el.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      for (let i = 0; i < 40 && await js('document.documentElement.lang') !== code; i++) await sleep(50);
      assert.equal(await js('document.documentElement.lang'), code);
      assert.equal(await js("localStorage.getItem('openvault.language')"), code);
    };
    assert.deepEqual(await js("Array.from(document.querySelector('.language-select').options, x => x.textContent)"), Object.values(languages));
    win.setContentSize(1024, 740);
    for (const code of Object.keys(languages).filter(c => c !== 'en')) {
      const copy = require('../electron/locales/' + code + '.json');
      await selectLanguage(code);
      await check(copy['Change the interface language. Item and storage names stay unchanged.']);
      assert.equal(await js("document.querySelector('main h1').textContent.trim()"), copy.Settings);
      assert.equal(await js("document.querySelector('.language-select').getAttribute('aria-label')"), copy.Language);
      const clipped = await js(`(() => {
        const ctx = document.createElement('canvas').getContext('2d');
        return [...document.querySelectorAll('.setting > select')].filter(el => {
          const style = getComputedStyle(el);
          ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
          const available = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          return ctx.measureText(el.selectedOptions[0].textContent).width > available + 1;
        }).map(el => el.selectedOptions[0].textContent);
      })()`);
      assert.deepEqual(clipped, [], 'Truncated settings in ' + code + ' ' + clipped.join(', '));
      await js("document.querySelector('.language-select').scrollIntoView({block:'center', behavior:'instant'})");
      await capture('settings-' + code);
      assert(await js("document.querySelector('aside').scrollWidth <= document.querySelector('aside').clientWidth"), 'Sidebar overflow in ' + code);
    }
    await selectLanguage('en');
    win.setContentSize(1440, 1270);
    await click('nav button:first-child');
    assert.equal(await js("document.documentElement.dataset.theme"), 'dark');
    win.setContentSize(1440, 1060);
    await capture('overview-dark');
    win.setContentSize(1440, 1270);
    await click('nav.lower button');
    await preference('Language', 'bg');
    await click('nav button:nth-child(7)');
    await check('Покупни цени');
    assert.equal(await js("document.documentElement.dataset.theme"), 'dark');
    win.setContentSize(1024, 700);
    await capture('profit-dark-bg');
    win.setContentSize(1440, 1270);
    await click('nav.lower button');
    await preference('Език', 'en');
    await preference('Theme', 'light');
    await click('nav button:nth-child(6)');
    await check('Classified contract');
    await check('50.00%');
    await check('€195.00');
    assert(await js("document.querySelector('.tu-review').disabled"));
    win.setContentSize(1440,1010);
    await capture('trade-ups');
    await click('.tu-views button:nth-child(2)');
    await waitForElement('.finder-load');
    await check('Load in builder');
    await check('Full input cost · Steam sale fee deducted');
    await check('Worst result');
    assert.equal(await js("document.querySelectorAll('.finder-row').length"), 1);
    await click('.finder-deep');
    await waitForElement('.finder-load');
    assert(await js("document.querySelector('.finder-deep').getAttribute('aria-pressed')==='true'"));
    await check('Optimizes collection mixes across wear ranges. Up to 60,000 combinations.');
    await click('.finder-distinct input');
    await check('Combined expected profit');
    await check('Avg. fee');
    for (const [market,label] of [['csfloat','2%'],['buff163','1.5%'],['skinport','8%'],['csmoney','5%'],['steam','Steam sale fee deducted']]) {
      await preference('Trade-up market',market);
      await waitForElement('.finder-load');
      await check(label);
      assert(await js("document.querySelector('.finder-distinct input').checked"));
      if (market==='skinport') {
        await capture('finder-net');
        await click('.finder-load');
        await check('Deduct sale fee');
        assert(await js("document.querySelector('.tu-fees input').checked"));
        await click('.tu-views button:nth-child(2)');
        await waitForElement('.finder-load');
        await click('.finder-deep');
        await waitForElement('.finder-load');
      }
    }
    await capture('trade-finder');
    await click('.finder-portfolio');
    await waitForElement('.finder-comparison');
    await check('Best group among the combinations checked.');
    assert(await js("document.querySelector('.finder-distinct input:disabled:checked')!==null"));
    assert.deepEqual(await js("Array.from(document.querySelectorAll('.finder-comparison b'), b => b.textContent).slice(0,3)"), ['€27.18','€27.18','€0.00']);
    await capture('portfolio');
    await click('.plan-choices button:nth-child(2)');
    await check('Max ROI');
    await click('.plan-choices button:nth-child(3)');
    await check('Low Risk');
    await click('.cross-toggle');
    await waitForElement('.plan-exits');
    await click('.plan-options label:nth-child(2) input');
    await waitForElement('.plan-exits');
    await click('.plan-exits summary');
    await capture('cross-market');
    await click('.cross-toggle');
    await waitForElement('.finder-load');
    await click('.plan-choices button:first-child');
    await js("const minChance=document.querySelectorAll('.finder-tools select')[2];minChance.value='75';minChance.dispatchEvent(new Event('change',{bubbles:true}));true");
    await waitForElement('.finder-comparison');
    await waitForElement('.finder-empty:not(:has(.spin))');
    await check('No positive matches found. Try other filters or another market.');
    await js("minChance.value='50';minChance.dispatchEvent(new Event('change',{bubbles:true}));true");
    await waitForElement('.finder-load');
    win.setContentSize(1024,700);
    await capture('trade-finder-compact');
    await click('.finder-load');
    await check('Covert contract');
    assert(await js("document.querySelector('.tu-fees input').checked && document.querySelector('.tu-review').disabled"));
    await click('.tu-fees input');
    win.setContentSize(1440,1010);
    await click('.tu-views button:last-child');
    await click('.tu-history summary');
    await check('Trade-up history');
    await capture('trade-history');
    await click('.tu-views button:first-child');
    await click('.tu-head button.link');
    await check('New contract');
    await openMenu('.tu-filters select');
    await capture('trade-dropdown');
    await press('Down');
    await press('Enter');
    assert.equal(await js("document.querySelector('.tu-filters select').value"), 'loose');
    await openMenu('.tu-filters select');
    await press('Up');
    await press('Enter');
    assert.equal(await js("document.querySelector('.tu-filters select').value"), '');
    await js("document.querySelectorAll('.tu-list button.tu-row')[10].click()");
    await sleep(180);
    for(let i=2;i<=5;i++) await click('.tu-list button:nth-child('+i+')');
    await check('Covert contract');
    await check('★ Bayonet');
    await js("const tm=document.querySelector('.tu-summary select');tm.value='csfloat';tm.dispatchEvent(new Event('change',{bubbles:true}));true");
    await sleep(150);
    await check('€269.75');
    win.setContentSize(1024,700);
    await capture('trade-compact');
    win.setContentSize(1440,1270);
    await click('nav.lower button');
    assert.equal(await js('window.vault.platform'), process.platform);
    const { ipcMain } = require('electron');
    const chooseCurrency = async (id) => {
      await js(`(() => {
        const el = document.querySelector('select[aria-label="Display currency"]');
        el.value = ${JSON.stringify(id)};
        el.dispatchEvent(new Event('change', { bubbles:true }));
      })()`);
      await sleep(180);
      assert.equal(await js("localStorage.getItem('openvault.currency')"), id);
    };
    ipcMain.removeHandler('vault:exchangeRates');
    let offlineRates = true;
    ipcMain.handle('vault:exchangeRates', () => offlineRates ? undefined : ({
      at: Date.now() - 60000,
      data: { USD: 1, EUR: 0.8, GBP: 0.64, PLN: 3.2, RUB: 80, TRY: 40, CNY: 6.4, BRL: 4.8, CAD: 1.36 },
    }));
    await chooseCurrency('TRY');
    await check('Rate unavailable. Showing EUR.');
    offlineRates = false;
    await click('.setting:has(.currency-select) button.link');
    await check('1 EUR = 50.0000 TRY');
    await check('Steam uses USD');
    await chooseCurrency('USD');
    await check('1 EUR = 1.2500 USD');
    await chooseCurrency('GBP');
    await check('1 EUR = 0.8000 GBP');
    for (const [code, rate] of [['CAD', '1.7000'], ['BRL', '6.0000'], ['CNY', '8.0000']]) {
      await chooseCurrency(code);
      await check('1 EUR = ' + rate + ' ' + code);
    }
    await click('nav button:first-child');
    assert.equal(await js("document.querySelector('.hero-value').innerText"), 'CN¥137,092.00');
    await click('nav.lower button');
    await chooseCurrency('PLN');
    await check('1 EUR = 4.0000 PLN');
    await capture('currency-settings');
    await chooseCurrency('RUB');
    await click('nav button:first-child');
    assert.equal(await js("document.querySelector('.hero-value').innerText"), '₽1,713,650.00');
    win.setContentSize(1024,700);
    await capture('currency-compact');
    await click('nav.lower button');
    await chooseCurrency('EUR');
    win.setContentSize(1440,1270);
    await check(process.platform === 'win32' ? 'Start with Windows' : 'Start at login');
    const info = await js('window.vault.getUpdate()');
    assert.equal(info.status, 'disabled');
    await check('v' + info.version);
    const release = {
      ...info, status: 'available', next: '0.1.5',
      notes: 'Example release · Faster price history and improved storage search.',
    };
    await check('Official changelog');
    await click('nav button:first-child');
    web.send('vault:updates', release);
    await sleep(180);
    await check('Review update');
    await click('.update-notice .icon-btn');
    web.send('vault:updates', release);
    await sleep(180);
    assert.equal(await js("!!document.querySelector('.update-notice')"), false);
    release.next = '0.1.6';
    web.send('vault:updates', release);
    await sleep(180);
    await check('OpenSkinVault v' + release.next + ' is available.');
    await click('.update-notice .primary');
    await check('Download update');
    await check('Download updates automatically');
    assert.equal(await js("document.querySelector('.auto-download button').getAttribute('aria-checked')"), 'false');
    await click('.app-update summary');
    await check(release.notes);
    win.setContentSize(1280, 900);
    await capture('update-available');
    web.send('vault:updates', { ...release, status: 'downloading', percent: 42 });
    await sleep(150);
    await check('42%');
    web.send('vault:updates', { ...release, status: 'ready', notes: '<b>Plain text</b>' });
    await sleep(150);
    await check(process.platform === 'darwin' ? 'Open disk image' : 'Restart & install');
    await check('<b>Plain text</b>');
    await click('.app-update summary');
    win.setContentSize(1024, 700);
    await capture('updates');
    await click('nav button:first-child');
    web.send('vault:updates', { ...release, status: 'downloading', percent: 63 });
    await sleep(220);
    assert.equal(await js("document.querySelector('.update-notice progress').value"), 63);
    web.send('vault:updates', info);
    win.setContentSize(1440, 940);
    await click('header .primary');
    await check('Get Steam QR code');
    await click('dialog .icon-btn');
    await click('nav button:first-child');
    await click('.segments button:nth-child(3)');
    win.setContentSize(1024, 700);
    await capture('compact');
    const root = base ? path.resolve(base) : path.resolve(__dirname, '..');
    const { createHistory } = require(path.join(root, 'electron/history.cjs'));
    const { createSteam } = require(path.join(root, 'electron/steam.cjs'));
    const offline = createSteam({ dir: temp, emit: () => {}, load: () => null, save: () => {} });
    assert.equal(offline.resume(), false);
    offline.close();
    const data = createHistory({ dir: temp, fetch: () => assert.fail('Unexpected network request') });
    const account = { id: 'fixture', name: 'Test profile' };
    await web.removeInsertedCSS(freeze);
    const hold = await web.insertCSS('.welcome .brand.arriving { animation-play-state: paused !important }');
    web.send('vault:changed', {
      ...await js('window.vault.getState()'), status: 'connected',
      preparing: { name: account.name, read: 3, total: 10 },
    });
    await sleep(250);
    if (await js("matchMedia('(prefers-reduced-motion: no-preference)').matches")) {
      assert(await js(`(() => {
        const logo = document.querySelector('.welcome .brand');
        const animation = logo.getAnimations().find(a => a.animationName === 'vault-dock');
        animation.currentTime = animation.effect.getTiming().duration * .35;
        const rect = logo.getBoundingClientRect();
        const centered = Math.abs(rect.x + rect.width / 2 - innerWidth / 2) < 2 &&
          Math.abs(rect.y + rect.height / 2 - innerHeight / 2) < 2;
        const first = centered && !document.querySelector('.welcome-center');
        animation.finish();
        return first;
      })()`), 'OpenSkinVault appears alone in the center');
    }
    await web.removeInsertedCSS(hold);
    for (let i = 0; i < 25 && !await js("!!document.querySelector('.greeting')"); i++) {
      await frame(web);
      await sleep(100);
    }
    assert(await js(`(() => {
      const rect = document.querySelector('.welcome .brand').getBoundingClientRect();
      return rect.left < 60 && rect.top < 60 && rect.height <= 41;
    })()`), 'Brand moves to the top left before the greeting');
    await web.insertCSS(still);
    assert.equal(await js("document.querySelector('.greeting').textContent"), 'Welcome, Test profile');
    assert(await js("document.querySelector('.shell').inert"));
    await check('3 / 10');
    await capture('welcome');
    const units = [{ id: '100', name: 'New unit', count: 0, loaded: true, items: [] }];
    data.update({ account, units, items: [] });
    const live = { ...await js('window.vault.getState()'), account, units, status: 'connected', ...data.get(account.id) };
    assert.equal(live.history.total[0].value, 0);
    web.send('vault:changed', live);
    await waitForOverview();
    await check('New unit');
    const cached = { ...live, inventoryAt: Date.now() - 3 * 60000, inventoryMode: 'cached',
      prices: { Case: { value: 1.23, at: Date.now() } } };
    web.send('vault:changed', cached);
    await sleep(220);
    await check('Cached inventory');
    assert(await js("document.querySelector('.sync-times strong').innerText.includes('Cached inventory')"));
    assert(await js("!document.querySelector('header .actions button').disabled"));
    await capture('cached-inventory');
    web.send('vault:changed', { ...cached, inventoryMode: 'syncing' });
    await sleep(220);
    await check('Syncing with CS2…');
    web.send('vault:changed', live);
    await sleep(180);
    await click('nav.lower button');
    await click('.settings-tour');
    await check('Inventory & prices');
    await press('Escape');
    await check('Steam profiles');
    await click('nav button:first-child');
    await check('New unit');
    assert(await js("!document.querySelector('.demo-strip')"));
    await check('€0.00');
    const names = ['Prisma Case', 'Recoil Case', 'Dreams & Nightmares Case', 'Snakebite Case', 'Fracture Case'];
    const items = names.map((name, i) => ({ id: String(i + 1), name, marketName: name }));
    const prices = Object.fromEntries(names.slice(0, 4).map((name, i) => [
      name, { value: [1.32, 0.45, 1.65, 0.56][i], at: Date.now() - 120000 },
    ]));
    const priceSync = { waiting: names.slice(3), done: 3, unavailable: [], remainingMs: 4000 };
    const pricing = { ...live, items, prices, priceSync, units: [{ ...units[0], count: 1, items: [items[3]] }] };
    const mixed = {
      ...pricing,
      units: [{ ...units[0], count: 2, items: items.slice(3) }],
      estimates: {
        at: Date.now() - 100000, expires: Date.now() + 3600000,
        prices: { [names[3]]: 99, [names[4]]: 2.44 },
      },
    };
    web.send('vault:changed', { ...mixed, priceSync: { ...priceSync, nextAt: Date.now() + 8000 } });
    await sleep(220);
    const hero = () => js("document.querySelector('.hero-value').innerText.trim()");
    assert.equal(await hero(), '≈ €3.00');
    assert.equal(await js("document.querySelector('.unit-row .price-cell').innerText.trim()"), '≈ €3.00');
    await check('CSGO Trader');
    await check('2 pending');
    await check('Next check in');
    assert(await js("!document.querySelector('.welcome')"));
    web.send('vault:changed', {
      ...mixed, steamSource: 'hybrid',
      estimates: { ...mixed.estimates, fetched: Date.now() },
      priceSync: { ...priceSync, retryAt: Date.now() + 3600000, pauseReason: 'HTTP 429' },
    });
    await sleep(220);
    await check('Smart Hybrid');
    await check('of priced portfolio value confirmed by Steam');
    await check('HTTP 429');
    await check('Downloaded');
    // Hidden test windows do not receive native focus from the OS.
    await js("document.querySelector('.estimate-help').dispatchEvent(new FocusEvent('focusin', { bubbles: true }))");
    await sleep(100);
    await check('Each distinct market name counts once');
    await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
    await sleep(100);
    assert(await js("!document.querySelector('.estimate-tip')"));
    assert.equal(await hero(), '≈ €3.00');
    await capture('smart-hybrid');
    web.send('vault:changed', {
      ...mixed, steamSource: 'sales', priceSync: undefined,
      estimates: { ...mixed.estimates, fallback: { [names[4]]: '7d' } },
      history: {total:[{at:Date.now()-30*86400000-1000,value:100,priced:2,quantity:2}]},
    });
    await sleep(220);
    assert.equal(await hero(), '≈ €101.44');
    await check('Steam sales');
    await js("document.querySelector('.estimate-help').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))");
    await sleep(120);
    await check('past Steam sales');
    await capture('estimated-prices');
    await js("document.querySelector('.estimate-help').dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))");
    assert(await js("!document.querySelector('.price-progress') && !document.body.innerText.includes('Awaiting Steam prices')"));
    await click('.unit-row');
    await check('7d sales');
    await check('24h sales');
    await click('nav.lower button');
    assert.equal(await js("document.querySelector('select[aria-label=\"Steam price source\"]').value"), 'sales');
    await click('nav button:first-child');
    web.send('vault:changed', mixed);
    await sleep(200);
    await click('.unit-row');
    await check('≈ €2.44');
    await check('€0.56');
    win.setContentSize(1320, 900);
    await capture('bulk-prices');
    const markets = {
      csfloat: { ...mixed.estimates, prices: { [names[3]]: 0.41, [names[4]]: 1.65 } },
      buff163: { ...mixed.estimates, prices: { [names[4]]: 1.74 } },
      skinport: { ...mixed.estimates, prices: { [names[4]]: 1.85 } },
      csmoney: { ...mixed.estimates, prices: { [names[4]]: 1.92 } },
    };
    const series = value => [2,1].map(n=>({at:Date.now()-n*3600000,value:value+n/100,priced:2,quantity:2}));
    const marketHistory={csfloat:{total:series(2.06),'100':series(2.06)},buff163:{}};
    const highMarket = { ...mixed, markets: { ...markets,
      skinport: { ...markets.skinport, prices: { [names[4]]: 18.5 } },
    }, marketHistory, skinportSales: null, realisticHistory: { skinport: {
      // Synthetic month of quotes with a late spike, so the two series are distinguishable.
      total: [1.32, 1.53, 1.38, 1.42, 1.63, 1.72, 1.68, 1.81, 1.69, 1.88,
        1.90, 2.15, 2.30, 2.42, 2.18, 2.65, 2.52, 2.64, 2.45, 2.30,
        2.34, 2.22, 2.19, 2.02, 1.92, 1.88, 1.95, 1.86, 1.84, 1.83].map((value, i) => {
        const original = [7.6, 8.2, 8.1, 11.5, 10.1, 12.6, 14.5, 13.8, 15.9, 18.5][i - 20] ?? value;
        return { at: Date.now() - (29 - i) * 86400000 - 60000, value, original, priced: 1,
          quantity: 2, adjusted: original > value ? 1 : 0 };
      }),
    } } };
    web.send('vault:changed', highMarket);
    await sleep(220);
    await click('.inv-high-filter');
    assert.equal(await js("document.querySelectorAll('.item-row').length"), 1);
    assert(await js("document.querySelector('.inv-high').innerText.includes('Skinport')"));
    await js("document.querySelector('.item-row .price-cell .price-target').dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))");
    await sleep(120);
    await check('Original price');
    await capture('high-prices');
    await js("document.querySelector('.item-row .price-cell .price-target').dispatchEvent(new MouseEvent('mouseout',{bubbles:true}))");
    await click('.inv-high-filter');
    web.send('vault:changed', { ...mixed, markets, marketHistory });
    await sleep(220);
    const choose = async (label,id) => {
      await js(`(() => {const sel=document.querySelector('select[aria-label="${label}"]');sel.value='${id}';sel.dispatchEvent(new Event('change',{bubbles:true}))})()`);
      await sleep(150);
    };
    await click('nav.lower button');
    await choose('Primary market','csfloat');
    assert.equal(await js("localStorage.getItem('openvault.primaryMarket')"),'csfloat');
    await capture('primary-market');
    await click('nav button:first-child');
    assert.equal(await hero(),'€2.06');
    await click('.unit-row');
    assert.equal(await hero(),'€2.06');
    await js("document.querySelector('.item-row .price-cell .price-target').dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))");
    await sleep(150);
    const tip = await js("document.querySelector('[role=tooltip]')?.innerText");
    assert.ok(tip,'Price hover must show all markets');
    for (const text of ['Steam','CSFloat','BUFF163','Skinport','CS.MONEY','€2.44','€1.65','€1.74','€1.85','€1.92']) assert(tip.includes(text),text);
    await capture('market-hover');
    await js("document.querySelector('.item-row .price-cell .price-target').dispatchEvent(new MouseEvent('mouseout',{bubbles:true}))");
    await click('nav button:nth-child(4)');
    assert.equal(await hero(),'€2.06');
    // A legacy backup has no adjusted samples. Only original mode can draw its line.
    assert.equal(await js("document.querySelectorAll('svg[aria-label=\"Portfolio value over time\"]').length"),0);
    await click('.filterline .realistic-toggle');
    assert.equal(await js("document.querySelectorAll('svg[aria-label=\"Portfolio value over time\"]').length"),1);
    await click('.filterline .realistic-toggle');
    const pairedSeries = series(2.06).map(row => ({...row, original: row.value, adjusted: 0}));
    web.send('vault:changed', { ...mixed, markets, marketHistory,
      realisticHistory: {csfloat:{total:pairedSeries, '100':pairedSeries}} });
    await sleep(220);
    assert(await js("!!document.querySelector('.original-series')"));
    await choose('History market','buff163');
    await check('1 / 2 priced');
    assert((await hero()).includes('€1.74'));
    assert.equal(await js("document.querySelectorAll('svg[aria-label=\"Portfolio value over time\"]').length"),0);
    await choose('History market','steam');
    assert.equal(await hero(),'≈ €3.00');
    await click('nav button:first-child');
    assert.equal(await hero(),'€2.06');
    await click('nav.lower button');
    await choose('Primary market','steam');
    await click('nav button:nth-child(5)');
    const totals = () => js("Array.from(document.querySelectorAll('.market-totals b'), el => el.innerText)");
    assert.deepEqual(await totals(), ['≈ €3.00', '€2.06', '€1.74', '€1.85', '€1.92']);
    await check('1 / 2 priced');
    await capture('market-comparison');
    web.send('vault:changed', highMarket);
    await sleep(220);
    await click('.market-outliers summary');
    assert(await js("document.querySelector('.market-outliers tbody').innerText.includes('Skinport')"));
    await capture('price-impact');
    assert(await js("document.querySelector('.realistic-toggle').checked"));
    await sleep(600);
    assert.deepEqual(await totals(), ['≈ €3.00', '€2.06', '€1.74', '≈ €1.83', '€1.92']);
    await check('Sales unavailable. Using peer medians.');
    assert(await js("document.querySelector('.market-totals .market-adjustment').innerText.includes('€16.67')"));
    assert(await js("document.querySelector('.market-list .market-adjustment').innerText.includes('€18.50')"));
    await capture('realistic-valuation');
    await click('nav button:nth-child(4)');
    await choose('History market', 'skinport');
    assert.equal(await hero(), '≈ €1.83*'); // Only one of two items is priced on Skinport.
    assert(await js("!!document.querySelector('.original-series')"));
    await check('Original price');
    await capture('paired-history');
    await click('.filterline .realistic-toggle');
    assert.equal(await hero(), '€18.50*');
    assert(await js("!document.querySelector('.original-series')"));
    await click('nav button:nth-child(5)');
    assert(await js("!document.querySelector('.market-adjustment')"));
    assert(await js("!document.querySelector('.realistic-toggle').checked"));
    await click('.realistic-toggle');
    web.send('vault:changed', { ...mixed, markets, marketHistory });
    await sleep(220);
    assert(await js("!document.querySelector('.market-outliers')"));
    await click('.market-tools input');
    assert.deepEqual(await totals(), ['≈ €2.44', '€1.65', '€1.74', '€1.85', '€1.92']);
    await click('.market-list button');
    assert.equal(await js("document.querySelectorAll('.market-list tbody tr').length"), 1);
    await check('Fracture Case');
    win.setContentSize(1024, 700);
    await capture('market-compact');
    web.send('vault:changed', { ...mixed, markets: { ...markets, buff163: null } });
    await sleep(220);
    await check('Unavailable');
    assert.equal(await js("document.querySelector('.market-tools input').disabled"), true);
    await click('nav button:first-child');
    await click('.unit-row');
    const confirmedAt = Date.now();
    web.send('vault:prices', undefined, {
      account: account.id, name: names[4], quote: { value: 2.45, at: confirmedAt }, at: confirmedAt, balances: [],
    });
    await sleep(220);
    assert.equal(await hero(), '€3.01');
    assert.equal(await js("document.body.innerText.includes('≈')"), false);
    web.send('vault:changed', { ...mixed, estimates: { ...mixed.estimates, expires: Date.now() - 1 } });
    await sleep(220);
    assert.equal(await hero(), '—');
    await click('nav button:first-child');
    win.setContentSize(1024, 700);
    web.send('vault:changed', pricing);
    await sleep(220);
    assert(await js("!!document.querySelector('.unit-row .price-cell .spin')"));
    await click('.unit-row');
    await check('Price queued');
    await click('nav button:nth-child(3)');
    web.send('vault:prices', { ...priceSync, current: names[3] });
    await sleep(200);
    await check('Updating price…');
    await check('60%');
    await check('Under a minute left');
    assert.equal(await js("document.querySelector('.price-progress progress').value"), 3);
    assert.equal(await js("document.querySelectorAll('.item-row .price-cell .spin').length"), 2);
    assert.equal(await js("document.querySelector('.price-cell.fetching').innerText.trim()"), '€0.56');
    assert(await js("document.querySelector('aside').scrollHeight <= innerHeight"));
    await capture('price-progress-compact');
    win.setContentSize(1320, 900);
    await capture('price-progress');
    const retryAt = Date.now() + 90000;
    web.send('vault:changed', { ...pricing, retryAt, priceSync: { ...priceSync, retryAt, pauseReason: 'HTTP 429' } });
    await sleep(200);
    await check('Prices paused');
    await check('HTTP 429');
    assert.equal(await js("document.querySelectorAll('.price-cell .spin').length"), 0);
    web.send('vault:prices', { waiting: [names[4]], done: 4, unavailable: [], current: names[4] });
    await sleep(200);
    await check('Fetching price…');
    await check('80%');
    const at = Date.now();
    const delta = { account: account.id, at, name: names[4], quote: {value: 2.45, at}, balances: [{unit:'100',at,value:0.56}] };
    web.send('vault:prices', undefined, { ...delta, account: 'different-account' });
    await sleep(180);
    assert.equal(await js("document.body.innerText.includes('€2.45')"), false);
    web.send('vault:prices', undefined, delta);
    await sleep(200);
    await check('€2.45');
    assert.equal(await js("document.querySelectorAll('.price-progress, .price-cell .spin').length"), 0);
    web.send('vault:changed', { ...pricing, priceSync: { waiting: [], done: 0, unavailable: [names[4]] } });
    await sleep(200);
    await check('No price available');
    assert.equal(await js("document.querySelectorAll('.price-progress, .price-cell .spin').length"), 0);
    web.send('vault:changed', { ...live, status: 'paused' });
    await sleep(250);
    await check('History paused');
    // Exercise the real review UI with local fixtures and a cancelled final confirmation.
    ipcMain.removeHandler('vault:manage');
    ipcMain.removeHandler('vault:stopBatch');
    let stop, finishMoves, failMoves, moveRequests = 0;
    ipcMain.handle('vault:manage', (_event, owner, request) => {
      assert.equal(owner, account.id);
      assert.equal(request.type, 'batch');
      moveRequests++;
      web.send('vault:batch', 0, request.ids.length);
      return new Promise((resolve, reject) => {
        stop = () => resolve({ done: 0, message: 'Stopped test batch.' });
        finishMoves = () => resolve({ done: request.ids.length, message: 'Completed test batch.' });
        failMoves = () => reject(Error('Item location changed after 0 confirmed moves.'));
      });
    });
    ipcMain.handle('vault:stopBatch', () => stop());
    const tomorrow = Date.now() + 86400000;
    const copies = [
      { ...items[0], tradableAfter: Date.now() - 1000 },
      { ...items[0], id: '12', tradableAfter: tomorrow },
      { ...items[0], id: '13', tradableAfter: tomorrow + 3600000 },
      { ...items[1], tradableAfter: tomorrow },
      items[2],
    ];
    web.send('vault:changed', { ...live, items: copies, prices });
    await sleep(220);
    await click('nav button:nth-child(3)');
    await check('Trade locked · 3');
    await check('2 of 3 trade locked');
    await check('5 matching');
    await click('.item-row:has(.inv-lock) .inv-expand');
    assert.equal(await js("document.querySelectorAll('.inv-asset .inv-lock').length"), 2);
    await check('Trade locked until');
    await capture('trade-locks');
    await click('.inv-lock-filter');
    await check('3 matching');
    await check('2 of 2 trade locked');
    assert.equal(await js("document.querySelectorAll('.inv-asset').length"), 2);
    const sortInventory = (label) => click('.item-grid .sort[aria-label^="Sort by ' + label + '"]');
    const inventoryOrder = () => js("Array.from(document.querySelectorAll('.item-row .inv-expand'), b => b.ariaLabel.slice('Details for '.length))");
    await sortInventory('Quantity');
    assert.deepEqual(await inventoryOrder(), [names[0], names[1]]);
    await sortInventory('Quantity');
    assert.deepEqual(await inventoryOrder(), [names[1], names[0]]);
    await click('.inv-lock-filter');
    await click('.inv-expand[aria-expanded=true]');
    web.send('vault:changed', { ...live, items: [...copies, items[4]], prices });
    await sleep(180);
    await sortInventory('Unit price');
    assert.deepEqual(await inventoryOrder(), [names[2], names[0], names[1], names[4]]);
    await sortInventory('Unit price');
    assert.deepEqual(await inventoryOrder(), [names[1], names[0], names[2], names[4]]);
    await sortInventory('Market value');
    assert.deepEqual(await inventoryOrder(), [names[0], names[2], names[1], names[4]]);
    await sortInventory('Market value');
    assert.deepEqual(await inventoryOrder(), [names[1], names[2], names[0], names[4]]);
    const unpriced = Array.from({ length: 25 }, (_, i) => ({ id: String(2000 + i), name: 'Extra ' + i }));
    web.send('vault:changed', { ...live, items: [...unpriced, ...copies], prices });
    await sleep(180);
    await click('.pagination button[aria-label="Next page"]');
    await check('2 / 2');
    await sortInventory('Quantity');
    await check('1 / 2');
    assert.equal((await inventoryOrder())[0], names[0]);
    web.send('vault:changed', { ...live, items: [{ ...items[1], tradableAfter: Date.now() + 1300 }] });
    await sleep(200);
    await check('Trade locked · 1');
    for (let i = 0; i < 35 && await js("!!document.querySelector('.inv-lock')"); i++) await sleep(100);
    assert(await js("!document.querySelector('.inv-lock-filter, .inv-lock') && !!document.querySelector('.item-row')"));
    // Exercise the native view, but serve only offline HTML and never launch a browser.
    const links = [], externalUrls = [];
    const forSale = [
      ...copies.map(x => ({ ...x, multiSell: true })),
      {id:'198', name:'AK-47 | Redline (Field-Tested)', marketName:'AK-47 | Redline (Field-Tested)', float:0.1834},
    ];
    const { createMarketView } = require(path.join(root, 'electron/market-view.cjs'));
    let refreshes = 0, signIns = 0;
    const { EventEmitter: MarketEmitter } = require('node:events');
    const testClient = Object.assign(new MarketEmitter(), {
      steamID: { getSteamID64: () => account.id },
      logOn() { this.emit('loggedOn'); }, logOff() {}, gamesPlayed() {},
      webLogOn() {
        signIns++;
        this.emit('webSession', 'example', ['sessionid=example', 'steamLoginSecure=fixture%7C%7Cexample']);
      },
    });
    const offlineMarket = createSteam({
      dir: temp, emit() {}, load: () => 'example', save() {},
      makeClient: () => ({ user: testClient, gc: new MarketEmitter() }),
    });
    offlineMarket.resume();
    const installed = [], copiedPrices = [], lowestChecks = [];
    let replyLowest = () => ({});
    const marketFixture = createMarketView({
      clipboard: { writeText: value => copiedPrices.push(value) },
      win, WebContentsView: require('electron').WebContentsView,
      session: { fromPartition(...args) {
        const partition = require('electron').session.fromPartition(...args);
        assert(!partition.isPersistent());
        assert.notEqual(partition, web.session);
        partition.cookies.on('changed', (_event, cookie, _reason, removed) => {
          if (!removed && cookie.secure && cookie.hostOnly && cookie.session && cookie.domain === 'steamcommunity.com')
            installed.push([cookie.name, cookie.httpOnly]);
        });
        partition.protocol.handle('https', () => new Response('<title>Offline review</title>', {
          headers: { 'content-type': 'text/html' },
        }));
        return partition;
      } },
      state: () => ({ ...live, items: forSale }),
      signIn: offlineMarket.signInMarket,
      refresh: async () => { refreshes++; },
      shell: { openExternal: async url => { externalUrls.push(url); } },
    });
    for (const id of ['reviewListings','closeMarket','fitMarket','copyMarketPrice','listingPrice','cancelListingPrice'])
      ipcMain.removeHandler('vault:' + id);
    ipcMain.handle('vault:listingPrice', (_, owner, id, code) => {
      lowestChecks.push([owner, id, code]);
      return replyLowest(id);
    });
    ipcMain.handle('vault:cancelListingPrice', () => {});
    ipcMain.handle('vault:reviewListings', (_, owner, rows, target) => {
      links.push({owner, rows, target});
      return marketFixture.review(owner, rows, target);
    });
    ipcMain.handle('vault:closeMarket', () => marketFixture.close());
    ipcMain.handle('vault:fitMarket', (_, sidebar) => marketFixture.fit(sidebar));
    ipcMain.handle('vault:copyMarketPrice', (_, value, code) => marketFixture.copyPrice(value, code));
    web.send('vault:changed', {...live, account: {...account, walletCurrency: 'EUR'}, items:forSale, prices});
    await sleep(220);
    await click('nav.lower button');
    await chooseCurrency('PLN');
    assert.equal(await js(`document.querySelector('select[aria-label="Open Steam Market in"]').value`), 'embedded');
    await choose('Open Steam Market in','external');
    assert.equal(await js("localStorage.getItem('openvault.marketWindow')"), 'external');
    await click('nav button:nth-child(3)');
    await click('.item-grid.columns input');
    await click('.inv-selection .soft:last-child');
    await check('1 EUR = 4.0000 PLN');
    assert(await js("document.querySelector('.listing-dialog .steam-lowest-button').disabled"));
    assert.deepEqual(await js("Array.from(document.querySelectorAll('.listing-totals strong'), el => el.textContent.replace(/\\s/g,''))"),
      ['zł24.24', '−zł3.00', 'zł21.24']);
    await capture('currency-listings');
    await click('.listing-single button.soft');
    assert.equal(links[0].target, 'external');
    assert.equal(signIns, 0);
    assert.deepEqual(externalUrls, ['https://steamcommunity.com/my/inventory/#730_2_198']);
    links.length = 0;
    await js(`(() => {
      const el = document.querySelector('.listing-single input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '4,60');
      el.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    await sleep(150);
    assert.deepEqual(await js("Array.from(document.querySelectorAll('.listing-totals strong'), el => el.textContent.replace(/\\s/g,''))"),
      ['zł28.84', '−zł3.60', 'zł25.24']);
    await click('.listing-dialog .section-title .icon-btn');
    await click('nav.lower button');
    await chooseCurrency('EUR');
    await choose('Open Steam Market in','embedded');
    await click('nav button:nth-child(3)');
    await click('.item-grid.columns input');
    await click('.inv-selection .soft:last-child');
    await check('Open Steam MultiSell');
    await check('€6.06');
    await check('3 trade locked');
    await check('Individual items');
    const wallet = () => js("Array.from(document.querySelectorAll('.listing-totals strong'), el => el.textContent)");
    assert.deepEqual(await wallet(), ['€6.06','−€0.75','€5.31']);
    await check('5 of 6 priced');
    await check('€1.16');
    await check('€3.48');
    const setListingInput = async (selector, value) => {
      await js(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('input',{bubbles:true}));
      })()`);
      await sleep(100);
    };
    const setQty = n => setListingInput('.listing-grid input[type=number]', n);
    await setListingInput('.listing-single input', '57,50');
    assert.deepEqual(await wallet(), ['€63.56','−€8.25','€55.31']);
    await capture('steam-listings');
    await setListingInput('.listing-grid .listing-price input', '0.03');
    assert.deepEqual(await wallet(), ['€59.69','−€7.83','€51.86']);
    await click('.listing-grid .listing-price button');
    await click('.listing-single .listing-price button');
    await setQty(4);
    assert.deepEqual(await wallet(), ['—','—','—']);
    assert(await js("document.querySelector('.listing-summary button').disabled"));
    await setQty(2);
    assert.deepEqual(await wallet(), ['€4.74','−€0.59','€4.15']);
    assert.equal(links.length, 0);
    await click('.listing-summary button');
    assert.equal(links[0].owner, account.id);
    assert.deepEqual(links[0].rows.map(x => x.id), ['1','12','2','3']);
    assert.equal(links[0].target, 'embedded');
    const guest = () => win.contentView.children.find(v => v.webContents && v.webContents !== web);
    for (let i = 0; i < 40 && guest()?.webContents.getTitle() !== 'Offline review'; i++) await sleep(100);
    assert.equal(guest()?.webContents.getTitle(), 'Offline review');
    assert.deepEqual(installed, [['sessionid', false], ['steamLoginSecure', true]]);
    assert.equal(guest().getBounds().y, Math.ceil(await js("document.querySelector('.market-bar').getBoundingClientRect().bottom") * web.getZoomFactor()));
    assert.equal(await guest().webContents.executeJavaScript('!!(window.vault || window.require)'), false);
    assert.equal(new URL(guest().webContents.getURL()).pathname, '/market/multisell');
    assert.equal(guest().getBounds().width, Math.floor(await js("document.querySelector('.market-prices').getBoundingClientRect().left") * web.getZoomFactor()));
    assert.equal(await js("document.querySelectorAll('.market-price-row').length"), 3);
    assert.equal(await js("document.querySelector('.market-item span').textContent"), '×2');
    assert.equal(await js("document.querySelector('.market-price-footer strong').textContent"), '≈ €4.15');
    await click('.market-price-result button');
    assert.deepEqual(copiedPrices, ['1.32']);
    await check('Copied');
    const editMarket = value => setListingInput('.market-price-field input', value);
    const marketAmounts = () => js("Array.from(document.querySelectorAll('.market-price-footer > div'), row => row.lastElementChild.textContent)");
    await editMarket('0.001');
    assert(await js("document.querySelector('.market-price-result button').disabled"));
    assert(await js("!document.querySelector('.market-price-result .copied')"));
    assert(await js("Array.from(document.querySelectorAll('.market-price-row:first-child .market-step')).every(b => b.disabled)"));
    assert.deepEqual(await marketAmounts(), ['€2.10', '−€0.27', '≈ €1.83']);
    await check('You receive · subtotal');
    await editMarket('2,99');
    assert.deepEqual(await marketAmounts(), ['€8.08', '−€1.05', '≈ €7.03']);
    assert.deepEqual(await js("Array.from(document.querySelector('.market-line-totals').children, row => row.lastElementChild.textContent)"),
      ['−€0.78', '≈ €5.20']);
    const sidePrices = () => js("Array.from(document.querySelectorAll('.market-price-field input'), el => el.value)");
    await click('.market-step:last-child');
    assert.deepEqual(await sidePrices(), ['3,00', '0.45', '1.65']);
    assert.deepEqual(await marketAmounts(), ['€8.10', '−€1.05', '≈ €7.05']);
    await click('.market-step:first-child');
    assert.deepEqual(await sidePrices(), ['2,99', '0.45', '1.65']);
    await click('.market-prices .market-discount');
    assert.deepEqual(await sidePrices(), ['2,98', '0.44', '1.64']);
    await click('.market-price-result button');
    assert.deepEqual(copiedPrices, ['1.32', '2,98']);
    replyLowest = id => id === '1' ? { cents: 300 } : id === '2' ? { cents: 3 } : {};
    await click('.market-prices .steam-lowest-button');
    await waitForElement('.steam-lowest-status details');
    assert.deepEqual(lowestChecks, ['1','2','3'].map(id => [account.id, id, 'EUR']));
    assert.deepEqual(await sidePrices(), ['2,99', '0.44', '1.64']);
    await check('Updated 1 / 3');
    assert(!await js("document.querySelector('.market-price-result .copied')"));
    await capture('market-prices');
    replyLowest = () => ({ retryAt: Date.now() + 3600000 });
    await click('.market-prices .steam-lowest-button');
    await check('Steam paused');
    assert.equal(lowestChecks.length, 4);
    let releaseLowest;
    replyLowest = () => new Promise(resolve => { releaseLowest = resolve; });
    await click('.market-prices .steam-lowest-button');
    await check('Checking Steam');
    await click('.market-toggle');
    await click('.market-toggle');
    await check('Checking Steam');
    await click('.market-prices .steam-lowest-button');
    releaseLowest({ cents: 400 });
    await sleep(100);
    assert.deepEqual(await sidePrices(), ['2,99', '0.44', '1.64']);
    await click('.market-step:first-child');
    await click('.market-toggle');
    assert.equal(guest().getBounds().width, win.getContentSize()[0]);
    await click('.market-toggle');
    assert(guest().getBounds().width < win.getContentSize()[0]);
    assert.equal(await js("document.querySelector('.market-price-field input').value"), '2,98');
    assert.deepEqual(await marketAmounts(), ['€8.04', '−€1.04', '≈ €7.00']);
    await click('.market-bar .soft');
    assert.equal(refreshes, 1);
    assert.equal(await js("document.querySelector('.listing-grid .listing-price input').value"), '2,98');
    assert.deepEqual(await wallet(), ['€8.04','−€1.04','€7.00']);
    await setListingInput('.listing-single input', '57,50');
    await click('.listing-single button.soft');
    assert.equal(links[1].rows[0].id, '198');
    assert.equal(await js("document.querySelectorAll('.market-price-row').length"), 1);
    await click('.market-price-result button');
    assert.deepEqual(copiedPrices, ['1.32', '2,98', '57,50']);
    await editMarket('0.03');
    assert(await js("document.querySelector('.market-step:first-child').disabled"));
    assert(!await js("document.querySelector('.market-step:last-child').disabled"));
    await editMarket('');
    assert.deepEqual(await marketAmounts(), ['—', '—', '—']);
    await editMarket('1.15');
    assert.deepEqual(await marketAmounts(), ['€1.15', '−€0.15', '≈ €1.00']);
    web.send('vault:changed', {...live, account: {...account, walletCurrency: 'USD'}, items:forSale, prices});
    await waitForElement('.market-currency-warning');
    assert(await js("document.querySelector('.market-price-result button').disabled"));
    web.send('vault:changed', {...live, account: {...account, walletCurrency: 'JPY'}, items:forSale, prices});
    await sleep(180);
    await check('This wallet currency is not supported.');
    assert(await js("document.querySelector('.market-prices .steam-lowest-button').disabled"));
    await click('.market-bar .soft');
    assert.equal(refreshes, 2);
    assert.deepEqual(await wallet(), ['€9.19','−€1.19','€8.00']);
    await click('.listing-dialog .market-discount');
    assert.equal(await js("document.querySelector('.listing-single input').value"), '1.14');
    assert.equal(await js("document.querySelector('.listing-grid .listing-price input').value"), '2,97');
    assert.equal(externalUrls.length, 1);
    assert.equal(signIns, 1);
    // A refresh after returning from Steam removed a single and one of the two requested copies.
    const unsold = forSale.filter(x => x.id !== '1' && x.id !== '198');
    web.send('vault:changed', {...live, account: {...account, walletCurrency: 'EUR'}, items: unsold, prices});
    await waitForElement('.listing-dialog .listing-warning[role=alert]');
    assert(!await js("document.querySelector('.listing-single input')"));
    assert.equal(await js("document.querySelector('.listing-grid input[type=number]').value"), '1');
    assert.equal(await js("document.querySelector('.listing-grid .listing-price input').value"), '2,97');
    assert.equal((await wallet())[0], '€5.03');
    lowestChecks.length = 0;
    replyLowest = () => ({ cents: 110 });
    await click('.listing-dialog .steam-lowest-button');
    await waitForElement('.listing-dialog .steam-lowest-status:not(:has(.steam-lowest-current))');
    await check('Updated 3 / 3');
    assert.deepEqual(lowestChecks.map(row => row[1]), ['12', '2', '3']);
    await click('.listing-summary button');
    assert.deepEqual(links.at(-1).rows.map(x => x.id), ['12', '2', '3']);
    await click('.market-bar .soft');
    marketFixture.reset();
    offlineMarket.close();
    await click('.listing-dialog .section-title .icon-btn');
    await click('.inv-selection .link');
    const many = Array.from({length: 9}, (_, i) => ({
      id: String(800 + i), name: 'Group ' + i, marketName: 'Group ' + i, multiSell: true,
    }));
    const marketPrices = Object.fromEntries(many.map(x => [x.name, {value: 1.15, at: Date.now()-5000}]));
    web.send('vault:changed', {...live, items:many, prices:marketPrices});
    await sleep(200);
    await click('.item-grid.columns input');
    await click('.inv-selection .soft:last-child');
    assert.deepEqual(await wallet(), ['€10.35','−€1.35','€9.00']);
    await click('button[aria-label="Next batch"]');
    await setQty(0);
    await click('button[aria-label="Previous batch"]');
    assert.deepEqual(await wallet(), ['€9.20','−€1.20','€8.00']);
    await click('.listing-dialog .market-discount');
    assert.deepEqual(await wallet(), ['€9.12','−€1.20','€7.92']);
    await click('button[aria-label="Next batch"]');
    assert.equal(await js("document.querySelector('.listing-grid .listing-price input').value"), '1.15');
    await setQty(1);
    await click('.listing-dialog .market-discount');
    assert.equal(await js("document.querySelector('.listing-grid .listing-price input').value"), '1.14');
    await click('button[aria-label="Previous batch"]');
    assert.equal(await js("document.querySelector('.listing-grid .listing-price input').value"), '1.13');
    lowestChecks.length = 0;
    replyLowest = () => ({ cents: 110 });
    await click('.listing-dialog .steam-lowest-button');
    for (let i=0; i<30 && lowestChecks.length<9; i++) await sleep(100);
    assert.equal(lowestChecks.length, 9);
    await check('Updated 9 / 9');
    assert.equal(await js("document.querySelector('.listing-grid .listing-price input').value"), '1.09');
    // Live quote changes do not count as edits. Preserve a manual price and let a
    // quantity field briefly go blank while the first check is pending.
    await click('.listing-grid .listing-price button');
    replyLowest = () => new Promise(resolve => { releaseLowest = resolve; });
    await click('.listing-dialog .steam-lowest-button');
    await check('Checking Steam');
    await setQty('');
    await setQty(1);
    await setListingInput('.listing-grid:nth-child(2) .listing-price input', '1.71');
    web.send('vault:changed', {...live, items:many, prices:{...marketPrices, 'Group 0': {value: 1.22, at: Date.now()}}});
    await sleep(160);
    assert.equal(await js("document.querySelector('.listing-grid .listing-price input').value"), '1.22');
    replyLowest = () => ({ cents: 122 });
    releaseLowest({ cents: 131 });
    await waitForElement('.listing-dialog .steam-lowest-status details');
    await check('Updated 8 / 9');
    assert.equal(await js("document.querySelector('.listing-grid .listing-price input').value"), '1.30');
    assert.equal(await js("document.querySelector('.listing-grid:nth-child(2) .listing-price input').value"), '1.71');
    await click('.listing-dialog .section-title .icon-btn');
    await click('.inv-selection .link');
    web.send('vault:changed', {
      ...live,
      items: [
        { ...items[0], rarity: 'Alpha', collection: 'A' },
        { ...items[1], rarity: 'Beta', collection: 'B' },
      ],
    });
    await sleep(220);
    await choose('Filter by collection', 'A');
    await check('1 matching');
    web.send('vault:changed', { ...live, items: [{ ...items[1], rarity: 'Beta', collection: 'B' }] });
    await sleep(250);
    await check('1 matching');
    assert.equal(await js("document.querySelector('.inv-tools select').value"), '');
    await click('.item-row .inv-check');
    await click('.inv-selection .soft');
    await choose('Batch destination', '100');
    await click('.inv-dialog .primary');
    await check('Stop after this item');
    await click('.move-dialog .icon-btn');
    await click('nav button:first-child');
    await check('Overview');
    await click('.move-compact');
    await click('.move-dialog .soft');
    await check('Stopped test batch.');
    await check('Transfer stopped');
    await click('.move-result button');
    await click('nav button:nth-child(3)');
    web.send('vault:changed', { ...live, items: copies, prices });
    await sleep(220);
    async function backgroundMove() {
      await click('.columns .inv-check');
      await click('.inv-selection .soft');
      await choose('Batch destination', '100');
      await click('.inv-dialog .primary');
      await click('.move-dialog .primary');
      assert(await js("!document.querySelector('dialog[open]') && document.querySelector('.item-row button.soft').disabled"));
    }
    await backgroundMove();
    web.send('vault:batch', 2, copies.length);
    await click('nav button:nth-child(2)');
    await check('Storage units');
    assert.equal(await js("document.querySelector('.move-compact progress').value"), 2);
    await capture('move-background');
    await click('.move-compact');
    assert.equal(await js("document.querySelector('.move-dialog progress').value"), 2);
    await capture('move-progress');
    await js("document.querySelector('.move-dialog').dispatchEvent(new Event('cancel', { cancelable: true }))");
    await sleep(140);
    assert(await js("!!document.querySelector('.move-compact')"));
    assert.equal(moveRequests, 2);
    web.send('vault:batch', copies.length, copies.length);
    await sleep(140);
    await check('Refreshing inventory…');
    finishMoves();
    await waitForElement('.move-result');
    await check('Transfer complete');
    await check('Completed test batch.');
    await click('.move-result button');
    await click('nav button:nth-child(3)');
    await backgroundMove();
    failMoves();
    await waitForElement('.move-result');
    await check('Transfer interrupted');
    await check('Item location changed after 0 confirmed moves.');
    await click('.move-result button');
    assert.equal(moveRequests, 3);
    const fixture = {
      name: 'Sample',
      min: 0,
      max: 1,
      tier: 5,
      rarity: 'Covert',
      st: false,
      collection: 'Sample',
      pool: 'test',
    };
    const tradeItems = Array.from({ length: 5 }, (_, i) => ({
      id: String(300 + i),
      name: 'Sample',
      marketName: 'Sample',
      trade: { key: 'test', wear: i * 0.1, quality: 4, rarity: 6, st: false, extras: false },
    }));
    const confirmations = [];
    for (const channel of ['tradeCatalog', 'tradePrices', 'craft']) ipcMain.removeHandler('vault:' + channel);
    const catalogAt = Date.now();
    let revision = catalogAt,
      quoteRequests = 0;
    ipcMain.handle('vault:tradeCatalog', () => ({
      inputs: { test: fixture },
      pools: { test: [{ ...fixture, name: '★ Example', vanilla: true }] },
      at: catalogAt,
    }));
    ipcMain.handle('vault:tradePrices', () => {
      quoteRequests++;
      return {
        prices: { '★ Example': revision === catalogAt ? 44 : 49 },
        fetched: revision,
        at: catalogAt,
        expires: catalogAt + 60000,
      };
    });
    ipcMain.handle('vault:craft', (_event, owner, ids, version) => {
      confirmations.push([owner, ids, version]);
      return { cancelled: true };
    });
    const sendTradeState = () =>
      web.send('vault:changed', {
        ...live,
        items: tradeItems,
        estimates: { prices: {}, at: catalogAt, expires: catalogAt + 60000, fetched: revision },
        prices: { Sample: { at: catalogAt, value: 6 } },
      });
    sendTradeState();
    await sleep(220);
    await click('nav button:nth-child(6)');
    await click('.tu-views button:nth-child(2)');
    await waitForElement('.finder-load');
    await check('Load in builder');
    assert.equal(confirmations.length, 0);
    await click('.finder-load');
    await check('Covert contract');
    assert.equal(confirmations.length, 0);
    await click('.tu-fees input');
    await check('€44.00');
    await click('.tu-review');
    await click('dialog[open] input');
    revision++;
    sendTradeState();
    await sleep(350);
    await check('€49.00');
    assert.equal(quoteRequests, 3);
    assert(await js("document.querySelector('dialog[open] .tu-review').disabled"));
    await click('dialog[open] .tu-head button');
    await click('.tu-review');
    assert(await js("document.querySelector('dialog[open] .tu-review').disabled"));
    await click('dialog[open] input');
    assert.equal(confirmations.length, 0);
    await capture('trade-review');
    await click('dialog[open] .tu-review');
    await check('Cancelled. No contract sent.');
    assert.deepEqual(confirmations, [[account.id, tradeItems.map((x) => x.id), catalogAt]]);
    // The result may arrive before the item details. Match by asset ID, even with identical names.
    const reward = {
      id: '9007199254740993',
      name: 'MP5-SD | Picnic (Field-Tested)',
      rarity: 'Industrial Grade',
      rarityColor: '#5e98d9',
      float: 0.26123456789,
      image: './vault.svg',
    };
    ipcMain.removeHandler('vault:craft');
    ipcMain.handle('vault:craft', () => ({ id: reward.id, name: reward.name }));
    await click('.tu-review');
    await click('dialog[open] input');
    await click('dialog[open] .tu-review');
    await check('Trade-up confirmed');
    await check('Waiting for inventory');
    await check('#' + reward.id);
    web.send('vault:changed', { ...live, items: [{ ...reward, id: '32', float: 0.35 }, reward] });
    await sleep(250);
    await check(reward.name);
    await check(reward.rarity);
    await check('0.26123457');
    assert.equal(await js("document.querySelector('.tu-wear strong').title"), String(reward.float));
    assert(await js("document.querySelector('.tu-art img').naturalWidth > 0"));
    assert.equal(await js("getComputedStyle(document.querySelector('.tu-received b'), '::before').backgroundColor"), 'rgb(94, 152, 217)');
    assert(await js("getComputedStyle(document.querySelector('.tu-received h2')).color !== getComputedStyle(document.querySelector('.tu-confirmed')).color"));
    await capture('trade-result');
    await click('.tu-dismiss');
    assert(await js("!document.querySelector('.tu-receipt')"));
    const { confirmTrade } = require(path.join(root, 'electron/confirm.cjs'));
    const sampleNames = [
      'Nova | Antique',
      'P90 | Trigon',
      'AK-47 | Redline',
      'AUG | Chameleon',
      'AWP | Asiimov',
    ];
    for (const n of [10, 5]) {
      const lines = Array.from({ length: n }, (_, i) => ({
        id: String(80000000000 + i),
        name: sampleNames[i % 5] + ' (' + ['Field-Tested', 'Minimal Wear', 'Well-Worn'][i % 3] + ')',
        customized: i === 1,
        wear: [0.2468821, 0.1256197, 0.4122351][i % 3],
      }));
      const answer = confirmTrade(win, 'Demo account', lines);
      const child = win.getChildWindows()[0];
      const contents = child.webContents;
      await new Promise((resolve) => contents.once('did-finish-load', resolve));
      await sleep(450);
      const inspect = (code) => contents.executeJavaScript(code);
      assert.equal(await inspect("document.querySelectorAll('tbody tr').length"), n);
      assert.equal(
        await inspect("document.querySelector('#consume').textContent"),
        'Consume ' + n + ' items'
      );
      assert(
        await inspect(
          "document.body.scrollHeight<=innerHeight && document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth"
        )
      );
      assert(await inspect("typeof window.vault==='undefined'"));
      assert(
        await inspect(
          "document.querySelector('main').scrollHeight<=document.querySelector('main').clientHeight"
        )
      );
      await inspect("document.getElementById('consume').click()");
      await sleep(120);
      assert(!child.isDestroyed());
      fs.writeFileSync(path.join(folder, 'confirm-' + n + '.png'), (await frame(contents)).toPNG());
      if (n === 10) contents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
      else child.close();
      assert.equal(await answer, false);
      assert.equal(ipcMain.listenerCount('trade:answer'), 0);
    }
    const openResult = confirmTrade(
      win,
      'Demo account',
      [
        { id: '81230000001', name: 'Kilowatt Case', role: 'Container' },
        { id: '81230000002', name: 'Kilowatt Case Key', role: 'Key' },
      ],
      'open'
    );
    const popup = win.getChildWindows()[0];
    await new Promise((resolve) => popup.webContents.once('did-finish-load', resolve));
    await sleep(500);
    assert(
      await popup.webContents.executeJavaScript(
        "document.body.innerText.includes('Open permanently') && document.querySelectorAll('tbody tr').length===2"
      )
    );
    fs.writeFileSync(path.join(folder, 'confirm-container.png'), (await frame(popup.webContents)).toPNG());
    popup.close();
    assert.equal(await openResult, false);
    for (const code of ['de', 'pl', 'pt-BR', 'ru', 'tr', 'zh-Hans']) {
      const copy = require('../electron/locales/' + code + '.json');
      const contract = confirmTrade(win, 'Demo account', sampleNames.map((name, i) => ({
        id: String(80000000000 + i), name, customized: i === 1, wear: 0.1256197,
      })), 'craft', code);
      const child = win.getChildWindows()[0];
      const contents = child.webContents;
      await new Promise(resolve => contents.once('did-finish-load', resolve));
      for (let i = 0; i < 30 && await contents.executeJavaScript("document.querySelectorAll('tbody tr').length") !== 5; i++)
        await sleep(50);
      assert.equal(await contents.executeJavaScript('document.documentElement.lang'), code);
      assert.equal(await contents.executeJavaScript("document.querySelector('#consume').textContent"),
        copy['Consume {count} items'].replace('{count}', '5'));
      assert.equal(await contents.executeJavaScript("document.querySelector('tbody tr td:nth-child(2)').textContent"), sampleNames[0]);
      assert(await contents.executeJavaScript("document.body.scrollWidth <= innerWidth && document.body.scrollHeight <= innerHeight"));
      child.close();
      assert.equal(await contract, false);
    }
    data.close();
    console.log(
      'PASS offline bridge, welcome, tour, home, explicit demo, overview, ranges, unit view, transfer guard, search, inventory, history, settings, updates, Steam dialog, compact layout, price progress, countdown, cooldown, trade-ups, inventory management, batch cancellation and manual review'
    );
    app.quit();
  });
});
require(base ? path.join(path.resolve(base), 'electron/main.cjs') : '../electron/main.cjs');
