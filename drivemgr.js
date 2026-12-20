'use strict';
// v56: Hadi Drive. The browser page (drive/) shows the files; the work (Telegram, encryption) is done by a separate program,
// HadiDrive.exe (folder hadidrive/). This file starts it, watches it and stops it.
//   - finds the program: the path chosen in Settings -> next to the browser -> in resources -> (development) hadidrive/src with Node
//   - gives it a free port and a secret token (environment variables, never on the command line)
//   - waits until it answers /health before the page is allowed to talk to it
//   - if it crashes it is started again (3 times in 2 minutes, then it shows the error and its log)
//   - a second browser start takes over a still-running engine (it may be finishing an upload) instead of starting another
//   - when the browser closes the engine finishes its transfers and exits by itself
const fs = require('fs');
const path = require('path');
const net = require('net');
const http = require('http');
const crypto = require('crypto');
const cp = require('child_process');

const EXE = process.platform === 'win32' ? 'HadiDrive.exe' : 'HadiDrive';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function create({ app, getCfg, dataDir, log, notify, credentials, onUnlocked }) {
  const dir = path.join(dataDir, 'HadiDrive');
  fs.mkdirSync(dir, { recursive: true });
  const logFile = path.join(dir, 'engine.log');
  let child = null;
  let conn = null; // { port, token, pid }
  let state = 'stopped'; // stopped | starting | running | error
  let error = '';
  let hint = '';
  let startP = null;
  let wantStop = false;
  let restarts = [];
  let monitor = null;
  let source = '';

  const set = (s, e, h) => {
    state = s;
    error = e || '';
    hint = h || '';
    try { notify({ state, error, requested: wantStop }); } catch { /* window gone */ }
  };

  function candidates() {
    const cfg = getCfg().drive || {};
    const out = [];
    if (cfg.exe) out.push({ file: cfg.exe, kind: 'exe', src: 'تنظیمات' });
    const names = [];
    if (process.resourcesPath) names.push(path.join(process.resourcesPath, 'hadidrive', EXE), path.join(process.resourcesPath, EXE));
    if (process.env.PORTABLE_EXECUTABLE_DIR) names.push(path.join(process.env.PORTABLE_EXECUTABLE_DIR, EXE), path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'hadidrive', EXE));
    names.push(path.join(path.dirname(process.execPath), EXE), path.join(path.dirname(process.execPath), 'hadidrive', EXE));
    names.push(path.join(__dirname, 'hadidrive', 'dist', EXE), path.join(__dirname, 'hadidrive', EXE));
    for (const f of names) out.push({ file: f, kind: 'exe', src: 'کنار برنامه' });
    // development: run the engine's source with Electron's own Node (needs "npm install" inside hadidrive/)
    const js = path.join(__dirname, 'hadidrive', 'src', 'main.js');
    out.push({ file: js, kind: 'node', src: 'کد منبع (توسعه)' });
    return out;
  }
  function findExe() {
    for (const c of candidates()) {
      try {
        if (!fs.statSync(c.file).isFile()) continue;
        if (c.kind === 'node' && app.isPackaged) continue;
        return c;
      } catch { /* try next */ }
    }
    return null;
  }

  const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

  // one HTTP call to the engine (127.0.0.1 only)
  function call(c, method, p, body, timeout = 4000) {
    return new Promise((resolve) => {
      const data = body ? Buffer.from(JSON.stringify(body)) : null;
      const req = http.request({ host: '127.0.0.1', port: c.port, method, path: p, timeout, headers: { 'x-hd-token': c.token, ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}) } }, (res) => {
        const parts = [];
        res.on('data', (d) => parts.push(d));
        res.on('end', () => { let j = null; try { j = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { /* not json */ } resolve({ ok: res.statusCode < 300, status: res.statusCode, body: j }); });
      });
      req.on('timeout', () => { req.destroy(); resolve({ ok: false, status: 0 }); });
      req.on('error', () => resolve({ ok: false, status: 0 }));
      if (data) req.write(data);
      req.end();
    });
  }
  const healthy = async (c) => (await call(c, 'GET', '/health', null, 1500)).ok;

  // proxy for Telegram: the same SOCKS server the browser uses for "VPN" routes (HTTP proxies cannot carry Telegram)
  function proxyUrl() {
    const cfg = getCfg();
    const d = cfg.drive || {};
    if (d.proxy === 'off') return '';
    if (d.proxy && d.proxy !== 'auto') return String(d.proxy);
    try {
      const u = cfg.proxy.active && cfg.proxy.active !== 'v2rayn' ? (cfg.upstreams || []).find((x) => x.id === cfg.proxy.active) : null;
      const p = u ? { type: u.type, host: u.host, port: u.port } : { type: cfg.proxy.type, host: cfg.proxy.host, port: cfg.proxy.port };
      if (cfg.proxy.mode === 'all-direct' || !/socks/i.test(p.type || '') || !p.host || !p.port) return '';
      return `socks5://${p.host}:${p.port}`;
    } catch { return ''; }
  }

  async function adopt() {
    try {
      const info = JSON.parse(fs.readFileSync(path.join(dir, 'engine.json'), 'utf8'));
      process.kill(info.pid, 0);
      const c = { port: info.port, token: info.token, pid: info.pid };
      if (!(await healthy(c))) return null;
      await call(c, 'POST', '/api/parent', { pid: process.pid });
      log('info', 'drive: took over the running engine ' + info.pid);
      return c;
    } catch { return null; }
  }

  async function launch() {
    wantStop = false;
    set('starting');
    let c = await adopt();
    if (!c) {
      const exe = findExe();
      if (!exe) {
        set('error', 'برنامهٔ HadiDrive.exe پیدا نشد', 'فایل HadiDrive.exe را کنار برنامه بگذار یا در تنظیمات (همگام‌سازی ← Hadi Drive) مسیرش را انتخاب کن.');
        return null;
      }
      source = exe.src;
      for (let attempt = 0; attempt < 2 && !c; attempt++) {
        const port = await freePort();
        const token = crypto.randomBytes(24).toString('hex');
        const env = { ...process.env, HD_PORT: String(port), HD_TOKEN: token, HD_DATA: dir, HD_PARENT_PID: String(process.pid), HD_PROXY: proxyUrl() };
        delete env.ELECTRON_RUN_AS_NODE;
        let file = exe.file;
        let args = [];
        if (exe.kind === 'node') { file = process.execPath; args = [exe.file]; env.ELECTRON_RUN_AS_NODE = '1'; }
        let exited = null;
        let errTail = '';
        try {
          child = cp.spawn(file, args, { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], cwd: path.dirname(exe.file) });
        } catch (e) {
          set('error', 'اجرای موتور ناموفق بود: ' + e.message);
          return null;
        }
        const my = child;
        my.stderr.on('data', (d) => { errTail = (errTail + d.toString()).slice(-600); });
        my.on('error', (e) => { exited = { code: -1, msg: e.message }; });
        my.on('exit', (code) => { exited = exited || { code }; onExit(my, code, errTail); });
        const cand = { port, token, pid: my.pid };
        const t0 = Date.now();
        while (Date.now() - t0 < 25000 && !exited) {
          if (await healthy(cand)) { c = cand; break; }
          await sleep(250);
        }
        if (!c) {
          try { my.kill(); } catch { /* gone */ }
          if (exited && exited.code === 2 && attempt === 0) continue; // port taken in the meantime: once more with another port
          set('error', exited ? `موتور بلافاصله بسته شد (${exited.msg || 'کد ' + exited.code})${errTail ? ': ' + errTail.trim().split('\n').pop() : ''}` : 'موتور در ۲۵ ثانیه آماده نشد', 'لاگ موتور را در تنظیمات ببین.');
          child = null;
          return null;
        }
      }
    }
    conn = c;
    set('running');
    startMonitor();
    unlockSaved(c).catch(() => {});
    return c;
  }

  function onExit(proc, code, errTail) {
    if (child !== proc) return;
    child = null;
    const was = conn;
    conn = null;
    log('warn', `drive engine exited (${code}) ${errTail ? errTail.trim().slice(-200) : ''}`);
    if (wantStop || state !== 'running') { if (state === 'running') set('stopped'); return; }
    if (!was) return;
    const now = Date.now();
    restarts = restarts.filter((t) => now - t < 120000);
    if (restarts.length >= 3) { set('error', 'موتور چند بار پشت‌سرهم بسته شد', 'لاگ موتور را در تنظیمات ببین.'); return; }
    restarts.push(now);
    set('stopped');
    ensure().catch(() => {}); // the page is told through notify; it asks for the connection again
  }

  function startMonitor() {
    clearInterval(monitor);
    let bad = 0;
    monitor = setInterval(async () => {
      if (!conn || state !== 'running') return;
      if (await healthy(conn)) { bad = 0; return; }
      if (++bad >= 3) { bad = 0; conn = null; if (!child) set('stopped'); }
    }, 6000);
    monitor.unref();
  }

  // v58: the password + Secret Key of THIS computer (the same ones the browser sync uses; kept encrypted by Windows) open the drive by themselves
  let unlockP = null;
  const once = (fn) => (unlockP || (unlockP = fn().finally(() => { unlockP = null; })));
  async function unlockSaved(c) {
    const st = await call(c, 'GET', '/api/state');
    if (!st.ok || !st.body || st.body.state !== 'locked') return;
    const cr = credentials();
    if (!cr || !cr.pw) return;
    const r = await once(() => call(c, 'POST', '/api/unlock', { password: cr.pw, secretKey: cr.sk || undefined }, 60000));
    if (!r.ok) log('warn', 'drive: the saved password was refused (' + ((r.body && r.body.error) || r.status) + ')');
    else if (onUnlocked) { try { onUnlocked(cr); } catch { /* not important */ } }
  }

  // the page asks: open the lock with the password + Secret Key of this computer (and the 2-step code, if the drive has one)
  async function unlockWithSaved(code) {
    if (!conn) return { error: 'down', message: 'موتور اجرا نیست' };
    const cr = credentials();
    if (!cr || !cr.pw) return { error: 'no-saved', message: 'رمزی روی این کامپیوتر ذخیره نشده' };
    const r = await once(() => call(conn, 'POST', '/api/unlock', { password: cr.pw, secretKey: cr.sk || undefined, totp: code || undefined }, 60000));
    if (r.body && !r.body.error && onUnlocked) { try { onUnlocked(cr); } catch { /* not important */ } }
    return r.body || { error: 'down', message: 'پاسخی نیامد' };
  }

  async function ensure() {
    if (conn && state === 'running' && (await healthy(conn))) return { ok: true, port: conn.port, token: conn.token };
    if (!startP) startP = launch().finally(() => { startP = null; });
    const c = await startP;
    return c ? { ok: true, port: c.port, token: c.token } : { ok: false, error: error || 'موتور اجرا نشد', hint };
  }

  async function stop() {
    wantStop = true;
    clearInterval(monitor);
    const c = conn;
    const proc = child;
    if (c) await call(c, 'POST', '/api/quit', {}, 3000);
    if (proc) {
      for (let i = 0; i < 40 && child === proc; i++) await sleep(150);
      if (child === proc) { try { proc.kill(); } catch { /* gone */ } }
    } else if (c) {
      try { process.kill(c.pid); } catch { /* gone */ }
    }
    conn = null;
    set('stopped');
  }
  async function restart() { await stop(); return ensure(); }

  return {
    ensure, stop, restart,
    current: () => state,
    unlockSaved: unlockWithSaved,
    status: async () => {
      const exe = findExe();
      let engine = null;
      if (conn) { const r = await call(conn, 'GET', '/health', null, 1500); if (r.ok) engine = r.body; }
      return { state, error, hint, exe: exe ? exe.file : '', exeKind: exe ? exe.kind : '', source, pid: conn ? conn.pid : 0, busy: engine ? engine.busy : 0, engineState: engine ? engine.state : '', proxy: proxyUrl() };
    },
    logFile: () => logFile,
    dataDir: () => dir,
    // v66: one call to the running engine (used by the settings page for cache management)
    request: async (method, p, body) => (conn && state === 'running' ? call(conn, method, p, body, 30000) : { ok: false, status: 0, body: { message: 'موتور درایو اجرا نیست' } }),
    detach: () => clearInterval(monitor) // browser quits: the engine finishes its transfers and exits by itself
  };
}

module.exports = { create, EXE };
