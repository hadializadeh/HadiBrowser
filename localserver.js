'use strict';
// Tiny built-in static web server (replacement for Simple Web Server).
// Serves a folder over http://host:port with index.html, directory listing and Range
// requests (needed for seeking in audio / video).

const http = require('http');
const net = require('net');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.avif': 'image/avif',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.flac': 'audio/flac', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime', '.vtt': 'text/vtt; charset=utf-8', '.srt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf',
  '.webmanifest': 'application/manifest+json',
  '.zip': 'application/zip'
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function send(res, code, body, type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-cache', ...extra });
  res.end(body);
}

// root = where the files are; overlay (optional) = a second, writable folder whose files are added on top
// (HadiPlayer: the player itself lives inside the browser, music folders can still be put in the overlay folder)
function makeHandler(root, overlay) {
  const bases = overlay ? [root, path.resolve(overlay)] : [root];
  return (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method Not Allowed', undefined, { Allow: 'GET, HEAD' });
    let rel;
    try {
      rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
      return send(res, 400, 'Bad Request');
    }
    if (rel.includes('\0')) return send(res, 400, 'Bad Request');
    const fulls = [];
    for (const base of bases) {
      const full = path.resolve(base, '.' + rel);
      if (full !== base && !full.startsWith(base + path.sep)) return send(res, 403, 'Forbidden');
      fulls.push(full);
    }
    let i = 0;
    const next = () => {
      if (i >= fulls.length) return send(res, 404, 'Not Found');
      const full = fulls[i++];
      fs.stat(full, (err, st) => {
        if (err) return next();
        if (st.isDirectory()) {
          if (!rel.endsWith('/')) return send(res, 301, '', undefined, { Location: rel + '/' });
          for (const idx of ['index.html', 'index.htm']) {
            const p = path.join(full, idx);
            if (fs.existsSync(p)) return serveFile(req, res, p, fs.statSync(p));
          }
          return listDir(res, fulls.filter((f) => { try { return fs.statSync(f).isDirectory(); } catch { return false; } }), rel);
        }
        serveFile(req, res, full, st);
      });
    };
    next();
  };
}

function listDir(res, dirs, rel) {
  const seen = new Map();
  for (const dir of [].concat(dirs)) {
    let items = [];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const i of items) if (!seen.has(i.name)) seen.set(i.name, i);
  }
  const items = [...seen.values()].sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name));
  const rows = items
    .map((i) => `<li><a href="${encodeURIComponent(i.name)}${i.isDirectory() ? '/' : ''}">${esc(i.name)}${i.isDirectory() ? '/' : ''}</a></li>`)
    .join('');
  const up = rel !== '/' ? '<li><a href="../">../</a></li>' : '';
  send(res, 200, `<!doctype html><meta charset="utf-8"><title>${esc(rel)}</title><style>body{font:15px system-ui;margin:24px}li{margin:4px 0}</style><h3>${esc(rel)}</h3><ul>${up}${rows}</ul>`, 'text/html; charset=utf-8');
}

function serveFile(req, res, file, st) {
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Last-Modified': st.mtime.toUTCString(), 'Cache-Control': 'no-cache' };
  let start = 0;
  let end = st.size - 1;
  let code = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && st.size > 0) {
    if (range[1] === '' && range[2] !== '') {
      start = Math.max(0, st.size - parseInt(range[2], 10)); // suffix range: last N bytes
    } else {
      start = parseInt(range[1], 10);
      if (range[2] !== '') end = Math.min(end, parseInt(range[2], 10));
    }
    if (isNaN(start) || start > end || start >= st.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
      return res.end();
    }
    code = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['Content-Length'] = st.size === 0 ? 0 : end - start + 1;
  res.writeHead(code, headers);
  if (req.method === 'HEAD' || st.size === 0) return res.end();
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

const running = new Map(); // id -> http.Server
const lastError = new Map(); // id -> message

function startStatic(def) {
  return new Promise((resolve) => {
    if (running.has(def.id)) return resolve({ ok: true });
    let root;
    try {
      root = path.resolve(def.root);
      if (!fs.statSync(root).isDirectory()) throw new Error('not a directory');
    } catch {
      const error = 'پوشهٔ سایت پیدا نشد';
      lastError.set(def.id, error);
      return resolve({ ok: false, error });
    }
    const server = http.createServer(makeHandler(root, def.overlay));
    server.on('error', (e) => {
      const error =
        e.code === 'EADDRINUSE' ? `پورت ${def.port} در حال استفاده است (شاید Simple Web Server هنوز باز است)` :
        e.code === 'EACCES' ? `اجازهٔ استفاده از پورت ${def.port} نیست` :
        e.code === 'EADDRNOTAVAIL' ? `آدرس ${def.host} روی این کامپیوتر وجود ندارد` : String(e.message);
      lastError.set(def.id, error);
      running.delete(def.id);
      resolve({ ok: false, error });
    });
    server.listen(def.port, def.host, () => {
      running.set(def.id, server);
      lastError.delete(def.id);
      resolve({ ok: true });
    });
  });
}

// ---------------------------------------------------------------- command servers
// Runs a command (e.g. "start.bat" or "node server.js") inside a folder, so apps that need their own
// Node server start together with the browser. Output is kept so it can be shown in the settings.
const procs = new Map(); // id -> { proc, log: [], alive }

function portOpen(host, port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: host === '0.0.0.0' ? '127.0.0.1' : host, port, timeout: 700 });
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('timeout', () => { s.destroy(); resolve(false); });
    s.once('error', () => resolve(false));
  });
}

