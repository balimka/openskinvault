'use strict';
const { ipcRenderer } = require('electron');
ipcRenderer.once('trade:details', (_event, { account, lines }) => {
  const byId = (id) => document.getElementById(id);
  const list = byId('skins');
  byId('account').textContent = account;
  byId('count').textContent = lines.length + ' skins';
  byId('consume').textContent = 'Consume ' + lines.length + ' items';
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
    cell(item.wear.toFixed(7));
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
