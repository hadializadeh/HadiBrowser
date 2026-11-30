const { contextBridge, ipcRenderer } = require('electron');

// Preload of the little suggestion list that drops down under the address bar.
contextBridge.exposeInMainWorld('hadiLang', ipcRenderer.sendSync('i18n:lang'));
contextBridge.exposeInMainWorld('sapi', {
  onData: (cb) => ipcRenderer.on('suggest-data', (_e, d) => cb(d)),
  pick: (index) => ipcRenderer.send('sg:pick', index)
});
