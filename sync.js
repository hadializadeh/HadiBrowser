'use strict';
// v52: Sync between computers (home / work) through a folder that a cloud program keeps in step
// (v58: pCloud). No server, no account in the browser:
// the browser only reads / writes files in <folder>/HadiBrowser-Sync/<part>.hsync, the cloud program moves them.
//
// Every part (settings, passwords, bookmarks, cookies ...) is its own file: gzip(JSON) -> AES-256-GCM.
// v57: the key now comes from a password that YOU choose (+ an optional Secret Key): scrypt 128 MB -> AES-256-GCM. The key is NOT in the
// program any more (the program is public on GitHub, so an in-program key protects nothing). Without the password the files are unreadable.
// v70: until the password is set NOTHING is sent or read (the old built-in key is public, so it protected nothing).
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
let pullHook = async () => {}; // server mode: download the files into the local mirror folder before a run
let pushHook = async () => []; // server mode: upload changed files after a run; returns the names that could not be uploaded (changed on the server meanwhile)
let appInfo = { v: '', b: '' }; // v73: this program's version + build date, written into every file header and every history line
let devicesHook = () => {}; // v73: (list of { id, name, seen, ver, build }) the other computers, read from their heartbeat files
let lastBeat = 0;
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
// enc 3 (v70): the payload is { __hs:3, c: counter, t: time, h: hash, d: data } and all of it is inside the AES-GCM seal, so the counter, the time
// and the hash can not be changed or rolled back by whoever holds the cloud folder / the server. Every computer remembers the highest counter
// it has seen for a part and refuses a file with a lower one (an old copy put back = rollback). enc 2 (v57/v58) is still read, never written.
function seal(obj, id, meta) {
  const iv = crypto.randomBytes(12);
  const v2 = prot.mode === 'protected' && keyV2;
  const c = crypto.createCipheriv('aes-256-gcm', v2 ? keyV2 : legacyKey(), iv);
  if (v2) c.setAAD(Buffer.from('HadiSync3|' + id)); // the file belongs to this part: it cannot be swapped for another part
  const payload = v2 ? { __hs: 3, c: (meta && meta.c) || 0, t: (meta && meta.t) || Date.now(), h: (meta && meta.h) || '', d: obj } : obj;
  const enc = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'))), c.final()]);
  return { ...(v2 ? { enc: 3 } : {}), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: enc.toString('base64') };
}
// -> { data, c, t, h }   (c = 0 for files of older versions)
function open(f, id) {
  const ver = f.enc === 3 ? 3 : f.enc === 2 ? 2 : 1;
  if (ver > 1 && !keyV2) throw new Error('رمز همگام‌سازی روی این کامپیوتر وارد نشده');
  if (ver === 1 && prot.mode === 'protected') throw new Error('این فایل با رمز قدیمی (بدون پسورد) ساخته شده؛ نادیده گرفته شد');
  const d = crypto.createDecipheriv('aes-256-gcm', ver > 1 ? keyV2 : legacyKey(), Buffer.from(f.iv, 'base64'));
  if (ver === 2) d.setAAD(Buffer.from('HadiSync2|' + id));
  if (ver === 3) d.setAAD(Buffer.from('HadiSync3|' + id));
  d.setAuthTag(Buffer.from(f.tag, 'base64'));
  const raw = Buffer.concat([d.update(Buffer.from(f.data, 'base64')), d.final()]);
  const j = JSON.parse(zlib.gunzipSync(raw).toString('utf8'));
  if (ver === 3) {
    if (!j || j.__hs !== 3) throw new Error('bad payload');
    return { data: j.d, c: Number(j.c) || 0, t: Number(j.t) || 0, h: String(j.h || '') };
  }
  return { data: j, c: 0, t: 0, h: '' };
}

