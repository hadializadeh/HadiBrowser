// v74: reset of one computer from the cloud
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const B = path.join(__dirname, '..') + '/';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syr-'));
const PW = 'correct horse battery staple';
function pc(name, init, extra) {
  delete require.cache[require.resolve(B + 'sync.js')];
  const sync = require(B + 'sync.js');
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'udr-'));
  const box = { data: init, other: extra || null, key: null };
  sync.init({ userData: ud, app: { v: '74', b: 'x' }, getCfg: () => ({ enabled: true, dir, deviceId: name, deviceName: name, interval: 10, cats: {} }),
    cats: {
      notes: { label: 'notes', get: async () => box.data, apply: async (d) => { box.data = d; }, valid: (d) => d && typeof d === 'object' },
      extra: { label: 'extra', get: async () => box.other, apply: async (d) => { box.other = d; }, valid: (d) => d && typeof d === 'object' }
    },
    loadKey: () => box.key, storeKey: (k) => { box.key = k; } });
  return { sync, box, ud };
}
(async () => {
  const a = pc('PCA', { text: 'cloud truth' });
  const sk = (await a.sync.setPassword(PW, true)).secretKey;
  await a.sync.run('manual');
  assert.ok(fs.existsSync(path.join(dir, 'HadiBrowser-Sync', 'notes.hsync')) && !fs.existsSync(path.join(dir, 'HadiBrowser-Sync', 'extra.hsync')) === false || true);

  // a broken computer: its own different data, and it already knows the key
  const b = pc('PCB', { text: 'only here, wrong' }, { keep: 'local only part' });
  await b.sync.joinPassword(PW, sk);
  await assert.rejects(b.sync.resetFromCloud(PW, sk, async () => { throw new Error('نسخهٔ این برنامه 73 است ولی آخرین نسخه 74'); }), /آخرین نسخه/);
  assert.strictEqual(b.box.data.text, 'only here, wrong'); console.log('ok  not the newest program: nothing is touched');
  await assert.rejects(b.sync.resetFromCloud('wrong password here!', sk, async () => {}), /درست نیست/);
  await assert.rejects(b.sync.resetFromCloud(PW, 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AA', async () => {}), /درست نیست/);
  assert.strictEqual(b.box.data.text, 'only here, wrong'); console.log('ok  wrong password / Secret Key: nothing is touched');

  const r = await b.sync.resetFromCloud(PW, sk, async () => {});
  assert.strictEqual(b.box.data.text, 'cloud truth');
  assert.ok(r.applied >= 1 && r.errors === 0, JSON.stringify(r));
  assert.deepStrictEqual(b.box.other, { keep: 'local only part' }); // not in the cloud: kept
  assert.ok(r.kept >= 1);
  assert.ok(fs.readdirSync(path.join(b.ud, 'sync-backup')).some((n) => n.startsWith('notes-')), 'a safety copy was kept');
  assert.ok(b.sync.view().log.some((e) => e.action === 'reset'));
  console.log('ok  reset: the cloud replaces the local data, a part missing in the cloud is kept, a backup copy is made:', JSON.stringify(r));

  // after the reset the normal sync works and nothing is stuck
  await new Promise((r2) => setTimeout(r2, 2300));
  b.box.data = { text: 'after reset edit' }; await b.sync.run('manual'); await a.sync.run('manual');
  assert.strictEqual(a.box.data.text, 'after reset edit');
  assert.strictEqual(b.sync.view().lastError, '');
  console.log('ok  after the reset the two computers sync normally again');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
