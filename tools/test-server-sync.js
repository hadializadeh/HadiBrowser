// Two "computers" sync through a server (here: the Node mock of the ASP.NET server API). Run: node tools/test-server-sync.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const B = path.join(__dirname, '..') + '/';
const mock = require('./mock-server');
(async () => {
  const TOKEN = 'tok-' + Math.random();
  const { srv, files, url } = await mock(TOKEN);
  const ss = require(B + 'serversync.js');
  function pc(name, init, tok) {
    delete require.cache[require.resolve(B + 'sync.js')];
    const sync = require(B + 'sync.js');
    const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ud-'));
    const mirror = path.join(ud, 'server-mirror'); fs.mkdirSync(mirror, { recursive: true });
    const box = { data: init, key: null };
    const sv = ss.create({ mirrorDir: mirror, getServer: () => ({ url, token: tok || TOKEN }), timeoutMs: 3000 });
    sync.init({ userData: ud, getCfg: () => ({ enabled: true, dir: mirror, deviceId: name, deviceName: name, interval: 10, cats: {} }),
      cats: { notes: { label: 'notes', get: async () => box.data, apply: async (d) => { box.data = d; }, valid: (d) => d && typeof d === 'object' } },
      loadKey: () => box.key, storeKey: (k) => { box.key = k; }, pull: async () => { await sv.pull(); if (box.afterPull) { const f = box.afterPull; box.afterPull = null; await f(); } }, push: sv.push });
    return { sync, box, sv };
  }
  const A = pc('A', { text: 'from A' });
  const r0 = await A.sync.run('manual'); assert.ok(r0.locked && files.size === 0); console.log('ok  no password: nothing reaches the server');
  const pw = 'correct horse battery staple';
  const { secretKey } = await A.sync.setPassword(pw, true);
  await A.sync.run('manual');
  assert.ok(files.has('key.json') && files.has('notes.hsync')); console.log('ok  A: key.json + notes.hsync uploaded');
  assert.ok(![...files.values()].some((b) => b.includes('from A'))); console.log('ok  server holds no readable data');

  const Bc = pc('B', { text: 'old B' });
  await Bc.sync.joinPassword(pw, secretKey); await Bc.sync.run('manual');
  assert.strictEqual(Bc.box.data.text, 'from A'); console.log('ok  B joins with password+SecretKey and receives A\'s data');
  A.box.data = { text: 'A edit' }; await A.sync.run('manual'); await Bc.sync.run('manual');
  assert.strictEqual(Bc.box.data.text, 'A edit'); console.log('ok  change A -> B');
  Bc.box.data = { text: 'B edit' }; await Bc.sync.run('manual'); await A.sync.run('manual');
  assert.strictEqual(A.box.data.text, 'B edit'); console.log('ok  change B -> A');

  // concurrent write: B uploads after A downloaded but before A uploads -> the server refuses A (412), A merges at the next run, nothing is lost
  A.box.data = { text: 'A concurrent' }; Bc.box.data = { text: 'B concurrent' };
  A.box.afterPull = async () => { await Bc.sync.run('manual'); };
  const rc = await A.sync.run('manual');
  assert.ok(rc.errors >= 1, 'A should have been refused');
  assert.strictEqual([...files.keys()].filter((n) => !/^(dev|log)-/.test(n)).length, 2); // key.json + notes.hsync (v73: the dev-<id>.json heartbeat and v91 log files are not counted)
  for (let i = 0; i < 3; i++) { await A.sync.run('manual'); console.log('  A', A.box.data.text, '| B', Bc.box.data.text, JSON.stringify(A.sync.view().log.slice(0,2).map((e) => e.action + ':' + e.note)), JSON.stringify(Bc.sync.view().log.slice(0,2).map((e) => e.action + ':' + e.note))); await Bc.sync.run('manual'); }
  assert.strictEqual(A.box.data.text, Bc.box.data.text);
  console.log('ok  concurrent edit: A refused (412), merged next run; both now have:', A.box.data.text);
  const raw = await fetch(url + '/v1/files/notes.hsync', { method: 'PUT', headers: { Authorization: 'Bearer ' + TOKEN, 'If-Match': '"deadbeef"' }, body: 'x' });
  assert.strictEqual(raw.status, 412); console.log('ok  server refuses an overwrite of a file that changed meanwhile (412)');

  // the connection dies while uploading: the local change must NOT be lost
  A.box.data = { text: 'A offline edit' };
  const realFetch = global.fetch; let n = 0;
  global.fetch = async (u, o) => { if (o && o.method === 'PUT') throw Object.assign(new Error('x'), { cause: { code: 'ECONNRESET' } }); return realFetch(u, o); };
  const rf1 = await A.sync.run('manual'); global.fetch = realFetch;
  assert.ok(rf1.errors >= 1);
  await Bc.sync.run('manual');                       // B does not have it yet
  assert.notStrictEqual(Bc.box.data.text, 'A offline edit');
  await A.sync.run('manual'); await Bc.sync.run('manual');
  assert.strictEqual(A.box.data.text, 'A offline edit'); assert.strictEqual(Bc.box.data.text, 'A offline edit');
  console.log('ok  upload cut in the middle: A keeps its edit and B gets it later');
  const bad = pc('C', {}, 'wrong-token'); const rb = await bad.sync.run('manual');
  assert.ok(rb.offline && /توکن/.test(rb.error)); console.log('ok  wrong token refused:', rb.error);
  srv.close(); const off = await A.sync.run('manual'); assert.ok(off.offline); console.log('ok  server down: no crash, clear message:', off.error);
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
