'use strict';
// Downloader engine (v46): fast multi-connection downloads that can be paused and resumed (even after the browser
// was closed). It knows nothing about Electron: the caller gives it `open(url, headers, profile)` (a streaming HTTP
// request) and a place to store the job list, so it can be tested with a plain Node http server.
//
//   open(url, headers, profile) -> req   req.on('response', (res) => ...)  req.on('error', fn)  req.abort()
//   res = { statusCode, headers (lower-case keys), url (final address) } and emits 'data' (Buffer) / 'end' / 'error'
const fs = require('fs');
const path = require('path');

const MIN_SPLIT = 1024 * 1024; // a piece is never smaller than 1 MiB
const STALL_MS = 25000; // no data for this long = the connection is dead, try again
const MAX_FAILS = 8; // consecutive failures of one piece before the job stops with an error

const safeName = (n) => String(n || 'download').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 180) || 'download';

function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let p = path.join(dir, name);
  for (let i = 1; (fs.existsSync(p) || fs.existsSync(p + '.hdlpart')) && i < 5000; i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

function nameFromDisposition(cd) {
  if (!cd) return '';
  let m = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(cd);
  if (m) {
    try {
      return decodeURIComponent(m[2].trim().replace(/^"|"$/g, ''));
    } catch {
      /* next */
    }
  }
  m = /filename\s*=\s*"([^"]+)"/i.exec(cd) || /filename\s*=\s*([^;]+)/i.exec(cd);
  if (!m) return '';
  let v = m[1].trim();
  try {
    // some servers send UTF-8 bytes as Latin-1 text
    if (/[\u00c0-\u00ff]/.test(v) && !/[^\u0000-\u00ff]/.test(v)) v = Buffer.from(v, 'latin1').toString('utf8');
  } catch {
    /* keep */
  }
  return v;
}

const EXT = { 'video/mp4': '.mp4', 'video/x-matroska': '.mkv', 'video/webm': '.webm', 'audio/mpeg': '.mp3', 'application/zip': '.zip', 'application/pdf': '.pdf', 'application/x-rar-compressed': '.rar', 'application/vnd.rar': '.rar', 'image/jpeg': '.jpg', 'image/png': '.png' };

function nameFromUrl(url, ctype) {
  let n = '';
  try {
    const u = new URL(url);
    n = decodeURIComponent(path.posix.basename(u.pathname) || '');
  } catch {
    /* none */
  }
  if (!n) n = 'download';
  if (!path.extname(n)) {
    const t = String(ctype || '').split(';')[0].trim().toLowerCase();
    if (EXT[t]) n += EXT[t];
  }
  return n;
}

class Engine {
  // ctx: { open, defaultDir(), settings() -> { connections, maxActive }, load() -> jobs[], save(jobs[]), onChange(), onDone(job), onFallback(job) }
  constructor(ctx) {
    this.ctx = ctx;
    this.jobs = [];
    this.run = new Map(); // job id -> runtime { fd, reqs:Set, timers }
    this.nextId = 1;
    this.saveTimer = null;
    this.ticker = null;
    let saved = [];
    try {
      saved = ctx.load() || [];
    } catch {
      saved = [];
    }
    for (const j of saved) {
      if (!j || !j.id) continue;
      // anything that was running when the browser closed is paused: the user decides when to go on
      if (j.state === 'downloading' || j.state === 'probing' || j.state === 'queued') j.state = j.segs && j.segs.length ? 'paused' : 'error';
      if (j.state === 'error' && !j.error) j.error = 'قطع شد';
      this.jobs.push(j);
      this.nextId = Math.max(this.nextId, j.id + 1);
    }
  }

  // -------- public --------
  add(o) {
    const j = {
      id: this.nextId++, url: o.url, referer: o.referer || '', ua: o.ua || '', profile: o.profile || null, headers: o.headers || {},
      name: o.name ? safeName(o.name) : '', dir: o.dir || '', path: '', part: '', size: 0, ranges: false, segs: [], conns: o.conns ? Math.max(1, Math.min(16, o.conns)) : 0,
      state: 'queued', error: '', added: Date.now(), finished: 0, fromBrowser: !!o.fromBrowser, speed: 0, eta: 0, seen: false
    };
    this.jobs.unshift(j);
    this.persist(true);
    this.schedule();
    this.changed();
    return j;
  }

  // v85: a finished download whose file was deleted from its folder disappears from the list (checked every time the list is read)
  prune() {
    const gone = (j) => j.state === 'completed' && !!j.path && !fs.existsSync(j.path);
    if (!this.jobs.some(gone)) return;
    this.jobs = this.jobs.filter((j) => !gone(j));
    this.persist(true);
  }

