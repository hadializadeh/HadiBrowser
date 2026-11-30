const { contextBridge, ipcRenderer } = require('electron');

// Preload of the small toolbar page of an "open in popup" window.
contextBridge.exposeInMainWorld('hadiLang', ipcRenderer.sendSync('i18n:lang'));
contextBridge.exposeInMainWorld('pw', {
  back: () => ipcRenderer.send('pw:back'),
  forward: () => ipcRenderer.send('pw:forward'),
  reload: () => ipcRenderer.send('pw:reload'),
  toTab: () => ipcRenderer.send('pw:toTab'),
  close: () => ipcRenderer.send('pw:close'),
  onState: (cb) => ipcRenderer.on('pw-state', (_e, s) => cb(s))
});
