'use strict';
// v52: Sync between computers (home / work) through a folder that a cloud program keeps in step
// (v58: pCloud). No server, no account in the browser:
// the browser only reads / writes files in <folder>/HadiBrowser-Sync/<part>.hsync, the cloud program moves them.
//
// Every part (settings, passwords, bookmarks, cookies ...) is its own file: gzip(JSON) -> AES-256-GCM.
// v57: the key now comes from a password that YOU choose (+ an optional Secret Key): scrypt 128 MB -> AES-256-GCM. The key is NOT in the
// program any more (the program is public on GitHub, so an in-program key protects nothing). Without the password the files are unreadable.
// Until the password is set the old built-in key is still used ("legacy"), and the settings page says it is not protected.
// A file <folder>/HadiBrowser-Sync/key.json holds the salt and a check value; a computer that sees it will never go back to the old key.
//
// How a part is synced (three-way, per part):
//   local changed since the last sync?  remote changed since the last sync?
//   - only local  -> send        - only remote -> receive (and remember)
//   - both        -> merge (lists are joined, other parts: the newer one stays); the merged result is received AND sent
//   - none        -> nothing
// "changed" is decided by a hash of the part's data that is remembered in <userData>/sync-state.json.
const crypto = require('crypto');
const strong = require('./strongkey');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const FORMAT = 'HadiSync';
const SECRET = 'HadiBrowser/sync/v52/3b8e6f0a-91c4-4d57-a2de-7c1f05b9e642';
const SUBDIR = 'HadiBrowser-Sync';
const LOG_MAX = 300;

let userData = '';
let getCfg = () => ({}); // () => cfg.sync
let saveCfg = () => {};
let cats = {}; // id -> { label, unit, get(), apply(data), merge?(local, remote), view?(data), count?(data), valid?(data), startOnly? }
let state = { cats: {}, log: [], lastRun: 0, lastOk: 0, lastError: '' };
let key = null;
let running = false;
let again = false;
let debounce = null;
let timer = null;
let onChange = () => {};
let keyV2 = null; // the key made from the password; null = not known on this computer
let loadKey = () => null; // () => Buffer|null   (main.js keeps it encrypted by Windows, on this computer only)
let storeKey = () => {}; // (Buffer|null) => void
let prot = { mode: 'legacy' }; // legacy | protected | locked, decided at the start of every run
let ensureDir = async () => false; // v55: starts pCloud and waits for the folder
let loadCreds = () => null; // v58: () => { password, secretKey } | null  (main.js keeps them encrypted by Windows, on this computer only)

const stateFile = () => path.join(userData, 'sync-state.json');
const legacyKey = () => key || (key = crypto.scryptSync(SECRET, 'hadisync-v1', 32, { N: 16384, r: 8, p: 1 }));
const getKey = () => (prot.mode === 'protected' && keyV2 ? keyV2 : legacyKey()); // for the hashes

function loadState() {
  try {
    const d = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    if (d && typeof d === 'object') state = { cats: d.cats || {}, log: Array.isArray(d.log) ? d.log : [], lastRun: d.lastRun || 0, lastOk: d.lastOk || 0, lastError: d.lastError || '' };
  } catch {
    /* first start */
  }
}
function saveState() {
  try {
    if (state.log.length > LOG_MAX) state.log.splice(0, state.log.length - LOG_MAX);
    fs.writeFileSync(stateFile(), JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

// ---- hashing: stable text of a value (keys sorted), HMAC so the hash tells nothing about the data
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
const hashOf = (id, data) => {
  const c = cats[id];
  const view = c && c.view ? c.view(data) : data;
  return crypto.createHmac('sha256', getKey()).update(stable(view)).digest('hex').slice(0, 32);
};

// ---- the encrypted container
function seal(obj, id) {
  const iv = crypto.randomBytes(12);
  const v2 = prot.mode === 'protected' && keyV2;
  const c = crypto.createCipheriv('aes-256-gcm', v2 ? keyV2 : legacyKey(), iv);
  if (v2) c.setAAD(Buffer.from('HadiSync2|' + id)); // the file belongs to this part: it cannot be swapped for another part
  const enc = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(obj), 'utf8'))), c.final()]);
  return { ...(v2 ? { enc: 2 } : {}), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: enc.toString('base64') };
}
function open(f, id) {
  const v2 = f.enc === 2;
  if (v2 && !keyV2) throw new Error('رمز همگام‌سازی روی این کامپیوتر وارد نشده');
  if (!v2 && prot.mode === 'protected') throw new Error('این فایل با رمز قدیمی (بدون پسورد) ساخته شده؛ نادیده گرفته شد');
  const d = crypto.createDecipheriv('aes-256-gcm', v2 ? keyV2 : legacyKey(), Buffer.from(f.iv, 'base64'));
  if (v2) d.setAAD(Buffer.from('HadiSync2|' + id));
  d.setAuthTag(Buffer.from(f.tag, 'base64'));
  const raw = Buffer.concat([d.update(Buffer.from(f.data, 'base64')), d.final()]);
  return JSON.parse(zlib.gunzipSync(raw).toString('utf8'));
}