  list() {
    this.prune();
    return this.jobs.map((j) => this.view(j));
  }

  view(j) {
    const got = this.received(j);
    return {
      id: j.id, url: j.url, name: j.name || nameFromUrl(j.url, ''), path: j.path, dir: j.dir, size: j.size, received: got, state: j.state, error: j.error,
      ranges: j.ranges, conns: j.conns, added: j.added, finished: j.finished, speed: j.speed || 0, eta: j.eta || 0,
      segs: (j.segs || []).map((s) => ({ s: s.s, e: s.e === Infinity ? -1 : s.e, pos: s.pos })), exists: j.state === 'completed' && !!j.path && fs.existsSync(j.path)
    };
  }

  find(id) {
    return this.jobs.find((x) => x.id === id);
  }

  pause(id) {
    const j = this.find(id);
    if (!j || !(j.state === 'downloading' || j.state === 'probing' || j.state === 'queued')) return;
    this.stop(j);
    j.state = 'paused';
    j.speed = 0;
    j.eta = 0;
    this.persist(true);
    this.schedule();
    this.changed();
  }

  resume(id) {
    const j = this.find(id);
    if (!j || !(j.state === 'paused' || j.state === 'error')) return;
    j.state = 'queued';
    j.error = '';
    this.persist(true);
    this.schedule();
    this.changed();
  }

  // remove from the list; deleteFile also deletes the finished file (a half-done download always loses its part file)
  remove(id, deleteFile) {
    const j = this.find(id);
    if (!j) return;
    this.stop(j);
    try {
      if (j.part && fs.existsSync(j.part)) fs.unlinkSync(j.part);
      if (deleteFile && j.state === 'completed' && j.path && fs.existsSync(j.path)) fs.unlinkSync(j.path);
    } catch {
      /* in use */
    }
    this.jobs = this.jobs.filter((x) => x !== j);
    this.persist(true);
    this.schedule();
    this.changed();
  }

  clearFinished() {
    this.jobs = this.jobs.filter((j) => j.state !== 'completed');
    this.persist(true);
    this.changed();
  }

  activeCount() {
    return this.jobs.filter((j) => j.state === 'downloading' || j.state === 'probing').length;
  }

  // downloads that are not finished and not stopped by the user: waiting, checking, running
  busyCount() {
    return this.jobs.filter((j) => j.state === 'queued' || j.state === 'probing' || j.state === 'downloading').length;
  }

  unseenDone() {
    return this.jobs.filter((j) => j.state === 'completed' && !j.seen).length;
  }

  markSeen() {
    let any = false;
    for (const j of this.jobs) if (j.state === 'completed' && !j.seen) { j.seen = true; any = true; }
    if (any) this.persist(false);
  }

  shutdown() {
    for (const j of this.jobs) {
      if (j.state === 'downloading' || j.state === 'probing') {
        this.stop(j);
        j.state = 'paused';
      }
    }
    this.persist(true);
  }

  // -------- scheduling --------
  schedule() {
    const max = Math.max(1, this.ctx.settings().maxActive || 3);
    let active = this.activeCount();
    for (const j of this.jobs.slice().reverse()) {
      if (active >= max) break;
      if (j.state === 'queued') {
        active++;
        this.start(j);
      }
    }
  }

  changed() {
    try {
      this.ctx.onChange();
    } catch {
      /* ui gone */
    }
  }

  persist(now) {
    clearTimeout(this.saveTimer);
    const go = () => {
      try {
        this.ctx.save(this.jobs.map((j) => this.plain(j)));
      } catch {
        /* ignore */
      }
    };
    if (now) go();
    else {
      this.saveTimer = setTimeout(go, 1500);
      if (this.saveTimer.unref) this.saveTimer.unref();
    }
  }

  plain(j) {
    const o = { ...j };
    delete o.speed;
    delete o.eta;
    o.segs = (j.segs || []).map((s) => ({ s: s.s, e: s.e === Infinity ? -1 : s.e, pos: s.pos }));
    return o;
  }

  received(j) {
    let n = 0;
    for (const s of j.segs || []) n += Math.max(0, s.pos - s.s);
    return j.state === 'completed' && j.size ? j.size : n;
  }

  // -------- one job --------
  rt(j) {
    let r = this.run.get(j.id);
    if (!r) {
      r = { fd: -1, reqs: new Set(), timers: new Set(), workers: 0, last: 0, lastBytes: 0, dead: false };
      this.run.set(j.id, r);
    }
    return r;
  }

