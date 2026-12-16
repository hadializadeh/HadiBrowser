'use strict';
// Downloads: saves files into the chosen folder, keeps a list for the downloads page, and hands big files over to the
// built-in Downloader app (many connections, resume) when that is switched on (ctx.takeOver).
const { app, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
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

function attach(ses, profileId) {
  ses.on('will-download', (e, item, wc) => {
    const chain = item.getURLChain();
    const url = (chain && chain[chain.length - 1]) || item.getURL();
    const cfg = ctx.cfg();
    const name = safeName(item.getFilename());

    let referer = '';
    try {
      if (wc && !wc.isDestroyed()) referer = wc.getURL();
    } catch {
      /* none */
    }
    if (ctx.takeOver && ctx.takeOver({ url, name, size: item.getTotalBytes(), referer, profile: profileId || null })) {
      e.preventDefault(); // cancel the browser's own download: the Downloader has it now
      items.unshift({ id: nextId++, filename: name, url, path: '', state: 'downloader', received: 0, total: 0, start: Date.now(), end: Date.now(), profile: profileId || null, seen: false });
      persist();
      ping(true);
      return;
    }

    const pref = (cfg.downloader && cfg.downloader.dir) || cfg.downloads.dir; // v49: the Downloader's folder
    const dir = pref && fs.existsSync(pref) ? pref : app.getPath('downloads');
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

    let spT = Date.now();
    let spB = 0;
    item.on('updated', (_ev, state) => {
      rec.received = item.getReceivedBytes();
      const nowT = Date.now();
      if (nowT - spT >= 1000) {
        rec.speed = Math.max(0, ((rec.received - spB) * 1000) / (nowT - spT));
        spT = nowT;
        spB = rec.received;
      }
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
      rec.speed = 0;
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
  // v85: a finished download whose file was deleted from its folder is dropped from the list
  const gone = (r) => r.state === 'completed' && !!r.path && !fs.existsSync(r.path);
  if (items.some(gone)) { for (let i = items.length - 1; i >= 0; i--) if (gone(items[i])) items.splice(i, 1); persist(); }
  return items.slice(0, 300).map(view);
}
const activeCount = () => live.size;
// v88: the browser's own downloads (blob: links, a link the Downloader gave back ...) in the shape of a Downloader job, so they show in the same list
// ('downloader' records only point at a Downloader job that is already in that list)
function jobViews() {
  const gone = (r) => r.state === 'completed' && !!r.path && !fs.existsSync(r.path);
  return items
    .filter((r) => r.state !== 'downloader' && r.state !== 'fdm' && !gone(r))
    .slice(0, 300)
    .map((r) => {
      const st = r.state === 'progressing' ? 'downloading' : r.state === 'completed' || r.state === 'paused' ? r.state : 'error';
      const total = r.total > 0 ? r.total : 0;
      return {
        id: 'n' + r.id, native: true, url: r.url, name: r.filename, path: r.path, dir: r.path ? path.dirname(r.path) : '',
        size: total, received: r.received || 0, state: st, error: r.state === 'cancelled' ? 'لغو شد' : r.state === 'interrupted' ? 'قطع شد' : '',
        ranges: true, conns: 1, added: r.start, finished: r.end || 0, speed: st === 'downloading' ? r.speed || 0 : 0,
        eta: st === 'downloading' && r.speed > 1 && total > r.received ? Math.round((total - r.received) / r.speed) : 0,
        segs: total ? [{ s: 0, e: total - 1, pos: r.received || 0 }] : [],
        exists: r.state === 'completed' && !!r.path && fs.existsSync(r.path)
      };
    });
}
// downloads that finished (or were handed to the Downloader) and that the user has not looked at yet
const unseenCount = () => items.filter((i) => !i.seen && (i.state === 'completed' || i.state === 'downloader')).length;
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
function remove(id, deleteFile) {
  const r = find(id);
  cancel(id);
  if (deleteFile && r && r.state === 'completed' && r.path) {
    try {
      fs.unlinkSync(r.path);
    } catch {
      /* in use or already gone */
    }
  }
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
  const pref = (cfg.downloader && cfg.downloader.dir) || cfg.downloads.dir; // v49: the Downloader's folder
    const dir = pref && fs.existsSync(pref) ? pref : app.getPath('downloads');
  shell.openPath(dir);
}

module.exports = { init, attach, find, jobViews, list, activeCount, unseenCount, markSeen, cancel, pause, resume, remove, clearFinished, open, show, openDir };