const remoteDir = () => path.join(String(getCfg().dir || ''), SUBDIR);
const remoteFile = (id) => path.join(remoteDir(), id + '.hsync');

function readRemote(id) {
  const f = remoteFile(id);
  if (!fs.existsSync(f)) return null;
  let j;
  try {
    j = JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    throw new Error('فایل همگام‌سازی خوانده نشد (شاید هنوز کامل دانلود نشده)');
  }
  if (!j || j.format !== FORMAT || j.cat !== id) throw new Error('فایل همگام‌سازی معتبر نیست');
  return { hash: j.hash, updated: j.updated || 0, device: j.device || {}, raw: j };
}
function writeRemote(id, data, hash) {
  const c = getCfg();
  const body = JSON.stringify({ format: FORMAT, v: 1, cat: id, hash, updated: Date.now(), device: { id: c.deviceId, name: c.deviceName }, ...seal(data, id) });
  fs.mkdirSync(remoteDir(), { recursive: true });
  const f = remoteFile(id);
  try {
    fs.writeFileSync(f + '.tmp', body);
    fs.renameSync(f + '.tmp', f);
  } catch {
    fs.writeFileSync(f, body); // some cloud drives do not allow a rename
    try {
      fs.rmSync(f + '.tmp', { force: true });
    } catch {
      /* ignore */
    }
  }
}