  stop(j) {
    const r = this.run.get(j.id);
    if (!r) return;
    r.dead = true; // every running piece of this run sees it and quits quietly
    for (const q of r.reqs) {
      try {
        q.abort();
      } catch {
        /* gone */
      }
    }
    r.reqs.clear();
    for (const t of r.timers) clearTimeout(t);
    r.timers.clear();
    if (r.fd >= 0) {
      try {
        fs.closeSync(r.fd);
      } catch {
        /* closed */
      }
      r.fd = -1;
    }
    this.run.delete(j.id);
  }

  fail(j, msg) {
    this.stop(j);
    j.state = 'error';
    j.error = msg;
    j.speed = 0;
    j.eta = 0;
    this.persist(true);
    this.schedule();
    this.changed();
  }

  reqHeaders(j, extra) {
    const h = { ...(j.headers || {}), ...(extra || {}) };
    if (j.referer) h.Referer = j.referer;
    if (j.ua) h['User-Agent'] = j.ua;
    h['Accept-Encoding'] = 'identity'; // ranges and sizes must be about the real file, not a compressed copy
    h.Accept = h.Accept || '*/*';
    return h;
  }

  start(j) {
    const r = this.rt(j);
    if (j.segs && j.segs.length && j.part && fs.existsSync(j.part)) {
      // a job that was paused: go on from where each piece stopped
      this.download(j, r);
      return;
    }
    j.state = 'probing';
    j.segs = [];
    this.changed();
    this.probe(j, r);
  }

  probe(j, r) {
    let done = false;
    const req = this.ctx.open(j.url, this.reqHeaders(j, { Range: 'bytes=0-0' }), j.profile);
    r.reqs.add(req);
    const finish = (fn) => {
      if (done) return;
      done = true;
      r.reqs.delete(req);
      if (r.dead) return;
      fn();
    };
    req.on('error', (e) => finish(() => this.probeFail(j, 'اتصال برقرار نشد: ' + String((e && e.message) || e).slice(0, 80))));
    req.on('response', (res) => {
      const code = res.statusCode;
      const h = res.headers || {};
      if (code === 200 || code === 206) {
        let size = 0;
        let ranges = false;
        if (code === 206) {
          const m = /\/(\d+)\s*$/.exec(String(h['content-range'] || ''));
          if (m) {
            size = parseInt(m[1], 10);
            ranges = true;
          }
        } else {
          size = parseInt(h['content-length'] || '0', 10) || 0;
          ranges = false;
        }
        const finalUrl = res.url || j.url;
        try {
          req.abort();
        } catch {
          /* done */
        }
        finish(() => {
          if (!j.name) j.name = safeName(nameFromDisposition(h['content-disposition']) || nameFromUrl(finalUrl, h['content-type']));
          j.finalUrl = finalUrl;
          j.size = size;
          j.ranges = ranges && size > 0;
          this.prepare(j, r);
        });
        return;
      }
      try {
        req.abort();
      } catch {
        /* done */
      }
      if (code === 416) {
        // empty file
        finish(() => {
          j.size = 0;
          j.ranges = false;
          if (!j.name) j.name = safeName(nameFromUrl(res.url || j.url, ''));
          this.prepare(j, r);
        });
        return;
      }
      finish(() => this.probeFail(j, 'پاسخ سرور: ' + code, code));
    });
    req.end && req.end();
  }

  probeFail(j, msg, code) {
    // a link that works only once (or only with the browser's own request): the caller may give it back to the browser
    if (j.fromBrowser && this.ctx.onFallback) {
      try {
        if (this.ctx.onFallback(j, code || 0)) {
          this.stop(j);
          this.jobs = this.jobs.filter((x) => x !== j);
          this.persist(true);
          this.schedule();
          this.changed();
          return;
        }
      } catch {
        /* normal error */
      }
    }
    this.fail(j, msg);
  }

  prepare(j, r) {
    try {
      const dir = j.dir || this.ctx.defaultDir();
      fs.mkdirSync(dir, { recursive: true });
      j.dir = dir;
      j.path = uniquePath(dir, j.name);
      j.name = path.basename(j.path);
      j.part = j.path + '.hdlpart';
      const fd = fs.openSync(j.part, 'w+');
      if (j.ranges && j.size > 0) {
        try {
          fs.ftruncateSync(fd, j.size);
        } catch {
          /* sparse not supported: it grows while writing */
        }
      }
      fs.closeSync(fd);
    } catch (e) {
      this.fail(j, 'ساخت فایل ممکن نیست: ' + String((e && e.message) || e).slice(0, 80));
      return;
    }
    const conns = j.conns || this.ctx.settings().connections || 8;
    j.conns = Math.max(1, Math.min(16, conns));
    if (j.ranges && j.size > MIN_SPLIT * 2) {
      const n = Math.max(1, Math.min(j.conns, Math.floor(j.size / MIN_SPLIT)));
      const step = Math.ceil(j.size / n);
      for (let i = 0; i < n; i++) {
        const s = i * step;
        const e = Math.min(j.size - 1, s + step - 1);
        if (s <= e) j.segs.push({ s, e, pos: s });
      }
    } else {
      j.segs = [{ s: 0, e: j.size > 0 ? j.size - 1 : Infinity, pos: 0 }];
    }
    this.persist(true);
    this.download(j, r);
  }

