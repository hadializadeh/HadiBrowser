'use strict';
// A tiny Node copy of the HadiSyncServer API, ONLY for tests (the real server is the ASP.NET Core 8 one in server/).
const http = require('http'), crypto = require('crypto');
module.exports = function start(token) {
  const files = new Map();
  const etag = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const srv = http.createServer((req, res) => {
    const send = (c, o, h) => { const b = Buffer.isBuffer(o) ? o : Buffer.from(JSON.stringify(o)); res.writeHead(c, { 'Content-Length': b.length, ...(h || {}) }); res.end(b); };
    if (req.headers.authorization !== 'Bearer ' + token) return send(401, { error: 'auth' });
    const m = /^\/v1\/files\/([A-Za-z0-9_-]{1,40}\.(?:hsync|json))$/.exec(req.url);
    if (req.url === '/v1/ping') return send(200, { service: 'HadiSyncServer', v: 1 });
    if (req.url === '/v1/files' && req.method === 'GET') return send(200, [...files].map(([name, b]) => ({ name, size: b.length, etag: etag(b) })));
    if (!m) return send(404, {});
    const name = m[1];
    if (req.method === 'GET') return files.has(name) ? send(200, files.get(name), { ETag: '"' + etag(files.get(name)) + '"' }) : send(404, {});
    if (req.method === 'PUT') {
      const parts = [];
      req.on('data', (c) => parts.push(c));
      req.on('end', () => {
        const body = Buffer.concat(parts), cur = files.get(name);
        const im = req.headers['if-match'], inm = req.headers['if-none-match'];
        if (inm === '*' && cur) return send(412, {});
        if (im && (!cur || im !== '"' + etag(cur) + '"')) return send(412, {});
        files.set(name, body);
        send(200, {}, { ETag: '"' + etag(body) + '"' });
      });
      return;
    }
    send(405, {});
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, files, url: 'http://127.0.0.1:' + srv.address().port })));
};
