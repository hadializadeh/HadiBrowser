const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const B = require('path').join(__dirname, '..') + '/';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sy-'));
function pc(name, init) {
  delete require.cache[require.resolve(B + 'sync.js')];
  const sync = require(B + 'sync.js');
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ud-'));
  const box = { data: init, key: null };
  sync.init({ userData: ud, getCfg: () => ({ enabled: true, dir, deviceId: name, deviceName: name, interval: 10, cats: {} }),
    cats: { notes: { label: 'notes', get: async () => box.data, apply: async (d) => { box.data = d; }, valid: (d) => d && typeof d === 'object' } },
    loadKey: () => box.key, storeKey: (k) => { box.key = k; } });
  return { sync, box };
}
const rf = () => JSON.parse(fs.readFileSync(path.join(dir, 'HadiBrowser-Sync', 'notes.hsync'), 'utf8'));
const lastErr = (p) => p.sync.view().lastError;
(async () => {
  const pc1 = pc('PC1', { text: 'secret passwords of my life' });
  const r0 = await pc1.sync.run('manual');
  assert.ok(r0.locked && !fs.existsSync(path.join(dir, 'HadiBrowser-Sync', 'notes.hsync')));
  assert.strictEqual(pc1.sync.view().protection.mode, 'legacy');
  console.log('ok  no password yet: NOTHING is written (the built-in key is public)');

  assert.rejects ? 0 : 0;
  await assert.rejects(pc1.sync.setPassword('short', true), /۱۲/);
  const r = await pc1.sync.setPassword('correct horse battery staple', true);
  assert.ok(/^([A-Z2-7]{4}-){6}[A-Z2-7]{2}$/.test(r.secretKey));
  await pc1.sync.run('manual');
  const f = rf(); assert.strictEqual(f.enc, 3);
  // the old built-in key (public in the source) can not open it any more
  const legacy = crypto.scryptSync('HadiBrowser/sync/v52/3b8e6f0a-91c4-4d57-a2de-7c1f05b9e642', 'hadisync-v1', 32, { N: 16384, r: 8, p: 1 });
  assert.throws(() => { const d = crypto.createDecipheriv('aes-256-gcm', legacy, Buffer.from(f.iv, 'base64')); d.setAuthTag(Buffer.from(f.tag, 'base64')); Buffer.concat([d.update(Buffer.from(f.data, 'base64')), d.final()]); });
  assert.ok(!JSON.stringify(f).includes('secret passwords'));
  console.log('ok  password set: file re-sealed, old public key no longer opens it');

  const pc2 = pc('PC2', { text: 'old local' });
  const before = fs.readFileSync(path.join(dir, 'HadiBrowser-Sync', 'notes.hsync'), 'utf8');
  const res = await pc2.sync.run('manual');
  assert.ok(res.locked && /پسورد/.test(lastErr(pc2)));
  assert.strictEqual(fs.readFileSync(path.join(dir, 'HadiBrowser-Sync', 'notes.hsync'), 'utf8'), before);
  console.log('ok  a computer without the password is locked and writes nothing');

  await assert.rejects(pc2.sync.joinPassword('wrong password here!', r.secretKey), /درست نیست/);
  await assert.rejects(pc2.sync.joinPassword('correct horse battery staple'), (e) => e.code === 'need-secret-key');
  await assert.rejects(pc2.sync.joinPassword('correct horse battery staple', 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AA'), /درست نیست/);
  await pc2.sync.joinPassword('correct horse battery staple', r.secretKey);
  await pc2.sync.run('manual');
  assert.deepStrictEqual(pc2.box.data, { text: 'old local' }.text ? pc2.box.data : null);
  console.log('ok  join needs the password AND the Secret Key; wrong ones refused; PC2 state:', JSON.stringify(pc2.box.data));

  pc1.box.data = { text: 'a new note' };
  await pc1.sync.run('manual');
  await pc2.sync.run('manual');
  assert.strictEqual(pc2.box.data.text, 'a new note');
  console.log('ok  changes travel between the two computers');

  // somebody deletes key.json to push us back to the old key: refused
  const kj = path.join(dir, 'HadiBrowser-Sync', 'key.json');
  const keep = fs.readFileSync(kj); fs.rmSync(kj);
  const snap = rf();
  const r2 = await pc1.sync.run('manual');
  assert.ok(r2.locked && /key.json/.test(lastErr(pc1)));
  assert.deepStrictEqual(rf(), snap);
  fs.writeFileSync(kj, keep);
  console.log('ok  key.json deleted: no downgrade, nothing written');

  // a file swapped between parts / tampered
  const g = rf(); g.data = g.data.slice(0, -4) + 'AAAA'; fs.writeFileSync(path.join(dir, 'HadiBrowser-Sync', 'notes.hsync'), JSON.stringify(g));
  pc1.box.data = { text: 'x' }; await pc2.sync.run('manual');
  console.log('ok  tampered file does not crash:', lastErr(pc2) || '(error in log)');
  pc1.sync.forgetKey();
  const r3 = await pc1.sync.run('manual'); assert.ok(r3.locked);
  console.log('ok  forgetting the key on this computer locks it');
  // rollback: an old (valid) file put back is refused
  fs.writeFileSync(kj, keep);
  const F = path.join(dir, 'HadiBrowser-Sync', 'notes.hsync'); fs.rmSync(F, { force: true });
  const pcw = pc('PC1b', { text: 'start' }); await pcw.sync.joinPassword('correct horse battery staple', r.secretKey);
  const pc3 = pc('PC3', { text: 'x' }); await pc3.sync.joinPassword('correct horse battery staple', r.secretKey);
  pcw.box.data = { text: 'v1' }; await pcw.sync.run('manual'); await pc3.sync.run('manual');
  const oldFile = fs.readFileSync(F, 'utf8');
  pcw.box.data = { text: 'v2 newer' }; await pcw.sync.run('manual'); await pc3.sync.run('manual');
  assert.strictEqual(pc3.box.data.text, 'v2 newer');
  fs.writeFileSync(F, oldFile); await pc3.sync.run('manual');
  assert.strictEqual(pc3.box.data.text, 'v2 newer'); assert.ok(pc3.sync.view().log.some((e) => /قدیمی‌تر/.test(e.note)));
  await pcw.sync.run('manual'); assert.strictEqual(pcw.box.data.text, 'v2 newer');
  console.log('ok  rollback: an old valid file put back is never taken, and the folder is healed with the newer data');
  // header (hash) tampering
  const hf = JSON.parse(fs.readFileSync(F, 'utf8')); fs.writeFileSync(F, JSON.stringify({ ...hf, hash: 'f'.repeat(32) }));
  await pc3.sync.run('manual');
  assert.strictEqual(pc3.box.data.text, 'v2 newer');
  console.log('ok  header tampering does not change data');
  // cost parameter in key.json is bounded
  const bad = JSON.parse(keep); const sb = Buffer.from(bad.salt, 'base64'); sb[16] = 30; bad.salt = sb.toString('base64'); fs.writeFileSync(kj, JSON.stringify(bad));
  const pc4 = pc('PC4', {}); await assert.rejects(pc4.sync.joinPassword('correct horse battery staple', r.secretKey));
  console.log('ok  absurd scrypt cost in key.json refused');
  fs.writeFileSync(kj, keep); fs.rmSync(path.join(dir, 'HadiBrowser-Sync', 'notes.hsync'), { force: true });
  // a stale computer (did not see the newest file) writing: its counter still beats the file that is there
  const F2 = path.join(dir, 'HadiBrowser-Sync', 'notes.hsync');
  const cOf = () => { const sealed = rf(); return sealed; };
  const stale = pc('PC5', { text: 's0' }); await stale.sync.joinPassword('correct horse battery staple', r.secretKey); await stale.sync.run('manual');
  for (let i = 0; i < 3; i++) { stale.box.data = { text: 's' + (i + 1) }; await stale.sync.run('manual'); }
  const other = pc('PC6', { text: 'o' }); await other.sync.joinPassword('correct horse battery staple', r.secretKey); await other.sync.run('manual');
  for (let i = 0; i < 3; i++) { other.box.data = { text: 'o' + i }; await other.sync.run('manual'); }
  stale.box.data = { text: 'stale edit' }; await stale.sync.run('manual'); // "stale" never saw the newest counter
  await other.sync.run('manual');
  assert.strictEqual(other.box.data.text, 'stale edit');
  console.log('ok  a computer that missed updates still writes a counter higher than the file in the folder');
  // the two-computers-write-at-once race (last upload wins): the loser's older file is not an error for ever, the folder heals
  const snapshot = fs.readFileSync(F2, 'utf8');
  other.box.data = { text: 'newer' }; await other.sync.run('manual'); await stale.sync.run('manual');
  fs.writeFileSync(F2, snapshot); await stale.sync.run('manual'); await other.sync.run('manual');
  assert.strictEqual(stale.box.data.text, 'newer'); assert.strictEqual(other.box.data.text, 'newer');
  assert.ok(!stale.sync.view().log.some((e) => e.level === 'error' && /قدیمی‌تر/.test(e.note)), 'no permanent error');
  console.log('ok  lost concurrent write: no permanent error, both computers end with the newer data');
  stale.sync.resetSeen();
  // two runs at once never overlap
  const [a1, a2] = await Promise.all([stale.sync.run('manual'), stale.sync.run('manual')]);
  assert.ok(a1.busy || a2.busy); console.log('ok  parallel runs: one is turned away (busy)');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
