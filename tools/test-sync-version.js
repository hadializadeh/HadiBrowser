// v73: the program version in the sync files / history, and the heartbeat ("last seen") of the other computers
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const B = path.join(__dirname, '..') + '/';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syv-'));
const PW = 'correct horse battery staple';
function pc(name, init, app) {
  delete require.cache[require.resolve(B + 'sync.js')];
  const sync = require(B + 'sync.js');
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'udv-'));
  const box = { data: init, key: null, seen: [] };
  sync.init({ userData: ud, app, getCfg: () => ({ enabled: true, dir, deviceId: name, deviceName: name, interval: 10, cats: {} }),
    cats: { notes: { label: 'notes', get: async () => box.data, apply: async (d) => { box.data = d; }, valid: (d) => d && typeof d === 'object' } },
    loadKey: () => box.key, storeKey: (k) => { box.key = k; }, onDevices: (l) => { box.seen = l; } });
  return { sync, box };
}
const rf = (n) => JSON.parse(fs.readFileSync(path.join(dir, 'HadiBrowser-Sync', n), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const a = pc('PCA', { text: 'one' }, { v: '73', b: '2026-12-09' });
  const sk = (await a.sync.setPassword(PW, true)).secretKey;
  await a.sync.run('manual');
  assert.deepStrictEqual(rf('notes.hsync').app, { v: '73', b: '2026-12-09' });
  assert.ok(a.sync.view().log.every((e) => e.ver === '73'));
  assert.deepStrictEqual(a.sync.view().app, { v: '73', b: '2026-12-09' });
  console.log('ok  the file header and every history line carry the version of the writer');

  const b = pc('PCB', { text: 'two' }, { v: '72', b: '2026-12-07' });
  await b.sync.joinPassword(PW, sk);
  await b.sync.run('manual');
  const rec = b.sync.view().log.find((e) => e.action === 'receive' || e.action === 'merge');
  assert.ok(rec && rec.rver === '73' && rec.ver === '72' && rec.rbuild === '2026-12-09', 'receive line shows both versions');
  console.log('ok  a received file shows the version that wrote it next to this computer\'s version');

  // heartbeat: the real time of the other computer, and it moves
  await a.sync.run('manual');
  const s1 = a.box.seen.find((x) => x.id === 'PCB');
  assert.ok(s1 && s1.ver === '72' && s1.build === '2026-12-07' && s1.name === 'PCB' && Math.abs(Date.now() - s1.seen) < 5000);
  await sleep(30);
  await b.sync.run('manual'); await a.sync.run('manual');
  const s2 = a.box.seen.find((x) => x.id === 'PCB');
  assert.ok(s2.seen > s1.seen, 'last seen moves forward at every sync (not once a day)');
  assert.ok(!JSON.stringify(rf('dev-PCB.json')).includes('"name":"PCB"'), 'heartbeat name is sealed');
  console.log('ok  heartbeat: name, version and the real time of the last sync of the other computer; the time moves');

  // a file of an older kind (enc 2) after enc 3 was seen: the message names both versions
  const kf = b.box.key, iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', kf, iv); c.setAAD(Buffer.from('HadiSync2|notes'));
  const enc = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify({ text: 'old kind' })))), c.final()]);
  fs.writeFileSync(path.join(dir, 'HadiBrowser-Sync', 'notes.hsync'), JSON.stringify({ format: 'HadiSync', v: 1, cat: 'notes', hash: 'zzz', updated: Date.now(), device: { id: 'X', name: 'X' }, app: { v: '60', b: '' }, enc: 2, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: enc.toString('base64') }));
  const r = await b.sync.run('manual');
  assert.ok(!r.ok);
  const er = b.sync.view().log.find((e) => e.action === 'error');
  assert.ok(er && /60/.test(er.note) && /72/.test(er.note) && er.rver === '60', er && er.note);
  console.log('ok  "older program" error names the writer\'s version and this computer\'s version:', er.note);

  // a file with no version (written before v73) is shown as unknown, not as a mismatch of numbers
  const old = pc('PCC', { text: 'x' }, { v: '73', b: '' });
  await old.sync.joinPassword(PW, sk);
  const h = rf('notes.hsync'); delete h.app; h.enc = 2; fs.writeFileSync(path.join(dir, 'HadiBrowser-Sync', 'notes.hsync'), JSON.stringify(h));
  await old.sync.run('manual');
  assert.ok(old.sync.view().log.some((e) => e.rver === '' ), 'no-version file gives rver empty string');
  console.log('ok  a file written before v73 shows as unknown version');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