// ---- the password: <folder>/HadiBrowser-Sync/key.json = { salt (+cost, +Secret Key flag), check (a sealed word) }
const keyFile = () => path.join(remoteDir(), 'key.json');
function sealCheck(k) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  c.setAAD(Buffer.from('HadiSyncKey'));
  const enc = Buffer.concat([c.update('hadisync-ok'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: enc.toString('base64') };
}
function checkOk(ki, k) {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(ki.check.iv, 'base64'));
    d.setAAD(Buffer.from('HadiSyncKey'));
    d.setAuthTag(Buffer.from(ki.check.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(ki.check.data, 'base64')), d.final()]).toString() === 'hadisync-ok';
  } catch {
    return false;
  }
}
function readKeyInfo() {
  let j;
  try {
    j = JSON.parse(fs.readFileSync(keyFile(), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new Error('فایل کلید همگام‌سازی خوانده نشد (شاید هنوز کامل دانلود نشده)');
  }
  if (!j || j.format !== 'HadiSyncKey' || j.v !== 2 || typeof j.salt !== 'string' || !j.check) throw new Error('فایل کلید همگام‌سازی معتبر نیست');
  return j;
}
// what is the state of the protection right now?  legacy = no password was ever set; protected = ok;
// locked = a password exists but this computer does not have it (or it was changed / the key file vanished): nothing is read or written then
function protection() {
  if (!keyV2) keyV2 = loadKey() || null;
  const ki = readKeyInfo();
  if (ki) {
    if (!keyV2) return { mode: 'locked', reason: 'needs-password', secretKey: !!(strong.parseSalt(Buffer.from(ki.salt, 'base64')).flags & 1) };
    if (!checkOk(ki, keyV2)) return { mode: 'locked', reason: 'key-changed', secretKey: !!(strong.parseSalt(Buffer.from(ki.salt, 'base64')).flags & 1) };
    return { mode: 'protected', secretKey: !!(strong.parseSalt(Buffer.from(ki.salt, 'base64')).flags & 1) };
  }
  if (keyV2) return { mode: 'locked', reason: 'key-missing' }; // never go back to the old built-in key
  return { mode: 'legacy' };
}
const LOCK_TEXT = {
  'needs-password': 'همگام‌سازی رمز دارد؛ پسورد آن را در تنظیمات ← همگام‌سازی وارد کن',
  'key-changed': 'رمز همگام‌سازی در کامپیوتر دیگری عوض شده؛ پسورد جدید را در تنظیمات وارد کن',
  'key-missing': 'فایل کلید (key.json) در پوشهٔ همگام‌سازی نیست؛ برای امنیت چیزی ارسال نمی‌شود'
};
function writeKeyInfo(saltBuf, k) {
  fs.mkdirSync(remoteDir(), { recursive: true });
  const body = JSON.stringify({ format: 'HadiSyncKey', v: 2, salt: saltBuf.toString('base64'), check: sealCheck(k) });
  const f = keyFile();
  try {
    fs.writeFileSync(f + '.tmp', body);
    fs.renameSync(f + '.tmp', f);
  } catch {
    fs.writeFileSync(f, body);
    try { fs.rmSync(f + '.tmp', { force: true }); } catch { /* ignore */ }
  }
}
// first time (or a new password): makes the key and the key file. Returns the Secret Key once, to be written down.
async function setPassword(password, useSecretKey) {
  const bad = strong.checkPassword(password);
  if (bad) throw new Error(bad);
  const cfg = getCfg();
  if (!cfg.dir || !fs.existsSync(cfg.dir)) throw new Error('پوشهٔ همگام‌سازی پیدا نشد');
  if (running) throw new Error('همگام‌سازی در حال اجراست؛ چند لحظه بعد دوباره امتحان کن');
  const cur = protection();
  if (cur.mode === 'locked') throw new Error('اول پسورد فعلی را وارد کن (یا کلید را فراموش کن)');
  const sk = useSecretKey === false ? null : strong.newSecretKey();
  const salt = strong.makeSalt(strong.LOGN, sk ? 1 : 0);
  const k = await strong.derive(password, salt, sk);
  fs.mkdirSync(remoteDir(), { recursive: true });
  writeKeyInfo(salt, k);
  keyV2 = k;
  storeKey(k);
  prot = { mode: 'protected' };
  state.lastError = '';
  saveState();
  schedule(1500); // everything is sent again, sealed with the new key
  return { secretKey: sk };
}
// another computer: the same password (+ Secret Key)
async function joinPassword(password, secretKey) {
  const cfg = getCfg();
  if (!cfg.dir || !fs.existsSync(cfg.dir)) throw new Error('پوشهٔ همگام‌سازی پیدا نشد');
  const ki = readKeyInfo();
  if (!ki) throw new Error('در این پوشه هنوز رمزی تنظیم نشده؛ اول در کامپیوتر اول «تنظیم رمز» را بزن');
  let k;
  try {
    k = await strong.derive(password, Buffer.from(ki.salt, 'base64'), secretKey);
  } catch (e) {
    if (e.code) throw e;
    throw new Error('پسورد یا Secret Key درست نیست');
  }
  if (!checkOk(ki, k)) throw new Error('پسورد یا Secret Key درست نیست');
  keyV2 = k;
  storeKey(k);
  prot = { mode: 'protected' };
  state.lastError = '';
  saveState();
  schedule(1500);
  return { ok: true };
}
// forget the key on THIS computer (the files in the folder stay protected)
function forgetKey() {
  keyV2 = null;
  storeKey(null);
  prot = protection();
}
function protectionView() {
  try {
    const p = protection();
    return { mode: p.mode, reason: p.reason || '', secretKey: !!p.secretKey, keyHere: !!keyV2 };
  } catch (e) {
    return { mode: 'error', reason: String((e && e.message) || e), keyHere: !!keyV2 };
  }
}

// a safety copy of what this computer had, before something received replaces it (the last 3 per part)
function keepCopy(id, data) {
  try {
    const dir = path.join(userData, 'sync-backup');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, id + '-' + Date.now() + '.hsync'), JSON.stringify({ format: FORMAT, v: 1, cat: id, ...seal(data, id) }));
    const mine = fs.readdirSync(dir).filter((x) => x.startsWith(id + '-')).sort();
    for (const old of mine.slice(0, -3)) fs.rmSync(path.join(dir, old), { force: true });
  } catch {
    /* ignore */
  }
}