  download(j, r) {
    try {
      r.fd = fs.openSync(j.part, 'r+');
    } catch (e) {
      this.fail(j, 'فایل نیمه‌کاره پیدا نشد: ' + String((e && e.message) || e).slice(0, 80));
      return;
    }
    // a server that does not do ranges can only go on from the start
    if (!j.ranges) {
      j.segs = [{ s: 0, e: j.size > 0 ? j.size - 1 : Infinity, pos: 0 }];
      try {
        fs.ftruncateSync(r.fd, 0);
      } catch {
        /* ok */
      }
    }
    for (const s of j.segs) if (s.e === -1) s.e = Infinity;
    j.state = 'downloading';
    j.error = '';
    r.last = Date.now();
    r.lastBytes = this.received(j);
    for (const s of j.segs) if (s.e === Infinity || s.pos <= s.e) this.worker(j, s, r);
    this.checkDone(j, r);
    this.startTicker();
    this.changed();
  }

  worker(j, seg, r) {
    if (r.dead) return;
    if (seg.busy) return;
    seg.busy = true;
    r.workers++;
    let fails = 0;
    const end = () => {
      seg.busy = false;
      if (r.dead) return;
      r.workers = Math.max(0, r.workers - 1);
      this.steal(j, r);
      this.checkDone(j, r);
    };
    const attempt = () => {
      if (r.dead) return;
      if (seg.e !== Infinity && seg.pos > seg.e) return end();
      const h = {};
      if (j.ranges) h.Range = `bytes=${seg.pos}-${seg.e === Infinity ? '' : seg.e}`;
      const req = this.ctx.open(j.finalUrl || j.url, this.reqHeaders(j, h), j.profile);
      r.reqs.add(req);
      let closed = false;
      let lastData = Date.now();
      const dog = setInterval(() => {
        if (Date.now() - lastData > STALL_MS) retry('no data');
      }, 5000);
      if (dog.unref) dog.unref();
      const cleanup = () => {
        clearInterval(dog);
        r.reqs.delete(req);
      };
      const retry = (why) => {
        if (closed) return;
        closed = true;
        cleanup();
        try {
          req.abort();
        } catch {
          /* gone */
        }
        if (r.dead) return;
        fails++;
        if (fails > MAX_FAILS) {
          this.fail(j, 'دانلود قطع شد (' + why + ')');
          return;
        }
        const t = setTimeout(() => {
          r.timers.delete(t);
          attempt();
        }, Math.min(15000, 800 * 2 ** (fails - 1)));
        r.timers.add(t);
      };
      const finished = () => {
        if (closed) return;
        closed = true;
        cleanup();
        try {
          req.abort();
        } catch {
          /* gone */
        }
        end();
      };
      req.on('error', (e) => retry(String((e && e.message) || e).slice(0, 60)));
      req.on('response', (res) => {
        if (closed || r.dead) return;
        const code = res.statusCode;
        if (j.ranges && code === 200) {
          // the server ignores ranges after all: only one plain stream is possible
          if (seg.pos === 0 && j.segs.length === 1) {
            j.ranges = false;
          } else {
            closed = true;
            cleanup();
            try {
              req.abort();
            } catch {
              /* gone */
            }
            this.degrade(j, r);
            return;
          }
        } else if (code !== 200 && code !== 206) {
          if (code === 416 && seg.e !== Infinity && seg.pos > seg.e) return finished();
          if (code >= 400 && code < 500 && code !== 408 && code !== 429) {
            closed = true;
            cleanup();
            try {
              req.abort();
            } catch {
              /* gone */
            }
            this.fail(j, 'پاسخ سرور: ' + code);
            return;
          }
          return retry('HTTP ' + code);
        }
        if (j.ranges && code === 206) {
          const m = /bytes\s+(\d+)-/i.exec(String((res.headers || {})['content-range'] || ''));
          if (m && parseInt(m[1], 10) !== seg.pos) return retry('bad range');
        }
        res.on('data', (buf) => {
          if (closed || r.dead) return;
          lastData = Date.now();
          let n = buf.length;
          if (seg.e !== Infinity) {
            const room = seg.e + 1 - seg.pos;
            if (n > room) n = room;
          }
          if (n > 0) {
            try {
              fs.writeSync(r.fd, buf, 0, n, seg.pos);
            } catch (e) {
              closed = true;
              cleanup();
              try {
                req.abort();
              } catch {
                /* gone */
              }
              this.fail(j, 'نوشتن روی دیسک ممکن نشد: ' + String((e && e.message) || e).slice(0, 60));
              return;
            }
            seg.pos += n;
            fails = 0;
          }
          if (seg.e !== Infinity && seg.pos > seg.e) finished();
        });
        res.on('end', () => {
          if (closed) return;
          if (seg.e === Infinity) {
            seg.e = seg.pos - 1; // the end of an unknown-size stream
            if (j.size === 0) j.size = seg.pos;
            return finished();
          }
          if (seg.pos > seg.e) return finished();
          retry('short');
        });
        res.on('error', (e) => retry(String((e && e.message) || e).slice(0, 60)));
      });
      req.end && req.end();
    };
    attempt();
  }

