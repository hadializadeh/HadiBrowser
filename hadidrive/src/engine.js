'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./crypto');
const totp = require('./totp');
const { DriveIndex, ROOT } = require('./index');
const { LocalBackend } = require('./backends/local');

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
  constructor({ dataDir, log, partMax, allowLocal, proxy, logN }) {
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
      out.dirty = this.dirty;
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
    const sk = opts.useSecretKey === false ? null : given || C.newSecretKey();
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
    try {
      await backend.connect();
    } catch (e) {
      throw this.err('offline', 'به تلگرام وصل نشد: ' + (e.message || e));
    }
    let remote = await backend.getIndex();
    // Telegram's search can miss the index message for a moment. If this drive HAD an index before, never replace it with an
    // empty one (that would hide every file): look again, and if it is still missing stop with an error instead.
    for (let t = 0; !remote && vault.hadIndex && t < 3; t++) {
      await sleep(1500);
      remote = await backend.getIndex();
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
    if (!remote) {
      this.dirty = true;
      await this.saveIndex();
    }
    if (!vault.hadIndex) { vault.hadIndex = true; await this.writeVault(vault, keys, useSalt); } // from now on an empty index is never made by accident
    this.log('info', 'unlocked');
    return this.status();
  }

  async lock() {
    await this.flush();
    if (this.backend) await this.backend.close().catch(() => {});
    this.backend = null;
    this.index = null;
    this.keys = null;
    this.vault = null;
    this.pendingTotp = null;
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
  async changePassword(oldPassword, newPassword, code, newSecretKey) {
    await this.confirmIdentity(oldPassword, code);
    this.checkPassword(newPassword);
    let sk = null;
    let flags = C.parseSalt(this.salt).flags;
    if (newSecretKey) {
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
      this.dirty = true;
      await this.saveIndex();
    });
    if (newSecretKey) this.saveSecret(sk);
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

  // ---------------------------------------------------------------- index storage (one writer at a time)
  exclusive(fn) {
    const run = this.lock_.then(fn, fn);
    this.lock_ = run.catch(() => {});
    return run;
  }
  async refresh() {
    if (this.dirty) return; // unsaved changes of ours: do not throw them away
    let ref;
    try {
      ref = await this.backend.getIndexRef();
    } catch {
      return;
    }
    if (ref && ref !== this.indexRef) {
      const r = await this.backend.getIndex();
      if (r) {
        this.index = DriveIndex.open(this.keys.index, r.blob);
        this.indexRef = r.ref;
        this.log('info', 'index reloaded (changed on another computer)');
      }
    }
  }
  async saveIndex() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.dirty || !this.index) return;
    try {
      const blob = this.index.seal(this.keys.index);
      this.indexRef = await this.backend.putIndex(this.salt, blob);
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
    return this.exclusive(async () => {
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
    return { folder: id, path: this.index.pathOf(id), ...this.index.list(id) };
  }
  tree() {
    this.need();
    return this.index.tree();
  }
  search(q) {
    this.need();
    return this.index.search(q);
  }
  async reload() {
    this.need();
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
    for (const f of gone) this.cacheDrop(f);
    if (ids.length) this.backend.deleteParts(ids).catch((e) => this.log('warn', 'could not delete parts: ' + e.message));
    return { removed: gone.length };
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
        this.cacheUsed += st.size;
      }
    } catch { /* an unreadable cache is just an empty cache */ }
    return this.cacheIdx;
  }
  cacheInfo() {
    const ix = this.cacheScan();
    return { on: this.cacheMax() > 0, max: this.cacheMax(), used: this.cacheUsed, files: ix.size };
  }
  async cacheSet(max) {
    this.need();
    const n = Number(max);
    if (!isFinite(n) || n < 0) throw this.err('bad-value', 'اندازهٔ کش درست نیست');
    this.vault.cacheMax = Math.floor(n);
    await this.writeVault(this.vault, this.keys, this.salt);
    if (n === 0) this.cacheClear();
    else this.cacheTrim();
    return this.cacheInfo();
  }
  cacheClear() {
    this.cacheScan();
    for (const n of this.cacheIdx.keys()) fs.rmSync(path.join(this.cacheDir, n), { force: true });
    this.cacheIdx.clear();
    this.cacheUsed = 0;
    return this.cacheInfo();
  }
  cacheDel(name) {
    const e = this.cacheScan().get(name);
    if (!e) return;
    this.cacheIdx.delete(name);
    this.cacheUsed -= e.size;
    fs.rmSync(path.join(this.cacheDir, name), { force: true });
  }
  cacheTrim() { // oldest-used first, down to 90 % of the limit
    const max = this.cacheMax();
    if (this.cacheUsed <= max) return;
    const order = [...this.cacheIdx.entries()].sort((x, y) => x[1].t - y[1].t);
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
    if (this.cacheMax() <= 0 || buf.length > this.cacheMax()) return;
    try {
      this.cacheScan();
      const p = path.join(this.cacheDir, name);
      const tmp = p + '.' + crypto.randomBytes(4).toString('hex') + '.part';
      fs.writeFileSync(tmp, buf, { mode: 0o600 });
      fs.renameSync(tmp, p);
      const old = this.cacheIdx.get(name);
      if (old) this.cacheUsed -= old.size;
      this.cacheIdx.set(name, { size: buf.length, t: Date.now() });
      this.cacheUsed += buf.length;
      this.cacheTrim();
    } catch (e) { this.log('warn', 'cache write failed: ' + e.message); }
  }
  // forget the cached pieces of a file that was deleted
  async cacheDrop(file) {
    try {
      if (!this.vault.cacheKey) return;
      const ck = Buffer.from(this.vault.cacheKey, 'base64');
      const total = C.frameCount(file.size);
      file.parts.forEach((part, p) => {
        const frames = Math.min(file.pf, total - p * file.pf);
        for (let s = 0; s * CACHE_SEG < frames; s++) this.cacheDel(this.segName(ck, file, part, s));
      });
    } catch { /* nothing */ }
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
    const useCache = this.cacheMax() > 0;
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
  async uploadPaths(paths, folder) {
    this.need();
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
        out.push(this.queueUpload(p, parent, st));
      }
    };
    for (const p of paths) await walk(String(p), target);
    return out.map((j) => j.id);
  }
  uploadStream(req, folder, name, size) {
    this.need();
    const tmp = path.join(this.tmpDir, 'in-' + crypto.randomBytes(6).toString('hex'));
    return new Promise((resolve, reject) => {
      const w = fs.createWriteStream(tmp);
      req.pipe(w);
      w.on('finish', () => {
        const st = fs.statSync(tmp);
        const j = this.queueUpload(tmp, folder || ROOT, st, name, true);
        resolve(j.id);
      });
      w.on('error', reject);
      req.on('error', reject);
    });
  }
  queueUpload(p, parent, st, name, tmp) {
    const fname = name || path.basename(p);
    return this.addJob('upload', fname, st.size, (j) => this.runUpload(j, p, parent, fname, st, tmp));
  }
  async runUpload(j, p, parent, name, st, isTmp) {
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
      await this.mutate((ix) => ix.addFile({ name, parent, size, mime: mimeOf(name), mtime: Math.round(st.mtimeMs), key: key.toString('base64'), prefix: prefix.toString('base64'), pf, parts }), true);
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
    clearTimeout(this.saveTimer);
    for (const j of this.jobs.values()) if (j.state === 'running') j.cancelled = true;
    await this.flush();
    if (this.login) await this.login.close().catch(() => {});
    if (this.backend) await this.backend.close().catch(() => {});
    this.cleanTmp();
  }
}

module.exports = { Engine, mimeOf };
