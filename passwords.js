'use strict';
// Password manager. One encrypted file (<userData>/passwords.hbpw) holds every saved login, each tagged with the
// Space (workspace) it belongs to.
// v27: NO master password any more. The file is encrypted with AES-256-GCM using a random key that is protected by Windows
// (Electron safeStorage / DPAPI: bound to this Windows account, kept in <userData>/passwords.key). The browser opens the passwords
// by itself as soon as it starts. Files of older versions (HADIPW1, master password) need their old password ONE time,
// then they are converted and the password is never asked again.
// A copy for another computer ("get the file") is still protected by a password that is chosen when the copy is made.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAGIC = 'HADIPW1'; // master-password file (old versions, and the portable copy for another computer)
const MAGIC2 = 'HADIPW2'; // v27: protected by Windows
const MAGIC3 = 'HADIPW3'; // v28: portable copy for another computer: AES-256-GCM, no password to type
const KDF = { N: 32768, r: 8, p: 1 };
const MAXMEM = 256 * 1024 * 1024;

let file = '';
let keyFile = '';
let ss = null; // electron safeStorage
let key = null; // Buffer while the passwords are open (v27: from the start of the browser)
let entries = [];
let legacy = false; // an old master-password file is waiting for its password (asked one time only)

const kdf = (master, s) => crypto.scryptSync(String(master), s, 32, { ...KDF, maxmem: MAXMEM });

// the Windows-protected key of this computer (created on first use)
function deviceKey() {
  let canProtect = false;
  try {
    canProtect = !!(ss && ss.isEncryptionAvailable());
  } catch {
    canProtect = false;
  }
  try {
    if (fs.existsSync(keyFile)) {
      const t = fs.readFileSync(keyFile, 'utf8').trim();
      const raw = t.startsWith('RAW:') ? Buffer.from(t.slice(4), 'base64') : canProtect ? Buffer.from(ss.decryptString(Buffer.from(t, 'base64')), 'base64') : null;
      if (raw && raw.length === 32) return raw;
      throw new Error('bad key');
    }
  } catch {
    try {
      fs.renameSync(keyFile, keyFile + '.bad-' + Date.now());
    } catch {
      /* ignore */
    }
  }
  const k = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, canProtect ? ss.encryptString(k.toString('base64')).toString('base64') : 'RAW:' + k.toString('base64'));
  return k;
}

function init(dir, safeStorage) {
  file = path.join(dir, 'passwords.hbpw');
  keyFile = path.join(dir, 'passwords.key');
  ss = safeStorage || null;
  lock();
  let f = null;
  try {
    if (fs.existsSync(file)) f = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    f = null;
  }
  try {
    if (f && f.format === MAGIC) {
      legacy = true; // old file: the old master password is needed once
      return;
    }
    const k = deviceKey();
    if (f && f.format === MAGIC2) {
      try {
        entries = decrypt(f, k);
        key = k;
        return;
      } catch {
        // another Windows account / lost key: keep the old file aside and start a new empty one
        try {
          fs.renameSync(file, file + '.unreadable-' + Date.now());
        } catch {
          /* ignore */
        }
      }
    } else if (f) {
      try {
        fs.renameSync(file, file + '.unknown-' + Date.now());
      } catch {
        /* ignore */
      }
    }
    key = k;
    entries = [];
    persist();
  } catch {
    key = null;
  }
}
const exists = () => !!file && fs.existsSync(file);
const isUnlocked = () => !!key;
const needsMaster = () => legacy && !key;

function lock() {
  if (key) key.fill(0);
  key = null;
  entries = [];
  legacy = false;
}

function persist() {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(JSON.stringify({ entries }), 'utf8'), c.final()]);
  const body = JSON.stringify({
    format: MAGIC2, iv: iv.toString('base64'),
    tag: c.getAuthTag().toString('base64'), data: enc.toString('base64')
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', body);
  fs.renameSync(file + '.tmp', file);
}

function decrypt(f, k) {
  const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(f.iv, 'base64'));
  d.setAuthTag(Buffer.from(f.tag, 'base64'));
  const raw = Buffer.concat([d.update(Buffer.from(f.data, 'base64')), d.final()]).toString('utf8');
  const list = JSON.parse(raw).entries;
  return Array.isArray(list) ? list : [];
}

