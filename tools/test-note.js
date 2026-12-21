'use strict';
// Integration tests for Note (Node 22.13+; npm install first). All data is temporary.
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { createManager } = require('../notemgr');
const { openDb } = require('../note/server/lib/db');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hadi-note-test-'));
const answers = [], handlers = new Map();
let picked, saved, opened;
const config = {
  userData: tmp, version: '92.9.0', documents: tmp, window: () => null,
  dialog: {
    showOpenDialog: async () => ({ canceled: false, filePaths: [picked] }),
    showSaveDialog: async () => ({ canceled: false, filePath: saved }),
    showMessageBox: async () => ({ response: answers.shift() ?? 0 })
  },
  shell: { openPath: async p => { opened = p; return ''; } },
  openLink: u => { opened = u; }, openUpdates: () => { opened = 'updates'; }
};
const frame = { url: 'hadinote://app/settings', parent: null };
const event = { senderFrame: frame, sender: { isDestroyed: () => false, getURL: () => frame.url, send: () => {} } };
function register(m) { m.registerIPC({ handle: (k, f) => handlers.set(k, f) }); }
const ipc = (name, ...a) => handlers.get('note:' + name)(event, ...a);
let mgr = createManager(config), generation = '';
async function req(p, method = 'GET', body, extra = {}) {
  const headers = { ...(method === 'GET' || method === 'HEAD' ? {} : { 'x-note-generation': generation }), ...extra };
  if (body && typeof body === 'object' && !Buffer.isBuffer(body)) { body = JSON.stringify(body); headers['content-type'] ||= 'application/json'; }
  return mgr.handle(new Request('hadinote://app' + p, { method, headers, ...(body !== undefined ? { body, duplex: 'half' } : {}) }));
}
const loadGen = async () => {
  const res = await req('/settings');
  assert.equal(res.status, 200);
  const html = await res.text();
  generation = /name="note-generation" content="([^"]+)"/.exec(html)[1];
  assert.match(html, /بانک اطلاعاتی/);
  assert.match(html, /مدیریت فایل‌ها/);
  assert.match(html, /پشتیبان‌گیری/);
  assert.match(html, /خروجی گرفتن/);
};
(async () => {
  register(mgr);
  let home = await req('/');
  assert.equal(home.status, 302);
  assert.equal(home.headers.get('location'), 'hadinote://app/settings?first=1');
  await loadGen();
  assert.equal((await ipc('settings')).firstRun, true);
  assert.equal((await req('/')).status, 200);
  assert.equal((await req('/static/Font.woff2')).status, 200);
  assert.equal((await req('/static/logo.svg')).headers.get('content-type'), 'image/svg+xml');
  assert.equal((await req('/static/common.js')).status, 200);
  assert.equal((await req('/api/search?q=test', 'GET', undefined, { origin: 'https://example.com' })).status, 403);
  assert.equal((await req('/api/pages', 'POST', { title: 'outside' }, { 'x-note-generation': 'invalid' })).status, 409);
  assert.throws(() => handlers.get('note:settings')({ ...event, senderFrame: { url: 'https://example.com', parent: null } }), /Forbidden/);
  assert.throws(() => handlers.get('note:settings')({ ...event, senderFrame: { url: 'hadinote://app/page/1', parent: null } }), /Forbidden/);
  const id = (await (await req('/api/pages', 'POST', { title: 'یادداشت آزمایشی' })).json()).id;
  assert.ok(id);
  assert.equal((await req('/api/pages/' + id, 'PUT', { content: '<p>اول</p>' })).status, 200);
  assert.equal((await req('/api/pages/' + id, 'PUT', { content: '<p>دوم</p>' })).status, 200);
  assert.equal((await (await req('/api/pages/' + id + '/versions')).json()).versions.length, 1);
  assert.equal((await (await req('/api/search?q=' + encodeURIComponent('دوم'))).json()).hits.length, 1);
  let upload = await req('/api/upload', 'POST', Buffer.from('0123456789'), { 'content-type': 'text/plain', 'x-filename': 'test.txt' });
  assert.equal(upload.status, 200);
  const fileURL = (await upload.json()).url;
  assert.equal(await (await req(fileURL)).text(), '0123456789');
  const range = await req(fileURL, 'GET', undefined, { range: 'bytes=2-5' });
  assert.equal(range.status, 206);
  assert.equal(await range.text(), '2345');
  assert.equal((await req(fileURL, 'HEAD')).headers.get('content-length'), '10');
  upload = await req('/api/upload', 'POST', Buffer.from('<script>bad</script>'), { 'content-type': 'text/html', 'x-filename': 'file.html' });
  const htmlFile = (await upload.json()).url;
  assert.match((await req(htmlFile)).headers.get('content-disposition'), /attachment/);

  // Export original data, choose a new path and copy the old database.
  saved = path.join(tmp, 'note-export.zip');
  const ex = await ipc('export', { includeFiles: true });
  assert.equal(ex.files, 2);
  assert.ok(fs.statSync(saved).size > 0);
  let oldGen = generation;
  picked = path.join(tmp, 'selected-data'); answers.push(0);
  assert.equal((await ipc('choosePath', 'dataDir')).changed, true);
  assert.equal((await req('/api/pages', 'POST', { title: 'stale' })).status, 409);
  await loadGen();
  assert.notEqual(generation, oldGen);
  assert.match(await (await req('/page/' + id)).text(), /دوم/);
  assert.ok(fs.existsSync(path.join(picked, 'docs.db')));
  const original = mgr.settings().defaults.dataDir;
  assert.ok(fs.existsSync(path.join(original, 'docs.db')));

  // Pick old, existing ZargarDoc database. The previous database stays on disk.
  const old = path.join(tmp, 'legacy-data');
  const db = openDb(path.join(old, 'docs.db'));
  db.prepare('INSERT INTO pages(title,label,content,text,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run('Legacy','', '<p>Legacy entry</p>', 'Legacy entry', 1, '2026','2026');
  db.close();
  picked = old; answers.push(0);
  assert.ok((await ipc('choosePath', 'dataDir')).changed);
  await loadGen();
  assert.match(await (await req('/page/1')).text(), /Legacy entry/);
  picked = path.join(tmp, 'new-files'); answers.push(1);
  assert.ok((await ipc('choosePath', 'filesDir')).changed);
  await loadGen();
  assert.equal(await (await req(fileURL)).text(), '0123456789');
  assert.ok(fs.existsSync(path.join(picked, 'test.txt')));
  picked = path.join(tmp, 'selected-backups');
  assert.ok((await ipc('choosePath', 'backupDir')).changed);
  await loadGen();
  await ipc('openPath', 'backupDir');
  assert.equal(opened, picked);
  await ipc('updates'); assert.equal(opened, 'updates');

  // Import exported database into the chosen legacy bank; both a backup and old bank remain.
  picked = saved; answers.push(0);
  const im = await ipc('import');
  assert.equal(im.pages, 1);
  assert.ok(im.backup && fs.existsSync(im.backup));
  assert.ok(fs.readdirSync(old).some(f => /^docs-before-import-/.test(f)));
  await loadGen();
  assert.match(await (await req('/page/' + id)).text(), /دوم/);
  assert.equal(im.skipped, 2);
  const b = mgr.settings().settings.backupDir;
  assert.equal((await req('/api/pages/' + id, 'DELETE')).status, 200);
  assert.equal((await req('/page/' + id)).status, 404);
  assert.ok(fs.readdirSync(b).some(x => x.endsWith('-before-delete.db')));

  // Reset back to the *existing* original data without destroying either set.
  answers.push(0);
  assert.ok((await ipc('resetPath', 'dataDir')).changed);
  await loadGen();
  assert.match(await (await req('/page/' + id)).text(), /دوم/);
  await mgr.shutdown();
  mgr = createManager(config); register(mgr);
  await loadGen();
  assert.equal(mgr.settings().settings.dataDir, original);
  assert.match(await (await req('/page/' + id)).text(), /دوم/);
  // Invalid database path must not replace the original.
  picked = path.join(tmp, 'unrelated'); fs.mkdirSync(picked);
  const invalid = new DatabaseSync(path.join(picked, 'docs.db')); invalid.exec('CREATE TABLE unrelated (x int)'); invalid.close();
  answers.push(0);
  await assert.rejects(ipc('choosePath', 'dataDir'), /سازگار نیست/);
  assert.equal(mgr.settings().settings.dataDir, original);
  // On bad persisted path, show recovery instead of starting over.
  await mgr.shutdown();
  const settingsPath = path.join(tmp, 'Note', 'settings.json');
  const cfg = JSON.parse(fs.readFileSync(settingsPath)); cfg.dataDir = picked; fs.writeFileSync(settingsPath, JSON.stringify(cfg));
  mgr = createManager(config); register(mgr);
  assert.equal((await req('/')).headers.get('location'), 'hadinote://app/recovery');
  assert.match(await (await req('/recovery')).text(), /دسترسی به مسیر/);
  frame.url = 'hadinote://app/recovery'; answers.push(0);
  assert.ok((await ipc('resetPath', 'dataDir')).changed);
  frame.url = 'hadinote://app/settings'; await loadGen();
  assert.match(await (await req('/page/' + id)).text(), /دوم/);
  console.log('PASS Note: launch, settings, permissions, CRUD, versions, search, uploads, range downloads, ZIP export/import, existing DB, folder copying/reset/recovery, restart persistence, stale-write guard.');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => { await mgr.shutdown(); fs.rmSync(tmp, { recursive: true, force: true }); });
