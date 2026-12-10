const { contextBridge, ipcRenderer } = require('electron');

// Preload of the "Network" popup (icon next to the work bag).
contextBridge.exposeInMainWorld('hadiLang', ipcRenderer.sendSync('i18n:lang'));
contextBridge.exposeInMainWorld('netapi', {
  onUpdate: (cb) => ipcRenderer.on('netpop-update', (_e, d) => cb(d)),
  act: (act) => ipcRenderer.invoke('netpop:act', act),
  resize: (h) => ipcRenderer.send('netpop:resize', h)
});
