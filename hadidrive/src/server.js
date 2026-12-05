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
    res.writeHead(code, h);
    if (req.method === 'HEAD' || size === 0) return res.end();
    let closed = false;
    res.on('close', () => (closed = true));
    try {
      for await (const b of engine.readPlain(f, start, end)) {
        if (closed) break;
        if (!res.write(b)) await new Promise((r) => res.once('drain', r).once('close', r));
      }
      res.end();
    } catch (e) {
      engine.log('warn', 'stream failed: ' + e.message);
      res.destroy();
    }
  }

  const routes = {
    'GET /api/state': () => engine.status(),
    'GET /api/cache': () => (engine.need(), engine.cacheInfo()),
    'POST /api/cache/clear': () => (engine.need(), engine.cacheClear()),
    'POST /api/cache/limit': (_q, b) => engine.cacheSet(b.max),
    'GET /api/jobs': () => ({ jobs: engine.jobList() }),
    'GET /api/list': (q) => engine.list(q.get('folder')),
    'GET /api/tree': () => ({ folders: engine.tree() }),
    'GET /api/search': (q) => engine.search(q.get('q')),
    'POST /api/unlock': (_q, b) => engine.unlock(b.password, b.newPassword, b.totp, b.secretKey),
    'POST /api/lock': () => engine.lock(),
    'POST /api/reload': async () => (await engine.reload(), engine.list('root')),
    'POST /api/password': (_q, b) => engine.changePassword(b.old, b.new, b.totp, b.secretKey),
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
    'POST /api/upload-path': async (_q, b) => ({ jobs: await engine.uploadPaths(Array.isArray(b.paths) ? b.paths : [], b.folder) }),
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
        res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS', 'Access-Control-Allow-Headers': 'x-hd-token, content-type, x-hd-name, x-hd-folder', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '600' });
        return res.end();
      }
      if (origin && !origins.has(origin)) return json(res, 403, { error: 'bad-origin' });
      const url = new URL(req.url, 'http://127.0.0.1');
      if (!okToken(req.headers['x-hd-token'] || url.searchParams.get('t'))) return json(res, 401, { error: 'bad-token' }, cors);

      if (url.pathname === '/health') return json(res, 200, { ok: true, state: engine.state(), busy: engine.busy(), pid: process.pid }, cors);
      if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith('/api/file/')) return await serveFile(req, res, url, cors);
      if (req.method === 'PUT' && url.pathname === '/api/upload') {
        const name = decodeURIComponent(String(req.headers['x-hd-name'] || 'file'));
        const id = await engine.uploadStream(req, req.headers['x-hd-folder'] || 'root', name);
        return json(res, 200, { job: id }, cors);
      }
      const fn = routes[req.method + ' ' + url.pathname];
      if (!fn) return json(res, 404, { error: 'not-found' }, cors);
      const body = req.method === 'POST' ? await readJson(req) : {};
      const out = await fn(url.searchParams, body);
      return json(res, 200, out === undefined ? { ok: true } : out, cors);
    } catch (e) {
      const code = e.code && /^[a-z-]+$/.test(e.code) ? e.code : 'error';
      const status = code === 'locked' ? 423 : ['wrong-password', 'password-changed', 'totp-required', 'totp-wrong', 'need-secret-key', 'too-fast'].includes(code) ? 403 : 400;
      return json(res, status, { error: code, message: e.message || String(e) }, cors);
    }
  });
  server.requestTimeout = 0; // big uploads / long streams
  return server;
}
module.exports = { createServer };
