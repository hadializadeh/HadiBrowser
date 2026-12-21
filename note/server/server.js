'use strict';
// Note server (private loopback, reachable only through Hadi Browser’s internal protocol).

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');
const { openDb, tx, backup } = require('./lib/db');
const { esc, stripHtml, norm, highlight } = require('./lib/text');

const PUBLIC = path.join(__dirname, '..', 'public');

function createApp(opts) {
const FILES = opts.filesDir;
const BACKUPS = opts.backupDir;
const cfg = { siteTitle: opts.siteTitle || 'Note', maxUploadMB: opts.maxUploadMB || 200, port: 0 };
const TOKEN = opts.token;
const GENERATION = opts.generation || '';

fs.mkdirSync(FILES, { recursive: true });
fs.mkdirSync(BACKUPS, { recursive: true });
const db = openDb(path.join(opts.dataDir, 'docs.db'));

function dailyBackup() { try { backup(db, BACKUPS); } catch (e) { console.error('Backup failed:', e.message); } }
dailyBackup();
const backupTimer = setInterval(dailyBackup, 6 * 3600 * 1000);
backupTimer.unref();

// ---------- helpers ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4', '.mp3': 'audio/mpeg'
};
// uploaded files of other types (rar, pptx, html, svg, ...) are always downloaded, never rendered
const INLINE_OK = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.txt', '.mp4', '.mp3']);
const IMG_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' };

function safeJoin(base, rel) {
  let p;
  try { p = decodeURIComponent(rel); } catch (_) { return null; }
  if (p.includes('\0')) return null;
  const full = path.resolve(base, '.' + path.sep + p);
  if (!full.startsWith(base + path.sep)) return null;
  // Do not follow an attachment or directory symlink out of the selected folder.
  try {
    const root = fs.realpathSync(base), resolved = fs.realpathSync(full);
    return resolved.startsWith(root + path.sep) ? full : null;
  } catch (_) { return null; }
}

