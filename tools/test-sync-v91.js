// v91: sync log report, run lines, readback, cleanup of leftovers, old-format file that keeps coming back
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const B = path.join(__dirname, '..') + '/';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sy91-'));
const SUB = path.join(dir, 'HadiBrowser-Sync');
function pc(name) {
  delete require.cache[require.resolve(B + 'sync.js')];
  const sync = require(B + 'sync.js');
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ud-'));
  const box = { data: { list: [name + '1'] }, key: null };
  sync.init({ userData: ud, app: { v: '91', b: '2026-12-17' }, removedCats: ['session', 'vpn'],
    getCfg: () => ({ enabled: true, dir, deviceId: name, deviceName: name, interval: 10, cats: {}, computers: [] }),
    cats: { notes: { label: 'notes', get: async () => box.data, apply: async (d) => { box.data = d; }, merge: (l, r) => ({ list: [...new Set([...l.list, ...r.list])] }), count: (d) => d.list.length, valid: (d) => d && Array.isArray(d.list) } },
    loadKey: () => box.key, storeKey: (k) => { box.key = k; } });
  return { sync, box, ud };
}
(async () => {
  const A = pc('PCA');
  const r = await A.sync.setPassword('correct horse battery staple', true);
  await A.sync.run('manual');
  // every run leaves a line, also automatic ones that change nothing
  await A.sync.run('timer');
  const runs = A.sync.view().log.filter((e) => e.action === 'run');
  assert.ok(runs.length >= 2 && /خودکار/.test(runs[0].note) && /بدون تغییر 1/.test(runs[0].note), runs[0] && runs[0].note);
  console.log('ok  automatic runs are written to the history too:', runs[0].note);
  // the run log is on the cloud folder, sealed
  const lf = path.join(SUB, 'log-PCA.json');
  assert.ok(fs.existsSync(lf));
  assert.ok(!fs.readFileSync(lf, 'utf8').includes('PCA1'));
  console.log('ok  log-<id>.json is written to the folder and sealed');
  // the second computer reads it in its report
  const Bc = pc('PCB');
  await Bc.sync.joinPassword('correct horse battery staple', r.secretKey);
  await Bc.sync.run('manual');
  const rep = await Bc.sync.report({ system: ['os: test'], mainLog: 'main log line' });
  assert.ok(/log of computer "PCA"/.test(rep) && /notes\.hsync/.test(rep) && /step by step log/.test(rep) && /main log line/.test(rep));
  assert.ok(!rep.includes('correct horse') && !rep.includes(r.secretKey) && !rep.includes('PCA1'));
  console.log('ok  report: files, parts, other computer log, step log; no password / key / data');
  assert.ok(fs.readFileSync(path.join(Bc.ud, 'logs', 'sync-debug.log'), 'utf8').includes('write notes'));
  // leftovers
  for (const n of ['session.hsync', 'vpn.hsync', 'notes (1).hsync', 'x.hsync.tmp']) fs.writeFileSync(path.join(SUB, n), '{}');
  fs.utimesSync(path.join(SUB, 'x.hsync.tmp'), new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3));
  fs.writeFileSync(path.join(SUB, 'readme.txt'), 'mine');
  const c = await Bc.sync.cleanupNow();
  assert.strictEqual(c.removed.length, 4, JSON.stringify(c));
  assert.ok(fs.existsSync(path.join(SUB, 'notes.hsync')) && fs.existsSync(path.join(SUB, 'key.json')) && fs.existsSync(path.join(SUB, 'readme.txt')));
  assert.ok(!fs.existsSync(path.join(SUB, 'dev-PCA.json')), 'v91.6: no heartbeat file');
  assert.ok(fs.readdirSync(path.join(Bc.ud, 'sync-backup', 'cloud-removed')).length === 4);
  console.log('ok  cleanup: removed parts / copies / old .tmp go (with a backup), real files and strangers stay');
  // an old-format file keeps coming back: after 3 times the writer is named
  const notes = path.join(SUB, 'notes.hsync');
  for (let i = 0; i < 4; i++) {
    const j = JSON.parse(fs.readFileSync(notes, 'utf8'));
    // re-seal the same data the old way (enc 2: no counter, no app header) as the computer "Home" would
    const o = { list: ['home' + i] };
    const k = A.box.key; const iv = crypto.randomBytes(12);
    const ci = crypto.createCipheriv('aes-256-gcm', k, iv); ci.setAAD(Buffer.from('HadiSync2|notes'));
    const enc = Buffer.concat([ci.update(zlib.gzipSync(Buffer.from(JSON.stringify(o)))), ci.final()]);
    const hash = 'h' + i;
    fs.writeFileSync(notes, JSON.stringify({ format: 'HadiSync', v: 1, cat: 'notes', hash, updated: Date.now(), device: { id: 'HOME1', name: 'Home' }, enc: 2, iv: iv.toString('base64'), tag: ci.getAuthTag().toString('base64'), data: enc.toString('base64') }));
    await Bc.sync.run('manual');
  }
  const v = Bc.sync.view();
  assert.ok(/قالب قدیمی/.test(v.lastError) && /به‌روز/.test(v.lastError) && !/Home|HOME1/.test(v.lastError), v.lastError); // v91.8: no device name any more
  assert.strictEqual(JSON.parse(fs.readFileSync(notes, 'utf8')).enc, 3);
  console.log('ok  old-format file coming back again and again: warned without any device name, the file is converted each time:', v.lastError.slice(0, 90));
  console.log('all passed');
  process.exit(0); // timers of sync.js (interval) would keep the process alive
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