// v73: the version of the program that wrote a file. It sits OUTSIDE the seal (so it can be shown even when the file can not be opened,
// which is exactly when it is needed): it is for showing only, nothing is decided by it.
function cleanApp(a) {
  if (!a || typeof a !== 'object') return { v: '', b: '' };
  return { v: String(a.v || '').slice(0, 20), b: String(a.b || '').slice(0, 12) };
}
const verText = (a) => (a && a.v ? a.v + (a.b ? ' (' + a.b + ')' : '') : 'نامشخص (نسخهٔ قدیمی‌تر از ۷۳)');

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
  return { hash: j.hash, updated: j.updated || 0, device: j.device || {}, app: cleanApp(j.app), raw: j };
}
function writeRemote(id, data, hash) {
  const c = getCfg();
  const st = state.cats[id] || (state.cats[id] = { local: '', remote: '', changedAt: 0 });
  // the new counter is higher than the file that is there now (it may be newer than what this computer has seen, e.g. a late-synced folder)
  let seen = st.maxC || 0;
  try {
    const old = JSON.parse(fs.readFileSync(remoteFile(id), 'utf8'));
    if (old && old.enc === 3 && keyV2) seen = Math.max(seen, open(old, id).c);
  } catch { /* no file / not readable: the counter of this computer is used */ }
  const cnt = seen + 1;
  const now = Date.now();
  const body = JSON.stringify({ format: FORMAT, v: 1, cat: id, hash, updated: Date.now(), device: { id: c.deviceId, name: c.deviceName }, app: appInfo, ...seal(data, id, { c: cnt, t: now, h: hash }) });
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
  st.prevC = st.maxC || 0; // (server mode: given back when the server does not take this file)
  st.maxC = cnt; // remembered only after the file is on disk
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
  try { await pullHook(); } catch (e) { throw new Error('سرور در دسترس نیست: ' + String((e && e.message) || e)); }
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
  try { await pullHook(); } catch (e) { throw new Error('سرور در دسترس نیست: ' + String((e && e.message) || e)); }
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
  // ver = this computer's program; rver = the program that wrote the file that was read (receive / merge / errors about a file)
  state.log.push({ t: Date.now(), cat, action, note: note || '', device: (extra && extra.device) || c.deviceName || '', count: extra && extra.count !== undefined ? extra.count : undefined, ver: appInfo.v, build: appInfo.b, rver: extra && extra.rapp ? extra.rapp.v : undefined, rbuild: extra && extra.rapp ? extra.rapp.b : undefined });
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
  const dev = { device: remote.device && remote.device.name, rapp: remote.app };
  if (localChanged && !remoteChanged) {
    writeRemote(id, local, lh);
    settle(lh, lh);
    log(id, 'send', '', { count: info(local) });
    return 'send';
  }

  // something from the other computer has to be taken
  let rdata;
  let stale = false;
  let legacy = false;
  let rt = remote.updated; // the time of the other computer's change; v70 files carry it inside the seal
  try {
    const o = open(remote.raw, id);
    rdata = o.data;
    if (remote.raw.enc === 3) {
      // v72: a file OLDER than one this computer has already seen is never taken. It happens when two computers write the same part at the
      // same moment on a drive without locking (pCloud: the later upload wins) or when somebody puts an old copy back. This computer's own data
      // goes in again with a higher counter, so the folder heals itself instead of staying in error for ever.
      if (o.c < (st.maxC || 0)) stale = true;
      if (o.h && o.h !== remote.hash) throw Object.assign(new Error('header'), { header: true });
      if (o.c > (st.maxC || 0)) st.maxC = o.c;
      rt = o.t || rt;
    } else if ((st.maxC || 0) > 0) {
      // v80: a file of the old kind (enc 2, written by a program older than v70/v73) after a newer one was seen. For a part that CAN be
      // merged (history, cookies ...) the two are united and the folder gets the new kind of file, instead of the same error every minute
      // for ever. Parts that cannot be merged keep the error (taking or overwriting them could lose data).
      if (c.merge) legacy = true;
      else throw Object.assign(new Error('oldapp'), { oldapp: true });
    }
  } catch (e) {
    if (e && e.oldapp) throw Object.assign(new Error('فایل «' + c.label + '» را برنامهٔ نسخهٔ ' + verText(remote.app) + ' نوشته (این کامپیوتر: ' + verText(appInfo) + ')؛ اگر نسخه‌ها فرق دارند برنامه را روی کامپیوتر قدیمی‌تر به‌روز کن، اگر یکی‌اند یعنی ابر یک فایل قدیمی را نشان می‌دهد'), { rapp: remote.app });
    if (e && e.header) throw Object.assign(new Error('فایل «' + c.label + '» دستکاری شده؛ نادیده گرفته شد'), { rapp: remote.app });
    throw Object.assign(new Error('فایل «' + c.label + '» خراب است یا با نسخهٔ دیگری ساخته شده (نسخهٔ نویسنده: ' + verText(remote.app) + '؛ این کامپیوتر: ' + verText(appInfo) + ')'), { rapp: remote.app });
  }
  if (stale) {
    writeRemote(id, local, lh);
    settle(lh, lh);
    log(id, 'send', 'فایل داخل پوشه از فایلی که قبلاً دیده شده قدیمی‌تر بود (دو کامپیوتر هم‌زمان نوشتند، یا ابر هنوز فایل قبلی را نشان می‌داد، یا فایل قدیمی برگردانده شد)؛ نادیده گرفته و نسخهٔ این کامپیوتر دوباره نوشته شد. نسخهٔ نویسندهٔ فایل: ' + verText(remote.app), { count: info(local), rapp: remote.app });
    return 'send';
  }
  if (c.valid && !c.valid(rdata)) throw new Error('محتوای «' + c.label + '» معتبر نیست؛ دست نخورد');

  if (legacy) {
    const merged = c.merge(local, rdata);
    if (c.keepCopy !== false) keepCopy(id, local);
    await c.apply(merged);
    const after = await c.get();
    const ah = hashOf(id, after);
    writeRemote(id, after, ah);
    settle(ah, ah);
    log(id, 'merge', 'فایل ابر قدیمی (برنامهٔ قبل از ۷۳) بود؛ ادغام و به قالب جدید تبدیل شد', { ...dev, count: info(after) });
    return 'merge';
  }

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
  } else if (rt > (st.changedAt || 0)) {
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

// v73: "last seen" of the computers. Before, it was kept inside the sealed 'computers' part and only changed once a day (to midnight), so the hour
// never moved. Now every computer writes its own small sealed file dev-<id>.json (name, version, time) at every run (at most every 4 minutes) and
// reads the files of the others; the time is the real time of the other computer's last sync.
const BEAT_EVERY = 4 * 60 * 1000;
const beatFile = (id) => path.join(remoteDir(), 'dev-' + id + '.json');
async function heartbeat(force) {
  const c = getCfg();
  if (!c.deviceId || !/^[\w-]{1,40}$/.test(String(c.deviceId))) return;
  if (!(prot.mode === 'protected' && keyV2)) return;
  const now = Date.now();
  if (force || now - lastBeat >= BEAT_EVERY) {
    const cat = 'dev-' + c.deviceId;
    const body = JSON.stringify({ format: FORMAT, v: 1, cat, updated: now, app: appInfo, ...seal({ id: c.deviceId, name: c.deviceName, t: now, ver: appInfo.v, build: appInfo.b }, cat, { c: 0, t: now, h: '' }) });
    fs.mkdirSync(remoteDir(), { recursive: true });
    const f = beatFile(c.deviceId);
    try {
      fs.writeFileSync(f + '.tmp', body);
      fs.renameSync(f + '.tmp', f);
    } catch {
      fs.writeFileSync(f, body);
      try { fs.rmSync(f + '.tmp', { force: true }); } catch { /* ignore */ }
    }
    lastBeat = now;
  }
  const list = [];
  let names = [];
  try { names = fs.readdirSync(remoteDir()).filter((n) => /^dev-[\w-]{1,40}\.json$/.test(n)); } catch { return; }
  for (const n of names) {
    const id = n.slice(4, -5);
    if (id === c.deviceId) continue;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(remoteDir(), n), 'utf8'));
      if (!j || j.format !== FORMAT || j.cat !== 'dev-' + id) continue;
      const o = open(j, 'dev-' + id);
      const d = o.data || {};
      if (d.id !== id || !(d.t > 0) || d.t > now + 10 * 60 * 1000) continue; // a time in the future (wrong clock) is not taken
      list.push({ id, name: String(d.name || '').slice(0, 40), seen: d.t, ver: String(d.ver || '').slice(0, 20), build: String(d.build || '').slice(0, 12) });
    } catch { /* not complete yet / not readable: the next run */ }
  }
  if (list.length) devicesHook(list);
}