function send(res, status, body, type = 'text/html; charset=utf-8', extra = {}) {
  res.writeHead(status, Object.assign({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }, extra));
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');

function sendFile(req, res, file, { forceDownload = false } = {}) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'File not found', 'text/plain');
    const ext = path.extname(file).toLowerCase();
    const inline = !forceDownload || INLINE_OK.has(ext);
    const headers = {
      'Content-Type': inline && MIME[ext] ? MIME[ext] : 'application/octet-stream',
      'Content-Length': st.size, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes'
    };
    if (!inline || !MIME[ext]) headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`;
    let start = 0, end = st.size - 1, status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    if (range && st.size && (range[1] || range[2])) {
      if (!range[1]) start = Math.max(0, st.size - Number(range[2]));
      else { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
      if (start > end || start >= st.size) return send(res, 416, '', 'text/plain', { 'Content-Range': `bytes */${st.size}` });
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
      headers['Content-Length'] = end - start + 1;
    }
    res.writeHead(status, headers);
    if (req.method === 'HEAD' || !st.size) return res.end();
    const stream = fs.createReadStream(file, { start, end });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0, tooBig = false;
    req.on('data', c => { n += c.length; if (n > limit) tooBig = true; else chunks.push(c); });
    req.on('end', () => tooBig ? reject(Object.assign(new Error('حجم درخواست بیش از حد مجاز است'), { status: 413 })) : resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const ct = String(req.headers['content-type'] || '');
  if (!ct.startsWith('application/json')) throw Object.assign(new Error('درخواست نامعتبر'), { status: 415 });
  const buf = await readBody(req, 30 * 1024 * 1024);
  try { return JSON.parse(buf.toString('utf8') || '{}'); }
  catch (_) { throw Object.assign(new Error('JSON نامعتبر'), { status: 400 }); }
}

function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim(); });
  return out;
}

// ---------- auth: only the app window (which holds the secret token cookie) may talk to the server ----------
const isAuthed = req => {
  const t = Buffer.from(String(parseCookies(req).zd || '')), k = Buffer.from(TOKEN);
  return t.length === k.length && crypto.timingSafeEqual(t, k);
};

// ---------- data access ----------
const Q = {
  list: db.prepare('SELECT id,title,label,position FROM pages ORDER BY position,id'),
  get: db.prepare('SELECT * FROM pages WHERE id=?'),
  insert: db.prepare('INSERT INTO pages(title,label,content,text,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?)'),
  update: db.prepare('UPDATE pages SET title=?,label=?,content=?,text=?,updated_at=? WHERE id=?'),
  setPos: db.prepare('UPDATE pages SET position=? WHERE id=?'),
  maxPos: db.prepare('SELECT COALESCE(MAX(position),0) AS m FROM pages'),
  delPage: db.prepare('DELETE FROM pages WHERE id=?'),
  delVers: db.prepare('DELETE FROM versions WHERE page_id=?'),
  addVer: db.prepare('INSERT INTO versions(page_id,title,content,saved_at) VALUES(?,?,?,?)'),
  pruneVer: db.prepare('DELETE FROM versions WHERE page_id=? AND id NOT IN (SELECT id FROM versions WHERE page_id=? ORDER BY id DESC LIMIT 50)'),
  vers: db.prepare('SELECT id,saved_at,LENGTH(content) AS size FROM versions WHERE page_id=? ORDER BY id DESC'),
  ver: db.prepare('SELECT id,page_id,title,content,saved_at FROM versions WHERE id=?'),
  metaGet: db.prepare('SELECT value FROM meta WHERE key=?'),
  metaSet: db.prepare('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)'),
  allText: db.prepare('SELECT id,title,label,text FROM pages ORDER BY position,id')
};

// ---------- app version: +1 every 40 saved edits (1.0 ... 1.40, then 2.0 ...) ----------
const EDITS_PER_STEP = 40, MINORS_PER_MAJOR = 41;   // minor goes 0..40, then the major number grows
function editCount() { const r = Q.metaGet.get('edit_count'); return r ? Number(r.value) || 0 : 0; }
function versionInfo(n) {
  const step = Math.floor(n / EDITS_PER_STEP);
  return { label: `${1 + Math.floor(step / MINORS_PER_MAJOR)}.${step % MINORS_PER_MAJOR}`, edits: n, toNext: EDITS_PER_STEP - (n % EDITS_PER_STEP) };
}

// ---------- HTML ----------
const LOGO = `<svg class="logo" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--brand)"/><path d="M10.5 7.5h7.2l5.3 5.3V24a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1z" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/><path d="M17.5 7.5v5.5h5.5M12.5 17.5h7M12.5 21h5" stroke="#fff" stroke-width="1.7" stroke-linecap="round" fill="none"/></svg>`;

