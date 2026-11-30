const { contextBridge, ipcRenderer } = require('electron');

// Preload of the small bookmark editor that drops down from the star / a bookmark-bar item.
contextBridge.exposeInMainWorld('hadiLang', ipcRenderer.sendSync('i18n:lang'));
contextBridge.exposeInMainWorld('popapi', {
  get: () => ipcRenderer.invoke('bp:get'),
  save: (d) => ipcRenderer.invoke('bp:save', d),
  remove: () => ipcRenderer.invoke('bp:remove'),
  close: () => ipcRenderer.invoke('bp:close'),
  onRefresh: (cb) => ipcRenderer.on('bp-refresh', () => cb())
});
