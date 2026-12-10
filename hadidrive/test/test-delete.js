'use strict';
// v76: a file deleted from the drive must really disappear from the storage, even when the first attempt fails
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../src/crypto');
const { Engine } = require('../src/engine');
const { LocalBackend } = require('../src/backends/local');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hdd-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function idle(e) { for (let i = 0; i < 400 && (e.queue.length || e.running); i++) await wait(25); }
const parts = (dir) => fs.readdirSync(dir).filter((n) => /^part_\d+\.bin$/.test(n));

class FailingDelete extends LocalBackend {
  constructor(o, ctl) { super(o); this.ctl = ctl; }
  async deleteParts(ids) {
    if (this.ctl.fail) { const e = new Error(this.ctl.fail); if (this.ctl.fail === 'offline') e.code = 'offline'; throw e; }
    return super.deleteParts(ids);
  }
}

(async () => {
  const ctl = { fail: '' };
  const store = path.join(tmp, 'store');
  const eng = new Engine({ dataDir: path.join(tmp, 'pc'), allowLocal: true, partMax: C.FRAME_ENC * 3, logN: 12, retryMs: 5 });
  eng.makeBackend = (v) => new FailingDelete({ dir: v.dir }, ctl);
  await eng.setupLocal(store, 'correct horse battery');
  const src = path.join(tmp, 'src'); fs.mkdirSync(src);
  fs.writeFileSync(path.join(src, 'photo.jpg'), Buffer.alloc(C.FRAME_ENC * 7, 7));
  fs.writeFileSync(path.join(src, 'post.txt'), 'a post');
  await eng.uploadPaths([path.join(src, 'photo.jpg'), path.join(src, 'post.txt')], 'root');
  await idle(eng); await eng.flush();
  const before = parts(store).length;
  assert.ok(before >= 3, 'the image spans several parts: ' + before);
  const photo = eng.list('root').files.find((f) => f.name === 'photo.jpg');

  // 1) the storage refuses: the file is gone from the list, but the answer says that posts are still there, and the ids are remembered
  ctl.fail = 'FLOOD_WAIT_30';
  const r1 = await eng.remove([{ kind: 'file', id: photo.id }]);
  assert.strictEqual(r1.removed, 1); assert.ok(r1.pending >= 3, 'pending reported: ' + JSON.stringify(r1)); assert.ok(/FLOOD/.test(r1.error));
  assert.strictEqual(parts(store).length, before, 'nothing was deleted yet');
  assert.strictEqual(eng.pendingDel().length, r1.pending);
  console.log('ok  failed deletion is reported (' + r1.pending + ' posts left) and remembered');

  // 2) the vault keeps the list: a new engine (program restarted) deletes them at unlock
  ctl.fail = '';
  await eng.lock();
  const eng2 = new Engine({ dataDir: path.join(tmp, 'pc'), allowLocal: true, partMax: C.FRAME_ENC * 3, logN: 12, retryMs: 5 });
  eng2.makeBackend = (v) => new FailingDelete({ dir: v.dir }, ctl);
  await eng2.unlock('correct horse battery');
  for (let i = 0; i < 100 && eng2.pendingDel().length; i++) await wait(25);
  assert.strictEqual(eng2.pendingDel().length, 0, 'list is empty after the retry');
  assert.ok(parts(store).length < before, 'the posts are really gone from the storage: ' + parts(store).length + ' < ' + before);
  console.log('ok  after a restart the remembered posts are deleted from the storage');

  // 3) normal delete: nothing pending
  const post = eng2.list('root').files.find((f) => f.name === 'post.txt');
  const r3 = await eng2.remove([{ kind: 'file', id: post.id }]);
  assert.strictEqual(r3.pending, 0); assert.strictEqual(parts(store).length, 0, 'storage is empty');
  console.log('ok  normal deletion: storage empty, nothing pending');

  // 4) offline: nothing is lost, it waits
  ctl.fail = 'offline';
  fs.writeFileSync(path.join(src, 'b.txt'), 'b');
  await eng2.uploadPaths([path.join(src, 'b.txt')], 'root'); await idle(eng2); await eng2.flush();
  const b = eng2.list('root').files.find((f) => f.name === 'b.txt');
  const r4 = await eng2.remove([{ kind: 'file', id: b.id }]);
  assert.ok(r4.pending >= 1); assert.strictEqual(parts(store).length, 1);
  ctl.fail = ''; const r5 = await eng2.flushDeletes();
  assert.strictEqual(r5.left, 0); assert.strictEqual(parts(store).length, 0);
  console.log('ok  while the storage can not be reached the delete waits and is finished later');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
