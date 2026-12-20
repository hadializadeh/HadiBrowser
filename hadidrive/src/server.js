'use strict';
// The local HTTP API of Hadi Drive. Only 127.0.0.1, every call needs the token the browser gave us.
const http = require('http');
const crypto = require('crypto');
const { mimeOf } = require('./engine');

const ALLOWED_ORIGINS = new Set(['hadidrive://app']);

function createServer({ engine, token, port, onQuit, onParent, devOrigin }) {
  const tokenBuf = Buffer.from(token);
  const okToken = (t) => {
    const b = Buffer.from(String(t || ''));
    return b.length === tokenBuf.length && crypto.timingSafeEqual(b, tokenBuf);
  };
  const origins = new Set(ALLOWED_ORIGINS);
  if (devOrigin) origins.add(devOrigin);

  const json = (res, code, obj, cors) => {
    const body = Buffer.from(JSON.stringify(obj));
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', ...cors });
    res.end(body);
  };
  const readJson = (req) =>
    new Promise((resolve, reject) => {
      let n = 0;
      const parts = [];
      req.on('data', (c) => {
        n += c.length;
        if (n > 1024 * 1024) {
          reject(new Error('too-big'));
          req.destroy();
        } else parts.push(c);
      });
      req.on('end', () => {
        try {
          resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {});
        } catch {
          reject(new Error('bad-json'));
        }
      });
      req.on('error', reject);
    });

  async function serveFile(req, res, url, cors) {
    const id = decodeURIComponent(url.pathname.slice('/api/file/'.length));
    engine.need();
    const f = engine.index.file(id);
    if (!f) return json(res, 404, { error: 'not-found' }, cors);
    const size = f.size;
    let start = 0;
    let end = size - 1;
    let code = 200;
    const h = {
      'Content-Type': f.mime || mimeOf(f.name),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...cors
    };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && size > 0) {
      if (m[1] === '' && m[2] !== '') start = Math.max(0, size - parseInt(m[2], 10));
      else {
        start = parseInt(m[1], 10);
        if (m[2] !== '') end = Math.min(end, parseInt(m[2], 10));
      }
      if (isNaN(start) || start > end || start >= size) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + size, ...cors });
        return res.end();
      }
      code = 206;
      h['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    const name = encodeURIComponent(f.name);
    h['Content-Disposition'] = (url.searchParams.get('dl') ? 'attachment' : 'inline') + `; filename*=UTF-8''${name}`;
    h['Content-Length'] = String(size === 0 ? 0 : end - start + 1);
    if (req.method === 'HEAD' || size === 0) {
      res.writeHead(code, h);
      return res.end();
    }
    // the first piece is read before the headers go out: when this file is not on this computer and the drive is offline the
    // answer is a clean 503 with a message (v63) instead of a stream that breaks
    engine.lockTouch(); // watching a film is use: the idle clock of the locked topics must not run meanwhile
    const it = engine.readPlain(f, start, end)[Symbol.asyncIterator]();
    let first;
    let firstErr = null;
    try {
      first = await it.next();
    } catch (e) {
      firstErr = e;
    }
    if (firstErr && firstErr.code === 'offline') return json(res, 503, { error: 'offline', message: 'آفلاین است؛ این فایل روی کامپیوتر نیست' }, cors);
    res.writeHead(code, h);
    if (firstErr) {
      engine.log('warn', 'stream failed: ' + firstErr.message);
      return res.destroy();
    }
    let closed = false;
    res.on('close', () => (closed = true));
    try {
      let cur = first;
      while (!cur.done) {
        if (closed) break;
        engine.lockTouch();
        if (!res.write(cur.value)) await new Promise((r) => res.once('drain', r).once('close', r));
        cur = await it.next();
      }
      res.end();
    } catch (e) {
      engine.log('warn', 'stream failed: ' + e.message);
      res.destroy();
    } finally {
      try { await it.return(); } catch { /* already finished */ }
    }
  }

  const routes = {
    'GET /api/state': () => engine.status(),
    'GET /api/cache': () => (engine.need(), engine.cacheInfo()),
    // clearing the cache keeps the pins; `{ pins: true }` clears them too (only when the person asks for exactly that)
    'POST /api/cache/clear': (_q, b) => (engine.need(), b && b.pins ? engine.pinClearAll() : b && Array.isArray(b.cats) ? engine.cacheClearCats(b.cats) : engine.cacheClear()),
    'GET /api/cache/breakdown': () => (engine.need(), engine.cacheBreakdown()),
    'POST /api/cache/keep': (_q, b) => engine.cacheKeepSet(b.days),
    'POST /api/pin': (_q, b) => engine.pin(b.items || []),
    'POST /api/unpin': (_q, b) => engine.unpin(b.items || []),
    'POST /api/cache/limit': (_q, b) => engine.cacheSet(b.max),
    'GET /api/cards': (q) => engine.cardsList(q.get('folder')),
    'GET /api/cards/search': (q) => engine.cardsSearch(q.get('q')),
    'GET /api/cards/trash': () => engine.cardsTrash(),
    'GET /api/cards/tags': () => engine.cardTags(),
    'GET /api/cards/random': (q) => engine.cardRandom(String(q.get('exclude') || '').split(',').filter(Boolean), q.get('not') || ''),
    'POST /api/card/save': (_q, b) => engine.cardSave(b || {}),
    'POST /api/card/move': (_q, b) => engine.cardMove(b.id, b.to),
    'POST /api/card/trash': (_q, b) => engine.cardTrash(Array.isArray(b.ids) ? b.ids : [], b.on !== false),
    'POST /api/card/purge': (_q, b) => engine.cardPurge(Array.isArray(b.ids) ? b.ids : []),
    'POST /api/cards/purge-trash': () => engine.cardsPurgeTrash(),
    'POST /api/folder/set': (_q, b) => engine.folderSet(b.id, b),
    // v68 locked topics
    'GET /api/lock/drives': async () => (engine.need(), { drives: await engine.lockDrives() }),
    'GET /api/lock/settings': () => (engine.need(), engine.lockCfg()),
    'POST /api/lock/settings': (_q, b) => engine.lockCfgSet(b || {}),
    'POST /api/lock/prepare': (_q, b) => engine.lockPrepare(b.folder, b.password, { legacy: !!b.legacy }),
    'POST /api/lock/keyfile': (_q, b) => engine.lockKeyfileSave(b.pending, b.target),
    'POST /api/lock/commit': (_q, b) => engine.lockCommit(b.pending, b.recovery),
    'POST /api/lock/cancel': (_q, b) => engine.lockCancel(b.pending),
    'POST /api/lock/open': (_q, b) => engine.lockOpen(b.folder, b),
    'POST /api/lock/close': (_q, b) => engine.lockClose(b && b.folder),
    'POST /api/lock/remove': (_q, b) => engine.lockRemove(b.folder),
    'POST /api/lock/touch': () => (engine.need(), engine.lockTouch(), { ok: true }),
    'GET /api/jobs': () => ({ jobs: engine.jobList() }),
    'GET /api/list': (q) => engine.list(q.get('folder')),
    'GET /api/tree': () => ({ folders: engine.tree(), rootN: engine.rootCount() }),
    'GET /api/search': (q) => engine.search(q.get('q')),
    'POST /api/unlock': (_q, b) => engine.unlock(b.password, b.newPassword, b.totp, b.secretKey),
    'POST /api/lock': () => engine.lock(),
    'POST /api/reload': async () => (await engine.reload(), engine.list('root')),
    'POST /api/reconnect': () => engine.goOnline(),
    'POST /api/password': (_q, b) => engine.changePassword(b.old, b.new, b.totp, b.secretKey, !!b.dropSecretKey),
    'POST /api/secret/show': (_q, b) => engine.showSecretKey(b.password, b.totp),
    'POST /api/2fa/start': () => engine.totpStart(),
    'POST /api/2fa/enable': (_q, b) => engine.totpEnable(b.code),
    'POST /api/2fa/disable': (_q, b) => engine.totpDisable(b.password, b.totp),
    'POST /api/setup/local': (_q, b) => engine.setupLocal(b.dir, b.password, { secretKey: b.secretKey, useSecretKey: b.useSecretKey }),
    'POST /api/setup/telegram': (_q, b) => engine.tgStart(b),
    'POST /api/setup/submit': (_q, b) => engine.tgSubmit(b.kind, b.value),
    'GET /api/setup/channels': async () => ({ channels: await engine.tgChannels() }),
    'POST /api/setup/finish': (_q, b) => engine.tgFinish(b),
    'POST /api/folder': (_q, b) => engine.mkdir(b.parent, b.name),
    'POST /api/rename': (_q, b) => engine.rename(b.kind, b.id, b.name),
    'POST /api/move': (_q, b) => engine.move(b.items || [], b.to).then(() => ({ ok: true })),
    'POST /api/delete': (_q, b) => engine.remove(b.items || []),
    'POST /api/upload-path': async (_q, b) => ({ jobs: await engine.uploadPaths(Array.isArray(b.paths) ? b.paths : [], b.folder, b.card || undefined) }),
    'POST /api/export': (_q, b) => ({ job: engine.exportTo(b.items || [], String(b.dir || '')) }),
    'POST /api/jobs/cancel': (_q, b) => ({ ok: engine.cancel(b.id) }),
    'POST /api/jobs/clear': () => (engine.clearJobs(), { ok: true }),
    'POST /api/parent': (_q, b) => (onParent && onParent(Number(b.pid)), { ok: true }),
    'POST /api/quit': () => (setTimeout(() => onQuit(), 100), { ok: true })
  };

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const cors = origin && origins.has(origin) ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {};
    try {
      // DNS-rebinding guard: only our own address is accepted as Host
      const host = String(req.headers.host || '');
      if (host !== `127.0.0.1:${server.address().port}` && host !== `localhost:${server.address().port}`) return json(res, 403, { error: 'bad-host' });
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS', 'Access-Control-Allow-Headers': 'x-hd-token, content-type, x-hd-name, x-hd-folder, x-hd-card', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '600' });
        return res.end();
      }
      if (origin && !origins.has(origin)) return json(res, 403, { error: 'bad-origin' });
      const url = new URL(req.url, 'http://127.0.0.1');
      if (!okToken(req.headers['x-hd-token'] || url.searchParams.get('t'))) return json(res, 401, { error: 'bad-token' }, cors);

      if (url.pathname === '/health') return json(res, 200, { ok: true, state: engine.state(), busy: engine.busy(), pid: process.pid }, cors);
      if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith('/api/file/')) return await serveFile(req, res, url, cors);
      if (req.method === 'PUT' && url.pathname === '/api/upload') {
        const name = decodeURIComponent(String(req.headers['x-hd-name'] || 'file'));
        const id = await engine.uploadStream(req, req.headers['x-hd-folder'] || 'root', name, undefined, req.headers['x-hd-card'] || undefined);
        return json(res, 200, { job: id }, cors);
      }
      const fn = routes[req.method + ' ' + url.pathname];
      if (!fn) return json(res, 404, { error: 'not-found' }, cors);
      const body = req.method === 'POST' ? await readJson(req) : {};
      const out = await fn(url.searchParams, body);
      return json(res, 200, out === undefined ? { ok: true } : out, cors);
    } catch (e) {
      try { req.resume(); } catch { /* the body is not needed (e.g. an upload refused because the drive is offline) */ }
      const code = e.code && /^[a-z-]+$/.test(e.code) ? e.code : 'error';
      const status = code === 'locked' ? 423 : code === 'offline' ? 503 : ['wrong-password', 'password-changed', 'totp-required', 'totp-wrong', 'need-secret-key', 'too-fast', 'lock-wrong', 'lock-need-sk', 'lock-recovery', 'lock-nokey', 'lock-drive', 'lock-closed', 'lock-nested', 'lock-pending', 'lock-nofile', 'lock-pin', 'lock-damaged', 'not-locked'].includes(code) ? 403 : 400;
      return json(res, status, { error: code, message: e.message || String(e) }, cors);
    }
  });
  server.requestTimeout = 0; // big uploads / long streams
  return server;
}
module.exports = { createServer };