function log(cat, action, note, extra) {
  const c = getCfg();
  state.log.push({ t: Date.now(), cat, action, note: note || '', device: (extra && extra.device) || c.deviceName || '', count: extra && extra.count !== undefined ? extra.count : undefined });
}

// ---- one part
async function syncCat(id, phase) {
  const c = cats[id];
  const st = state.cats[id] || (state.cats[id] = { local: '', remote: '', changedAt: 0 });
  const local = await c.get();
  if (local === null || local === undefined) return 'skip';
  const lh = hashOf(id, local);
  const remote = readRemote(id);
  const info = (d) => (c.count ? c.count(d) : undefined);
  const settle = (l, r) => {
    st.local = l;
    st.remote = r;
    st.pending = false;
  };

  if (!remote) {
    writeRemote(id, local, lh);
    settle(lh, lh);
    log(id, 'send', 'اولین ارسال', { count: info(local) });
    return 'send';
  }
  const localChanged = lh !== st.local;
  const remoteChanged = remote.hash !== st.remote;
  // when did this computer change the part? (0 = never synced before: then the other computer's data wins a conflict)
  if (localChanged && !st.pending) {
    st.changedAt = st.local ? Date.now() : 0;
    st.pending = true;
  }
  if (remote.hash === lh) {
    settle(lh, remote.hash);
    return 'none'; // already identical
  }
  if (!localChanged && !remoteChanged) return 'none';

  // the open tabs are only TAKEN when the browser starts; while it runs (and at exit) this computer's tabs are only SENT
  if (c.startOnly && phase !== 'start') {
    if (!localChanged) return 'none';
    writeRemote(id, local, lh);
    settle(lh, lh);
    log(id, 'send', '', { count: info(local) });
    return 'send';
  }
  const dev = { device: remote.device && remote.device.name };
  if (localChanged && !remoteChanged) {
    writeRemote(id, local, lh);
    settle(lh, lh);
    log(id, 'send', '', { count: info(local) });
    return 'send';
  }

  // something from the other computer has to be taken
  let rdata;
  try {
    rdata = open(remote.raw, id);
  } catch {
    throw new Error('فایل «' + c.label + '» خراب است یا با نسخهٔ دیگری ساخته شده');
  }
  if (c.valid && !c.valid(rdata)) throw new Error('محتوای «' + c.label + '» معتبر نیست؛ دست نخورد');

  if (!localChanged) {
    if (c.keepCopy !== false) keepCopy(id, local);
    await c.apply(rdata);
    settle(hashOf(id, await c.get()), remote.hash);
    log(id, 'receive', '', { ...dev, count: info(rdata) });
    return 'receive';
  }

  // both sides changed
  let result;
  let how;
  if (c.merge) {
    result = c.merge(local, rdata);
    how = 'ادغام شد';
  } else if (remote.updated > (st.changedAt || 0)) {
    result = rdata;
    how = 'نسخهٔ جدیدتر (کامپیوتر دیگر) ماند';
  } else {
    result = local;
    how = 'نسخهٔ جدیدتر (همین کامپیوتر) ماند';
  }
  if (c.keepCopy !== false) keepCopy(id, local);
  await c.apply(result);
  const after = await c.get();
  const ah = hashOf(id, after);
  writeRemote(id, after, ah);
  settle(ah, ah);
  log(id, 'merge', how, { ...dev, count: info(after) });
  return 'merge';
}

// v58: the password + Secret Key typed once on this computer are kept (encrypted by Windows). If the key itself is not known right now
// (first start after an update, key.bin lost) it is made again from them: nothing is asked twice.
async function autoUnlock() {
  if (keyV2) return;
  let ki;
  try { ki = readKeyInfo(); } catch { return; }
  if (!ki) return;
  let c = null;
  try { c = loadCreds(); } catch { c = null; }
  if (!c || !c.password) return;
  const sig = crypto.createHash('sha256').update(ki.salt + '\0' + c.password + '\0' + (c.secretKey || '')).digest('hex');
  if (sig === autoBad) return; // these exact words were already tried and were wrong: do not burn 128 MB of scrypt again every few seconds
  try {
    const k = await strong.derive(c.password, Buffer.from(ki.salt, 'base64'), c.secretKey);
    if (!checkOk(ki, k)) { autoBad = sig; return; }
    keyV2 = k;
    storeKey(k);
    prot = { mode: 'protected' };
  } catch { autoBad = sig; /* wrong or incomplete: stays locked, the settings page asks */ }
}
let autoBad = '';

