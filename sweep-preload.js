const { contextBridge, ipcRenderer } = require('electron');

// Preload of the "broom" popup (icon next to the star): what the open site keeps in the browser, and the button that removes all of it.
contextBridge.exposeInMainWorld('hadiLang', ipcRenderer.sendSync('i18n:lang'));
contextBridge.exposeInMainWorld('sweepapi', {
  onInfo: (cb) => ipcRenderer.on('sweep-info', (_e, d) => cb(d)),
  refresh: () => ipcRenderer.invoke('sweep:info'),
  clear: () => ipcRenderer.invoke('sweep:clear'),
  close: () => ipcRenderer.send('sweep:close'),
  resize: (h) => ipcRenderer.send('sweep:resize', h)
});
