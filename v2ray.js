'use strict';
// Starts V2rayN (or any VPN client exe) together with the browser and waits until its local port is open.

const { execFile, spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');

function isRunning(exeName) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(false);
    execFile('tasklist', ['/FI', `IMAGENAME eq ${exeName}`, '/NH', '/FO', 'CSV'], { windowsHide: true }, (err, out) => {
      resolve(!err && String(out).toLowerCase().includes(exeName.toLowerCase()));
    });
  });
}

function launch(exePath) {
  const child = spawn(exePath, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exePath) });
  child.on('error', () => {});
  child.unref();
}

function portOpen(host, port) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port, timeout: 800 });
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('timeout', () => { s.destroy(); resolve(false); });
    s.once('error', () => resolve(false));
  });
}

async function waitPort(host, port, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await portOpen(host, port)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// -> { ok, started, error }
async function ensure(exePath) {
  if (!exePath || !fs.existsSync(exePath)) return { ok: false, started: false, error: 'فایل برنامه پیدا نشد' };
  if (await isRunning(path.basename(exePath))) return { ok: true, started: false };
  launch(exePath);
  return { ok: true, started: true };
}

module.exports = { ensure, waitPort, portOpen };
