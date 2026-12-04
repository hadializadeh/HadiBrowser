'use strict';
// v52: Sync between computers (home / work) through a folder that a cloud program keeps in step
// (v55: Proton Drive only). No server, no account in the browser:
// the browser only reads / writes files in <folder>/HadiBrowser-Sync/<part>.hsync, the cloud program moves them.
//
// Every part (settings, passwords, bookmarks, cookies ...) is its own file: gzip(JSON) -> AES-256-GCM.
// The key is built into HadiBrowser (no password to type, the same idea as the passwords transfer file of v28):
// other programs / people who only get the file can not read it. Keep the cloud folder private.
//
// How a part is synced (three-way, per part):
//   local changed since the last sync?  remote changed since the last sync?
//   - only local  -> send        - only remote -> receive (and remember)
//   - both        -> merge (lists are joined, other parts: the newer one stays); the merged result is received AND sent
//   - none        -> nothing
// "changed" is decided by a hash of the part's data that is remembered in <userData>/sync-state.json.
const crypto = require('crypto');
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
let ensureDir = async () => false; // v55: starts Proton Drive and waits for the folder

const stateFile = () => path.join(userData, 'sync-state.json');
const getKey = () => key || (key = crypto.scryptSync(SECRET, 'hadisync-v1', 32, { N: 16384, r: 8, p: 1 }));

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
function seal(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(obj), 'utf8'))), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: enc.toString('base64') };
}
function open(f) {
  const d = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(f.iv, 'base64'));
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
  const body = JSON.stringify({ format: FORMAT, v: 1, cat: id, hash, updated: Date.now(), device: { id: c.deviceId, name: c.deviceName }, ...seal(data) });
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

// a safety copy of what this computer had, before something received replaces it (the last 3 per part)
function keepCopy(id, data) {
  try {
    const dir = path.join(userData, 'sync-backup');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, id + '-' + Date.now() + '.hsync'), JSON.stringify({ format: FORMAT, v: 1, cat: id, ...seal(data) }));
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
    rdata = open(remote.raw);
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

async function run(reason, opts) {
  opts = opts || {};
  const cfg = getCfg();
  if (!cfg.enabled) return { ok: false, error: 'همگام‌سازی خاموش است' };
  if (running) {
    again = true;
    return { ok: false, busy: true };
  }
  // v55: the folder is missing (Proton Drive is not running): start it and wait a little. Not when the browser is closing.
  if (cfg.dir && !fs.existsSync(cfg.dir) && reason !== 'quit') {
    const wait = reason === 'start' ? 6000 : 45000;
    try { await ensureDir(cfg.dir, wait); } catch { /* handled below */ }
  }
  if (!cfg.dir || !fs.existsSync(cfg.dir)) {
    state.lastRun = Date.now();
    state.lastError = 'پوشهٔ همگام‌سازی پیدا نشد؛ برنامهٔ Proton Drive باز و وصل است؟';
    log('', 'error', state.lastError);
    saveState();
    onChange();
    return { ok: false, error: state.lastError };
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
    cats: Object.keys(cats).map((id) => ({ id, label: cats[id].label, hint: cats[id].hint || '' }))
  };
}
function clearLog() {
  state.log = [];
  saveState();
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r({ ok: false, timeout: true }), ms))]);

module.exports = { init, run, schedule, restartTimer, view, clearLog, withTimeout, SUBDIR };