function layout({ title, body, bodyClass = '', bodyAttrs = '', scripts = [] }) {
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/svg+xml" href="/static/logo.svg" sizes="any">
<link rel="preload" href="/static/Font.woff2" as="font" type="font/woff2" crossorigin>
<meta name="note-generation" content="${esc(GENERATION)}">
<script src="/static/theme-init.js"></script>
<link rel="stylesheet" href="/static/theme.css">
</head>
<body class="${bodyClass}" ${bodyAttrs}>
${body}
${scripts.map(s => `<script src="/static/${s}"></script>`).join('\n')}
</body>
</html>`;
}

function sidebar(active) {
  const pages = Q.list.all();
  return `<aside class="side no-print" id="side">
    <a class="brand" href="/">${LOGO}<span>${esc(cfg.siteTitle)}</span></a>
    <button class="palette-btn" type="button" data-open-palette><span>جستجو…</span><kbd>Ctrl K</kbd></button>
    <nav class="pages" aria-label="صفحه‌ها">${pages.map(p => `<a href="/page/${p.id}"${p.id === active ? ' class="on" aria-current="page"' : ''}>${esc(p.label || p.title)}</a>`).join('')}</nav>
    <div class="side-foot">
      <a class="foot-link" href="/?manage=1">مدیریت صفحه‌ها</a>
      <button class="foot-link" type="button" id="theme">تم روشن / تیره</button>
      <a class="foot-link${active === -1 ? ' on' : ''}" href="/settings">⚙ تنظیمات</a>
    </div>
  </aside>
  <div class="scrim" id="scrim"></div>`;
}

function appPage({ title, active = 0, crumb = '', actions = '', tools = '', main, scripts = [], bodyAttrs = '' }) {
  return layout({
    title: title === cfg.siteTitle ? title : `${title} · ${cfg.siteTitle}`,
    bodyClass: 'app', bodyAttrs, scripts: ['common.js', 'shell.js', ...scripts],
    body: `${sidebar(active)}
<div class="shell">
  <header class="topbar no-print">
    <div class="topbar-row">
      <button class="icon-btn menu-btn" id="menu" type="button" aria-label="باز کردن منو">☰</button>
      <div class="crumb">${crumb}</div>
      <span class="grow"></span>
      ${actions}
    </div>
    ${tools}
  </header>
  <div class="content-wrap">${main}</div>
</div>`
  });
}

function notFoundHtml() {
  return appPage({
    title: 'پیدا نشد', crumb: '<a href="/">اسناد</a>',
    main: `<div class="doc-col"><header class="doc-head"><h1>صفحه پیدا نشد</h1></header><p class="note">این صفحه وجود ندارد یا حذف شده است.</p><p><a class="btn" href="/">بازگشت به خانه</a></p></div>`
  });
}

const ICON = {
  doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
  code: '<path d="m18 16 4-4-4-4M6 8l-4 4 4 4M14.5 4l-5 16"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  network: '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3M12 12V8"/>',
  store: '<path d="M3 9l1.5-5h15L21 9M3 9v11h18V9M3 9h18M10 20v-5h4v5"/>',
  boxes: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  server: '<rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><path d="M6 6h.01M6 18h.01"/>',
  windows: '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/>'
};
// picks an icon from the page name (English or Persian); unknown names get the document icon
const ICON_RULES = [
  [/network|شبکه/, 'network'], [/security|امنیت/, 'shield'], [/whole|بنکدار|عمده/, 'boxes'], [/program|برنامه|code|(^|\s)کد(\s|$)/, 'code'],
  [/remote|ریموت|دسکتاپ/, 'monitor'], [/window|ویندوز/, 'windows'], [/file|فایل/, 'folder'],
  [/service|سرویس|api/, 'server'], [/retail|vitrin|خرده|ویترین|فروش/, 'store']
];
function iconFor(name) {
  const n = norm(name);
  const hit = ICON_RULES.find(([re]) => re.test(n));
  return `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[hit ? hit[1] : 'doc']}</svg>`;
}

const fa = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);

function homeHtml(manage) {
  const rows = Q.list.all();
  let list;
  if (!rows.length) {
    list = `<p class="note">هنوز صفحه‌ای ندارید. با «مدیریت صفحه‌ها» اولین صفحه را بسازید.</p>`;
  } else if (manage) {
    list = `<div class="entries manage">${rows.map((p, i) => `
      <div class="entry row" data-id="${p.id}" data-title="${esc(p.title)}" data-label="${esc(p.label)}">
        <a class="e-main" href="/page/${p.id}"><span class="e-title">${esc(p.label || p.title)}</span></a>
        <div class="row-actions">
          <button class="btn icon" data-act="up" title="بالا" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn icon" data-act="down" title="پایین" ${i === rows.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="btn" data-act="rename" title="تغییر نام در منو">تغییر نام</button>
          <button class="btn btn-danger" data-act="del" title="حذف">حذف</button>
        </div>
      </div>`).join('')}</div>`;
  } else {
    list = `<div class="entries">${rows.map(p => {
      const name = p.label || p.title;
      return `<a class="entry" href="/page/${p.id}">
        <span class="e-tile" aria-hidden="true">${iconFor(p.title + ' ' + p.label)}</span>
        <span class="e-body"><span class="e-title">${esc(name)}</span></span>
      </a>`;
    }).join('')}</div>`;
  }
  const actions = manage
    ? `<div class="actions"><button class="btn btn-primary" data-act="new">＋ صفحه‌ی جدید</button><a class="btn" href="/">پایان مدیریت</a></div>`
    : `<div class="actions"><a class="btn" href="/?manage=1">مدیریت صفحه‌ها</a></div>`;
  const main = `<section class="home">
    <header class="home-head"><h1>${manage ? 'مدیریت صفحه‌ها' : 'اسناد'}</h1>${manage ? '' : (v => `<span class="ver" dir="ltr" title="${fa(v.edits)} ویرایش تا حالا · ${fa(v.toNext)} ویرایش دیگر تا نسخه‌ی بعد">v${v.label}</span>`)(versionInfo(editCount()))}</header>
    ${manage ? '' : `<button class="big-search" type="button" data-open-palette><span>جستجو در همه‌ی اسناد…</span><kbd>Ctrl K</kbd></button>`}
    ${list}
  </section>`;
  return appPage({ title: cfg.siteTitle, crumb: '<span>اسناد</span>', actions, main, scripts: ['home.js'] });
}

const TOOLS = `
<div class="tools edit-only" id="tools">
  <div class="grp">
    <button data-cmd="bold" title="پررنگ (Ctrl+B)"><b>B</b></button>
    <button data-cmd="italic" title="کج (Ctrl+I)"><i>I</i></button>
  </div>
  <div class="grp">
    <button data-cmd="p" title="متن معمولی">متن</button>
    <button data-cmd="h2" title="تیتر بزرگ">تیتر ۲</button>
    <button data-cmd="h3" title="تیتر ۳">تیتر ۳</button>
    <button data-cmd="h4" title="عنوان بخش">تیتر ۴</button>
    <button data-cmd="h6" title="زیرتیتر">زیرتیتر</button>
  </div>
  <div class="grp">
    <button data-cmd="ul" title="لیست">• لیست</button>
    <button data-cmd="ol" title="لیست شماره‌دار">۱. لیست</button>
    <button data-cmd="hr" title="خط جداکننده">― خط</button>
  </div>
  <div class="grp">
    <button data-cmd="box" title="کادر دور بلاک‌های انتخاب‌شده (دوباره بزنید تا برداشته شود)">▣ کادر</button>
    <button data-cmd="code" title="تبدیل بلاک‌های انتخاب‌شده به کد (چپ‌چین)">&lt;/&gt; کد</button>
    <button data-cmd="ltr" title="چپ‌چین کردن بلاک">چپ‌چین</button>
    <button data-cmd="rtl" title="راست‌چین کردن بلاک">راست‌چین</button>
  </div>
  <div class="grp">
    <button data-cmd="link" title="لینک برای متن انتخاب‌شده">🔗 لینک</button>
    <button data-cmd="img" title="درج تصویر (یا Ctrl+V / کشیدن‌ورها کردن)">🖼 تصویر</button>
    <button data-cmd="file" title="پیوست فایل">📎 فایل</button>
  </div>
  <div class="grp nofmt">
    <button data-cmd="undo" title="بازگشت (Ctrl+Z)">↶</button>
    <button data-cmd="redo" title="جلوتر (Ctrl+Y)">↷</button>
    <button data-cmd="source" title="ویرایش مستقیم HTML">HTML</button>
    <button data-cmd="history" title="نسخه‌های قبلی این صفحه">🕘 تاریخچه</button>
  </div>