// v28: the copy for another computer needs no password: it is AES-256-GCM encrypted with a key that is built into HadiBrowser,
// so other programs / people who only get the file can not read it, and any HadiBrowser opens it by itself.
// (This is protection of the FILE. Keep the file itself private: anyone who also has HadiBrowser's code could open it.)
const PORTABLE_SECRET = 'HadiBrowser/portable-passwords/v28/7f3c9b1e-4d2a-4b8e-9a61-5e0d2c8f1a73';
const portableKey = (salt) => crypto.scryptSync(PORTABLE_SECRET, salt, 32, { N: 16384, r: 8, p: 1, maxmem: MAXMEM });
function buildPortable(list) {
  const salt = crypto.randomBytes(16);
  const k = portableKey(salt);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([c.update(JSON.stringify({ entries: list }), 'utf8'), c.final()]);
  k.fill(0);
  return JSON.stringify({
    format: MAGIC3, salt: salt.toString('base64'), iv: iv.toString('base64'),
    tag: c.getAuthTag().toString('base64'), data: enc.toString('base64')
  });
}

// kept for old callers: there is nothing to set up any more, the passwords are ready from the start
function setup() {
  if (key) return { ok: true };
  if (exists()) return { ok: false, error: 'رمزهای قبلی هنوز با رمز اصلی قفل‌اند؛ یک بار رمز اصلی قبلی را بزن' };
  try {
    key = deviceKey();
    entries = [];
    persist();
    return { ok: true };
  } catch (e) {
    key = null;
    return { ok: false, error: 'ساخت فایل رمزها ممکن نشد: ' + e.message };
  }
}

// only for a file from an older version: the old master password is asked ONE time, then the file is converted
function unlock(master) {
  if (key) return { ok: true };
  if (!exists()) return setup();
  let f;
  try {
    f = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (f.format !== MAGIC) throw new Error('format');
  } catch {
    return { ok: false, error: 'فایل رمزها خراب است' };
  }
  let list;
  try {
    const s = Buffer.from(f.salt, 'base64');
    const k = crypto.scryptSync(String(master), s, 32, { N: (f.kdf && f.kdf.N) || KDF.N, r: (f.kdf && f.kdf.r) || KDF.r, p: (f.kdf && f.kdf.p) || KDF.p, maxmem: MAXMEM });
    list = decrypt(f, k);
    k.fill(0);
  } catch {
    return { ok: false, error: 'رمز اصلی درست نیست' };
  }
  try {
    try {
      fs.copyFileSync(file, file + '.before-v27'); // the old file stays as a backup (it still needs the old password)
    } catch {
      /* ignore */
    }
    key = deviceKey();
    entries = list;
    legacy = false;
    persist();
    return { ok: true, converted: true };
  } catch (e) {
    if (key) key.fill(0);
    key = null;
    entries = [];
    legacy = true;
    return { ok: false, error: 'تبدیل فایل رمزها ممکن نشد: ' + e.message };
  }
}

const spaceKey = (s) => (s && s !== 'general' ? String(s) : 'general');
const clip = (v, n) => String(v == null ? '' : v).slice(0, n);

// Same site + same user name inside the same Space = the same login (updated, not duplicated).
function save({ space, origin, user, pass }) {
  if (!key) return { ok: false, error: 'locked' };
  origin = clip(origin, 300);
  user = clip(user, 300);
  pass = clip(pass, 600);
  if (!origin || !pass) return { ok: false, error: 'bad' };
  const sp = spaceKey(space);
  const now = Date.now();
  let e = entries.find((x) => x.space === sp && x.origin === origin && x.user === user);
  if (e) {
    e.pass = pass;
    e.updated = now;
  } else {
    entries.push((e = { id: crypto.randomBytes(6).toString('hex'), space: sp, origin, user, pass, created: now, updated: now, used: 0 }));
  }
  persist();
  return { ok: true, id: e.id };
}

const pub = (e) => ({ id: e.id, space: e.space, origin: e.origin, user: e.user, updated: e.updated, used: e.used });

