'use strict';
// v70: sync through YOUR OWN server (for the days when the international internet is cut and pCloud does not work).
// The server (server/HadiSyncServer, ASP.NET Core 8) is only a box of files: it never sees a key or a readable byte, everything is sealed
// by sync.js before it gets here. This file keeps a local mirror folder (<userData>/server-mirror/HadiBrowser-Sync) that sync.js uses
// exactly like a pCloud folder; before a run the changed files are downloaded, after a run the changed files are uploaded.
//
// Safe against two computers writing together: every upload says "only if the file is still the one I downloaded" (If-Match);
// if it is not, the server answers 412, nothing is overwritten, and sync.js merges at the next run.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const NAME_RE = /^[A-Za-z0-9_-]{1,40}\.(hsync|json)$/;
const MAX_FILE = 64 * 1024 * 1024;
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function create({ mirrorDir, getServer, timeoutMs }) {
  const sub = () => path.join(mirrorDir, 'HadiBrowser-Sync');
  const manFile = () => path.join(mirrorDir, '.manifest.json');
  const T = timeoutMs || 15000;
  let man = null;

  const loadMan = () => {
    if (man) return man;
    try { man = JSON.parse(fs.readFileSync(manFile(), 'utf8')) || {}; } catch { man = {}; }
    return man;
  };
  const saveMan = () => { try { fs.mkdirSync(mirrorDir, { recursive: true }); fs.writeFileSync(manFile(), JSON.stringify(man || {})); } catch { /* ignore */ } };

  function conf() {
    const s = getServer();
    if (!s || !s.url || !s.token) throw new Error('آدرس یا توکن سرور وارد نشده');
    let base = String(s.url).trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
    return { base, headers: { Authorization: 'Bearer ' + s.token } };
  }
  async function http(method, rel, { headers, body } = {}) {
    const c = conf();
    let res;
    try {
      res = await fetch(c.base + rel, { method, headers: { ...c.headers, ...(headers || {}) }, body, signal: AbortSignal.timeout(T) });
    } catch (e) {
      const code = String((e && e.cause && (e.cause.code || e.cause.message)) || (e && e.name === 'TimeoutError' ? 'TIMEOUT' : e && e.message) || 'network');
      const fa = { ECONNREFUSED: 'سرور جواب نمی‌دهد (برنامه اجرا نیست یا پورت بسته است)', ENOTFOUND: 'آدرس سرور پیدا نشد', EAI_AGAIN: 'آدرس سرور پیدا نشد', TIMEOUT: 'سرور دیر جواب داد', UND_ERR_CONNECT_TIMEOUT: 'سرور دیر جواب داد', ECONNRESET: 'اتصال قطع شد', UND_ERR_SOCKET: 'اتصال قطع شد' };
      if (/CERT|SELF_SIGNED|ISSUER|SSL/i.test(code)) throw new Error('گواهی HTTPS سرور معتبر نیست');
      throw new Error(fa[code] || code);
    }
    if (res.status === 401 || res.status === 403) throw new Error('توکن درست نیست');
    return res;
  }

  async function ping() {
    const res = await http('GET', '/v1/ping');
    if (!res.ok) throw new Error('پاسخ نامعتبر (' + res.status + ')');
    const j = await res.json().catch(() => ({}));
    if (j.service !== 'HadiSyncServer') throw new Error('این آدرس سرور همگام‌سازی هادی نیست');
    return j;
  }

  // download what changed on the server
  async function pull() {
    loadMan();
    const res = await http('GET', '/v1/files');
    if (!res.ok) throw new Error('فهرست فایل‌ها گرفته نشد (' + res.status + ')');
    const list = await res.json();
    fs.mkdirSync(sub(), { recursive: true });
    for (const f of Array.isArray(list) ? list : []) {
      if (!f || !NAME_RE.test(String(f.name))) continue;
      const file = path.join(sub(), f.name);
      if (man[f.name] === f.etag && fs.existsSync(file)) continue;
      if (!(f.size >= 0 && f.size <= MAX_FILE)) throw new Error(f.name + ': اندازهٔ فایل نامعتبر');
      const r = await http('GET', '/v1/files/' + encodeURIComponent(f.name));
      if (!r.ok) throw new Error(f.name + ': ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (sha(buf) !== f.etag) throw new Error(f.name + ': دانلود کامل نشد');
      fs.writeFileSync(file + '.tmp', buf);
      fs.renameSync(file + '.tmp', file);
      man[f.name] = f.etag;
    }
    saveMan();
  }

  // upload what this computer changed; returns the names the server refused because somebody else changed them first
  async function push() {
    loadMan();
    const failed = [];
    let names = [];
    try { names = fs.readdirSync(sub()).filter((n) => NAME_RE.test(n)); } catch { return failed; }
    for (const name of names) {
      const buf = fs.readFileSync(path.join(sub(), name));
      const h = sha(buf);
      if (man[name] === h) continue;
      const headers = { 'Content-Type': 'application/octet-stream' };
      if (man[name]) headers['If-Match'] = '"' + man[name] + '"';
      else headers['If-None-Match'] = '*';
      let r;
      try {
        r = await http('PUT', '/v1/files/' + encodeURIComponent(name), { headers, body: buf });
      } catch (e) {
        // no connection: this file (and everything after it) was not stored; sync.js is told so that nothing is considered done
        failed.push(...names.slice(names.indexOf(name)).filter((n) => man[n] !== sha(fs.readFileSync(path.join(sub(), n)))));
        break;
      }
      if (r.status === 412 || r.status === 428) { failed.push(name); delete man[name]; continue; } // next pull takes the server's version
      if (!r.ok) { failed.push(name); continue; }
      man[name] = h;
    }
    saveMan();
    return failed;
  }

  return { pull, push, ping, dir: () => mirrorDir };
}

module.exports = { create, NAME_RE };