async function run(reason, opts) {
  opts = opts || {};
  const cfg = getCfg();
  if (!cfg.enabled) return { ok: false, error: 'همگام‌سازی خاموش است' };
  if (running) {
    again = true;
    return { ok: false, busy: true };
  }
  // v55: the folder is missing (pCloud is not running): start it and wait a little. Not when the browser is closing.
  if (cfg.dir && !fs.existsSync(cfg.dir) && reason !== 'quit') {
    const wait = reason === 'start' ? 6000 : 45000;
    try { await ensureDir(cfg.dir, wait); } catch { /* handled below */ }
  }
  if (!cfg.dir || !fs.existsSync(cfg.dir)) {
    state.lastRun = Date.now();
    state.lastError = 'پوشهٔ همگام‌سازی پیدا نشد؛ برنامهٔ pCloud باز و وصل است؟';
    log('', 'error', state.lastError);
    saveState();
    onChange();
    return { ok: false, error: state.lastError };
  }
  await autoUnlock();
  try {
    prot = protection();
  } catch (e) {
    state.lastRun = Date.now();
    state.lastError = String((e && e.message) || e);
    log('', 'error', state.lastError);
    saveState();
    onChange();
    return { ok: false, error: state.lastError };
  }
  if (prot.mode === 'locked') {
    state.lastRun = Date.now();
    state.lastError = LOCK_TEXT[prot.reason] || 'همگام‌سازی قفل است';
    log('', 'error', state.lastError);
    saveState();
    onChange();
    return { ok: false, error: state.lastError, locked: true };
  }
  running = true;
  onChange();
  const phase = opts.phase || reason;
  let errors = 0;
  const done = { send: 0, receive: 0, merge: 0 };
  try {
    for (const id of Object.keys(cats)) {
      if (opts.only && !opts.only.includes(id)) continue;
      if (cfg.cats && cfg.cats[id] === false) continue;
      try {
        const r = await syncCat(id, phase);
        if (done[r] !== undefined) done[r]++;
      } catch (e) {
        errors++;
        log(id, 'error', String((e && e.message) || e));
      }
    }
    state.lastRun = Date.now();
    if (!errors) {
      state.lastOk = state.lastRun;
      state.lastError = '';
    } else {
      state.lastError = 'بعضی بخش‌ها همگام نشدند (تاریخچهٔ همگام‌سازی را ببین)';
    }
  } finally {
    running = false;
    saveState();
    onChange();
  }
  if (again) {
    again = false;
    schedule(5000);
  }
  return { ok: !errors, ...done, errors };
}

// a change was made: sync a little later (several changes in a row become one sync)
function schedule(ms) {
  clearTimeout(debounce);
  if (!getCfg().enabled) return;
  debounce = setTimeout(() => run('change').catch(() => {}), ms === undefined ? 45000 : ms);
}

function restartTimer() {
  clearInterval(timer);
  timer = null;
  const c = getCfg();
  if (!c.enabled) return;
  const min = Math.max(1, Math.min(240, parseInt(c.interval, 10) || 10));
  timer = setInterval(() => run('timer').catch(() => {}), min * 60 * 1000);
}

function init(o) {
  userData = o.userData;
  getCfg = o.getCfg;
  saveCfg = o.saveCfg || (() => {});
  cats = o.cats;
  onChange = o.onChange || (() => {});
  ensureDir = o.ensureDir || (async () => false);
  loadKey = o.loadKey || (() => null);
  loadCreds = o.loadCreds || (() => null);
  storeKey = o.storeKey || (() => {});
  loadState();
  restartTimer();
}

function view() {
  return {
    running,
    lastRun: state.lastRun,
    lastOk: state.lastOk,
    lastError: state.lastError,
    log: state.log.slice(-120).reverse(),
    protection: protectionView(),
    cats: Object.keys(cats).map((id) => ({ id, label: cats[id].label, hint: cats[id].hint || '' }))
  };
}
function clearLog() {
  state.log = [];
  saveState();
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r({ ok: false, timeout: true }), ms))]);

module.exports = { init, run, autoUnlock, schedule, restartTimer, view, clearLog, withTimeout, SUBDIR, setPassword, joinPassword, forgetKey };
