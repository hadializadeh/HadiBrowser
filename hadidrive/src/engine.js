'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const C = require('./crypto');
const totp = require('./totp');
const { DriveIndex, ROOT } = require('./index');
const { LocalBackend } = require('./backends/local');
const { OfflineBackend } = require('./backends/offline');

const MIME = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mov': 'video/quicktime', '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.avif': 'image/avif',
  '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.json': 'application/json', '.zip': 'application/zip'
};
const mimeOf = (name) => MIME[path.extname(String(name)).toLowerCase()] || 'application/octet-stream';
const CACHE_SEG = 16; // frames per cache piece (16 x 64 KB = 1 MB)
const CACHE_DEFAULT = 5 * 1024 * 1024 * 1024; // 5 GB
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Engine {
  constructor({ dataDir, log, partMax, allowLocal, proxy, logN, netTimeout, indexTimeout, retryMs, reconnectMs }) {
    this.logN = logN || C.LOGN;
    this.now = () => Date.now(); // (tests move this clock)
    this.dataDir = dataDir;
    this.log = log || (() => {});
    this.partMax = partMax || 1900 * 1000 * 1000; // a Telegram file may be 2 GB (4 GB with Premium); stay below
    this.allowLocal = !!allowLocal;
    this.proxy = proxy || '';
    this.tmpDir = path.join(dataDir, 'tmp');
    this.cacheDir = path.join(dataDir, 'cache');
    this.cacheIdx = null;
    this.cacheUsed = 0;
    this.pinUsed = 0; // v64: bytes of the pinned pieces (kept apart from cacheUsed: they never count against the cache limit)
    this.pinIdSet = new Set(); // v64: ids of the pinned files (the list itself lives in the encrypted vault: vault.pins)
    this.pinNameSet = null; // v64: cache file names of every piece of every pinned file (built when needed, dropped on every pin change)
    this.cacheRatios = new Map(); // v63: file id -> share of its cache pieces that are on this computer (dropped on every cache change)
    // v63 offline mode: an encrypted copy of the index is kept on this disk (the very same bytes that sit in Telegram)
    this.localIndexFile = path.join(dataDir, 'index-local.bin');
    this.localIndexPrev = path.join(dataDir, 'index-local.prev');
    this.netTimeout = netTimeout || 8000; // connecting to Telegram
    this.indexTimeout = indexTimeout || 20000; // downloading the index (can be a few MB over a proxy)
    this.retryMs = retryMs || 1500;
    this.reconnectMs = reconnectMs || 30000;
    this.offline = false;
    this.offlineReason = '';
    this.reconnectError = '';
    this.reconnectTimer = null;
    this.reconnecting = null;
    this.session = 0; // changes on every unlock / lock, so a late reconnect never touches a newer session
    fs.mkdirSync(this.tmpDir, { recursive: true });
    this.cfgFile = path.join(dataDir, 'config.json');
    this.vaultFile = path.join(dataDir, 'vault.bin');
    this.secretFile = path.join(dataDir, 'secret.key');
    this.pendingTotp = null;
    this.cfg = null;
    this.readConfig();
    this.master = null;
    this.keys = null;
    this.vault = null;
    this.backend = null;
    this.index = null;
    this.indexRef = null;
    this.dirty = false;
    this.saveTimer = null;
    this.saveError = '';
    this.lock_ = Promise.resolve();
    // v68 locked topics: how each open topic was opened, the pending (not yet confirmed) new locks, wrong-try delays, the idle clock
    this.lockInfo = new Map();
    this.pendingLocks = new Map();
    this.lockNext = new Map();
    this.lockFails = new Map();
    this.lockNote = null;
    this.lockTouchAt = 0;
    this.lockTimer = null;
    this.extraDriveRoots = []; // (tests / non-Windows) folders that count as drives
    this.jobs = new Map();
    this.queue = [];
    this.running = 0;
    this.streams = 0;
    this.fails = 0;
    this.nextTry = 0;
    this.login = null; // telegram login in progress
    this.cleanTmp();
  }

  // ---------------------------------------------------------------- state
  readConfig() {
    try {
      this.cfg = JSON.parse(fs.readFileSync(this.cfgFile, 'utf8'));
    } catch {
      this.cfg = null;
    }
  }
  state() {
    if (this.index && this.backend) return 'ready';
    return this.cfg && fs.existsSync(this.vaultFile) ? 'locked' : 'needs-setup';
  }
  status() {
    const st = this.state();
    const out = { state: st, busy: this.busy(), allowLocal: this.allowLocal, proxy: this.proxy ? 'on' : 'off', totp: st === 'ready' ? !!this.vault.totp : !!(this.cfg && this.cfg.totp) };
    if (this.cfg && this.cfg.salt) { const si = C.parseSalt(Buffer.from(this.cfg.salt, 'base64')); out.secretKey = !!(si.flags & 1); out.secretKeyHere = !!this.loadSecret(); }
    if (st === 'ready') {
      out.backend = this.vault.backend;
      out.channel = this.vault.channel ? this.vault.channel.title : this.vault.dir || '';
      out.stats = this.index.stats();
      out.saveError = this.saveError;
      out.pins = this.pins().length;
      out.dirty = this.dirty;
      out.offline = !!this.offline;
      out.locks = { open: [...this.index.lockKeys.keys()], note: this.lockNote };
      if (this.offline) { out.offlineReason = this.offlineReason; out.reconnectError = this.reconnectError; out.reconnecting = !!this.reconnecting; }
    }
    if (this.login) out.login = this.login.status();
    return out;
  }
  busy() {
    return this.streams + this.queue.length + this.running + (this.dirty ? 1 : 0);
  }
  cleanTmp() {
    try {
      for (const f of fs.readdirSync(this.tmpDir)) fs.rmSync(path.join(this.tmpDir, f), { force: true, recursive: true });
    } catch { /* nothing */ }
  }

  // ---------------------------------------------------------------- password, Secret Key, 2-step code, vault, backend
  // password (+ Secret Key) --scrypt--> master key --HKDF--> index key / vault key
  async keysFor(password, saltBuf, secretKey) {
    const master = await C.deriveMaster(password, saltBuf, secretKey);
    return { master, index: C.sub(master, 'index'), vault: C.sub(master, 'vault') };
  }
  async writeVault(vault, keys, saltBuf) {
    const cfg = { v: 2, salt: saltBuf.toString('base64'), backend: vault.backend, totp: !!vault.totp, created: (this.cfg && this.cfg.created) || Date.now() };
    fs.writeFileSync(this.vaultFile + '.tmp', C.seal(keys.vault, Buffer.from(JSON.stringify(vault)), 'vault'));
    fs.renameSync(this.vaultFile + '.tmp', this.vaultFile);
    fs.writeFileSync(this.cfgFile, JSON.stringify(cfg));
    this.cfg = cfg;
  }
  // The Secret Key stays on this computer (never uploaded): you type only the password here; a new computer needs the key typed once.
  loadSecret() {
    try { return fs.readFileSync(this.secretFile, 'utf8').trim() || null; } catch { return null; }
  }
  saveSecret(sk) {
    if (!sk) { fs.rmSync(this.secretFile, { force: true }); return; }
    fs.writeFileSync(this.secretFile, sk, { mode: 0o600 });
  }
  makeBackend(vault, client) {
    if (vault.backend === 'local') return new LocalBackend({ dir: vault.dir });
    const { TelegramBackend } = require('./backends/telegram');
    return new TelegramBackend({ apiId: vault.apiId, apiHash: vault.apiHash, session: vault.session, channel: vault.channel, proxy: this.proxy, client, log: this.log });
  }
  // a new password: 12+ characters, and not something trivial
  checkPassword(password) {
    const p = String(password || '');
    if (p.length < 12) throw this.err('weak-password', 'پسورد باید حداقل ۱۲ حرف باشد (یک جملهٔ بلند بهتر از یک کلمهٔ پیچیده است)');
    if (/^\d+$/.test(p) || /^(.)\1+$/.test(p) || new Set(p.toLowerCase()).size < 5) throw this.err('weak-password', 'این پسورد خیلی ساده است');
  }
  err(code, message) {
    const e = new Error(message || code);
    e.code = code;
    return e;
  }

  // open the drive that already exists in this storage, or create a new one there
  async openOrCreate(vault, backend, password, opts) {
    const existing = await backend.getIndex();
    if (existing) {
      const si = C.parseSalt(existing.salt);
      const sk = si.flags & 1 ? String(opts.secretKey || '').trim() : null;
      if (si.flags & 1 && !sk) throw this.err('need-secret-key', 'این درایو Secret Key دارد؛ آن را وارد کن');
      let keys;
      let index;
      try {
        keys = await this.keysFor(password, existing.salt, sk);
        index = DriveIndex.open(keys.index, existing.blob);
      } catch (e) {
        throw this.err(e.code === 'need-secret-key' || e.message === 'bad-secret-key' ? 'wrong-password' : 'wrong-password', 'پسورد یا Secret Key درست نیست');
      }
      this.saveSecret(sk);
      return this.finish(vault, keys, existing.salt, backend, index, existing.ref, false, null);
    }
    this.checkPassword(password);
    // v58: the browser can hand over the Secret Key of this computer (the same one the sync uses) so there is only one
    const given = String(opts.secretKey || '').trim();
    if (given) { try { C.secretKeyBytes(given); } catch { throw this.err('wrong-password', 'Secret Key درست نیست'); } }
    // v92.5: a new drive opens with the password alone; a Secret Key is made only when asked for (useSecretKey: true) or handed over
    const sk = given || (opts.useSecretKey === true ? C.newSecretKey() : null);
    const salt = C.makeSalt(this.logN, sk ? 1 : 0);
    const keys = await this.keysFor(password, salt, sk);
    this.saveSecret(sk);
    return this.finish(vault, keys, salt, backend, DriveIndex.empty(), null, true, sk);
  }

  // first run with a plain folder as the storage (tests / development only)
  async setupLocal(dir, password, opts = {}) {
    if (!this.allowLocal) throw this.err('forbidden', 'فقط برای آزمایش');
    if (this.state() !== 'needs-setup') throw this.err('already', 'قبلاً راه‌اندازی شده');
    const vault = { backend: 'local', dir: path.resolve(dir) };
    const backend = this.makeBackend(vault);
    await backend.connect();
    return this.openOrCreate(vault, backend, password, opts);
  }

  async finish(vault, keys, salt, backend, index, ref, saveNow, newSecretKey) {
    await this.writeVault(vault, keys, salt);
    this.keys = keys;
    this.salt = salt;
    this.vault = vault;
    this.backend = backend;
    this.index = index;
    this.indexRef = ref;
    if (saveNow) {
      this.dirty = true;
      await this.saveIndex();
    }
    this.log('info', 'drive ready: ' + vault.backend);
    const st = this.status();
    if (newSecretKey) st.newSecretKey = newSecretKey; // shown once
    return st;
  }

  // ---- Telegram first run: login -> channel -> password
  async tgStart({ apiId, apiHash, phone }) {
    if (this.state() === 'ready') throw this.err('already', 'قبلاً وارد شده‌ای');
    const { TelegramLogin } = require('./backends/telegram');
    if (this.login) await this.login.close();
    this.login = new TelegramLogin({ apiId: Number(apiId), apiHash: String(apiHash || '').trim(), phone: String(phone || '').trim(), proxy: this.proxy, log: this.log });
    this.login.begin();
    return this.login.status();
  }
  async tgSubmit(kind, value) {
    if (!this.login) throw this.err('no-login', 'ورود شروع نشده');
    this.login.submit(kind, String(value || ''));
    await sleep(400);
    return this.login.status();
  }
  async tgChannels() {
    if (!this.login || this.login.status().step !== 'done') throw this.err('no-login', 'اول وارد تلگرام شو');
    return this.login.channels();
  }
  // channel: { id, accessHash, title } or { create: 'title' }
  async tgFinish({ channel, password, secretKey, useSecretKey }) {
    if (!this.login || this.login.status().step !== 'done') throw this.err('no-login', 'اول وارد تلگرام شو');
    let ch = channel;
    if (channel && channel.create) ch = await this.login.createChannel(String(channel.create).slice(0, 100) || 'Hadi Drive');
    if (!ch || !ch.id) throw this.err('no-channel', 'کانال انتخاب نشده');
    const vault = { backend: 'telegram', apiId: this.login.apiId, apiHash: this.login.apiHash, session: this.login.sessionString(), channel: { id: String(ch.id), accessHash: String(ch.accessHash), title: ch.title } };
    const backend = this.makeBackend(vault, this.login.client);
    this.login.handedOver = true;
    await backend.connect();
    const result = await this.openOrCreate(vault, backend, password, { secretKey, useSecretKey });
    this.login = null;
    return result;
  }

  // ---- 2-step code (Authenticator app). It is a lock on the app: the secret lives inside the encrypted vault.
  // (It does not make stolen files harder to open: for that the password and the Secret Key are what count.)
  checkTotp(vault, code) {
    if (!vault.totp) return;
    if (!code) throw this.err('totp-required', 'کد برنامهٔ Authenticator را وارد کن');
    const st = totp.verify(vault.totp.secret, code, vault.totp.last || 0, this.now());
    if (st < 0) throw this.err('totp-wrong', 'کد Authenticator درست نیست یا قبلاً استفاده شده');
    vault.totp.last = st; // the same code is never accepted twice
  }
  fail() {
    this.fails++;
    this.nextTry = Date.now() + Math.min(30000, 500 * 2 ** Math.min(this.fails, 6));
  }

  async unlock(password, newPassword, code, secretKeyIn) {
    if (this.state() === 'ready') return this.status();
    if (this.state() !== 'locked') throw this.err('needs-setup', 'اول راه‌اندازی کن');
    if (Date.now() < this.nextTry) throw this.err('too-fast', 'کمی صبر کن و دوباره امتحان کن');
    const salt = Buffer.from(this.cfg.salt, 'base64');
    const si = C.parseSalt(salt);
    let sk = null;
    if (si.flags & 1) {
      sk = String(secretKeyIn || '').trim() || this.loadSecret();
      if (!sk) throw this.err('need-secret-key', 'Secret Key این درایو را وارد کن');
    }
    let keys;
    let vault;
    try {
      keys = await this.keysFor(password, salt, sk);
      vault = JSON.parse(C.open(keys.vault, fs.readFileSync(this.vaultFile), 'vault').toString('utf8'));
    } catch {
      this.fail();
      throw this.err('wrong-password', 'پسورد (یا Secret Key) درست نیست');
    }
    try {
      this.checkTotp(vault, code); // before anything else is touched
    } catch (e) {
      if (e.code === 'totp-wrong') this.fail();
      throw e;
    }
    this.fails = 0;
    if (vault.totp) await this.writeVault(vault, keys, salt); // remember the used code
    const backend = this.makeBackend(vault);
    let remote = null;
    let phase = 'connect';
    try {
      await this.timed(() => backend.connect(), this.netTimeout);
      phase = 'index';
      remote = await this.timed(() => backend.getIndex(), this.indexTimeout);
      // Telegram's search can miss the index message for a moment. If this drive HAD an index before, never replace it with an
      // empty one (that would hide every file): look again, and if it is still missing stop with an error instead.
      for (let t = 0; !remote && vault.hadIndex && t < 3; t++) {
        await sleep(this.retryMs);
        remote = await this.timed(() => backend.getIndex(), this.indexTimeout);
      }
    } catch (e) {
      await backend.close().catch(() => {});
      // v63: no network (not a Telegram refusal such as an expired session): open from the encrypted copy of the index on this disk
      if (this.isNetworkError(e)) return this.openOffline(vault, keys, salt, sk, secretKeyIn, e);
      if (phase === 'connect') throw this.err('offline', 'به تلگرام وصل نشد: ' + (e.message || e));
      throw e;
    }
    if (!remote && vault.hadIndex) {
      await backend.close().catch(() => {});
      throw this.err('index-missing', 'فهرست درایو در کانال پیدا نشد (ممکن است تلگرام موقتاً جواب نداده باشد). چیزی تغییر نکرد؛ چند دقیقه بعد دوباره امتحان کن.');
    }
    let index;
    let useSalt = salt;
    if (!remote) {
      index = DriveIndex.empty();
      this.log('warn', 'index missing in storage: starting an empty one');
    } else {
      try {
        index = DriveIndex.open(keys.index, remote.blob);
      } catch {
        // the password was changed on another computer: the index uses the new password and a new salt
        if (!newPassword) {
          await backend.close();
          throw this.err('password-changed', 'پسورد درایو در کامپیوتر دیگری عوض شده؛ پسورد جدید را هم وارد کن');
        }
        let k2;
        try {
          k2 = await this.keysFor(newPassword, remote.salt, sk);
          index = DriveIndex.open(k2.index, remote.blob);
        } catch {
          await backend.close();
          this.fail();
          throw this.err('wrong-password', 'پسورد جدید درست نیست');
        }
        keys = k2;
        useSalt = remote.salt;
        await this.writeVault(vault, keys, useSalt); // this computer now uses the new password
      }
    }
    if (secretKeyIn) this.saveSecret(sk);
    this.keys = keys;
    this.salt = useSalt;
    this.vault = vault;
    this.backend = backend;
    this.index = index;
    this.indexRef = remote ? remote.ref : null;
    this.offline = false;
    this.session++;
    this.pinReset(); // v64
    if (remote) this.writeLocalIndex(useSalt, remote.blob); // v63: the same encrypted bytes that are in Telegram
    if (!remote) {
      this.dirty = true;
      await this.saveIndex();
    }
    if (!vault.hadIndex) { vault.hadIndex = true; await this.writeVault(vault, keys, useSalt); } // from now on an empty index is never made by accident
    if (remote) await this.prunePins(null).catch(() => {}); // v64: a pinned file that was deleted on another computer
    this.resumePins(); // v64: a pin that was not finished (the engine was closed) goes on
    this.flushDeletes().catch(() => {}); // v76: posts whose deletion did not finish before (no internet, program closed) are deleted now
    this.log('info', 'unlocked');
    return this.status();
  }

  async lock() {
    this.closeAllLockedTopics('lock'); // the topic keys go first (the changes are sealed into the index, which is saved next)
    this.lockInfo.clear();
    this.lockNote = null;
    this.wipePending();
    this.stopLockWatch();
    await this.flush();
    if (this.backend) await this.backend.close().catch(() => {});
    this.stopReconnect();
    this.session++;
    this.offline = false;
    this.offlineReason = '';
    this.reconnectError = '';
    this.backend = null;
    this.index = null;
    this.keys = null;
    this.vault = null;
    this.pendingTotp = null;
    this.pinReset(); // v64
    this.readConfig();
    return this.status();
  }

  // asks for the password again (and the 2-step code) before the sensitive things below
  async confirmIdentity(password, code) {
    this.need();
    if (Date.now() < this.nextTry) throw this.err('too-fast', 'کمی صبر کن و دوباره امتحان کن');
    let ok = false;
    try {
      const k = await this.keysFor(password, this.salt, C.parseSalt(this.salt).flags & 1 ? this.loadSecret() : null);
      ok = crypto.timingSafeEqual(k.master, this.keys.master);
    } catch { ok = false; }
    if (!ok) { this.fail(); throw this.err('wrong-password', 'پسورد فعلی درست نیست'); }
    try { this.checkTotp(this.vault, code); } catch (e) { if (e.code === 'totp-wrong') this.fail(); throw e; }
    this.fails = 0;
    if (this.vault.totp) await this.writeVault(this.vault, this.keys, this.salt);
  }

  // newSecretKey (v58, optional): the drive is re-keyed with this Secret Key too (used to make the drive follow the one password + Secret Key of this computer)
  // dropSecretKey (v92.5): the drive is re-keyed with the password alone; the Secret Key is no longer needed anywhere
  async changePassword(oldPassword, newPassword, code, newSecretKey, dropSecretKey) {
    this.assertOnline(); // the new index has to be saved in Telegram
    await this.confirmIdentity(oldPassword, code);
    this.checkPassword(newPassword);
    let sk = null;
    let flags = C.parseSalt(this.salt).flags;
    if (dropSecretKey) {
      flags = 0;
      sk = null;
    } else if (newSecretKey) {
      sk = String(newSecretKey).trim();
      try { C.secretKeyBytes(sk); } catch { throw this.err('wrong-password', 'Secret Key درست نیست'); }
      flags = 1;
    } else if (flags & 1) {
      sk = this.loadSecret();
    }
    const salt = C.makeSalt(this.logN, flags);
    const keys = await this.keysFor(newPassword, salt, flags & 1 ? sk : null);
    await this.exclusive(async () => {
      this.keys = keys;
      this.salt = salt;
      await this.writeVault(this.vault, keys, salt);
      this.deleteLocalIndex(); // v63: the local copy was sealed with the old key; saveIndex writes a new one with the new key
      this.dirty = true;
      await this.saveIndex();
    });
    if (dropSecretKey) this.saveSecret(null);
    else if (newSecretKey) this.saveSecret(sk);
    return this.status();
  }

  async showSecretKey(password, code) {
    await this.confirmIdentity(password, code);
    const sk = this.loadSecret();
    if (!sk) throw this.err('no-secret-key', 'این درایو Secret Key ندارد');
    return { secretKey: sk };
  }

  totpStart() {
    this.need();
    if (this.vault.totp) throw this.err('already', 'رمز دومرحله‌ای قبلاً روشن شده');
    const secret = totp.newSecret();
    this.pendingTotp = secret;
    return { secret, uri: totp.uri(secret, 'Hadi Drive', 'HadiDrive') };
  }
  async totpEnable(codeIn) {
    this.need();
    if (!this.pendingTotp) throw this.err('no-pending', 'اول «روشن کردن» را بزن');
    const st = totp.verify(this.pendingTotp, codeIn, 0, this.now());
    if (st < 0) throw this.err('totp-wrong', 'کد درست نیست؛ ساعت گوشی و کامپیوتر را چک کن');
    this.vault.totp = { secret: this.pendingTotp, last: st };
    this.pendingTotp = null;
    await this.writeVault(this.vault, this.keys, this.salt);
    return this.status();
  }
  async totpDisable(password, code) {
    await this.confirmIdentity(password, code);
    delete this.vault.totp;
    await this.writeVault(this.vault, this.keys, this.salt);
    return this.status();
  }

  need() {
    if (!this.index || !this.backend) throw this.err('locked', 'درایو قفل است');
  }

  // ---------------------------------------------------------------- offline mode (v63)
  // If Telegram can not be reached, the drive opens from an encrypted copy of the index on this disk. That copy is EXACTLY the
  // sealed bytes (AES-256-GCM, key from password + Secret Key) that are in Telegram: file names and file keys are only inside it.
  // Offline: the list, search and the pieces that are in the encrypted cache work; everything that changes something says "offline".
  timed(fn, ms) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'net-timeout' })), ms);
      Promise.resolve().then(fn).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
    });
  }
  // true: Telegram could not be reached. false: Telegram answered and refused (expired session, an RPC error): that is not "offline"
  isNetworkError(e) {
    if (e && e.errorMessage) return false; // an answer from Telegram itself
    const m = String((e && e.message) || e || '');
    if (/AUTH_KEY|SESSION_|USER_DEACTIVATED|PHONE_|منقضی/i.test(m)) return false;
    return true;
  }
  assertOnline() {
    if (this.offline) throw this.err('offline', 'آفلاین است؛ این کار فقط وقتی به تلگرام وصل باشی ممکن است');
  }
  // the local copy: one file, written atomically (temporary file + rename), mode 0600, newest + the one before it.
  // format: "HDL1" | salt length (2 bytes) | salt | sealed index. Nothing in it is readable without the password (and Secret Key).
  writeLocalIndex(salt, blob) {
    try {
      const head = Buffer.alloc(6);
      head.write('HDL1', 0, 'latin1');
      head.writeUInt16BE(salt.length, 4);
      const tmp = this.localIndexFile + '.tmp';
      fs.writeFileSync(tmp, Buffer.concat([head, salt, blob]), { mode: 0o600 });
      try { fs.renameSync(this.localIndexFile, this.localIndexPrev); } catch { /* there is no older copy yet */ }
      fs.renameSync(tmp, this.localIndexFile);
      return true;
    } catch (e) {
      this.log('warn', 'local index copy failed: ' + e.message);
      return false;
    }
  }
  deleteLocalIndex() {
    for (const f of [this.localIndexFile, this.localIndexPrev, this.localIndexFile + '.tmp']) {
      try { fs.rmSync(f, { force: true }); } catch { /* nothing */ }
    }
  }
  readLocalIndexes() {
    const out = [];
    for (const f of [this.localIndexFile, this.localIndexPrev]) {
      try {
        const b = fs.readFileSync(f);
        if (b.length < 7 || b.toString('latin1', 0, 4) !== 'HDL1') continue;
        const n = b.readUInt16BE(4);
        if (6 + n >= b.length) continue;
        out.push({ salt: b.subarray(6, 6 + n), blob: b.subarray(6 + n) });
      } catch { /* missing or unreadable */ }
    }
    return out;
  }
  // called by unlock() when Telegram could not be reached. Without a usable copy (or when this drive never had an index) the old
  // behaviour stays: an "offline" error. An empty index is never made here.
  openOffline(vault, keys, salt, sk, secretKeyIn, cause) {
    const msg = (cause && cause.message) || String(cause);
    const fail = () => this.err('offline', 'به تلگرام وصل نشد: ' + msg);
    if (!vault.hadIndex) throw fail();
    let index = null;
    for (const c of this.readLocalIndexes()) {
      try { index = DriveIndex.open(keys.index, c.blob); break; } catch { /* wrong key (password changed elsewhere) or damaged: try the older copy */ }
    }
    if (!index) throw fail();
    if (secretKeyIn) this.saveSecret(sk);
    this.keys = keys;
    this.salt = salt;
    this.vault = vault;
    this.backend = new OfflineBackend();
    this.index = index;
    this.indexRef = null;
    this.offline = true;
    this.offlineReason = msg;
    this.reconnectError = '';
    this.session++;
    this.pinReset(); // v64: the pins are in the local vault, so pinned files are complete offline
    this.log('warn', 'unlocked OFFLINE: ' + msg);
    this.startReconnect();
    return this.status();
  }
  startReconnect() {
    this.stopReconnect();
    this.reconnectTimer = setInterval(() => { this.goOnline().catch(() => {}); }, this.reconnectMs);
    if (this.reconnectTimer.unref) this.reconnectTimer.unref();
  }
  stopReconnect() {
    clearInterval(this.reconnectTimer);
    this.reconnectTimer = null;
  }
  // every 30 seconds and with the "reconnect" button: try Telegram again
  async goOnline() {
    if (!this.index || !this.offline) return this.status();
    if (!this.reconnecting) this.reconnecting = this.tryOnline().finally(() => { this.reconnecting = null; });
    return this.reconnecting;
  }
  async tryOnline() {
    const session = this.session;
    const backend = this.makeBackend(this.vault);
    const stay = async (msg) => { // still offline (nothing was changed)
      await backend.close().catch(() => {});
      if (this.offline && session === this.session) this.reconnectError = msg;
      return this.status();
    };
    let remote = null;
    try {
      await this.timed(() => backend.connect(), this.netTimeout);
      remote = await this.timed(() => backend.getIndex(), this.indexTimeout);
      for (let t = 0; !remote && t < 3; t++) { // offline is only possible for a drive that had an index
        await sleep(this.retryMs);
        remote = await this.timed(() => backend.getIndex(), this.indexTimeout);
      }
    } catch (e) {
      return stay((e && e.message) || String(e));
    }
    // v60 guard: no index in the channel -> do not go online, stay offline (the copy on this disk is untouched)
    if (!remote) return stay('فهرست درایو در کانال پیدا نشد؛ تا پیدا شدن آن آفلاین می‌مانی');
    let index;
    try {
      index = DriveIndex.open(this.keys.index, remote.blob);
    } catch {
      return stay('فهرست کانال با پسورد این کامپیوتر باز نشد (شاید پسورد در کامپیوتر دیگری عوض شده)؛ درایو را قفل کن و با پسورد جدید باز کن');
    }
    if (!this.offline || session !== this.session || !this.keys) { await backend.close().catch(() => {}); return this.status(); } // locked meanwhile
    // nothing could be changed while offline, so there is nothing to merge: Telegram's index wins
    this.writeLocalIndex(remote.salt, remote.blob);
    const oldIndex = this.index;
    this.index = index;
    this.index.adopt(oldIndex); // v68
    this.indexRef = remote.ref;
    this.backend = backend;
    this.offline = false;
    this.offlineReason = '';
    this.reconnectError = '';
    this.stopReconnect();
    this.cacheRatios.clear();
    await this.prunePins(oldIndex).catch(() => {}); // v64
    this.resumePins(); // v64
    this.log('info', 'back online');
    return this.status();
  }

  // ---------------------------------------------------------------- index storage (one writer at a time)
  exclusive(fn) {
    const run = this.lock_.then(fn, fn);
    this.lock_ = run.catch(() => {});
    return run;
  }
  async refresh() {
    if (this.dirty || this.offline) return; // unsaved changes of ours: do not throw them away (offline: there is nothing to read)
    let ref;
    try {
      ref = await this.backend.getIndexRef();
    } catch {
      return;
    }
    if (ref && ref !== this.indexRef) {
      const r = await this.backend.getIndex();
      if (r) {
        const oldIndex = this.index;
        this.index = DriveIndex.open(this.keys.index, r.blob);
        this.index.adopt(oldIndex); // v68: a topic that is open stays open
        this.indexRef = r.ref;
        this.cacheRatios.clear();
        this.writeLocalIndex(r.salt, r.blob);
        await this.prunePins(oldIndex).catch(() => {}); // v64: a pinned file that another computer deleted
        this.log('info', 'index reloaded (changed on another computer)');
      }
    }
  }
  async saveIndex() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.dirty || !this.index) return;
    this.assertOnline(); // never writes anything to the storage while offline
    try {
      const blob = this.index.seal(this.keys.index);
      this.indexRef = await this.backend.putIndex(this.salt, blob);
      this.writeLocalIndex(this.salt, blob); // v63: what was just saved in Telegram is also kept (encrypted) on this disk
      this.dirty = false;
      this.saveError = '';
    } catch (e) {
      this.saveError = e.message || String(e);
      this.log('error', 'index save failed: ' + this.saveError);
      this.saveTimer = setTimeout(() => this.exclusive(() => this.saveIndex()), 15000);
      throw e;
    }
  }
  scheduleSave(ms = 2000) {
    this.assertOnline();
    this.dirty = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.exclusive(() => this.saveIndex()).catch(() => {}), ms);
  }
  async flush() {
    if (this.index && this.dirty) await this.exclusive(() => this.saveIndex()).catch(() => {});
  }
  // change the index: fresh copy first, then the change, then it is saved (now, or a bit later when `later`)
  mutate(fn, later) {
    this.need();
    this.assertOnline(); // offline: nothing may change (checked before anything is touched)
    return this.exclusive(async () => {
      this.assertOnline();
      await this.refresh();
      const r = fn(this.index);
      this.dirty = true;
      if (later) this.scheduleSave();
      else await this.saveIndex();
      return r;
    });
  }

  // ---------------------------------------------------------------- browsing
  list(folder) {
    this.need();
    const id = folder || ROOT;
    if (!this.index.folder(id)) throw this.err('not-found', 'پوشه پیدا نشد');
    return { folder: id, path: this.index.pathOf(id), lock: this.lockPub(id), ...this.withCached(this.index.list(id)) };
  }
  rootCount() {
    this.need();
    return this.index.cardCounts().get(ROOT) || 0;
  }
  tree() {
    this.need();
    const counts = this.index.cardCounts();
    return this.index.tree().map((f) => ({ ...f, n: counts.get(f.id) || 0 }));
  }
  search(q) {
    this.need();
    return this.withCached(this.index.search(q));
  }
  async reload() {
    this.need();
    if (this.offline) { await this.goOnline(); return; } // the refresh button also tries to get back online
    await this.exclusive(async () => {
      this.dirty = false;
      this.indexRef = null;
      await this.refresh();
    });
  }
  mkdir(parent, name) {
    return this.mutate((ix) => ix.mkdir(parent || ROOT, name));
  }
  rename(kind, id, name) {
    return this.mutate((ix) => ix.rename(kind, id, name));
  }
  move(items, to) {
    return this.mutate((ix) => ix.move(items, to || ROOT));
  }
  async remove(items) {
    const gone = await this.mutate((ix) => ix.remove(items));
    const ids = gone.flatMap((f) => f.parts.map((p) => p.msg));
    for (const f of gone) await this.cacheDrop(f);
    await this.pinForget(gone.map((f) => f.id)); // v64: a deleted file is not pinned any more
    // v76: the posts (parts) are deleted from the storage for real and the answer says so. Before, the call was thrown away (only a log line), so a
    // failure, a closed program or a lost connection left the post / image in the channel for ever and nobody knew.
    let pending = 0;
    let error = '';
    if (ids.length) {
      await this.queueDelete(ids);
      const r = await this.flushDeletes();
      pending = r.left;
      error = r.error || '';
    }
    return { removed: gone.length, pending, error };
  }
  // v76: ids of storage posts that still have to be deleted (the file is already gone from the index). They are kept in the encrypted vault of this
  // computer, so they are tried again at the next start / the next delete until Telegram has really removed them.
  pendingDel() {
    return (this.vault && Array.isArray(this.vault.pendingDel) && this.vault.pendingDel) || [];
  }
  async queueDelete(ids) {
    if (!this.vault || !ids.length) return;
    const all = new Set(this.pendingDel().map(String));
    for (const id of ids) all.add(String(id));
    this.vault.pendingDel = [...all];
    await this.writeVault(this.vault, this.keys, this.salt);
  }
  flushDeletes() {
    this.flushP = (this.flushP || Promise.resolve()).then(() => this.flushNow(), () => this.flushNow());
    return this.flushP;
  }
  async flushNow() {
    const left = () => this.pendingDel().length;
    if (!this.vault || !this.backend || this.offline || !left()) return { left: left(), error: '' };
    const todo = [...this.pendingDel()];
    const done = new Set();
    let error = '';
    for (let i = 0; i < todo.length; i += 90) {
      const chunk = todo.slice(i, i + 90);
      try {
        await this.backend.deleteParts(chunk);
        for (const id of chunk) done.add(id);
      } catch (e) {
        error = String((e && e.message) || e);
        this.log('warn', 'could not delete parts (will retry): ' + error);
        if (e && e.code === 'offline') break;
      }
    }
    if (done.size) {
      this.vault.pendingDel = this.pendingDel().filter((id) => !done.has(id));
      await this.writeVault(this.vault, this.keys, this.salt);
    }
    return { left: left(), error };
  }

  // ---------------------------------------------------------------- diary cards (v67)
  cardOut(c) {
    return { ...c, files: this.withCached({ files: c.files || [] }).files };
  }
  cardsList(folder) {
    this.need();
    const id = folder || ROOT;
    if (!this.index.folder(id)) throw this.err('not-found', 'پوشه پیدا نشد');
    const folders = this.index.list(id).folders.map((f) => ({ ...f, n: this.index.cardsIn(f.id).length }));
    return { folder: id, path: this.index.pathOf(id), lock: this.lockPub(id), folders, cards: this.index.cardsIn(id).map((c) => this.cardOut(c)) };
  }
  cardsSearch(q) {
    this.need();
    return { cards: this.index.searchCards(q).map((c) => this.cardOut(c)) };
  }
  cardsTrash() {
    this.need();
    return { cards: this.index.trashed().map((c) => this.cardOut(c)) };
  }
  cardTags() {
    this.need();
    return { tags: this.index.tagCounts() };
  }
  cardRandom(exclude, not) {
    this.need();
    const c = this.index.randomCard(exclude, not);
    return { card: c ? this.cardOut(c) : null };
  }
  async cardSave(b) {
    const p = { id: b.id, folder: b.folder, text: b.text, tags: b.tags, star: b.star };
    if (String(b.id || '').startsWith('f:')) p.fromFile = String(b.id).slice(2);
    const c = await this.mutate((ix) => ix.saveCard(p));
    return { card: this.cardOut({ ...c, files: this.index.cardFiles(c.id).map((f) => this.index.pub(f)) }) };
  }
  async cardMove(id, to) {
    await this.mutate((ix) => ix.moveCard(id, to || ROOT));
    return { ok: true };
  }
  async cardTrash(ids, on) {
    await this.mutate((ix) => { for (const id of ids) if (ix.d.cards[id]) ix.trashCard(id, on); });
    return { ok: true };
  }
  // delete for good: the attached files go from the storage too (same cleanup as deleting a file)
  async cardPurge(ids) {
    this.need();
    let n = 0;
    let pending = 0;
    let error = '';
    const track = (r) => { if (r) { pending = Math.max(pending, r.pending || 0); error = r.error || error; } };
    for (const id of ids) {
      if (String(id).startsWith('f:')) { track(await this.remove([{ kind: 'file', id: String(id).slice(2) }])); n++; continue; }
      if (!this.index.d.cards[id]) continue;
      const files = this.index.cardFiles(id);
      if (files.length) track(await this.remove(files.map((f) => ({ kind: 'file', id: f.id }))));
      await this.mutate((ix) => { delete ix.d.cards[id]; });
      n++;
    }
    return { removed: n, pending, error };
  }
  async cardsPurgeTrash() {
    this.need();
    return this.cardPurge(this.index.trashed().map((c) => c.id));
  }
  async folderSet(id, p) {
    const f = await this.mutate((ix) => ix.setFolderProps(id, p || {}));
    return { folder: f };
  }

  // ---------------------------------------------------------------- locked topics (v68)
  // A topic (a folder of the diary, with everything below it) can be locked with its own random 256-bit key. The content of a locked topic
  // is sealed with that key and kept inside the encrypted index as one blob; it is NOT in the index while the topic is closed.
  // The topic key is wrapped twice and never stored in the clear:
  //   1. in a KEY FILE (*.hdlock) that you keep on a USB flash: AES-256-GCM, the wrapping key comes from scrypt(lock password) + the lock Secret Key
  //   2. under a RECOVERY CODE (160 random bits, written on paper): kept in the index, so a lost / damaged key file is not the end
  // To open a topic you need the drive to be unlocked, the key file (flash plugged in), the lock password and the lock Secret Key.
  // The key lives only in memory and is wiped when the topic closes: flash pulled out, idle for a while, drive locked, engine closed.
  lockPub(id) {
    const l = this.index.lockOf(id);
    if (!l) return null;
    const info = this.lockInfo.get(l) || {};
    return { id: l, self: l === id, open: this.index.isOpen(l), via: this.index.isOpen(l) ? info.via || null : null, sk: this.hasLockSecret(l), pw: this.hasLockPassword(l) };
  }
  lockCfg() {
    const c = (this.vault && this.vault.lockCfg) || {};
    return { idleMin: Number.isFinite(c.idleMin) ? c.idleMin : 30, watch: c.watch !== false };
  }
  async lockCfgSet(p) {
    this.need();
    const cur = this.lockCfg();
    const idleMin = p && p.idleMin !== undefined ? Number(p.idleMin) : cur.idleMin;
    if (!Number.isFinite(idleMin) || idleMin < 0 || idleMin > 1440) throw this.err('bad-value', 'مدت بی‌کاری درست نیست');
    this.vault.lockCfg = { idleMin: Math.round(idleMin), watch: p && p.watch !== undefined ? !!p.watch : cur.watch };
    await this.writeVault(this.vault, this.keys, this.salt);
    return this.lockCfg();
  }
  lockTouch() {
    this.lockTouchAt = this.now();
  }
  hasLockSecret(id) {
    return !!(this.vault && this.vault.lockSk && this.vault.lockSk[id]);
  }
  hasLockPassword(id) {
    return !!(this.vault && this.vault.lockPw && this.vault.lockPw[id]);
  }
  // the remembered Secret Key / password of a topic (kept only in the sealed vault)
  async forgetLockMemory(folder) {
    let ch = false;
    for (const k of ['lockSk', 'lockPw']) if (this.vault[k] && this.vault[k][folder]) { const m = { ...this.vault[k] }; delete m[folder]; this.vault[k] = m; ch = true; }
    if (ch) await this.writeVault(this.vault, this.keys, this.salt);
  }
  keyName(kid) {
    return 'HadiDrive-' + kid + '.hdlock';
  }
  checkLockPassword(password) {
    try { this.checkPassword(password); } catch (e) { throw this.err('weak-password', e.message.replace('پسورد', 'رمز قفل')); }
  }
  recWrap(code, lk, folder) {
    return C.seal(C.recoveryKey(code), lk, 'lockrec:' + folder).toString('base64');
  }
  async makeKeyfile(kid, folder, lk, password, sk) {
    const salt = C.makeSalt(this.logN, sk ? 1 : 0); // v92.5: no Secret Key -> flag 0, the password alone opens the file
    const wrap = C.sub(await C.deriveMaster(password, salt, sk), 'lockfile');
    const ct = C.seal(wrap, lk, 'hdkey:' + kid + ':' + folder);
    return Buffer.from(JSON.stringify({ hadidrive: 'lock', v: 1, kid, folder, salt: salt.toString('base64'), ct: ct.toString('base64') }, null, 1) + '\n', 'utf8');
  }
  wipePending() {
    for (const p of this.pendingLocks.values()) p.lk.fill(0);
    this.pendingLocks.clear();
  }
  pathThere(p) {
    return Promise.race([fs.promises.access(p).then(() => true, () => false), sleep(1500).then(() => true)]); // a drive that hangs is not proof that it was pulled out
  }
  driveError(e) {
    const code = (e && e.code) || '';
    return this.err('lock-drive', 'این درایو یا پوشه در دسترس نیست. اگر فلش با BitLocker قفل است اول در ویندوز بازش کن (' + (code || (e && e.message) || '?') + ')');
  }

  // the drives that can hold a key file. On Windows the list comes from WMI (letter, label, kind); `ready` = it can be read right now
  // (a flash locked by BitLocker is listed but not ready).
  async lockDrives() {
    const out = [];
    const add = async (p, label, kind) => { out.push({ path: p, letter: /^[A-Za-z]:/.test(p) ? p.slice(0, 2).toUpperCase() : '', label: label || '', kind, ready: await this.pathThere(p) && fs.existsSync(p) }); };
    for (const r of this.extraDriveRoots) await add(r, path.basename(r), 'removable');
    if (process.platform === 'win32') {
      let rows = [];
      try {
        const txt = await new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,DriveType,VolumeName | ConvertTo-Json -Compress'], { timeout: 7000, windowsHide: true, maxBuffer: 1 << 20 }, (err, so) => (err ? reject(err) : resolve(String(so)))));
        const j = JSON.parse(txt);
        rows = Array.isArray(j) ? j : j ? [j] : [];
      } catch { rows = []; }
      if (!rows.length) for (let c = 67; c <= 90; c++) { const L = String.fromCharCode(c) + ':'; if (fs.existsSync(L + '\\')) rows.push({ DeviceID: L, DriveType: 0, VolumeName: '' }); }
      const kinds = { 2: 'removable', 3: 'fixed', 4: 'network', 5: 'cd' };
      for (const r of rows) if (r && /^[A-Za-z]:$/.test(String(r.DeviceID || ''))) await add(r.DeviceID + '\\', r.VolumeName, kinds[r.DriveType] || 'other');
    }
    const rank = { removable: 0, fixed: 1, network: 2, other: 3, cd: 4 };
    return out.sort((a, b) => (rank[a.kind] - rank[b.kind]) || a.path.localeCompare(b.path));
  }
  // the key file of topic `kid` in a drive / folder (the drive root and its HadiDrive folder are searched) or the file itself
  findKeyfile(target, kid) {
    const t = String(target || '');
    if (!t || !path.isAbsolute(t)) throw this.err('lock-nokey', 'محل فایل کلید را انتخاب کن');
    let st;
    try { st = fs.statSync(t); } catch (e) { throw this.driveError(e); }
    const cands = [];
    if (st.isFile()) cands.push(t);
    else {
      for (const dir of [t, path.join(t, 'HadiDrive')]) {
        try { for (const n of fs.readdirSync(dir)) if (/\.hdlock$/i.test(n)) cands.push(path.join(dir, n)); } catch (e) { if (dir === t) throw this.driveError(e); }
      }
    }
    for (const f of cands) {
      try {
        if (fs.statSync(f).size > 8192) continue;
        const kf = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (kf && kf.hadidrive === 'lock' && kf.kid === kid && typeof kf.salt === 'string' && typeof kf.ct === 'string') return { file: f, kf };
      } catch { /* not a key file */ }
    }
    throw this.err('lock-nokey', cands.length ? 'روی این درایو فایل کلید هست ولی مال این تاپیک نیست (یا نسخهٔ قدیمی است)' : 'روی این درایو فایل کلید پیدا نشد');
  }

  // step 1 of locking (or re-keying) a topic: makes the key, the Secret Key and the recovery code; nothing is changed in the drive yet
  // v92.5: by default a lock = key file + lock password (no Secret Key, no recovery code). opts.legacy brings the old extras back (tests only).
  async lockPrepare(folder, password, opts) {
    opts = opts || {};
    this.need();
    this.assertOnline();
    const ix = this.index;
    if (!folder || folder === ROOT || !ix.folder(folder)) throw this.err('not-found', 'تاپیک پیدا نشد');
    const cur = ix.lockOf(folder);
    if (cur && cur !== folder) throw this.err('lock-nested', 'این تاپیک داخل یک تاپیک قفل‌دار است؛ قفل داخل قفل ممکن نیست');
    const inner = ix.lockIn(folder);
    if (inner && inner !== folder) throw this.err('lock-nested', 'داخل این تاپیک یک تاپیک قفل‌دار هست؛ قفل داخل قفل ممکن نیست');
    if (cur === folder && !ix.isOpen(folder)) throw this.err('lock-closed', 'برای کلید جدید اول تاپیک را باز کن');
    this.checkLockPassword(password);
    const lk = C.randomBytes(32);
    const sk = opts.legacy ? C.newSecretKey() : null;
    const kid = C.randomBytes(8).toString('hex');
    const recovery = opts.legacy ? C.newRecoveryCode() : null;
    const keyfile = await this.makeKeyfile(kid, folder, lk, String(password), sk);
    for (const [id, p] of this.pendingLocks) if (this.now() - p.at > 3600000) { p.lk.fill(0); this.pendingLocks.delete(id); }
    const pid = crypto.randomBytes(8).toString('hex');
    this.pendingLocks.set(pid, { folder, lk, kid, rec: recovery ? this.recWrap(recovery, lk, folder) : '', recovery, keyfile, saved: [], at: this.now() });
    const out = { pending: pid, keyName: this.keyName(kid), rekey: cur === folder };
    if (opts.legacy) { out.secretKey = sk; out.recovery = recovery; }
    return out;
  }
  // step 2: write the key file into <drive>/HadiDrive/ and read it back (the same bytes must come out). Can be done on several drives.
  async lockKeyfileSave(pid, target) {
    const p = this.pendingLocks.get(pid);
    if (!p) throw this.err('lock-pending', 'این مرحله دیگر معتبر نیست؛ دوباره از اول شروع کن');
    const t = String(target || '');
    if (!t || !path.isAbsolute(t)) throw this.err('lock-drive', 'یک درایو یا پوشه انتخاب کن');
    const dir = path.join(t, 'HadiDrive');
    const file = path.join(dir, this.keyName(p.kid));
    try {
      if (!fs.statSync(t).isDirectory()) throw Object.assign(new Error('not a folder'), { code: 'ENOTDIR' });
      fs.mkdirSync(dir, { recursive: true });
      const fd = fs.openSync(file, 'w');
      try { fs.writeSync(fd, p.keyfile); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      if (!fs.readFileSync(file).equals(p.keyfile)) throw Object.assign(new Error('read-back differs'), { code: 'EIO' });
    } catch (e) {
      throw this.err('lock-drive', 'فایل کلید روی این درایو نوشته نشد (' + (e.code || e.message) + '). اگر فلش با BitLocker قفل است اول بازش کن');
    }
    if (!p.saved.includes(file)) p.saved.push(file);
    return { saved: [...p.saved] };
  }
  // step 3: the recovery code is typed again from the paper, then the lock is made (a pending lock changes nothing until here)
  async lockCommit(pid, recoveryTyped) {
    this.need();
    this.assertOnline();
    const p = this.pendingLocks.get(pid);
    if (!p) throw this.err('lock-pending', 'این مرحله دیگر معتبر نیست؛ دوباره از اول شروع کن');
    if (!p.saved.length) throw this.err('lock-nofile', 'اول فایل کلید را روی یک درایو (مثلاً فلش) ذخیره کن');
    if (p.recovery) {
      let typed;
      try { typed = C.recoveryBytes(recoveryTyped); } catch { throw this.err('lock-recovery', 'کد بازیابی کامل و درست نوشته نشده'); }
      if (!typed.equals(C.recoveryBytes(p.recovery))) throw this.err('lock-recovery', 'کد بازیابی با چیزی که نشان داده شد یکی نیست؛ دوباره از روی برگه بنویس');
    }
    const folder = p.folder;
    const files = this.index.filesUnder(folder).map((x) => x.file).filter((f) => this.isPinned(f.id));
    if (files.length) await this.dropPins(files, true); // pinned pieces of a locked topic would stay readable on this computer
    await this.mutate((ix) => {
      const cur = ix.lockOf(folder);
      if (!ix.folder(folder) || (cur && cur !== folder) || (cur === folder && !ix.isOpen(folder))) throw this.err('lock-nested', 'در این فاصله وضع تاپیک عوض شد؛ دوباره امتحان کن');
      ix.setLock(folder, { id: folder, v: p.rec ? 1 : 2, kid: p.kid, ...(p.rec ? { rec: p.rec } : {}), created: this.now() }, p.lk);
    });
    this.lockInfo.set(folder, { via: 'file', keyPath: p.saved[0], miss: 0 });
    this.lockTouch();
    this.ensureLockWatch();
    await this.forgetLockMemory(folder); // a re-key makes the old remembered Secret Key / password useless
    p.lk.fill(0);
    this.pendingLocks.delete(pid);
    return { ok: true, folder, saved: p.saved.length };
  }
  lockCancel(pid) {
    const p = this.pendingLocks.get(pid);
    if (p) { p.lk.fill(0); this.pendingLocks.delete(pid); }
    return { ok: true };
  }
  // open a topic: with the key file (drive / folder / file) + lock password + lock Secret Key, or with the recovery code alone
  async lockOpen(folder, o) {
    this.need();
    o = o || {};
    const ix0 = this.index;
    const L = ix0.d.locks[folder];
    if (!L || !ix0.d.folders[folder]) throw this.err('not-locked', 'این تاپیک قفل ندارد');
    if (ix0.isOpen(folder)) return { ok: true, open: true, via: (this.lockInfo.get(folder) || {}).via || null };
    if (this.now() < (this.lockNext.get(folder) || 0)) throw this.err('too-fast', 'کمی صبر کن و دوباره امتحان کن');
    const bad = (code, msg) => {
      const n = (this.lockFails.get(folder) || 0) + 1;
      this.lockFails.set(folder, n);
      this.lockNext.set(folder, this.now() + Math.min(30000, 500 * 2 ** Math.min(n, 6)));
      return this.err(code, msg);
    };
    let lk;
    let via = 'file';
    let keyPath = null;
    let sk = '';
    let pwd = '';
    let usedMemory = false;
    if (o.recovery) {
      via = 'recovery';
      try { lk = C.open(C.recoveryKey(o.recovery), Buffer.from(L.rec || '', 'base64'), 'lockrec:' + folder); } catch { throw bad('lock-wrong', 'کد بازیابی درست نیست'); }
    } else {
      const found = this.findKeyfile(o.path || o.drive, L.kid);
      keyPath = found.file;
      // v92.5: a key file made now needs only the password; an old one (made with a Secret Key) still asks for it
      const salt = Buffer.from(found.kf.salt, 'base64');
      const needSk = !!(C.parseSalt(salt).flags & 1);
      if (needSk) {
        sk = String(o.secretKey || '').trim() || (this.vault.lockSk && this.vault.lockSk[folder]) || '';
        if (!sk) throw this.err('lock-need-sk', 'Secret Key این قفل را وارد کن');
      }
      const typedPw = String(o.password || '');
      pwd = typedPw || (this.vault.lockPw && this.vault.lockPw[folder]) || '';
      usedMemory = !typedPw && !!pwd;
      if (!pwd) throw this.err('lock-wrong', 'رمز قفل را وارد کن');
      try {
        const wrap = C.sub(await C.deriveMaster(pwd, salt, needSk ? sk : null), 'lockfile');
        lk = C.open(wrap, Buffer.from(found.kf.ct, 'base64'), 'hdkey:' + found.kf.kid + ':' + folder);
      } catch {
        if (usedMemory) await this.forgetLockMemory(folder); // the remembered password does not fit any more: ask again
        throw bad('lock-wrong', needSk ? 'رمز یا Secret Key درست نیست' : 'رمز درست نیست');
      }
    }
    const ix = this.index; // (it can have been reloaded while the password was being worked out)
    if (!ix || !ix.d.locks[folder]) throw this.err('not-locked', 'این تاپیک دیگر قفل ندارد');
    try { ix.openLock(folder, lk); } finally { lk.fill(0); }
    this.lockFails.delete(folder);
    this.lockNext.delete(folder);
    this.lockInfo.set(folder, { via, keyPath, miss: 0 });
    this.lockTouch();
    this.ensureLockWatch();
    if (via === 'file' && typeof o.remember === 'boolean') {
      const m = { ...(this.vault.lockSk || {}) };
      if (o.remember && sk) m[folder] = sk; else delete m[folder];
      this.vault.lockSk = m;
      const pm = { ...(this.vault.lockPw || {}) };
      if (o.remember && pwd) pm[folder] = pwd; else delete pm[folder];
      this.vault.lockPw = pm;
      await this.writeVault(this.vault, this.keys, this.salt);
    }
    this.log('info', 'locked topic opened (' + via + ')');
    return { ok: true, open: true, via };
  }
  closeLockNow(id, reason) {
    if (!this.index) return false;
    const was = this.index.closeLock(id);
    this.lockInfo.delete(id);
    if (was) {
      this.lockNote = { id, reason, at: this.now() };
      if (!this.offline) { // the sealed content is now in the index: it is saved soon (offline nothing could have changed)
        this.dirty = true;
        try { this.scheduleSave(500); } catch { /* the next save does it */ }
      }
    }
    return was;
  }
  closeAllLockedTopics(reason) {
    if (!this.index) return 0;
    let n = 0;
    for (const id of [...this.index.lockKeys.keys()]) if (this.closeLockNow(id, reason)) n++;
    return n;
  }
  async lockClose(folder) {
    this.need();
    if (folder) this.closeLockNow(folder, 'manual');
    else this.closeAllLockedTopics('manual');
    return { ok: true, locks: { open: [...this.index.lockKeys.keys()], note: this.lockNote } };
  }
  // take the lock away for good (the topic is open): its content goes back into the normal index
  async lockRemove(folder) {
    this.need();
    this.assertOnline();
    if (!this.index.d.locks[folder]) throw this.err('not-locked', 'این تاپیک قفل ندارد');
    if (!this.index.isOpen(folder)) throw this.err('lock-closed', 'اول تاپیک را باز کن');
    await this.mutate((ix) => ix.removeLock(folder));
    this.lockInfo.delete(folder);
    await this.forgetLockMemory(folder);
    return { ok: true };
  }
  ensureLockWatch() {
    if (this.lockTimer) return;
    this.lockTimer = setInterval(() => { this.lockTick().catch(() => {}); }, 2000);
    if (this.lockTimer.unref) this.lockTimer.unref();
  }
  stopLockWatch() {
    clearInterval(this.lockTimer);
    this.lockTimer = null;
  }
  // every 2 seconds while a topic is open: idle for too long, or the flash (the key file) is gone -> close it
  async lockTick() {
    if (!this.index || !this.index.lockKeys.size) { this.stopLockWatch(); return; }
    const cfg = this.lockCfg();
    for (const id of [...this.index.lockKeys.keys()]) {
      if (cfg.idleMin > 0 && this.now() - this.lockTouchAt > cfg.idleMin * 60000) { this.closeLockNow(id, 'idle'); continue; }
      const info = this.lockInfo.get(id);
      if (cfg.watch && info && info.via === 'file' && info.keyPath) {
        info.miss = (await this.pathThere(info.keyPath)) ? 0 : (info.miss || 0) + 1;
        if (info.miss >= 4) this.closeLockNow(id, 'flash'); // 4 misses in a row = 8 s: a USB hiccup does not close the topic
      }
    }
    if (!this.index || !this.index.lockKeys.size) this.stopLockWatch();
  }

  // ---------------------------------------------------------------- encrypted disk cache (v59)
  // What is cached is EXACTLY what Telegram stores: AES-256-GCM frames, still encrypted with the file's own random key.
  // That key only exists inside the encrypted index (opened by password + Secret Key), so the cache folder alone is
  // useless: no plaintext of any file is ever written to disk. The cache file names are HMAC-SHA256 values made with a
  // random key that lives in the encrypted vault, so a name tells nothing about the file or its position.
  // Every cached frame is checked again (GCM tag) when it is read; a damaged or swapped piece is deleted and downloaded again.
  cacheMax() {
    const v = this.vault && this.vault.cacheMax;
    return typeof v === 'number' && v >= 0 ? v : CACHE_DEFAULT;
  }
  async ensureCacheKey() {
    if (!this.vault.cacheKey) {
      if (!this.cacheKeyJob) {
        this.cacheKeyJob = (async () => {
          this.vault.cacheKey = crypto.randomBytes(32).toString('base64');
          this.pinNameSet = null; // v64
          await this.writeVault(this.vault, this.keys, this.salt);
        })().finally(() => { this.cacheKeyJob = null; });
      }
      await this.cacheKeyJob; // parallel streams wait for the same single key
    }
    return Buffer.from(this.vault.cacheKey, 'base64');
  }
  segName(ck, file, part, s) {
    return crypto.createHmac('sha256', ck).update(`${file.prefix}|${part.msg}|${s}`).digest('hex').slice(0, 40) + '.seg';
  }
  cacheScan() {
    if (this.cacheIdx) return this.cacheIdx;
    this.cacheIdx = new Map();
    this.cacheUsed = 0;
    try {
      fs.mkdirSync(this.cacheDir, { recursive: true });
      for (const n of fs.readdirSync(this.cacheDir)) {
        const p = path.join(this.cacheDir, n);
        if (!n.endsWith('.seg')) { fs.rmSync(p, { force: true }); continue; } // leftovers of an interrupted write
        const st = fs.statSync(p);
        this.cacheIdx.set(n, { size: st.size, t: st.mtimeMs });
      }
    } catch { /* an unreadable cache is just an empty cache */ }
    this.cacheRecount();
    return this.cacheIdx;
  }
  cacheInfo() {
    const ix = this.cacheScan();
    let pinSegs = 0;
    for (const n of this.pinNames()) if (ix.has(n)) pinSegs++;
    // v64: `used` / `files` are the normal cache only; the pinned pieces are listed apart and never count against `max`
    return { on: this.cacheMax() > 0, max: this.cacheMax(), used: this.cacheUsed, files: ix.size - pinSegs, pin: { files: this.pinIdSet.size, bytes: this.pinUsed, segs: pinSegs } };
  }
  // v66 (Telegram-style storage management): the cache split by kind of file, clearing by kind, and "keep media" for N days.
  // Only names (HMAC) + sizes + last-use times are looked at; no cache file is read or decrypted. Pinned pieces are never counted or removed here.
  catOf(mime) {
    const m = String(mime || '');
    return m.startsWith('image/') ? 'photos' : m.startsWith('video/') ? 'videos' : m.startsWith('audio/') ? 'music' : 'files';
  }
  cacheNameCats() {
    const map = new Map();
    if (!this.index || !this.vault || !this.vault.cacheKey) return map;
    const ck = Buffer.from(this.vault.cacheKey, 'base64');
    for (const f of Object.values(this.index.d.files)) {
      const c = this.catOf(f.mime);
      for (const sg of this.segsOf(f, ck)) map.set(sg.name, c);
    }
    return map;
  }
  cacheKeepDays() {
    const v = this.vault && this.vault.cacheKeep;
    return typeof v === 'number' && v > 0 ? Math.floor(v) : 0; // 0 = keep for ever
  }
  cacheBreakdown() {
    const ix = this.cacheScan();
    const names = this.cacheNameCats();
    const pn = this.pinNames();
    const cats = { photos: { bytes: 0, segs: 0 }, videos: { bytes: 0, segs: 0 }, music: { bytes: 0, segs: 0 }, files: { bytes: 0, segs: 0 }, other: { bytes: 0, segs: 0 } };
    for (const [n, e] of ix) {
      if (pn.has(n)) continue;
      const c = cats[names.get(n)] || cats.other; // a piece of no file in the index (deleted file, old leftovers) = "other"
      c.bytes += e.size;
      c.segs++;
    }
    return { ...this.cacheInfo(), cats, keepDays: this.cacheKeepDays(), dir: this.cacheDir };
  }
  // clear only the chosen kinds (photos / videos / music / files / other); pinned pieces stay
  cacheClearCats(list) {
    const want = new Set((Array.isArray(list) ? list : []).map(String));
    const ix = this.cacheScan();
    const names = this.cacheNameCats();
    const pn = this.pinNames();
    for (const n of [...ix.keys()]) {
      if (pn.has(n)) continue;
      if (want.has(names.get(n) || 'other')) this.cacheDel(n);
    }
    return this.cacheBreakdown();
  }
  // "keep media": pieces not used for N days are removed (pinned ones never)
  cacheSweep() {
    this.lastSweep = Date.now();
    const days = this.cacheKeepDays();
    if (!days) return 0;
    const ix = this.cacheScan();
    const pn = this.pinNames();
    const limit = Date.now() - days * 86400000;
    let n = 0;
    for (const [name, e] of [...ix.entries()]) {
      if (!pn.has(name) && e.t < limit) { this.cacheDel(name); n++; }
    }
    return n;
  }
  async cacheKeepSet(days) {
    this.need();
    const n = Number(days);
    if (!isFinite(n) || n < 0 || n > 3650) throw this.err('bad-value', 'مدت نگه‌داری درست نیست');
    this.vault.cacheKeep = Math.floor(n);
    await this.writeVault(this.vault, this.keys, this.salt);
    this.cacheSweep();
    return this.cacheBreakdown();
  }
  async cacheSet(max) {
    this.need();
    const n = Number(max);
    if (!isFinite(n) || n < 0) throw this.err('bad-value', 'اندازهٔ کش درست نیست');
    this.vault.cacheMax = Math.floor(n);
    await this.writeVault(this.vault, this.keys, this.salt);
    this.cacheRatios.clear();
    if (n === 0) this.cacheClear();
    else this.cacheTrim();
    return this.cacheInfo();
  }
  // clears the normal cache; the pinned pieces stay (v64). Pins are removed only by unpin() / pinClearAll().
  cacheClear() {
    this.cacheScan();
    const pn = this.pinNames();
    for (const n of [...this.cacheIdx.keys()]) {
      if (pn.has(n)) continue;
      fs.rmSync(path.join(this.cacheDir, n), { force: true });
      this.cacheIdx.delete(n);
    }
    this.cacheUsed = 0;
    this.cacheRatios.clear();
    return this.cacheInfo();
  }
  cacheDel(name) {
    const e = this.cacheScan().get(name);
    if (!e) return;
    this.cacheIdx.delete(name);
    if (this.isPinnedName(name)) this.pinUsed -= e.size;
    else this.cacheUsed -= e.size;
    this.cacheRatios.clear();
    fs.rmSync(path.join(this.cacheDir, name), { force: true });
  }
  cacheTrim() { // oldest-used first, down to 90 % of the limit
    const max = this.cacheMax();
    if (this.cacheUsed <= max) return;
    const pn = this.pinNames(); // v64: pinned pieces are never trimmed
    const order = [...this.cacheIdx.entries()].filter(([n]) => !pn.has(n)).sort((x, y) => x[1].t - y[1].t);
    for (const [n] of order) {
      if (this.cacheUsed <= max * 0.9) break;
      this.cacheDel(n);
    }
  }
  cacheGet(name, want) {
    const e = this.cacheScan().get(name);
    if (!e || e.size !== want) { if (e) this.cacheDel(name); return null; }
    try {
      const buf = fs.readFileSync(path.join(this.cacheDir, name));
      if (buf.length !== want) throw new Error('short');
      e.t = Date.now();
      fs.utimes(path.join(this.cacheDir, name), new Date(), new Date(), () => {});
      return buf;
    } catch {
      this.cacheDel(name);
      return null;
    }
  }
  cachePut(name, buf) {
    const pinned = this.isPinnedName(name); // v64: a pinned piece is kept even when the cache is off or full
    if (!pinned && (this.cacheMax() <= 0 || buf.length > this.cacheMax())) return;
    try {
      this.cacheScan();
      const p = path.join(this.cacheDir, name);
      const tmp = p + '.' + crypto.randomBytes(4).toString('hex') + '.part';
      fs.writeFileSync(tmp, buf, { mode: 0o600 });
      fs.renameSync(tmp, p);
      const old = this.cacheIdx.get(name);
      if (old) { if (pinned) this.pinUsed -= old.size; else this.cacheUsed -= old.size; }
      this.cacheIdx.set(name, { size: buf.length, t: Date.now() });
      if (pinned) this.pinUsed += buf.length;
      else this.cacheUsed += buf.length;
      this.cacheRatios.clear();
      if (!pinned) this.cacheTrim();
      if (Date.now() - (this.lastSweep || 0) > 3600000) this.cacheSweep();
    } catch (e) { this.log('warn', 'cache write failed: ' + e.message); }
  }
  // v63: how much of a file is on this computer, 0..1 (pieces in the cache / all pieces). Only the HMAC names and the cacheIdx map are used:
  // no cache file is read. The answer is kept per file and dropped on every cache change (cachePut, cacheDel, cacheClear, cacheSet).
  // 0 = nothing (or the cache is off), 1 = all of it, in between = a part (never rounded up to 1 or down to 0).
  cacheRatio(file) {
    if (!file || !file.size || !this.vault || !this.vault.cacheKey) return 0;
    if (this.cacheMax() <= 0 && !this.isPinned(file.id)) return 0; // v64: a pinned file counts even when the cache is off
    const known = this.cacheRatios.get(file.id);
    if (known !== undefined) return known;
    const ix = this.cacheScan();
    const ck = Buffer.from(this.vault.cacheKey, 'base64');
    let all = 0;
    let hit = 0;
    for (const sg of this.segsOf(file, ck)) {
      all++;
      const e = ix.get(sg.name);
      if (e && e.size === sg.want) hit++; // a cut-short piece does not count
    }
    let r = 0;
    if (all && hit === all) r = 1;
    else if (hit > 0) r = Math.min(0.999, Math.max(0.001, Math.round((hit / all) * 1000) / 1000));
    this.cacheRatios.set(file.id, r);
    return r;
  }
  // every cache piece of a file: its name (HMAC), the size it must have, its first / last frame (same arithmetic as readPlain)
  segsOf(file, ck) {
    const out = [];
    if (!file || !file.size) return out;
    const total = C.frameCount(file.size);
    file.parts.forEach((part, p) => {
      const frames = Math.min(file.pf, total - p * file.pf);
      for (let s = 0; s * CACHE_SEG < frames; s++) {
        const lastFrame = Math.min((s + 1) * CACHE_SEG, frames) - 1;
        const want = Math.min(part.size, (lastFrame + 1) * C.FRAME_ENC) - s * CACHE_SEG * C.FRAME_ENC;
        const f0 = p * file.pf + s * CACHE_SEG;
        out.push({ name: this.segName(ck, file, part, s), want, f0, f1: Math.min(f0 + CACHE_SEG - 1, (p + 1) * file.pf - 1, total - 1) });
      }
    });
    return out;
  }
  // adds `cached` (0..1) to the files of a list / search result; keys and prefixes are not part of it (index.pub removed them)
  withCached(r) {
    const out = { ...r, files: r.files.map((f) => ({ ...f, cached: this.cacheRatio(this.index.file(f.id)), pinned: this.isPinned(f.id) })) };
    if (r.folders) out.folders = r.folders.map((f) => ({ ...f, ...this.folderPin(f.id) })); // v64
    return out;
  }
  // forget the cached pieces of a file that was deleted
  async cacheDrop(file) {
    try {
      if (!this.vault.cacheKey) return;
      const ck = Buffer.from(this.vault.cacheKey, 'base64');
      for (const sg of this.segsOf(file, ck)) this.cacheDel(sg.name);
    } catch { /* nothing */ }
  }

  // ---------------------------------------------------------------- pin: keep a file on this computer by hand (v64)
  // A pinned file has ALL its pieces in the encrypted cache (the very same AES-256-GCM frames as in Telegram, nothing readable).
  // The list of pinned file ids is a field of the encrypted vault (vault.pins), never plain text. Pinned pieces
  //  - are skipped by cacheTrim (a full cache never removes them) and by cacheClear (clearing the cache keeps them),
  //  - are counted apart (pinUsed), so they do not use up the cache limit,
  //  - are kept even when the cache is "off", and are what makes a file complete offline.
  // They go only with unpin() / pinClearAll(), or when the file is deleted from the drive.
  pins() {
    return (this.vault && Array.isArray(this.vault.pins) && this.vault.pins) || [];
  }
  isPinned(id) {
    return !!id && this.pinIdSet.has(id);
  }
  pinNames() {
    if (this.pinNameSet) return this.pinNameSet;
    const set = new Set();
    if (this.index && this.vault && this.vault.cacheKey && this.pinIdSet.size) {
      const ck = Buffer.from(this.vault.cacheKey, 'base64');
      for (const id of this.pinIdSet) {
        const f = this.index.file(id);
        if (f) for (const sg of this.segsOf(f, ck)) set.add(sg.name);
      }
    }
    this.pinNameSet = set;
    return set;
  }
  isPinnedName(name) {
    return this.pinNames().has(name);
  }
  // after every change of the pin list (or of vault / index): rebuild the sets and split the cache bytes into normal / pinned
  pinReset() {
    this.pinIdSet = new Set(this.pins());
    this.pinNameSet = null;
    this.cacheRatios.clear();
    if (this.cacheIdx) this.cacheRecount();
  }
  cacheRecount() {
    const pn = this.pinNames();
    this.cacheUsed = 0;
    this.pinUsed = 0;
    for (const [n, e] of this.cacheIdx) {
      if (pn.has(n)) this.pinUsed += e.size;
      else this.cacheUsed += e.size;
    }
  }
  // 'all' / 'some' / none for a folder (all files below it): the list shows a pin on a folder that is completely pinned
  folderPin(id) {
    if (!this.pinIdSet.size) return { pinned: false };
    const files = this.index.filesUnder(id);
    const n = files.filter((x) => this.pinIdSet.has(x.file.id)).length;
    return { pinned: files.length > 0 && n === files.length, pinSome: n > 0 && n < files.length };
  }
  filesOfItems(items) {
    const seen = new Map();
    for (const it of Array.isArray(items) ? items : []) {
      if (!it) continue;
      if (it.kind === 'folder') {
        if (!this.index.folder(it.id)) continue;
        for (const x of this.index.filesUnder(it.id)) seen.set(x.file.id, x.file);
      } else {
        const f = this.index.file(it.id);
        if (f) seen.set(f.id, f);
      }
    }
    return [...seen.values()];
  }
  async savePins(ids) {
    this.vault.pins = ids;
    await this.writeVault(this.vault, this.keys, this.salt);
    this.pinReset();
  }
  // pin files / folders: they are marked now (so nothing of them is trimmed while they come), and a background job (like an
  // upload) fetches the missing pieces from Telegram into the encrypted cache. Needs Telegram: offline it says so.
  async pin(items) {
    this.need();
    this.assertOnline();
    const files = this.filesOfItems(items);
    if (!files.length) return { job: null, files: 0 };
    if (files.some((f) => this.index.lockOf(f.parent))) throw this.err('lock-pin', 'فایل‌های تاپیک قفل‌دار روی این کامپیوتر نگه داشته (Pin) نمی‌شوند');
    await this.ensureCacheKey();
    const add = files.filter((f) => !this.isPinned(f.id));
    if (add.length) await this.savePins([...this.pins(), ...add.map((f) => f.id)]);
    const todo = files.filter((f) => f.size > 0 && this.cacheRatio(f) < 1);
    if (!todo.length) return { job: null, files: files.length };
    const total = todo.reduce((a, f) => a + f.size, 0);
    const label = files.length === 1 ? files[0].name : `${files.length} files`;
    const j = this.addJob('pin', label, total, (job) => this.runPin(job, todo));
    return { job: j.id, files: files.length };
  }
  async runPin(job, todo) {
    const session = this.session;
    const ck = await this.ensureCacheKey();
    try {
      for (const f of todo) {
        let credited = 0;
        const credit = (n) => { credited += n; job.read += n; job.sent += n; };
        for (const sg of this.segsOf(f, ck)) {
          if (job.cancelled) throw new Error('cancelled');
          if (!this.isPinned(f.id)) break; // taken off the pin list meanwhile
          const a = sg.f0 * C.FRAME;
          const b = Math.min(f.size, (sg.f1 + 1) * C.FRAME) - 1;
          const have = this.cacheScan().get(sg.name);
          // readPlain downloads the piece, checks every frame (GCM) and keeps it in the cache: nothing else to do here
          if (!(have && have.size === sg.want)) for await (const x of this.readPlain(f, a, b)) void x; // eslint-disable-line no-unused-vars
          credit(b - a + 1);
        }
        credit(f.size - credited);
      }
    } finally {
      // whatever is still not complete (cancelled, an error, closed) is not pinned: its pieces stay as normal cache
      if (this.session === session && this.vault) {
        const bad = todo.filter((f) => this.isPinned(f.id) && this.cacheRatio(f) < 1);
        if (bad.length) await this.dropPins(bad, false).catch(() => {});
      }
    }
  }
  // take files off the pin list. deleteSegs: also delete their pieces from this computer; otherwise they become normal cache
  async dropPins(files, deleteSegs) {
    if (!files.length) return;
    const ck = this.vault.cacheKey ? Buffer.from(this.vault.cacheKey, 'base64') : null;
    const names = deleteSegs && ck ? files.flatMap((f) => this.segsOf(f, ck).map((x) => x.name)) : [];
    const gone = new Set(files.map((f) => f.id));
    await this.savePins(this.pins().filter((id) => !gone.has(id)));
    for (const n of names) this.cacheDel(n);
    if (!deleteSegs) this.cacheTrim(); // they count against the limit now
  }
  // "remove from this computer": works offline too (nothing is asked from Telegram)
  async unpin(items) {
    this.need();
    const files = this.filesOfItems(items).filter((f) => this.isPinned(f.id));
    await this.dropPins(files, true);
    return { unpinned: files.length };
  }
  // the file is gone from the drive (its pieces were dropped by cacheDrop): forget the pin
  async pinForget(ids) {
    const gone = new Set(ids);
    const keep = this.pins().filter((id) => !gone.has(id));
    if (keep.length !== this.pins().length) await this.savePins(keep);
  }
  // pinned ids whose file is no longer in the index (deleted on another computer): drop the pin and, if the old record is known, its pieces
  async prunePins(oldIndex) {
    const missing = this.pins().filter((id) => !this.index.file(id));
    if (!missing.length) return;
    const ck = this.vault.cacheKey ? Buffer.from(this.vault.cacheKey, 'base64') : null;
    if (oldIndex && ck) for (const id of missing) for (const sg of this.segsOf(oldIndex.file(id), ck)) this.cacheDel(sg.name);
    await this.pinForget(missing);
  }
  // a pin that was not finished (the engine was closed or crashed): when online, fetch what is missing
  resumePins() {
    if (this.offline || !this.index || !this.backend || !this.pinIdSet.size) return;
    if ([...this.jobs.values()].some((j) => j.kind === 'pin' && (j.state === 'queued' || j.state === 'running'))) return;
    const todo = this.pins().map((id) => this.index.file(id)).filter((f) => f && f.size > 0 && this.cacheRatio(f) < 1);
    if (!todo.length) return;
    this.addJob('pin', todo.length === 1 ? todo[0].name : `${todo.length} files`, todo.reduce((a, f) => a + f.size, 0), (job) => this.runPin(job, todo));
  }
  // "clear everything" including the pins (only when the person asks for exactly that)
  async pinClearAll() {
    this.need();
    for (const j of this.jobs.values()) if (j.kind === 'pin') this.cancel(j.id);
    await this.dropPins(this.pins().map((id) => this.index.file(id)).filter(Boolean), true);
    if (this.pins().length) await this.savePins([]); // ids without a file record
    return this.cacheInfo();
  }

  // ---------------------------------------------------------------- reading file contents (decrypt on the fly)
  // The file is read in "segments" of CACHE_SEG frames (1 MB): a segment comes from the encrypted cache if it is there,
  // otherwise it is downloaded from the backend (still encrypted), kept in the cache, and its frames are decrypted.
  async *readPlain(file, start, end) {
    this.need();
    const size = file.size;
    const key = Buffer.from(file.key, 'base64');
    const prefix = Buffer.from(file.prefix, 'base64');
    const total = C.frameCount(size);
    const { first, last } = C.planRange(size, start, end);
    const pf = file.pf;
    const encLen = (i) => (i === total - 1 ? size - i * C.FRAME : C.FRAME) + C.TAG;
    const useCache = this.cacheMax() > 0 || this.isPinned(file.id); // v64: a pinned file uses the cache even when it is off
    const ck = useCache ? await this.ensureCacheKey() : null;
    this.streams++;
    try {
      let f = first;
      while (f <= last) {
        const p = Math.floor(f / pf);
        const part = file.parts[p];
        if (!part) throw new Error('missing-part');
        const pStart = p * pf;
        const lastInPart = Math.min(last, (p + 1) * pf - 1);
        while (f <= lastInPart) {
          const s = Math.floor((f - pStart) / CACHE_SEG);
          const segFirst = pStart + s * CACHE_SEG;
          const segLast = Math.min(segFirst + CACHE_SEG - 1, (p + 1) * pf - 1, total - 1);
          const a = (segFirst - pStart) * C.FRAME_ENC;
          const b = Math.min(part.size, (segLast - pStart + 1) * C.FRAME_ENC) - 1;
          const name = useCache ? this.segName(ck, file, part, s) : '';
          const decode = function* (seg) { // the frames of this segment that the caller asked for
            let pos = 0;
            for (let i = segFirst; i <= segLast && i <= lastInPart; i++) {
              const L = encLen(i);
              if (i >= f) {
                const plain = C.decryptFrame(key, prefix, i, i === total - 1, seg.subarray(pos, pos + L));
                const fs0 = i * C.FRAME;
                yield plain.subarray(Math.max(start, fs0) - fs0, Math.min(end, fs0 + plain.length - 1) - fs0 + 1);
              }
              pos += L;
            }
          };
          let out = null;
          const cached = useCache ? this.cacheGet(name, b - a + 1) : null;
          if (cached) {
            try { out = [...decode(cached)]; } catch { this.cacheDel(name); out = null; } // damaged on disk: download it again
          }
          if (!out) {
            const chunks = [];
            for await (const chunk of this.backend.getRange(part.msg, a, b)) chunks.push(chunk);
            const seg = Buffer.concat(chunks);
            if (seg.length !== b - a + 1) throw new Error('truncated-download');
            out = [...decode(seg)]; // checked (GCM) before it is kept
            if (useCache) this.cachePut(name, seg);
          }
          for (const o of out) yield o;
          f = Math.min(segLast, lastInPart) + 1;
        }
      }
    } finally {
      this.streams--;
    }
  }

  // ---------------------------------------------------------------- jobs
  jobList() {
    return [...this.jobs.values()].map((j) => ({ id: j.id, kind: j.kind, name: j.name, size: j.size, progress: j.size ? Math.min(1, j.progress()) : j.state === 'done' ? 1 : 0, state: j.state, error: j.error, started: j.started }));
  }
  clearJobs() {
    for (const [id, j] of this.jobs) if (['done', 'error', 'cancelled'].includes(j.state)) this.jobs.delete(id);
  }
  cancel(id) {
    const j = this.jobs.get(id);
    if (!j) return false;
    if (j.state === 'queued') j.state = 'cancelled';
    else if (j.state === 'running') j.cancelled = true;
    return true;
  }
  addJob(kind, name, size, run, extra) {
    const j = { id: crypto.randomBytes(6).toString('hex'), kind, name, size, state: 'queued', error: '', started: Date.now(), cancelled: false, read: 0, sent: 0, progress: () => (j.read + j.sent) / (2 * Math.max(1, j.size)), run, ...extra };
    this.jobs.set(j.id, j);
    this.queue.push(j);
    this.pump();
    return j;
  }
  pump() {
    while (this.running < 2 && this.queue.length) {
      const j = this.queue.shift();
      if (j.state !== 'queued') continue;
      this.running++;
      j.state = 'running';
      Promise.resolve()
        .then(() => j.run(j))
        .then(() => {
          j.state = j.cancelled ? 'cancelled' : 'done';
        })
        .catch((e) => {
          j.state = j.cancelled ? 'cancelled' : 'error';
          j.error = j.cancelled ? '' : e.message || String(e);
          if (!j.cancelled) this.log('error', `${j.kind} failed (${j.name}): ${j.error}`);
        })
        .finally(() => {
          this.running--;
          this.pump();
        });
    }
  }

  // upload local files / folders (paths come from the native file dialog or from drag & drop)
  async uploadPaths(paths, folder, card) {
    this.need();
    this.assertOnline();
    const out = [];
    const target = folder || ROOT;
    const walk = async (p, parent) => {
      let st;
      try {
        st = fs.statSync(p);
      } catch {
        return;
      }
      if (st.isDirectory()) {
        const f = await this.mutate((ix) => ix.mkdir(parent, path.basename(p)), true);
        for (const n of fs.readdirSync(p)) await walk(path.join(p, n), f.id);
      } else if (st.isFile()) {
        out.push(this.queueUpload(p, parent, st, undefined, false, parent === target ? card : undefined));
      }
    };
    for (const p of paths) await walk(String(p), target);
    return out.map((j) => j.id);
  }
  uploadStream(req, folder, name, size, card) {
    this.need();
    this.assertOnline();
    const tmp = path.join(this.tmpDir, 'in-' + crypto.randomBytes(6).toString('hex'));
    return new Promise((resolve, reject) => {
      const w = fs.createWriteStream(tmp);
      req.pipe(w);
      w.on('finish', () => {
        const st = fs.statSync(tmp);
        const j = this.queueUpload(tmp, folder || ROOT, st, name, true, card);
        resolve(j.id);
      });
      w.on('error', reject);
      req.on('error', reject);
    });
  }
  queueUpload(p, parent, st, name, tmp, card) {
    const fname = name || path.basename(p);
    return this.addJob('upload', fname, st.size, (j) => this.runUpload(j, p, parent, fname, st, tmp, card));
  }
  async runUpload(j, p, parent, name, st, isTmp, card) {
    const size = st.size;
    const key = C.randomBytes(32);
    const prefix = C.randomBytes(4);
    const pf = Math.max(1, Math.floor(this.partMax / C.FRAME_ENC));
    const partBytes = pf * C.FRAME_ENC;
    const enc = new C.FrameEncryptor(key, prefix, size);
    const parts = [];
    let cur = null;
    const cleanup = async () => {
      if (cur) {
        try { cur.fh.close(); } catch { /* closed */ }
        fs.rmSync(cur.path, { force: true });
      }
      if (isTmp) fs.rmSync(p, { force: true });
    };
    const sendPart = async () => {
      await cur.fh.close();
      const file = cur;
      cur = null;
      let last;
      for (let a = 1; a <= 3; a++) {
        if (j.cancelled) break;
        try {
          const before = j.sent;
          const ratio = C.FRAME / C.FRAME_ENC; // encrypted bytes -> file bytes
          const id = await this.backend.putPart(file.path, file.written, (n) => { j.sent = before + n * ratio; });
          parts.push({ msg: String(id), size: file.written });
          j.sent = before + file.written * ratio;
          last = null;
          break;
        } catch (e) {
          last = e;
          await sleep(1500 * a);
        }
      }
      fs.rmSync(file.path, { force: true });
      if (last) throw last;
    };
    const write = async (buf) => {
      while (buf.length) {
        if (!cur) {
          const fp = path.join(this.tmpDir, `up-${j.id}-${parts.length}.part`);
          cur = { path: fp, fh: await fs.promises.open(fp, 'w'), written: 0 };
        }
        const piece = buf.subarray(0, partBytes - cur.written);
        await cur.fh.write(piece);
        cur.written += piece.length;
        buf = buf.subarray(piece.length);
        if (cur.written === partBytes) await sendPart();
      }
    };
    try {
      if (size > 0) {
        for await (const chunk of fs.createReadStream(p, { highWaterMark: 1 << 20 })) {
          if (j.cancelled) throw new Error('cancelled');
          j.read += chunk.length;
          const out = enc.push(chunk);
          if (out.length) await write(out);
        }
      }
      if (j.cancelled) throw new Error('cancelled');
      await write(enc.end());
      if (cur && cur.written > 0) await sendPart();
      if (j.cancelled) throw new Error('cancelled');
      await this.mutate((ix) => ix.addFile({ name, parent, size, mime: mimeOf(name), mtime: Math.round(st.mtimeMs), key: key.toString('base64'), prefix: prefix.toString('base64'), pf, parts, ...(card && ix.d.cards[card] ? { card } : {}) }), true);
      if (isTmp) fs.rmSync(p, { force: true });
    } catch (e) {
      await cleanup();
      if (parts.length) this.backend.deleteParts(parts.map((x) => x.msg)).catch(() => {});
      throw e;
    }
  }

  // save files / folders from the drive onto this computer
  exportTo(items, dir) {
    this.need();
    const list = [];
    for (const it of items) {
      if (it.kind === 'folder') {
        const fo = this.index.folder(it.id);
        if (!fo) continue;
        for (const x of this.index.filesUnder(it.id)) list.push({ file: x.file, rel: path.join(fo.name, ...x.rel.split('/')) });
      } else {
        const f = this.index.file(it.id);
        if (f) list.push({ file: f, rel: f.name });
      }
    }
    if (!list.length) throw this.err('lock-closed', 'این فایل دیگر در دسترس نیست (شاید تاپیک قفل‌دار بسته شد)؛ تاپیک را دوباره باز کن');
    if (this.offline) { // offline: only files that are completely in the cache can be saved
      const x = list.find((y) => y.file.size > 0 && this.cacheRatio(y.file) < 1);
      if (x) throw this.err('offline', 'آفلاین است؛ «' + x.file.name + '» کامل روی این کامپیوتر نیست');
    }
    const total = list.reduce((a, x) => a + x.file.size, 0);
    const label = list.length === 1 ? list[0].file.name : `${list.length} files`;
    const j = this.addJob('download', label, total, async (job) => {
      for (const x of list) {
        let dest = path.join(dir, x.rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        if (fs.existsSync(dest)) {
          const ext = path.extname(dest);
          let n = 2;
          while (fs.existsSync(`${dest.slice(0, dest.length - ext.length)} (${n})${ext}`)) n++;
          dest = `${dest.slice(0, dest.length - ext.length)} (${n})${ext}`;
        }
        const tmp = dest + '.hdpart';
        const w = fs.createWriteStream(tmp);
        try {
          if (x.file.size > 0) {
            for await (const b of this.readPlain(x.file, 0, x.file.size - 1)) {
              if (job.cancelled) throw new Error('cancelled');
              job.read += b.length;
              job.sent += b.length;
              this.lockTouchAt = this.now(); // a file being copied is use too
              if (!w.write(b)) await new Promise((r) => w.once('drain', r));
            }
          }
          await new Promise((r, e) => { w.end(r); w.on('error', e); });
          fs.renameSync(tmp, dest);
        } catch (e) {
          w.destroy();
          fs.rmSync(tmp, { force: true });
          throw e;
        }
      }
    });
    return j.id;
  }

  async shutdown() {
    this.closeAllLockedTopics('quit'); // v68: the topic keys are wiped, the content is sealed into the index that is saved below
    this.stopLockWatch();
    this.wipePending();
    clearTimeout(this.saveTimer);
    this.stopReconnect();
    for (const j of this.jobs.values()) if (j.state === 'running') j.cancelled = true;
    await this.flush();
    if (this.login) await this.login.close().catch(() => {});
    if (this.backend) await this.backend.close().catch(() => {});
    this.cleanTmp();
  }
}

module.exports = { Engine, mimeOf };