// v52: apps that start with "node server.js" work even when Node.js is not installed: a small node.cmd that runs HadiBrowser
// itself as Node (ELECTRON_RUN_AS_NODE) is put at the END of PATH, so an installed Node.js is always preferred.
let systemNode = null;
function hasSystemNode() {
  return new Promise((resolve) => {
    if (systemNode !== null) return resolve(systemNode);
    execFile(process.platform === 'win32' ? 'where' : 'which', ['node'], { windowsHide: true }, (err) => {
      systemNode = !err;
      resolve(systemNode);
    });
  });
}
function nodeShimDir() {
  if (process.platform !== 'win32') return '';
  try {
    const dir = path.join(os.tmpdir(), 'hadibrowser-node');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'node.cmd'), `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${process.execPath}" %*\r\n`);
    return dir;
  } catch {
    return '';
  }
}

async function startCommand(def) {
  const old = procs.get(def.id);
  if (old && old.alive) return { ok: true };
  let root;
  try {
    root = path.resolve(def.root);
    if (!fs.statSync(root).isDirectory()) throw new Error('not a directory');
  } catch {
    const error = 'پوشهٔ برنامه پیدا نشد';
    lastError.set(def.id, error);
    return { ok: false, error };
  }
  if (def.port && (await portOpen(def.host, def.port))) {
    // something (maybe the same app started by hand) already answers on this port
    lastError.delete(def.id);
    return { ok: true, external: true };
  }
  const entry = { proc: null, log: [], alive: true };
  const push = (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) if (line.trim()) entry.log.push(line.slice(0, 400));
    if (entry.log.length > 300) entry.log.splice(0, entry.log.length - 300);
  };
  // the app must never open a browser window of its own (HadiBrowser is the browser): HADI_NO_BROWSER for apps that know it
  const env = { ...process.env, HADI_NO_BROWSER: '1', BROWSER: 'none' };
  if (/\bnode(\.exe)?\b/i.test(def.command) && !(await hasSystemNode())) {
    const dir = nodeShimDir();
    if (dir) {
      const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
      env[key] = (env[key] ? env[key] + path.delimiter : '') + dir;
      push('[Node.js روی این کامپیوتر نصب نیست؛ با Node داخلی HadiBrowser اجرا می‌شود]');
    }
  }
  try {
    entry.proc = spawn(def.command, [], {
      cwd: root, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env,
      detached: process.platform !== 'win32'
    });
  } catch (e) {
    lastError.set(def.id, String(e.message));
    return { ok: false, error: String(e.message) };
  }
  procs.set(def.id, entry);
  lastError.delete(def.id);
  entry.proc.stdout.on('data', push);
  entry.proc.stderr.on('data', push);
  entry.proc.on('error', (e) => { entry.alive = false; lastError.set(def.id, String(e.message)); });
  entry.proc.on('exit', (code) => {
    entry.alive = false;
    push(`[پایان برنامه با کد ${code}]`);
    if (code && !entry.stopping) lastError.set(def.id, `برنامه با کد ${code} بسته شد (لاگ را ببین)`);
  });
  return { ok: true };
}

function killTree(entry) {
  return new Promise((resolve) => {
    if (!entry || !entry.alive || !entry.proc) return resolve();
    entry.stopping = true;
    const pid = entry.proc.pid;
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve());
    } else {
      try { process.kill(-pid, 'SIGTERM'); } catch { try { entry.proc.kill(); } catch { /* gone */ } }
      resolve();
    }
  });
}

const logOf = (id) => (procs.get(id) ? procs.get(id).log.slice(-120).join('\n') : '');

function start(def) {
  return def.type === 'command' ? startCommand(def) : startStatic(def);
}

function stop(id) {
  if (procs.has(id)) {
    const e = procs.get(id);
    lastError.delete(id);
    return killTree(e);
  }
  return new Promise((resolve) => {
    const s = running.get(id);
    running.delete(id);
    lastError.delete(id);
    if (!s) return resolve();
    s.close(() => resolve());
    if (s.closeAllConnections) s.closeAllConnections();
  });
}

const isRunning = (id) => running.has(id) || (procs.has(id) && procs.get(id).alive);
const errorOf = (id) => lastError.get(id) || '';
const stopAll = () => Promise.all([...new Set([...running.keys(), ...procs.keys()])].map(stop));

module.exports = { start, stop, stopAll, isRunning, errorOf, logOf, portOpen, hasSystemNode };