async function run(reason, opts) {
  opts = opts || {};
  const cfg = getCfg();
  if (!cfg.enabled) return { ok: false, error: 'همگام‌سازی خاموش است' };
  if (running) {
    again = true;
    return { ok: false, busy: true };
  }
  running = true; // v70: from here on (the download from the server comes first) only one run at a time
  onChange();
  try {
    return await runLocked(reason, opts, cfg);
  } finally {
    running = false;
    saveState();
    onChange();
    if (again) {
      again = false;
      schedule(5000);
    }
  }
}

async function runLocked(reason, opts, cfg) {
  // v55: the folder is missing (pCloud is not running): start it and wait a little. Not when the browser is closing.
  if (cfg.dir && !fs.existsSync(cfg.dir) && reason !== 'quit' && cfg.provider !== 'usb') {
    const wait = reason === 'start' ? 6000 : 45000;
    try { await ensureDir(cfg.dir, wait); } catch { /* handled below */ }
  }
  if (!cfg.dir || !fs.existsSync(cfg.dir)) {
    state.lastRun = Date.now();
    state.lastError = cfg.provider === 'usb' ? 'پوشهٔ همگام‌سازی پیدا نشد؛ فلش وصل است؟' : 'پوشهٔ همگام‌سازی پیدا نشد؛ برنامهٔ pCloud باز و وصل است؟';
    log('', 'error', state.lastError);
    saveState();
    onChange();
    return { ok: false, error: state.lastError };
  }
  try {
    await pullHook();
  } catch (e) {
    state.lastRun = Date.now();
    state.lastError = 'سرور همگام‌سازی در دسترس نیست: ' + String((e && e.message) || e);
    log('', 'error', state.lastError);
    saveState();
    onChange();
    return { ok: false, error: state.lastError, offline: true };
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
  if (prot.mode === 'legacy') {
    // v70: without a password the only key is the one inside the (public) program: nothing is sent, nothing is read
    state.lastRun = Date.now();
    state.lastError = 'اول رمز همگام‌سازی را تنظیم کن (یا اگر قبلاً تنظیم شده، «اتصال با پسورد» بزن)؛ تا آن موقع چیزی ارسال یا دریافت نمی‌شود';
    log('', 'error', state.lastError);
    saveState();
    onChange();
    return { ok: false, error: state.lastError, locked: true };
  }
  if (prot.mode === 'locked') {
    state.lastRun = Date.now();
    state.lastError = LOCK_TEXT[prot.reason] || 'همگام‌سازی قفل است';
    log('', 'error', state.lastError);
    saveState();
    onChange();
    return { ok: false, error: state.lastError, locked: true };
  }
  const phase = opts.phase || reason;
  let errors = 0;
  const done = { send: 0, receive: 0, merge: 0 };
  try {
    // v89: when the browser is closing there are only ~20 seconds: logins first
    const order = Object.keys(cats).sort((a, b) => (reason === 'quit' ? (b === 'cookies') - (a === 'cookies') : 0));
    for (const id of order) {
      if (opts.only && !opts.only.includes(id)) continue;
      if (cfg.cats && cfg.cats[id] === false) continue;
      try {
        const r = await syncCat(id, phase);
        if (done[r] !== undefined) done[r]++;
      } catch (e) {
        errors++;
        log(id, 'error', String((e && e.message) || e), { rapp: e && e.rapp });
      }
    }
    try {
      await heartbeat(reason === 'start' || reason === 'quit' || reason === 'manual');
    } catch { /* only for the list of computers */ }
    try {
      for (const name of (await pushHook()) || []) {
        // changed on the server meanwhile: this computer's version was not stored. Mark the part as changed on both sides, so the next run merges.
        const id = String(name).replace(/\.hsync$/, '');
        if (state.cats[id]) { const k = state.cats[id]; k.local = '!'; k.remote = '!'; k.maxC = k.prevC || 0; }
        errors++;
        log(id, 'error', 'در سرور ذخیره نشد (هم‌زمان در کامپیوتر دیگر عوض شده یا اتصال قطع شد)؛ دفعهٔ بعد دوباره امتحان می‌شود');
        again = true;
      }
    } catch (e) {
      errors++;
      log('', 'error', 'ارسال به سرور نشد: ' + String((e && e.message) || e));
      for (const k of Object.values(state.cats)) { k.local = '!'; k.remote = '!'; k.maxC = k.prevC || 0; } // unknown which files were stored: everything is checked again
    }
    state.lastRun = Date.now();
    if (!errors) {
      state.lastOk = state.lastRun;
      state.lastError = '';
    } else {
      state.lastError = 'بعضی بخش‌ها همگام نشدند (تاریخچهٔ همگام‌سازی را ببین)';
    }
  } finally {
    saveState();
  }
  return { ok: !errors, ...done, errors };
}

// v74: RESET of this computer from the cloud. For a computer that is in a bad state (stuck errors, wrong data): after the password + Secret Key are
// typed (and after `checkLatest` has confirmed that this program is the newest one on GitHub), every enabled part that exists in the cloud folder REPLACES
// what this computer has (apply() of every part is "take this", the same call that is used when a file is received), and the memory of the sync
// (hashes, counters) starts from zero. A safety copy of each replaced part goes to sync-backup (last 3). A part that is NOT in the cloud keeps what
// this computer has (nothing is wiped when there is nothing to read back) and is sent by the normal run that follows.
async function resetFromCloud(password, secretKey, checkLatest) {
  const cfg = getCfg();
  if (!cfg.dir || !fs.existsSync(cfg.dir)) throw new Error(cfg.provider === 'usb' ? 'پوشهٔ همگام‌سازی پیدا نشد؛ فلش وصل است؟' : 'پوشهٔ همگام‌سازی پیدا نشد؛ pCloud باز و وصل است؟');
  if (running) throw new Error('همگام‌سازی در حال اجراست؛ چند لحظه بعد دوباره امتحان کن');
  running = true;
  onChange();
  try {
    if (checkLatest) await checkLatest(); // throws when this program is not the newest one (or GitHub can not be asked)
    try { await pullHook(); } catch (e) { throw new Error('سرور در دسترس نیست: ' + String((e && e.message) || e)); }
    const ki = readKeyInfo();
    if (!ki) throw new Error('در این پوشه رمزی تنظیم نشده؛ چیزی برای خواندن نیست');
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
    autoBad = '';
    // read everything first: nothing is replaced unless the cloud files are really readable
    const plan = [];
    const out = { applied: 0, kept: 0, errors: 0 };
    for (const id of Object.keys(cats)) {
      if (cfg.cats && cfg.cats[id] === false) continue;
      try {
        const remote = readRemote(id);
        if (!remote) { out.kept++; log(id, 'reset', 'در ابر نبود؛ نسخهٔ همین کامپیوتر ماند و ارسال می‌شود'); continue; }
        const o = open(remote.raw, id);
        if (cats[id].valid && !cats[id].valid(o.data)) throw new Error('محتوای «' + cats[id].label + '» در ابر معتبر نیست');
        plan.push({ id, remote, o });
      } catch (e) {
        out.errors++;
        log(id, 'error', 'ریست: ' + String((e && e.message) || e) + ' (این بخش دست نخورد)', { rapp: e && e.rapp });
      }
    }
    state.cats = {}; // forget every hash and counter: from now on the cloud is the truth
    for (const { id, remote, o } of plan) {
      const c = cats[id];
      const st = state.cats[id] = { local: '', remote: '', changedAt: 0 };
      try {
        const cur = await c.get();
        if (c.keepCopy !== false && cur !== null && cur !== undefined) keepCopy(id, cur);
        await c.apply(o.data);
        st.local = hashOf(id, await c.get());
        st.remote = remote.hash;
        st.maxC = o.c || 0;
        out.applied++;
        log(id, 'reset', 'نسخهٔ ابر جای اطلاعات این کامپیوتر آمد', { device: remote.device && remote.device.name, rapp: remote.app, count: c.count ? c.count(o.data) : undefined });
      } catch (e) {
        out.errors++;
        delete state.cats[id];
        log(id, 'error', 'ریست: ' + String((e && e.message) || e));
      }
    }
    state.lastRun = Date.now();
    if (!out.errors) { state.lastOk = state.lastRun; state.lastError = ''; } else state.lastError = 'ریست کامل نشد (تاریخچهٔ همگام‌سازی را ببین)';
    try { await heartbeat(true); } catch { /* only the list of computers */ }
    return out;
  } finally {
    running = false;
    saveState();
    onChange();
    schedule(2000); // the normal run: sends the parts that were not in the cloud
  }
}

// after a server was restored from an old backup every computer would refuse its files as "older than seen": this forgets what was seen
function resetSeen() {
  for (const k of Object.values(state.cats)) { k.maxC = 0; k.prevC = 0; }
  saveState();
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
  appInfo = cleanApp(o.app);
  devicesHook = o.onDevices || (() => {});
  pullHook = o.pull || (async () => {});
  pushHook = o.push || (async () => []);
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
    app: appInfo,
    cats: Object.keys(cats).map((id) => ({ id, label: cats[id].label, hint: cats[id].hint || '' }))
  };
}
function clearLog() {
  state.log = [];
  saveState();
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r({ ok: false, timeout: true }), ms))]);

module.exports = { resetFromCloud, resetSeen, init, run, autoUnlock, schedule, restartTimer, view, clearLog, withTimeout, SUBDIR, setPassword, joinPassword, forgetKey };
