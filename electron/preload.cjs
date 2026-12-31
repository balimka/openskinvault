'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vault', {
  platform: process.platform,
  setLanguage: (language) => ipcRenderer.invoke('vault:language', language),
  getState: () => ipcRenderer.invoke('vault:state'),
  openSupport: (id) => ipcRenderer.invoke('vault:support', id),
  onPrices(callback) {
    const handler = (_event, progress, patch) => callback(progress, patch);
    ipcRenderer.on('vault:prices', handler);
    return () => ipcRenderer.off('vault:prices', handler);
  },
  getUpdate: () => ipcRenderer.invoke('vault:updates:read'),
  setAutomaticDownloads: enabled => ipcRenderer.invoke('vault:updates:automatic', enabled),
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
  switchProfile: (owner, id) => ipcRenderer.invoke('vault:switchProfile', owner, id),
  forgetProfile: (id) => ipcRenderer.invoke('vault:forgetProfile', id),
  costs: (owner) => ipcRenderer.invoke('vault:costs', owner),
  saveCost: (owner, ids, micros) => ipcRenderer.invoke('vault:saveCost', owner, ids, micros),
  historyFile: (owner, restore) => ipcRenderer.invoke('vault:historyFile', owner, restore),
  refresh: () => ipcRenderer.invoke('vault:refresh'),
  exchangeRates: () => ipcRenderer.invoke('vault:exchangeRates'),

  prioritize: (names) => ipcRenderer.invoke('vault:prioritize', names),
  setSteamSource: (source) => ipcRenderer.invoke('vault:steamSource', source),
  changeAlert: (account, request) => ipcRenderer.invoke('vault:priceAlert', account, request),
  manage: (account, action) => ipcRenderer.invoke('vault:manage', account, action),
  stopBatch: () => ipcRenderer.invoke('vault:stopBatch'),
  reviewListings: (owner, rows, target) => ipcRenderer.invoke('vault:reviewListings', owner, rows, target),
  listingPrice: (owner, id, code) => ipcRenderer.invoke('vault:listingPrice', owner, id, code),
  cancelListingPrice: () => ipcRenderer.invoke('vault:cancelListingPrice'),
  closeMarket: () => ipcRenderer.invoke('vault:closeMarket'),
  fitMarket: sidebar => ipcRenderer.invoke('vault:fitMarket', sidebar),
  copyMarketPrice: (value, currency) => ipcRenderer.invoke('vault:copyMarketPrice', value, currency),
  onMarketStatus(callback) {
    const handler = (_event, host, loading) => callback(host, loading);
    ipcRenderer.on('vault:marketStatus', handler);
    return () => ipcRenderer.off('vault:marketStatus', handler);
  },
  onBatch(callback) {
    const handler = (_event, done, total) => callback(done, total);
    ipcRenderer.on('vault:batch', handler);
    return () => ipcRenderer.off('vault:batch', handler);
  },
  saveCsv: (content) => ipcRenderer.invoke('vault:saveCsv', content),
  tradeCatalog: () => ipcRenderer.invoke('vault:tradeCatalog'),
  tradeHistory: (account, before) => ipcRenderer.invoke('vault:tradeHistory', account, before),
  tradePrices: (market, names, realistic) => ipcRenderer.invoke('vault:tradePrices', market, names, realistic),
  craft: (account, ids, catalogAt) => ipcRenderer.invoke('vault:craft', account, ids, catalogAt),
  move: (unit, item, direction) => ipcRenderer.invoke('vault:move', unit, item, direction),
  setStartup: (enabled) => ipcRenderer.invoke('vault:startup', enabled),
});