</div>`;

function pageHtml(p) {
  const actions = `<div class="actions">
    <button class="btn btn-primary view-only" id="btn-edit">✎ ویرایش</button>
    <span class="edit-only"><button class="btn btn-primary" id="btn-save">ذخیره</button><button class="btn" id="btn-close">بستن</button></span>
  </div>`;
  const main = `<div class="doc-col">
    <header class="doc-head">
      <p class="doc-meta view-only"><time datetime="${p.updated_at}" data-prefix="آخرین ویرایش: "></time></p>
      <h1 id="page-title">${esc(p.title)}</h1>
      <div class="meta-edit edit-only no-print">
        <label>عنوان صفحه<input id="f-title" value="${esc(p.title)}" maxlength="200"></label>
        <label>نام در منوی کناری (خالی = همان عنوان)<input id="f-label" value="${esc(p.label)}" maxlength="100"></label>
      </div>
    </header>
    <div id="content" class="doc">${p.content}</div>
    <textarea id="source" spellcheck="false" style="display:none"></textarea>
    <input type="file" id="pick-img" accept="image/*" multiple hidden>
    <input type="file" id="pick-file" multiple hidden>
  </div>
  <aside class="toc view-only no-print" id="toc" aria-label="در این صفحه"></aside>`;
  return appPage({
    title: p.title, active: p.id, tools: TOOLS, actions, main, scripts: ['editor.js'], bodyAttrs: `data-page-id="${p.id}"`,
    crumb: `<a href="/">اسناد</a><span class="sep">/</span><span class="cur">${esc(p.label || p.title)}</span>`
  });
}

function runSearch(qs) {
  const terms = norm(qs).split(/\s+/).filter(Boolean);
  const hits = [];
  if (!terms.length) return { terms, hits };
  for (const r of Q.allText.all()) {
    const nt = norm(r.title + ' ' + r.label), nx = norm(r.text);
    if (!terms.every(t => nt.includes(t) || nx.includes(t))) continue;
    let score = 0;
    for (const t of terms) {
      if (nt.includes(t)) score += 100;
      for (let i = nx.indexOf(t); i !== -1; i = nx.indexOf(t, i + t.length)) score++;
    }
    const snippets = [];
    let from = 0;
    while (snippets.length < 2) {
      let best = -1;
      for (const t of terms) { const i = nx.indexOf(t, from); if (i !== -1 && (best === -1 || i < best)) best = i; }
      if (best === -1) break;
      const a = Math.max(0, best - 70), b = Math.min(r.text.length, best + 130);
      snippets.push((a > 0 ? '… ' : '') + highlight(r.text.slice(a, b), terms) + (b < r.text.length ? ' …' : ''));
      from = b;
    }
    hits.push({ id: r.id, title: r.label || r.title, score, snippets });
  }
  hits.sort((a, b) => b.score - a.score);
  return { terms, hits };
}

function searchHtml(qs) {
  const { terms, hits } = runSearch(qs);
  const main = `<div class="doc-col">
    <header class="doc-head"><h1>جستجو</h1></header>
    <form class="search-big" action="/search" method="get">
      <input type="search" name="q" value="${esc(qs)}" placeholder="عبارت مورد نظر…" aria-label="جستجو" ${qs ? '' : 'autofocus'}>
      <button class="btn btn-primary" type="submit">جستجو</button>
    </form>
    ${!terms.length ? '<p class="note">عبارتی برای جستجو بنویسید.</p>'
      : !hits.length ? `<p class="note">برای «${esc(qs)}» چیزی پیدا نشد.</p>`
      : `<p class="note">${hits.length} صفحه پیدا شد.</p><div class="results">${hits.map(h => `
        <div class="hit"><a class="hit-t" href="/page/${h.id}">${esc(h.title)}</a>${h.snippets.map(s => `<pre class="snip">${s}</pre>`).join('')}</div>`).join('')}</div>`}
  </div>`;
  return appPage({ title: 'جستجو', crumb: '<a href="/">اسناد</a><span class="sep">/</span><span class="cur">جستجو</span>', main });
}

// ---------- API ----------
function normalizeTitle(v, fallback) {
  if (v === undefined) return fallback;
  return String(v).replace(/\s+/g, ' ').trim().slice(0, 200);
}

async function handleApi(req, res, url) {
  const m = req.method, p = url.pathname;
  let r;

  if (m === 'POST' && p === '/api/upload') return handleUpload(req, res);

  if (m === 'GET' && p === '/api/search') {
    const { hits } = runSearch(String(url.searchParams.get('q') || '').slice(0, 200));
    return json(res, 200, { hits: hits.slice(0, 12).map(h => ({ id: h.id, title: h.title, snippet: h.snippets[0] || '' })) });
  }

  if (m === 'POST' && p === '/api/pages') {
    const b = await readJson(req);
    const title = normalizeTitle(b.title, '');
    if (!title) return json(res, 400, { error: 'عنوان صفحه خالی است' });
    const now = new Date().toISOString();
    const id = Number(Q.insert.run(title, '', '', '', Q.maxPos.get().m + 1, now, now).lastInsertRowid);
    return json(res, 200, { id });
  }

  if ((r = /^\/api\/pages\/(\d+)$/.exec(p))) {
    const id = Number(r[1]);
    const page = Q.get.get(id);
    if (!page) return json(res, 404, { error: 'صفحه پیدا نشد' });

    if (m === 'PUT') {
      const b = await readJson(req);
      const title = normalizeTitle(b.title, page.title);
      if (!title) return json(res, 400, { error: 'عنوان صفحه خالی است' });
      const label = b.label === undefined ? page.label : String(b.label).replace(/\s+/g, ' ').trim().slice(0, 100);
      const content = b.content === undefined ? page.content : String(b.content);
      tx(db, () => {
        if (content !== page.content && page.content.trim()) {
          Q.addVer.run(id, page.title, page.content, page.updated_at);
          Q.pruneVer.run(id, id);
        }
        if (content !== page.content || title !== page.title) Q.metaSet.run('edit_count', String(editCount() + 1));
        Q.update.run(title, label, content, content === page.content ? page.text : stripHtml(content), new Date().toISOString(), id);
      });
      return json(res, 200, { ok: true, title });
    }

    if (m === 'DELETE') {
      backup(db, BACKUPS, 'before-delete');
      tx(db, () => { Q.delVers.run(id); Q.delPage.run(id); });
      return json(res, 200, { ok: true });
    }
  }

  if ((r = /^\/api\/pages\/(\d+)\/move$/.exec(p)) && m === 'POST') {
    const id = Number(r[1]);
    const b = await readJson(req);
    const ids = Q.list.all().map(x => x.id);
    const i = ids.indexOf(id), j = b.dir === 'up' ? i - 1 : i + 1;
    if (i === -1 || j < 0 || j >= ids.length) return json(res, 200, { ok: true });
    [ids[i], ids[j]] = [ids[j], ids[i]];
    tx(db, () => ids.forEach((x, k) => Q.setPos.run(k + 1, x)));
    return json(res, 200, { ok: true });
  }

  if ((r = /^\/api\/pages\/(\d+)\/versions$/.exec(p)) && m === 'GET') {
    return json(res, 200, { versions: Q.vers.all(Number(r[1])) });
  }
  if ((r = /^\/api\/versions\/(\d+)$/.exec(p)) && m === 'GET') {
    const v = Q.ver.get(Number(r[1]));
    return v ? json(res, 200, v) : json(res, 404, { error: 'نسخه پیدا نشد' });
  }

  return json(res, 404, { error: 'آدرس نامعتبر' });
}

async function handleUpload(req, res) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  let original = '';
  try { original = decodeURIComponent(String(req.headers['x-filename'] || '')); } catch (_) {}
  const isImage = Object.prototype.hasOwnProperty.call(IMG_TYPES, type);
  let name;
  if (isImage) {
    name = `img-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}${IMG_TYPES[type]}`;
  } else {
    name = path.basename(original).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').trim();
    if (!name) name = 'file-' + Date.now().toString(36);
    const ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
    for (let n = 1; fs.existsSync(path.join(FILES, name)); n++) name = `${stem}-${n}${ext}`;
  }
  const dest = path.join(FILES, name);
  const limit = cfg.maxUploadMB * 1024 * 1024;
  let size = 0;
  const counter = new Transform({
    transform(chunk, _enc, cb) {
      size += chunk.length;
      size > limit ? cb(Object.assign(new Error(`حجم فایل بیش از ${cfg.maxUploadMB} مگابایت است`), { status: 413 })) : cb(null, chunk);
    }
  });
  let fd;
  try {
    fd = fs.openSync(dest, 'wx');
    await pipeline(req, counter, fs.createWriteStream(dest, { fd }));
  } catch (e) {
    if (fd !== undefined) fs.unlink(dest, () => {});
    throw e;
  }
  return json(res, 200, { url: '/File/' + encodeURIComponent(name), name, isImage });
}

// ---------- settings page (filled in by settings.js through the Electron bridge) ----------
function settingsHtml() {
  const row = (key, title, hint) => `
    <section class="set-card" data-key="${key}">
      <h2>${title}</h2><p class="note">${hint}</p>
      <div class="set-path"><div class="pathbox" dir="ltr" data-path>…</div></div>
      <div class="set-actions"><button class="btn" data-act="choose">انتخاب شاخه…</button><button class="btn" data-act="open">باز کردن در Explorer</button><button class="btn" data-act="reset">بازگشت به پیش‌فرض</button></div>
    </section>`;
  const main = `<div class="doc-col settings">
    <header class="doc-head"><h1>تنظیمات</h1></header>
    <div id="first-run" class="set-banner" hidden>به Note خوش آمدید. اگر اطلاعات قبلی (HadiDoc) را روی هارد دارید، شاخه‌های «بانک اطلاعاتی» و «فایل‌ها» و «پشتیبان» را پایین مشخص کنید تا برنامه از همان‌جا بخواند.</div>
    <h2 class="set-h">شاخه‌ی داده‌ها</h2>
    ${row('dataDir', 'بانک اطلاعاتی', 'شاخه‌ای که فایل <b dir="ltr">docs.db</b> (همه‌ی صفحه‌ها) داخل آن است. اگر خالی باشد، بانک جدید ساخته می‌شود.')}
    ${row('filesDir', 'مدیریت فایل‌ها', 'شاخه‌ی عکس‌ها و فایل‌های پیوست (همان پوشه‌ی <b dir="ltr">File</b>).')}
    ${row('backupDir', 'پشتیبان‌گیری', 'پشتیبان خودکار روزانه (۱۴ تای آخر) و قبل از هر حذف صفحه اینجا ذخیره می‌شود.')}
    <h2 class="set-h">خروجی و ورودی اطلاعات</h2>
    <section class="set-card">
      <p class="note">خروجی یک فایل ZIP است که بانک اطلاعاتی و (اختیاری) فایل‌ها را دارد. ورودی هم همین ZIP را می‌خواند، همچنین ZIP پوشه‌ی قدیمی HadiDoc را.</p>
      <label class="chk"><input type="checkbox" id="exp-files" checked> فایل‌ها هم در خروجی باشند</label>
      <div class="set-actions"><button class="btn btn-primary" id="btn-export">خروجی گرفتن (ZIP)…</button><button class="btn" id="btn-import">ورود اطلاعات از ZIP…</button></div>
      <p class="note" id="transfer-msg"></p>
    </section>
    <h2 class="set-h">بروزرسانی</h2>
    <section class="set-card">
      <p>نسخه‌ی Hadi Browser: <b dir="ltr" id="app-ver">…</b></p>
      <p class="note">Note همراه با Hadi Browser بروزرسانی می‌شود.</p>
      <div class="set-actions"><button class="btn btn-primary" type="button" id="btn-browser-update">تنظیمات بروزرسانی Hadi Browser</button></div>
    </section>
    <section class="set-card"><p class="note">فایل‌های برنامه: <span dir="ltr" id="about-data"></span></p></section>
  </div>`;
  return appPage({ title: 'تنظیمات', active: -1, crumb: '<a href="/">اسناد</a><span class="sep">/</span><span class="cur">تنظیمات</span>', main, scripts: ['settings.js'] });
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;

    // DNS-rebinding protection: the app only talks to itself
    const host = String(req.headers.host || '').toLowerCase();
    if (![`127.0.0.1:${cfg.port}`, `localhost:${cfg.port}`].includes(host)) return send(res, 403, 'Forbidden', 'text/plain');
    // cross-site write protection
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin) {
      let oh = ''; try { oh = new URL(req.headers.origin).host; } catch (_) {}
      if (oh !== req.headers.host) return send(res, 403, 'Forbidden', 'text/plain');
    }
    if (!isAuthed(req)) return send(res, 403, 'Forbidden', 'text/plain');
    if (GENERATION && !['GET', 'HEAD'].includes(req.method) && req.headers['x-note-generation'] !== GENERATION) {
      return json(res, 409, { error: 'بانک اطلاعاتی تغییر کرده است. برای ادامه پس از حفظ متن، صفحه را دوباره بارگذاری کنید.' });
    }

    if (!['GET', 'HEAD'].includes(req.method) && !p.startsWith('/api/')) return send(res, 405, 'Method not allowed', 'text/plain');
    if (p === '/favicon.ico') return sendFile(req, res, path.join(PUBLIC, 'favicon.ico'));

    if (p.startsWith('/static/')) {
      const f = safeJoin(PUBLIC, p.slice(8));
      return f ? sendFile(req, res, f) : send(res, 404, notFoundHtml());
    }

    if (p.startsWith('/api/')) return await handleApi(req, res, url);

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');

    if (p === '/') return send(res, 200, homeHtml(url.searchParams.get('manage') === '1'));
    if (p === '/settings') return send(res, 200, settingsHtml());
    if (p === '/search') return send(res, 200, searchHtml(String(url.searchParams.get('q') || '').slice(0, 200)));
    if (p.startsWith('/File/')) {
      const f = safeJoin(FILES, p.slice(6));
      return f ? sendFile(req, res, f, { forceDownload: true }) : send(res, 404, notFoundHtml());
    }
    const m = /^\/page\/(\d+)$/.exec(p);
    if (m) {
      const page = Q.get.get(Number(m[1]));
      return page ? send(res, 200, pageHtml(page)) : send(res, 404, notFoundHtml());
    }
    return send(res, 404, notFoundHtml());
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    if (res.headersSent) return res.end();
    const wantsJson = String(req.url).startsWith('/api/');
    return wantsJson ? json(res, status, { error: e.message || 'خطای داخلی' }) : send(res, status, notFoundHtml());
  }
});

return {
  // tries the preferred port first, falls back to any free port
  listen(preferred) {
    return new Promise((resolve, reject) => {
      const go = port => {
        server.once('error', e => { if (e.code === 'EADDRINUSE' && port) go(0); else { clearInterval(backupTimer); try { db.close(); } catch (_) {} reject(e); } });
        server.listen(port, '127.0.0.1', () => { server.removeAllListeners('error'); cfg.port = server.address().port; resolve(cfg.port); });
      };
      go(preferred || 0);
    });
  },
  close() {
    clearInterval(backupTimer);
    return new Promise(resolve => {
      server.close(() => { try { db.close(); } catch (_) {} resolve(); });
      server.closeAllConnections && server.closeAllConnections();
    });
  },
  // consistent copy of the database (works while running)
  snapshot(target) { db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`); },
  backupNow(tag) { return backup(db, BACKUPS, tag); },
  get port() { return cfg.port; }
};
}

module.exports = { createApp };
