'use strict';
// v55: the desktop programs of the cloud services (Proton Drive for sync, pCloud for other jobs).
// If the program is not running the browser starts it (and waits until its folder / drive shows up).
// The program is found from: the path chosen in Settings -> the usual install folders -> the Start Menu shortcuts.
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { shell } = require('electron');

const env = (n) => process.env[n] || '';
const join = (...a) => (a.every(Boolean) ? path.join(...a) : '');

const KINDS = {
  proton: {
    label: 'Proton Drive',
    shortcut: /proton\s*drive/i,
    exeName: /^proton\s*drive.*\.exe$/i,
    paths: () => [
      join(env('LOCALAPPDATA'), 'Programs', 'Proton Drive', 'ProtonDrive.exe'),
      join(env('LOCALAPPDATA'), 'Programs', 'Proton', 'Drive', 'ProtonDrive.exe'),
      join(env('LOCALAPPDATA'), 'Proton', 'Proton Drive', 'ProtonDrive.exe'),
      join(env('LOCALAPPDATA'), 'Proton Drive', 'ProtonDrive.exe'),
      join(env('ProgramFiles'), 'Proton', 'Drive', 'ProtonDrive.exe'),
      join(env('ProgramFiles'), 'Proton Drive', 'ProtonDrive.exe'),
      join(env('ProgramFiles(x86)'), 'Proton', 'Drive', 'ProtonDrive.exe')
    ]
  },
  pcloud: {
    label: 'pCloud Drive',
    shortcut: /pcloud/i,
    exeName: /^pcloud\.exe$/i,
    paths: () => [
      join(env('ProgramFiles'), 'pCloud Drive', 'pCloud.exe'),
      join(env('ProgramFiles(x86)'), 'pCloud Drive', 'pCloud.exe'),
      join(env('LOCALAPPDATA'), 'pCloud', 'pCloud.exe'),
      join(env('LOCALAPPDATA'), 'Programs', 'pCloud Drive', 'pCloud.exe')
    ]
  }
};

const isFile = (p) => {
  try { return !!p && fs.statSync(p).isFile(); } catch { return false; }
};

// Start Menu shortcuts (.lnk) whose name matches; their target is the program
function fromShortcuts(kind) {
  const roots = [join(env('APPDATA'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'), join(env('ProgramData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')];
  const found = [];
  const walk = (dir, depth) => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of list) {
      const full = path.join(dir, d.name);
      if (d.isDirectory()) {
        if (depth < 2) walk(full, depth + 1);
      } else if (/\.lnk$/i.test(d.name) && kind.shortcut.test(d.name) && !/uninstall|حذف/i.test(d.name)) {
        try {
          const t = shell.readShortcutLink(full).target;
          if (isFile(t)) found.push(t);
        } catch { /* broken shortcut */ }
      }
    }
  };
  for (const r of roots) walk(r, 0);
  return found;
}

// the program to start: the chosen path first, then the usual places, then the Start Menu
function findExe(id, chosen) {
  const k = KINDS[id];
  if (!k || process.platform !== 'win32') return '';
  if (isFile(chosen)) return chosen;
  for (const p of k.paths()) if (isFile(p)) return p;
  const s = fromShortcuts(k);
  return s.find((p) => k.exeName.test(path.basename(p))) || s[0] || '';
}

function isRunning(exe) {
  return new Promise((resolve) => {
    if (!exe) return resolve(false);
    const name = path.basename(exe);
    try {
      cp.execFile('tasklist', ['/FI', 'IMAGENAME eq ' + name, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 8000 }, (err, out) => {
        resolve(!err && String(out || '').toLowerCase().includes('"' + name.toLowerCase() + '"'));
      });
    } catch {
      resolve(false);
    }
  });
}

function start(exe) {
  try {
    const c = cp.spawn(exe, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) });
    c.on('error', () => {});
    c.unref();
    return true;
  } catch {
    return false;
  }
}

// start the program if it is installed and not running. -> { found, running, launched, exe }
async function ensure(id, entry) {
  const exe = findExe(id, entry && entry.exe);
  if (!exe) return { found: false, running: false, launched: false, exe: '' };
  if (await isRunning(exe)) return { found: true, running: true, launched: false, exe };
  const ok = start(exe);
  return { found: true, running: ok, launched: ok, exe };
}

async function status(id, entry) {
  const exe = findExe(id, entry && entry.exe);
  return { id, label: KINDS[id].label, exe, found: !!exe, running: exe ? await isRunning(exe) : false };
}

// wait until a folder exists (the cloud program mounts / creates it a few seconds after it starts)
async function waitFor(dir, ms) {
  const end = Date.now() + ms;
  for (;;) {
    try { if (dir && fs.existsSync(dir)) return true; } catch { /* keep waiting */ }
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// folders where Proton Drive may keep its files (only those that exist are returned)
function protonFolders(home) {
  const list = [path.join(home, 'Proton Drive'), path.join(home, 'ProtonDrive'), path.join(home, 'Proton Drive', 'My files'), path.join(home, 'Documents', 'Proton Drive')];
  return list.filter((p) => {
    try { return fs.statSync(p).isDirectory(); } catch { return false; }
  });
}

module.exports = { KINDS, findExe, isRunning, ensure, status, waitFor, protonFolders };
