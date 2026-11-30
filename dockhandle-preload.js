const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dockApi', {
  onMode: (cb) => ipcRenderer.on('dock:mode', (_e, m) => cb(m)),
  start: () => ipcRenderer.send('dock:start'),
  end: () => ipcRenderer.send('dock:end'),
  menu: () => ipcRenderer.send('dock:menu'),
  reset: () => ipcRenderer.send('dock:reset')
});
