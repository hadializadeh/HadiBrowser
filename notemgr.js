'use strict';
// Note is a built-in app. Its SQLite engine is lazy and runs inside Hadi Browser.
// Only this main-process bridge knows its temporary loopback token/port.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Store } = require('./note/lib/store');

const URL_BASE = 'hadinote://app';
const KEYS = Object.freeze({ dataDir: 'بانک اطلاعاتی', filesDir: 'فایل‌ها', backupDir: 'پشتیبان' });
const isOwn = value => {
  try {
    const u = new URL(value);
    return u.protocol === 'hadinote:' && u.hostname === 'app' && !u.port && !u.username && !u.password;
  } catch (_) { return false; }
};
const ownKey = k => Object.prototype.hasOwnProperty.call(KEYS, k);
const samePath = (a, b) => {
  const norm = x => {
    let p = path.resolve(x);
    try { p = fs.realpathSync(p); } catch (_) {}
    return process.platform === 'win32' ? p.toLowerCase() : p;
  };
  return norm(a) === norm(b);
};
const unique = () => Date.now() + '-' + crypto.randomBytes(5).toString('hex');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; font-src 'self'; connect-src 'self'; media-src 'self' blob: data:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const SH = { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' };
const json = (code, data) => new Response(JSON.stringify(data), { status: code, headers: { ...SH, 'Content-Type': 'application/json; charset=utf-8' } });

function createManager(options) {
  const { userData, version, documents, dialog, shell, window: getWindow, openUpdates, openLink } = options;
  const base = path.join(userData, 'Note');
  const defaults = { dataDir: path.join(base, 'data'), filesDir: path.join(base, 'File'), backupDir: path.join(base, 'backups') };
  const store = new Store(path.join(base, 'settings.json'), defaults);
  let firstRun = !store.exists, current = null, starting = null, busy = false, stopped = false, operation = null, closing = false;
  const activeWrites = new Set();

  const nativeBox = (o) => dialog.showMessageBox(getWindow(), { type: 'question', noLink: true, cancelId: o.buttons.length - 1, normalizeAccessKeys: false, ...o });
  const settings = () => ({ settings: store.all(), defaults: { ...defaults }, version, userData: base, firstRun });
  function pathValue(key) {
    if (!ownKey(key)) throw new Error('مسیر نامعتبر');
    return store.get(key);
  }
  // Always reuse the original database schema and attachments, regardless of the selected folder.
  async function makeEngine(paths, checkExternal = false) {
    const token = crypto.randomBytes(32).toString('hex'), generation = unique();
    for (const key of Object.keys(KEYS)) {
      if (typeof paths[key] !== 'string' || !path.isAbsolute(paths[key])) throw new Error('مسیر نامعتبر: ' + KEYS[key]);
      // Never silently recreate a user-selected folder/database after an external drive goes missing.
      if (checkExternal && !samePath(paths[key], defaults[key]) && !fs.existsSync(key === 'dataDir' ? path.join(paths[key], 'docs.db') : paths[key])) {
        throw new Error('مسیر انتخاب‌شده در دسترس نیست: ' + paths[key]);
      }
    }
    const srv = require('./note/server/server').createApp({ ...paths, siteTitle: 'Note', token, generation });
    const port = await srv.listen(0);
    return { srv, port, token, generation };
  }
  async function start() {
    if (stopped) throw new Error('Note is closing');
    if (current) return current;
    if (!starting) starting = makeEngine(store.all(), store.exists).then(engine => { current = engine; return engine; }).finally(() => { starting = null; });
    return starting;
  }
  async function closeCurrent() {
    if (starting) await starting.catch(() => {});
    if (current) { const e = current; current = null; await e.srv.close(); }
  }
  async function exclusive(fn) {
    if (busy || closing || stopped) throw new Error('عملیات دیگری در حال اجرا است؛ لطفاً صبر کنید.');
    busy = true;
    operation = (async () => {
      await Promise.allSettled([...activeWrites]);
      if (starting) await starting.catch(() => {});
      return fn();
    })();
    try { return await operation; }
    finally { busy = false; operation = null; }
  }

  // A bad/disconnected external path must not bring down the browser nor silently replace the database.
  // This small recovery page keeps all three folder choices available until the normal database can start.
  function recovery(err) {
    const rows = Object.keys(KEYS).map(k => `<section class="set-card" data-key="${k}"><h2>${KEYS[k]}</h2><p dir="ltr" class="set-path pathbox">${esc(pathValue(k))}</p><div class="set-actions"><button class="btn" data-act="choose">انتخاب شاخه…</button><button class="btn" data-act="reset">بازگشت به پیش‌فرض</button></div></section>`).join('');
    return new Response(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Note — تنظیمات</title><link rel="stylesheet" href="/recovery.css"></head><body><main class="doc-col settings" style="padding:24px"><h1>Note</h1><p class="note">دسترسی به مسیر داده‌ها ممکن نیست. مسیرها را بررسی کنید؛ هیچ بانکی خودکار جایگزین نشده است.</p><p class="note" dir="ltr">${esc(err.message || err)}</p>${rows}<p><button class="btn btn-primary" id="retry">تلاش دوباره</button></p><p id="message" class="note"></p></main><script src="/recovery.js"></script></body></html>`, { status: 200, headers: { ...SH, 'Content-Type': 'text/html; charset=utf-8' } });
  }

  async function handle(request) {
    if (!isOwn(request.url)) return json(403, { error: 'Forbidden' });
    const u = new URL(request.url), method = request.method.toUpperCase();
    const origin = request.headers.get('origin'), site = request.headers.get('sec-fetch-site');
    const mode = request.headers.get('sec-fetch-mode');
    if ((origin && origin !== URL_BASE) || (['cross-site', 'same-site'].includes(site) && mode !== 'navigate')) return json(403, { error: 'Forbidden' });
    if (!['GET', 'HEAD', 'POST', 'PUT', 'DELETE'].includes(method)) return json(405, { error: 'Method not allowed' });
    if (u.pathname === '/recovery.js' || u.pathname === '/recovery.css') {
      if (method !== 'GET' && method !== 'HEAD') return json(405, { error: 'Method not allowed' });
      const file = u.pathname === '/recovery.js' ? 'recovery.js' : 'theme.css';
      return new Response(method === 'HEAD' ? null : fs.readFileSync(path.join(__dirname, 'note/public', file)), { headers: { ...SH, 'Content-Type': file.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8' } });
    }
    const write = !['GET', 'HEAD'].includes(method);
    if (busy || closing) return json(503, { error: 'Note در حال تغییر مسیر یا انتقال اطلاعات است؛ دوباره تلاش کنید.' });
    async function forward() {
      let engine;
      try { engine = await start(); }
      catch (e) {
        if (write || u.pathname.startsWith('/api/')) return json(503, { error: e.message });
        if (u.pathname === '/recovery' || u.pathname === '/settings') return recovery(e);
        // Same stable origin, including an explicit recovery settings route which has the privileged settings bridge.
        if (u.pathname === '/' || /^\/page\/\d+$/.test(u.pathname)) return new Response(null, { status: 302, headers: { ...SH, Location: URL_BASE + '/recovery' } });
        return json(503, { error: 'Note unavailable' });
      }
      if (firstRun && method === 'GET' && u.pathname === '/' && !u.search) {
        return new Response(null, { status: 302, headers: { ...SH, Location: URL_BASE + '/settings?first=1' } });
      }
      if (u.pathname === '/recovery') return new Response(null, { status: 302, headers: { ...SH, Location: URL_BASE + '/settings' } });
      if (write && request.headers.get('x-note-generation') !== engine.generation) return json(409, { error: 'بانک اطلاعاتی تغییر کرده است؛ متن را حفظ کنید و صفحه را دوباره باز کنید.' });
      // Never forward a browser-provided cookie, host, origin or authorization to the private engine.
      const headers = new Headers({ Cookie: 'zd=' + engine.token });
      for (const h of ['content-type', 'x-filename', 'x-note-generation', 'range']) {
        const val = request.headers.get(h);
        if (val !== null) headers.set(h, val);
      }
      try {
        const res = await fetch('http://127.0.0.1:' + engine.port + u.pathname + u.search, {
          method, headers, redirect: 'error', ...(write && request.body ? { body: request.body, duplex: 'half' } : {})
        });
        const out = new Headers(SH);
        for (const h of ['content-type', 'content-length', 'content-disposition', 'content-range', 'accept-ranges']) {
          const val = res.headers.get(h); if (val !== null) out.set(h, val);
        }
        // Buffer only small JSON mutation results: the tracked write completes before a path change.
        const payload = method === 'HEAD' ? null : write ? await res.arrayBuffer() : res.body;
        return new Response(payload, { status: res.status, headers: out });
      } catch (e) { return json(503, { error: 'Note: ' + e.message }); }
    }
    const task = forward();
    if (write) { activeWrites.add(task); task.finally(() => activeWrites.delete(task)).catch(() => {}); }
    return task;
  }

  async function choosePath(key, target) {
    const cur = pathValue(key);
    if (samePath(cur, target)) return { changed: false };
    fs.mkdirSync(target, { recursive: true });
    let engine = current;
    if (!engine) { try { engine = await start(); } catch (_) { /* recovery: can choose an existing or empty folder without copying */ } }
    if (key === 'dataDir') {
      const dest = path.join(target, 'docs.db'), has = fs.existsSync(dest);
      const buttons = has
        ? ['استفاده از بانک موجود', ...(engine ? ['جایگزین با بانک فعلی'] : []), 'انصراف']
        : [...(engine ? ['کپی بانک فعلی'] : []), 'ساخت بانک خالی', 'انصراف'];
      const r = await nativeBox({ message: has ? 'در این شاخه یک بانک اطلاعاتی وجود دارد.' : 'این شاخه بانک اطلاعاتی ندارد.', detail: 'قبل از تغییر مسیر، ZargarDoc قدیمی و هر برنامه‌ای که از این بانک استفاده می‌کند را ببندید. بانک فعلی حذف نمی‌شود. در حالت جایگزینی، بانک مقصد نیز حفظ می‌شود.', buttons, defaultId: 0 });
      if (!buttons[r.response] || r.response === buttons.length - 1) return { changed: false };
      const copy = engine && (has ? r.response === 1 : r.response === 0);
      if (!has && !copy) {
        const blank = require('./note/server/lib/db').openDb(dest);
        blank.close();
      }
      if (copy) {
        const staged = path.join(target, 'docs-note-stage-' + unique() + '.db');
        engine.srv.snapshot(staged);
        let previous = null;
        try {
          if (has) {
            if (['-wal', '-shm', '-journal'].some(x => fs.existsSync(dest + x))) throw new Error('بانک مقصد در حال استفاده است؛ ابتدا برنامهٔ دیگر را ببندید.');
            previous = path.join(target, 'docs-before-replace-' + unique() + '.db');
            fs.renameSync(dest, previous);
          }
          fs.renameSync(staged, dest);
        } catch (e) {
          if (previous && !fs.existsSync(dest)) fs.renameSync(previous, dest);
          throw e;
        } finally { fs.rmSync(staged, { force: true }); }
      }
    } else if (key === 'filesDir') {
      const has = fs.readdirSync(target).length > 0, sourceExists = fs.existsSync(cur);
      const buttons = ['استفاده از این شاخه', ...(sourceExists ? ['کپی فایل‌های فعلی هم'] : []), 'انصراف'];
      const r = await nativeBox({ message: has ? 'این شاخه از قبل فایل دارد.' : 'این شاخه خالی است.', detail: 'در صورت کپی، فایل‌های هم‌نام مقصد جایگزین نمی‌شوند.', buttons, defaultId: 0 });
      if (!buttons[r.response] || r.response === buttons.length - 1) return { changed: false };
      if (sourceExists && r.response === 1) await fs.promises.cp(cur, target, { recursive: true, force: false, errorOnExist: false, dereference: false });
    }
    const nextPaths = { ...store.all(), [key]: target };
    // Verify the new paths before committing. If recovery still has another unavailable path, allow repairing it separately.
    let next = null;
    try { next = await makeEngine(nextPaths, true); }
    catch (e) { if (engine) throw e; }
    try { store.set({ [key]: target }); }
    catch (e) { if (next) await next.srv.close(); throw e; }
    if (current) await closeCurrent();
    current = next;
    firstRun = false;
    return { changed: true };
  }

  async function exportZip(opts, progress) {
    const engine = await start();
    const d = new Date(), p2 = n => String(n).padStart(2, '0');
    const name = `Note-${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}.zip`;
    const out = await dialog.showSaveDialog(getWindow(), { title: 'ذخیره‌ی خروجی', defaultPath: path.join(documents, name), filters: [{ name: 'ZIP', extensions: ['zip'] }] });
    if (out.canceled || !out.filePath) return { canceled: true };
    const transfer = require('./note/lib/transfer');
    const stage = path.join(path.dirname(out.filePath), '.note-export-' + unique() + '.zip');
    try {
      const res = await transfer.exportZip({ app: engine.srv, filesDir: pathValue('filesDir'), includeFiles: !!(opts && opts.includeFiles), outFile: stage, version, onProgress: b => progress({ bytes: b }) });
      // Do not overwrite an existing backup with a partial ZIP.
      fs.renameSync(stage, out.filePath);
      return { file: out.filePath, ...res };
    } finally { fs.rmSync(stage, { force: true }); }
  }

  async function importZip(progress) {
    const engine = await start(), transfer = require('./note/lib/transfer');
    const picked = await dialog.showOpenDialog(getWindow(), { title: 'انتخاب فایل ZIP', filters: [{ name: 'ZIP', extensions: ['zip'] }], properties: ['openFile'] });
    if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
    const info = await transfer.inspectZip(picked.filePaths[0]);
    let backup = null, old = null, stage = null, swapped = false;
    const db = path.join(pathValue('dataDir'), 'docs.db');
    try {
      const text = [info.tmpDb && `بانک اطلاعاتی با ${info.pages} صفحه؛ جایگزین بانک فعلی می‌شود و از بانک فعلی نسخهٔ پشتیبان گرفته می‌شود.`, info.files.length && `${info.files.length} فایل (فایل‌های هم‌نام موجود حفظ می‌شوند).`].filter(Boolean).join('\n');
      const r = await nativeBox({ type: 'warning', message: 'ورود اطلاعات از ZIP', detail: text, buttons: ['ورود اطلاعات', 'انصراف'], defaultId: 1 });
      if (r.response !== 0) return { canceled: true };
      if (info.tmpDb) {
        backup = engine.srv.backupNow('before-import-' + unique());
        stage = path.join(path.dirname(db), 'docs-note-stage-' + unique() + '.db');
        fs.copyFileSync(info.tmpDb, stage);
      }
      // Do not replace the database unless attachment extraction has succeeded.
      const f = await transfer.extractFiles(info, pathValue('filesDir'), (done, total) => progress({ done, total }));
      if (stage) {
        await closeCurrent();
        old = path.join(path.dirname(db), 'docs-before-import-' + unique() + '.db');
        // These must be closed and checkpointed before replacing the file.
        if (['-wal', '-shm', '-journal'].some(x => fs.existsSync(db + x))) throw new Error('بانک اطلاعاتی در حال استفاده است. برنامهٔ قدیمی را ببندید.');
        fs.renameSync(db, old);
        fs.renameSync(stage, db);
        swapped = true;
        await start();
      }
      return { pages: info.tmpDb ? info.pages : null, ...f, backup };
    } catch (e) {
      if (old && fs.existsSync(old)) {
        await closeCurrent();
        if (swapped && fs.existsSync(db)) fs.renameSync(db, path.join(path.dirname(db), 'docs-failed-import-' + unique() + '.db'));
        if (!fs.existsSync(db)) fs.renameSync(old, db);
      }
      if (!current) await start().catch(() => {});
      throw e;
    } finally {
      info.zip.close();
      if (stage) fs.rmSync(stage, { force: true });
      if (info.tmpDb) fs.rmSync(info.tmpDb, { force: true });
    }
  }

  function registerIPC(ipcMain) {
    function guard(e, settingsOnly) {
      const frame = e.senderFrame;
      if (!frame || frame.parent || !isOwn(frame.url)) throw new Error('Forbidden');
      if (settingsOnly && !['/settings', '/recovery'].includes(new URL(frame.url).pathname)) throw new Error('Forbidden');
    }
    function progress(e) { return p => { if (!e.sender.isDestroyed() && isOwn(e.sender.getURL())) e.sender.send('note:progress', p); }; }
    const on = (name, fn, settingsOnly = true) => ipcMain.handle('note:' + name, (e, ...a) => { guard(e, settingsOnly); return fn(e, ...a); });
    on('settings', () => {
      const result = settings();
      if (firstRun) { store.set({}); firstRun = false; }
      return result;
    });
    on('choosePath', (_e, key) => exclusive(async () => {
      const r = await dialog.showOpenDialog(getWindow(), { title: 'انتخاب شاخه برای ' + KEYS[key], defaultPath: pathValue(key), properties: ['openDirectory', 'createDirectory'] });
      return r.canceled || !r.filePaths[0] ? { changed: false } : choosePath(key, path.resolve(r.filePaths[0]));
    }));
    on('resetPath', (_e, key) => exclusive(() => { pathValue(key); return choosePath(key, defaults[key]); }));
    on('openPath', (_e, key) => { const p = pathValue(key); fs.mkdirSync(p, { recursive: true }); return shell.openPath(p); });
    on('export', (e, opts) => exclusive(() => exportZip(opts, progress(e))));
    on('import', e => exclusive(() => importZip(progress(e))));
    on('updates', () => openUpdates());
    on('link', (_e, value) => {
      const u = new URL(value);
      if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Invalid link');
      openLink(u.href);
    }, false);
  }
  return { handle, registerIPC, async shutdown() { closing = true; if (operation) await operation.catch(() => {}); stopped = true; await Promise.allSettled([...activeWrites]); await closeCurrent(); }, settings };
}

module.exports = { createManager, isOwn, URL_BASE };