// logins for one site in one Space, most recently used first (never leaks other Spaces)
const forSite = (space, origin) =>
  entries.filter((x) => x.space === spaceKey(space) && x.origin === origin).sort((a, b) => (b.used || 0) - (a.used || 0) || b.updated - a.updated);
const find = (space, origin, user) => entries.find((x) => x.space === spaceKey(space) && x.origin === origin && x.user === user) || null;
const list = (space) => entries.filter((x) => !space || x.space === spaceKey(space)).map(pub);
const get = (id) => entries.find((x) => x.id === id) || null;
function touch(id) {
  const e = get(id);
  if (e && key) {
    e.used = Date.now();
    persist();
  }
}
function remove(id) {
  if (!key) return false;
  const n = entries.length;
  entries = entries.filter((x) => x.id !== id);
  if (entries.length !== n) persist();
  return entries.length !== n;
}
// v91.2: move one login to another Space. If the target Space already has the same site + user, the newer password stays and the moved one is dropped.
function move(id, space) {
  if (!key) return { ok: false, error: 'locked' };
  const e = get(id);
  if (!e) return { ok: false, error: 'not-found' };
  const sp = spaceKey(space);
  if (e.space === sp) return { ok: true, same: true };
  const ex = entries.find((x) => x !== e && x.space === sp && x.origin === e.origin && x.user === e.user);
  if (ex) {
    if ((e.updated || 0) > (ex.updated || 0)) { ex.pass = e.pass; ex.updated = e.updated; }
    ex.used = Math.max(ex.used || 0, e.used || 0);
    entries = entries.filter((x) => x !== e);
    persist();
    return { ok: true, merged: true };
  }
  e.space = sp;
  persist();
  return { ok: true };
}
// v91.2: logins of a Space that does not exist on this computer go to the general Space (same site + user there: the newer one stays)
function adoptOrphans(spaceExists) {
  if (!key) return 0;
  let n = 0;
  for (const e of [...entries]) {
    if (e.space === 'general' || spaceExists(e.space)) continue;
    const ex = entries.find((x) => x !== e && x.space === 'general' && x.origin === e.origin && x.user === e.user);
    if (ex) {
      if ((e.updated || 0) > (ex.updated || 0)) { ex.pass = e.pass; ex.updated = e.updated; }
      entries = entries.filter((x) => x !== e);
    } else e.space = 'general';
    n++;
  }
  if (n) persist();
  return n;
}
// when a Space is deleted its logins go with it
function removeSpace(space) {
  if (!key) return;
  const sp = spaceKey(space);
  const n = entries.length;
  entries = entries.filter((x) => x.space !== sp);
  if (entries.length !== n) persist();
}

// ---- moving the passwords to another computer
// v28: no password: the file is AES-256 encrypted (see buildPortable)
function exportCopy(dest, nameOf) {
  if (!key) return { ok: false, error: 'رمزها هنوز باز نشده‌اند' };
  try {
    fs.writeFileSync(dest, buildPortable(nameOf ? entries.map((e) => ({ ...e, spaceName: e.space === 'general' ? '' : String(nameOf(e.space) || '') })) : entries));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'نوشتن فایل ممکن نشد: ' + e.message };
  }
}

// open someone's .hbpw with ITS master password -> { ok, entries } | { ok:false, error }
function readExternal(p, master) {
  let f;
  try {
    f = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!f || (f.format !== MAGIC && f.format !== MAGIC3)) throw new Error('format');
  } catch {
    return { ok: false, error: 'این فایل، فایل رمزهای HadiBrowser نیست' };
  }
  if (f.format === MAGIC3) {
    try {
      const k = portableKey(Buffer.from(f.salt, 'base64'));
      const list = decrypt(f, k);
      k.fill(0);
      return { ok: true, entries: list, raw: f };
    } catch {
      return { ok: false, error: 'فایل خراب است یا تغییر کرده' };
    }
  }
  // an older portable file (v16-v27) is protected by a password
  if (master === undefined || master === null || master === '') return { ok: false, needPassword: true, error: 'این فایل قدیمی است و رمز دارد؛ رمز آن را بزن' };
  try {
    const k = crypto.scryptSync(String(master), Buffer.from(f.salt, 'base64'), 32, { N: (f.kdf && f.kdf.N) || KDF.N, r: (f.kdf && f.kdf.r) || KDF.r, p: (f.kdf && f.kdf.p) || KDF.p, maxmem: MAXMEM });
    return { ok: true, entries: decrypt(f, k), raw: f };
  } catch {
    return { ok: false, needPassword: true, error: 'رمز این فایل درست نیست' };
  }
}

