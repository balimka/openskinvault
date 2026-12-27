'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vault', {
  getState: () => ipcRenderer.invoke('vault:state'),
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
  move: (unit, item, direction) => ipcRenderer.invoke('vault:move', unit, item, direction),
  setStartup: (enabled) => ipcRenderer.invoke('vault:startup', enabled),
});
