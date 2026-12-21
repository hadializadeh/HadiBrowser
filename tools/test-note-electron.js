'use strict';
// Real renderer smoke test (run: npx electron tools/test-note-electron.js).
const { app, protocol, session, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), assert = require('node:assert/strict');
const { createManager } = require('../notemgr');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'note-electron-'));
app.setPath('userData', tmp);
protocol.registerSchemesAsPrivileged([{ scheme: 'hadinote', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
let manager, win;
const timeout = setTimeout(() => { console.error('Note Electron smoke test timed out'); app.exit(1); }, 25000);
app.whenReady().then(async () => {
  manager = createManager({ userData: tmp, version: '92.9.0', documents: tmp, dialog, shell, window: () => win, openUpdates: () => {}, openLink: () => {} });
  manager.registerIPC(ipcMain);
  session.defaultSession.protocol.handle('hadinote', request => manager.handle(request));
  win = new BrowserWindow({ show: false, width: 1100, height: 800, webPreferences: { preload: path.join(__dirname, '..', 'tab-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  await win.loadURL('hadinote://app/');
  assert.match(win.webContents.getURL(), /\/settings\?first=1/);
  assert.equal(await win.webContents.executeJavaScript('typeof window.hnote'), 'object');
  assert.equal(await win.webContents.executeJavaScript('typeof window.api'), 'function');
  const result = await win.webContents.executeJavaScript(`(async () => {
    const s = await window.hnote.getSettings();
    const p = await api('POST', '/api/pages', {title:'Electron Note'});
    await api('PUT', '/api/pages/' + p.id, {content:'<p>Renderer test note</p>'});
    const blob = new Blob(['Electron test'], {type:'text/plain'});
    const generation = document.querySelector('meta[name="note-generation"]').content;
    const up = await fetch('/api/upload', {method:'POST',headers:{'X-Filename':'electron-test.txt','Content-Type':'text/plain','X-Note-Generation':generation},body:blob});
    const attached = await up.json();
    const text = await (await fetch(attached.url)).text();
    return {id:p.id,version:s.version,text,uploadStatus:up.status};
  })()`);
  assert.equal(result.version, '92.9.0'); assert.equal(result.uploadStatus, 200); assert.equal(result.text, 'Electron test');
  await win.loadURL('hadinote://app/page/' + result.id);
  assert.equal(await win.webContents.executeJavaScript("document.getElementById('content').textContent"), 'Renderer test note');
  await win.webContents.executeJavaScript("document.getElementById('btn-edit').click();document.getElementById('content').innerHTML='<p>Note updated</p>';document.getElementById('btn-save').click()");
  await new Promise(r => setTimeout(r, 500));
  await win.webContents.reload();
  await new Promise(r => setTimeout(r, 500));
  assert.match(await win.webContents.executeJavaScript("document.getElementById('content').textContent"), /Note updated/);
  console.log('PASS Electron renderer: protocol redirect, actual preload IPC, real fetch CRUD and Blob upload, editor save/reload.');
  // Outside Note there is no Note bridge.
  await win.loadURL('data:text/html,<title>Outside</title>');
  assert.equal(await win.webContents.executeJavaScript('typeof window.hnote'), 'undefined');
  console.log('PASS Note bridge isolation.');
}).catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  clearTimeout(timeout);
  if (win && !win.isDestroyed()) win.destroy();
  if (manager) await manager.shutdown();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  app.exit(process.exitCode || 0);
});