// (v27: the passwords always exist on this computer, so a file is always merged with importFrom)
function adopt() {
  return { ok: false, error: 'روی این کامپیوتر از قبل فایل رمز هست' };
}

// merge the logins of another file into the unlocked one (same Space + site + user = the newer one wins)
function importFrom(p, master, spaceOk, dry, byName) {
  if (!key) return { ok: false, error: 'اول قفل را باز کن' };
  const r = readExternal(p, master);
  if (!r.ok) return r;
  let added = 0;
  let updated = 0;
  let duplicate = 0; // v21: already in the vault (same Space + site + user)
  const seen = new Set();
  for (const e of r.entries) {
    if (!e || !e.origin || !e.pass) continue;
    // v91.2: Space ids are random on every computer, so the file also carries the Space name; a Space that does not exist here -> general
    let sp = 'general';
    if (e.space && e.space !== 'general') {
      const n = typeof e.spaceName === 'string' && e.spaceName && byName ? byName(e.spaceName) : null;
      if (n) sp = spaceKey(n);
      else if (spaceOk(e.space)) sp = spaceKey(e.space);
    }
    const user = clip(e.user, 300);
    const ex = entries.find((x) => x.space === sp && x.origin === e.origin && x.user === user);
    const k = sp + '|' + e.origin + '|' + user;
    if (!ex && seen.has(k)) {
      duplicate++;
      continue;
    }
    if (ex) {
      duplicate++;
      if (dry) continue;
      if ((e.updated || 0) > (ex.updated || 0) && ex.pass !== e.pass) {
        ex.pass = clip(e.pass, 600);
        ex.updated = e.updated;
        updated++;
      }
    } else {
      seen.add(k);
      if (dry) {
        added++;
        continue;
      }
      const now = Date.now();
      entries.push({ id: crypto.randomBytes(6).toString('hex'), space: sp, origin: clip(e.origin, 300), user, pass: clip(e.pass, 600), created: e.created || now, updated: e.updated || now, used: 0 });
      added++;
    }
  }
  if (!dry && (added || updated)) persist();
  return { ok: true, added, updated, duplicate, total: r.entries.length };
}

