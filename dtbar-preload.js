const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dtbarApi', {
  act: (a) => ipcRenderer.send('dtbar:act', a),
  onMode: (cb) => ipcRenderer.on('dtbar:mode', (_e, m) => cb(m))
});
