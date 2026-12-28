'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vault', {
  platform: process.platform,
  getState: () => ipcRenderer.invoke('vault:state'),
  openSupport: (id) => ipcRenderer.invoke('vault:support', id),
  onPrices(callback) {
    const handler = (_event, progress, patch) => callback(progress, patch);
    ipcRenderer.on('vault:prices', handler);
    return () => ipcRenderer.off('vault:prices', handler);
  },
  getUpdate: () => ipcRenderer.invoke('vault:updates:read'),
  checkUpdate: () => ipcRenderer.invoke('vault:updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('vault:updates:download'),
  installUpdate: () => ipcRenderer.invoke('vault:updates:install'),
  onUpdate(callback) {
    const handler = (_event, info) => callback(info);
    ipcRenderer.on('vault:updates', handler);
    return () => ipcRenderer.off('vault:updates', handler);
  },
  onState(callback) {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('vault:changed', handler);
    return () => {
      ipcRenderer.off('vault:changed', handler);
    };
  },
  login: (remember) => ipcRenderer.invoke('vault:login', remember),
  logout: () => ipcRenderer.invoke('vault:logout'),
  refresh: () => ipcRenderer.invoke('vault:refresh'),
  exchangeRates: () => ipcRenderer.invoke('vault:exchangeRates'),
  prioritize: (names) => ipcRenderer.invoke('vault:prioritize', names),
  setSteamSource: (source) => ipcRenderer.invoke('vault:steamSource', source),
  manage: (account, action) => ipcRenderer.invoke('vault:manage', account, action),
  stopBatch: () => ipcRenderer.invoke('vault:stopBatch'),
  reviewListings: (owner, rows) => ipcRenderer.invoke('vault:reviewListings', owner, rows),
  onBatch(callback) {
    const handler = (_event, done, total) => callback(done, total);
    ipcRenderer.on('vault:batch', handler);
    return () => ipcRenderer.off('vault:batch', handler);
  },
  saveCsv: (content) => ipcRenderer.invoke('vault:saveCsv', content),
  tradeCatalog: () => ipcRenderer.invoke('vault:tradeCatalog'),
  tradePrices: (market, names) => ipcRenderer.invoke('vault:tradePrices', market, names),
  craft: (account, ids, catalogAt) => ipcRenderer.invoke('vault:craft', account, ids, catalogAt),
  move: (unit, item, direction) => ipcRenderer.invoke('vault:move', unit, item, direction),
  setStartup: (enabled) => ipcRenderer.invoke('vault:startup', enabled),
});
