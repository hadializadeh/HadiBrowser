'use strict';
// Downloads: saves files into the chosen folder, keeps a list for the downloads page, and can hand
// downloads over to Free Download Manager (FDM) instead.
const { app, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const vault = require('./vault');

let ctx = null; // { cfg(), win(), onChange(), profileName(id) }
let file = '';
let items = []; // newest first
let nextId = 1;
const live = new Map(); // id -> DownloadItem
let lastPing = 0;
let saveTimer = null;

const RISKY = new Set(['.exe', '.msi', '.bat', '.cmd', '.com', '.scr', '.ps1', '.vbs', '.vbe', '.js', '.jse', '.jar', '.hta', '.lnk', '.reg', '.dll', '.msc', '.wsf']);

function init(c) {
  ctx = c;
  file = path.join(app.getPath('userData'), 'downloads.json');
  let plain = false;
  try {
    const r = vault.readText(file);
    plain = r.plain;
    const d = JSON.parse(r.text);
    items = Array.isArray(d) ? d : [];
  } catch {
    items = [];
    plain = false;
  }
  if (plain && items.length && vault.active()) persist(); // an old unencrypted file: store it encrypted now
  for (const i of items) i.seen = true; // finished in an earlier session: nothing new to announce
  nextId = items.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1;
}

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const keep = items.filter((i) => !live.has(i.id)).slice(0, 500);
      vault.writeText(file, JSON.stringify(keep));
    } catch {
      /* ignore */
    }
  }, 500);
}

const ping = (force) => {
  const n = Date.now();
  if (force || n - lastPing > 400) {
    lastPing = n;
    ctx.onChange();
  }
};

const safeName = (n) => String(n || 'download').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 180) || 'download';

function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let p = path.join(dir, name);
  for (let i = 1; fs.existsSync(p) && i < 1000; i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

function hostMatches(host, list) {
  return (list || []).some((d) => host === d || host.endsWith('.' + d));
}

function wantsFdm(url, total) {
  const f = ctx.cfg().fdm;
  if (!f || !f.enabled || !f.path || !fs.existsSync(f.path)) return false;
  if (!/^https?:\/\//i.test(url)) return false; // blob: / data: downloads can not be handed over
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (hostMatches(host, f.excludeSites)) return false;
  if (f.minMB > 0 && total > 0 && total < f.minMB * 1048576) return false;
  return true;
}

function launchFdm(url) {
  const child = spawn(ctx.cfg().fdm.path, ['--url', url], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

function attach(ses, profileId) {
  ses.on('will-download', (e, item) => {
    const chain = item.getURLChain();
    const url = (chain && chain[chain.length - 1]) || item.getURL();
    const cfg = ctx.cfg();
    const name = safeName(item.getFilename());

    if (wantsFdm(url, item.getTotalBytes())) {
      e.preventDefault(); // cancel the browser's own download
      launchFdm(url);
      items.unshift({ id: nextId++, filename: name, url, path: '', state: 'fdm', received: 0, total: 0, start: Date.now(), end: Date.now(), profile: profileId || null, seen: false });
      persist();
      ping(true);
      return;
    }

    const dir = cfg.downloads.dir && fs.existsSync(cfg.downloads.dir) ? cfg.downloads.dir : app.getPath('downloads');
    const rec = {
      id: nextId++, filename: name, url, path: '', state: 'progressing',
      received: 0, total: item.getTotalBytes(), start: Date.now(), end: 0, profile: profileId || null, seen: false
    };
    if (cfg.downloads.ask) {
      item.setSaveDialogOptions({ defaultPath: path.join(dir, name) });
    } else {
      rec.path = uniquePath(dir, name);
      item.setSavePath(rec.path);
    }
    live.set(rec.id, item);
    items.unshift(rec);

    item.on('updated', (_ev, state) => {
      rec.received = item.getReceivedBytes();
      rec.total = item.getTotalBytes();
      rec.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
      const sp = item.getSavePath();
      if (sp) rec.path = sp;
      ping(false);
    });
    item.once('done', (_ev, state) => {
      rec.state = state; // completed | cancelled | interrupted
      rec.end = Date.now();
      const sp = item.getSavePath();
      if (sp) {
        rec.path = sp;
        rec.filename = path.basename(sp);
      }
      rec.received = item.getReceivedBytes();
      live.delete(rec.id);
      persist();
      ping(true);
    });
    ping(true);
  });
}

const view = (r) => ({ ...r, exists: r.state === 'completed' && !!r.path && fs.existsSync(r.path), profileName: ctx.profileName(r.profile) });
const find = (id) => items.find((i) => i.id === id);

function list() {
  return items.slice(0, 300).map(view);
}
const activeCount = () => live.size;
// downloads that finished (or were handed to FDM) and that the user has not looked at yet
const unseenCount = () => items.filter((i) => !i.seen && (i.state === 'completed' || i.state === 'fdm')).length;
function markSeen() {
  let changed = false;
  for (const i of items) {
    if (!i.seen && i.state !== 'progressing' && i.state !== 'paused') {
      i.seen = true;
      changed = true;
    }
  }
  if (changed) ping(true);
}

function cancel(id) {
  const it = live.get(id);
  if (it) it.cancel();
}
function pause(id) {
  const it = live.get(id);
  if (it && !it.isPaused()) it.pause();
  ping(true);
}
function resume(id) {
  const it = live.get(id);
  if (it && it.canResume()) it.resume();
  ping(true);
}
function remove(id) {
  cancel(id);
  items = items.filter((i) => i.id !== id);
  persist();
  ping(true);
}
function clearFinished() {
  items = items.filter((i) => live.has(i.id));
  persist();
  ping(true);
}

async function open(id) {
  const r = find(id);
  if (!r || r.state !== 'completed' || !r.path || !fs.existsSync(r.path)) return false;
  if (RISKY.has(path.extname(r.path).toLowerCase())) {
    const win = ctx.win();
    const a = await dialog.showMessageBox(win || undefined, {
      type: 'warning', title: 'فایل اجرایی',
      message: `«${r.filename}» یک فایل اجرایی است و ممکن است برای کامپیوترت خطرناک باشد.`,
      detail: 'فقط اگر از منبعش مطمئنی اجرایش کن.',
      buttons: ['اجرا نکن', 'اجرا کن'], defaultId: 0, cancelId: 0, noLink: true
    });
    if (a.response !== 1) return false;
  }
  const err = await shell.openPath(r.path);
  return !err;
}
function show(id) {
  const r = find(id);
  if (r && r.path) shell.showItemInFolder(r.path);
}
function openDir() {
  const cfg = ctx.cfg();
  const dir = cfg.downloads.dir && fs.existsSync(cfg.downloads.dir) ? cfg.downloads.dir : app.getPath('downloads');
  shell.openPath(dir);
}

module.exports = { init, attach, list, activeCount, unseenCount, markSeen, cancel, pause, resume, remove, clearFinished, open, show, openDir, launchFdm };