  // a piece that finished: help the slowest one by taking the second half of its remaining part
  steal(j, r) {
    if (r.dead || !j.ranges || j.state !== 'downloading') return;
    if (j.segs.filter((s) => s.busy).length >= j.conns) return;
    let best = null;
    for (const s of j.segs) {
      if (!s.busy || s.e === Infinity) continue;
      const left = s.e - s.pos + 1;
      if (left > MIN_SPLIT * 2 && (!best || left > best.e - best.pos + 1)) best = s;
    }
    if (!best) return;
    const mid = best.pos + Math.floor((best.e - best.pos + 1) / 2);
    const ns = { s: mid, e: best.e, pos: mid };
    best.e = mid - 1; // the running request stops at the new border (its data handler clamps)
    j.segs.push(ns);
    this.worker(j, ns, r);
  }

  // the server does not accept range requests after all: start again as one plain stream
  degrade(j, r) {
    if (r.dead) return;
    this.stop(j);
    j.ranges = false;
    j.segs = [{ s: 0, e: j.size > 0 ? j.size - 1 : Infinity, pos: 0 }];
    this.download(j, this.rt(j));
  }

  checkDone(j, r) {
    if (r.dead || this.run.get(j.id) !== r || j.state !== 'downloading') return;
    if (j.segs.some((s) => s.busy || s.e === Infinity || s.pos <= s.e)) return;
    // every piece reached its end
    const total = j.segs.reduce((n, s) => n + (s.e - s.s + 1), 0);
    if (j.size > 0 && total !== j.size) {
      this.fail(j, 'اندازهٔ فایل درست نیست');
      return;
    }
    try {
      if (r.fd >= 0) {
        try {
          fs.ftruncateSync(r.fd, total);
        } catch {
          /* ok */
        }
        fs.closeSync(r.fd);
        r.fd = -1;
      }
      this.stop(j);
      fs.renameSync(j.part, j.path);
    } catch (e) {
      this.fail(j, 'ذخیرهٔ نهایی ممکن نشد: ' + String((e && e.message) || e).slice(0, 80));
      return;
    }
    j.size = total;
    j.state = 'completed';
    j.finished = Date.now();
    j.speed = 0;
    j.eta = 0;
    j.part = '';
    this.persist(true);
    this.schedule();
    this.changed();
    try {
      if (this.ctx.onDone) this.ctx.onDone(j);
    } catch {
      /* ignore */
    }
  }

  // -------- speed --------
  startTicker() {
    if (this.ticker) return;
    this.ticker = setInterval(() => {
      let any = false;
      for (const j of this.jobs) {
        if (j.state !== 'downloading') continue;
        any = true;
        const r = this.run.get(j.id);
        if (!r) continue;
        const got = this.received(j);
        const now = Date.now();
        const dt = Math.max(0.2, (now - r.last) / 1000);
        const inst = Math.max(0, (got - r.lastBytes) / dt);
        j.speed = j.speed ? j.speed * 0.6 + inst * 0.4 : inst;
        r.last = now;
        r.lastBytes = got;
        j.eta = j.size > 0 && j.speed > 1 ? Math.round((j.size - got) / j.speed) : 0;
      }
      if (any) {
        this.persist(false);
        this.changed();
      } else {
        clearInterval(this.ticker);
        this.ticker = null;
      }
    }, 1000);
    if (this.ticker.unref) this.ticker.unref();
  }
}

module.exports = { Engine, safeName, uniquePath, nameFromDisposition, nameFromUrl };