// ---- v28: import from other password managers (Bitwarden .json / .csv, and any CSV with url / username / password columns:
// Chrome, Edge, Firefox, LastPass, 1Password ...). The file is NOT changed or kept.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  text = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows;
}
const httpOrigin = (u) => {
  try {
    const t = String(u || '').trim();
    if (!t) return '';
    const x = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : 'https://' + t);
    return /^https?:$/.test(x.protocol) ? x.origin : ''; // android apps, ssh... are skipped
  } catch {
    return '';
  }
};
function parseForeign(file) {
  let text;
  try {
    const st = fs.statSync(file);
    if (st.size > 30 * 1024 * 1024) return { ok: false, error: 'فایل خیلی بزرگ است' };
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return { ok: false, error: 'خواندن فایل ممکن نشد: ' + e.message };
  }
  const out = [];
  let skipped = 0;
  const add = (uri, user, pass) => {
    const origin = httpOrigin(uri);
    if (!origin || !pass) { skipped++; return; }
    out.push({ origin: clip(origin, 300), user: clip(user, 300), pass: clip(pass, 600) });
  };
  const t = text.trimStart();
  if (t.startsWith('{') || t.startsWith('[')) {
    let j;
    try {
      j = JSON.parse(text);
    } catch {
      return { ok: false, error: 'فایل JSON خراب است' };
    }
    if (j && j.encrypted) return { ok: false, error: 'این خروجی Bitwarden رمزنگاری‌شده است. در Bitwarden دوباره خروجی بگیر و قالب «.json (Unencrypted)» یا «.csv» را انتخاب کن.' };
    const items = Array.isArray(j) ? j : Array.isArray(j.items) ? j.items : null;
    if (!items) return { ok: false, error: 'در این فایل رمزی پیدا نشد (قالب Bitwarden را نمی‌شناسم)' };
    for (const it of items) {
      const lg = it && it.login;
      if (!lg) continue; // notes, cards, identities
      const uris = Array.isArray(lg.uris) ? lg.uris.map((x) => x && x.uri).filter(Boolean) : [];
      if (!uris.length) { skipped++; continue; }
      const seen = new Set();
      for (const u of uris) {
        const o = httpOrigin(u);
        if (!o || seen.has(o)) continue;
        seen.add(o);
        add(o, lg.username, lg.password);
      }
      if (!seen.size) skipped++;
    }
  } else {
    const rows = parseCsv(text);
    if (rows.length < 2) return { ok: false, error: 'فایل خالی است' };
    const head = rows[0].map((h) => String(h).trim().toLowerCase());
    const col = (...names) => head.findIndex((h) => names.includes(h));
    const iu = col('login_uri', 'url', 'uri', 'website', 'web site', 'login_url', 'origin');
    const iun = col('login_username', 'username', 'user', 'login', 'email', 'login_name');
    const ip = col('login_password', 'password', 'pass');
    const it = col('type');
    if (iu < 0 || ip < 0) return { ok: false, error: 'ستون‌های url و password در این فایل پیدا نشد' };
    for (const r of rows.slice(1)) {
      if (it >= 0 && r[it] && String(r[it]).trim().toLowerCase() !== 'login') continue;
      // Bitwarden may put several addresses (one per line) in login_uri
      const uris = String(r[iu] || '').split(/[\r\n]+/).map((x) => x.trim()).filter(Boolean);
      if (!uris.length) { skipped++; continue; }
      let any = false;
      const seen = new Set();
      for (const u of uris) {
        const o = httpOrigin(u);
        if (!o || seen.has(o)) continue;
        seen.add(o);
        any = true;
        add(o, iun >= 0 ? r[iun] : '', r[ip]);
      }
      if (!any) skipped++;
    }
  }
  return { ok: true, items: out, skipped };
}

// merge them into the open vault: same Space + site + user already there = kept as it is (counted as duplicate)
function importForeign(file, space, dry) {
  if (!key) return { ok: false, error: 'رمزها هنوز باز نشده‌اند' };
  const r = parseForeign(file);
  if (!r.ok) return r;
  const sp = spaceKey(space);
  let added = 0;
  let duplicate = 0;
  const seen = new Set();
  const now = Date.now();
  for (const e of r.items) {
    const k = sp + '|' + e.origin + '|' + e.user;
    if (seen.has(k) || entries.some((x) => x.space === sp && x.origin === e.origin && x.user === e.user)) { duplicate++; continue; }
    seen.add(k);
    added++;
    if (!dry) entries.push({ id: crypto.randomBytes(6).toString('hex'), space: sp, origin: e.origin, user: e.user, pass: e.pass, created: now, updated: now, used: 0 });
  }
  if (!dry && added) persist();
  return { ok: true, added, updated: 0, duplicate, total: r.items.length, skipped: r.skipped, foreign: true };
}

// v52: sync between computers: the whole list (null while locked) and a replacement of it
function snapshot() {
  return key ? entries.map((e) => ({ ...e })) : null;
}
function replaceAll(list) {
  if (!key || !Array.isArray(list)) return false;
  entries = list
    .filter((e) => e && e.origin && e.pass)
    .map((e) => ({
      id: String(e.id || crypto.randomBytes(6).toString('hex')),
      space: spaceKey(e.space),
      origin: clip(e.origin, 300),
      user: clip(e.user, 300),
      pass: clip(e.pass, 600),
      created: e.created || Date.now(),
      updated: e.updated || Date.now(),
      used: e.used || 0
    }));
  persist();
  return true;
}

module.exports = { snapshot, replaceAll, exportCopy, readExternal, adopt, importFrom, importForeign, parseForeign, init, exists, isUnlocked, needsMaster, lock, setup, unlock, save, forSite, find, list, get, touch, remove, move, adoptOrphans, removeSpace, spaceKey };
