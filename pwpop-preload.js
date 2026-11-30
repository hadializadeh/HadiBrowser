const { contextBridge, ipcRenderer } = require('electron');

// Preload of the small "Save login" popup that drops down under the toolbar.
contextBridge.exposeInMainWorld('hadiLang', ipcRenderer.sendSync('i18n:lang'));
contextBridge.exposeInMainWorld('pwapi', {
  onShow: (cb) => ipcRenderer.on('pwpop-show', (_e, d) => cb(d)),
  act: (act, a, b) => ipcRenderer.invoke('pwpop:act', act, a, b),
  resize: (h) => ipcRenderer.send('pwpop:resize', h)
});
