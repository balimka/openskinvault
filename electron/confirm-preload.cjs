'use strict';
const { ipcRenderer } = require('electron');
ipcRenderer.once('trade:details', (_event, { account, lines, mode, language, copy }) => {
  const byId = (id) => document.getElementById(id);
  const list = byId('skins');
  // Use the same preferences without exposing any additional IPC to this window.
  try {
    const theme = localStorage.getItem('openvault.theme');
    if (theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches))
      document.documentElement.dataset.theme = 'dark';
  } catch {
    // Keep the default presentation when browser storage is disabled.
  }
  byId('account').textContent = account;
  document.documentElement.lang = language || 'en';
  document.title = copy.title;
  document.querySelector('h1').textContent = copy.title;
  document.querySelector('header small').textContent = copy.heading;
  byId('close').setAttribute('aria-label', copy.close);
  byId('count').textContent = copy.count;
  document.querySelector('.summary strong:last-of-type').textContent = copy.result;
  document.querySelector('main').setAttribute('aria-label', copy.list);
  const headings = document.querySelectorAll('th');
  headings[1].textContent = copy.item;
  headings[2].textContent = copy.type;
  headings[3].textContent = copy.id;
  document.querySelector('section strong').textContent = copy.warning;
  document.querySelector('section p').textContent = copy.details;
  byId('cancel').textContent = copy.cancel;
  byId('consume').textContent = copy.consume;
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
      warning.textContent = copy.customized;
      name.append(warning);
    }
    const role = item.role === 'Key' ? copy.key : copy.container;
    cell(mode === 'open' ? role : item.wear.toFixed(7));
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
