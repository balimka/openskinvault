'use strict';
const { ipcRenderer } = require('electron');
ipcRenderer.once('trade:details', (_event, { account, lines, mode }) => {
  const byId = (id) => document.getElementById(id);
  const list = byId('skins');
  byId('account').textContent = account;
  byId('count').textContent = lines.length + ' skins';
  byId('consume').textContent = 'Consume ' + lines.length + ' items';
  if (mode === 'open') {
    document.title = 'Open container';
    document.querySelector('h1').textContent = 'Open container';
    byId('count').textContent = lines.length === 2 ? '1 container + 1 key' : '1 container';
    byId('consume').textContent = 'Open permanently';
    document.querySelector('section strong').textContent = 'This cannot be undone.';
    document.querySelector('section p').textContent =
      'Opening consumes the listed items for a random result. No purchase or rental will be requested. The result may be worth less.';
    document.querySelectorAll('th')[1].textContent = 'Item';
    document.querySelectorAll('th')[2].textContent = 'Type';
  }
  for (const [i, item] of lines.entries()) {
    const row = document.createElement('tr');
    const cell = (value) => {
      const el = document.createElement('td');
      el.textContent = value;
      row.append(el);
      return el;
    };
    cell(String(i + 1).padStart(2, '0'));
    const name = cell(item.name);
    if (item.customized) {
      const warning = document.createElement('span');
      warning.textContent = 'Customized';
      name.append(warning);
    }
    cell(mode === 'open' ? item.role : item.wear.toFixed(7));
    cell('#' + item.id);
    list.append(row);
  }
  let sent = false;
  function answer(event) {
    if (!event.isTrusted || sent) return;
    sent = true;
    ipcRenderer.send('trade:answer', event.currentTarget === byId('consume'));
  }
  for (const id of ['cancel', 'close', 'consume']) byId(id).addEventListener('click', answer);
  byId('cancel').focus();
});
