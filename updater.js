'use strict';
// v42: automatic updates from GitHub Releases (electron-updater).
//  - checks a few seconds after start and every few hours; a failed check is silent
//  - when a newer version exists a small popup asks "update now?"; only the changed parts are downloaded (blockmap), never the whole Electron again
//  - works only in the installed (Setup) version; `npm start` and the portable build just say so
const { app, dialog } = require('electron');
let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null; // dependency missing (npm install not run)
}

let ctx = { win: () => null, log: () => {}, lang: () => 'fa', onChange: () => {} };
let state = { status: 'idle', version: '', percent: 0, transferred: 0, total: 0, speed: 0, error: '' };
let promptedFor = ''; // the version the popup was already shown for (once per start)
let manual = false;
let timer = null;

const S = {
  fa: {
    title: 'به‌روزرسانی HadiBrowser',
    avail: (v) => `نسخهٔ ${v} آمده است.\nمی‌خواهی همین حالا به‌روز شود؟ فقط تغییرها دانلود می‌شود.`,
    whats: 'چه چیزی تازه است:',
    now: 'به‌روزرسانی',
    later: 'بعداً',
    ready: (v) => `نسخهٔ ${v} دانلود شد.\nبرای نصب، مرورگر بسته و دوباره باز می‌شود (تب‌ها برمی‌گردند).`,
    restart: 'نصب و راه‌اندازی مجدد',
    onQuit: 'بعد از بستن مرورگر',
    none: 'HadiBrowser به‌روز است',
    dev: 'در حالت توسعه یا نسخهٔ Portable به‌روزرسانی خودکار فعال نیست؛ از نسخهٔ نصبی (Setup) استفاده کن.',
    fail: 'بررسی به‌روزرسانی انجام نشد (اتصال به GitHub برقرار نشد).'
  },
  en: {
    title: 'HadiBrowser update',
    avail: (v) => `Version ${v} is available.\nUpdate now? Only the changes are downloaded.`,
    whats: "What's new:",
    now: 'Update',
    later: 'Later',
    ready: (v) => `Version ${v} was downloaded.\nThe browser will close and open again to install it (your tabs come back).`,
    restart: 'Install and restart',
    onQuit: 'After I close the browser',
    none: 'HadiBrowser is up to date',
    dev: 'Automatic updates are off in development / portable mode. Use the installed (Setup) version.',
    fail: 'Could not check for updates (cannot reach GitHub).'
  }
};
const t = () => S[ctx.lang() === 'en' ? 'en' : 'fa'];

// release notes (from latest.yml / the GitHub release): plain text for the popup, short
function notesText(info) {
  let n = info && info.releaseNotes;
  if (Array.isArray(n)) n = n.map((x) => (x && x.note) || '').join('\n');
  n = String(n || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h\d|ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/^\s*#+\s*/gm, '').replace(/\*\*/g, '')
    .replace(/\n{3,}/g, '\n\n').trim();
  return n.length > 700 ? n.slice(0, 700).replace(/\s+\S*$/, '') + '…' : n;
}
function enabled() {
  return !!autoUpdater && app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR;
}
function set(next) {
  state = Object.assign({}, state, next);
  try { ctx.onChange(state); } catch { /* window gone */ }
}
function box(opts) {
  const w = ctx.win();
  const o = Object.assign({ type: 'info', title: t().title, noLink: true, defaultId: 0, cancelId: 1 }, opts);
  return w && !w.isDestroyed() ? dialog.showMessageBox(w, o) : dialog.showMessageBox(o);
}

function init(c) {
  ctx = Object.assign(ctx, c);
  if (!enabled()) return;
  autoUpdater.autoDownload = false; // we ask first
  autoUpdater.autoInstallOnAppQuit = true; // "later" = it installs when the browser is closed
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = { info: (m) => ctx.log('info', 'updater: ' + m), warn: (m) => ctx.log('warn', 'updater: ' + m), error: (m) => ctx.log('error', 'updater: ' + m), debug() {} };

  autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: '' }));
  autoUpdater.on('update-not-available', () => {
    set({ status: 'none' });
    if (manual) { manual = false; box({ message: t().none, buttons: ['OK'] }); }
  });
  autoUpdater.on('update-available', async (info) => {
    const v = String((info && info.version) || '');
    set({ status: 'available', version: v });
    const ask = manual || promptedFor !== v; // once per version per start; a manual check always asks
    manual = false;
    if (!ask) return;
    promptedFor = v;
    const notes = notesText(info);
    const r = await box({ message: t().avail(v), detail: notes ? t().whats + '\n' + notes : undefined, buttons: [t().now, t().later] });
    if (r.response === 0) download();
  });
  autoUpdater.on('download-progress', (p) => {
    const pct = Math.round((p && p.percent) || 0);
    // v55: bytes done / bytes to download (only the changed parts when blockmap works) and the speed, for the About page
    set({ status: 'downloading', percent: pct, transferred: Number((p && p.transferred) || 0), total: Number((p && p.total) || 0), speed: Number((p && p.bytesPerSecond) || 0) });
    const w = ctx.win();
    if (w && !w.isDestroyed()) w.setProgressBar(pct / 100);
  });
  autoUpdater.on('update-downloaded', async (info) => {
    const w = ctx.win();
    if (w && !w.isDestroyed()) w.setProgressBar(-1);
    const v = String((info && info.version) || state.version);
    set({ status: 'ready', version: v, percent: 100, transferred: state.total || state.transferred, speed: 0 });
    const r = await box({ message: t().ready(v), buttons: [t().restart, t().onQuit] });
    if (r.response === 0) autoUpdater.quitAndInstall(true, true);
  });
  autoUpdater.on('error', (e) => {
    const w = ctx.win();
    if (w && !w.isDestroyed()) w.setProgressBar(-1);
    set({ status: 'error', error: String((e && e.message) || e).slice(0, 300) });
    ctx.log('warn', 'updater error: ' + state.error);
    if (manual) { manual = false; box({ type: 'warning', message: t().fail, buttons: ['OK'] }); }
  });

  setTimeout(() => check(false), 20000); // not while the browser is still starting
  timer = setInterval(() => check(false), 4 * 60 * 60 * 1000);
  if (timer.unref) timer.unref();
}

function check(byUser) {
  if (!enabled()) {
    if (byUser) box({ message: t().dev, buttons: ['OK'] });
    return false;
  }
  if (state.status === 'checking' || state.status === 'downloading') return true;
  if (state.status === 'ready') { // already downloaded: just ask again
    if (byUser) box({ message: t().ready(state.version), buttons: [t().restart, t().onQuit] }).then((r) => { if (r.response === 0) autoUpdater.quitAndInstall(true, true); });
    return true;
  }
  manual = !!byUser;
  autoUpdater.checkForUpdates().catch((e) => {
    set({ status: 'error', error: String((e && e.message) || e).slice(0, 300) });
    if (manual) { manual = false; box({ type: 'warning', message: t().fail, buttons: ['OK'] }); }
  });
  return true;
}
function download() {
  if (!enabled()) return;
  set({ status: 'downloading', percent: 0, transferred: 0, total: 0, speed: 0 });
  autoUpdater.downloadUpdate().catch((e) => set({ status: 'error', error: String((e && e.message) || e).slice(0, 300) }));
}
const getState = () => Object.assign({ enabled: enabled() }, state);

module.exports = { init, check, getState };
