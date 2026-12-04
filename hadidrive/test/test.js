'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const C = require('../src/crypto');
const { Engine } = require('../src/engine');
const { createServer } = require('../src/server');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hd-'));
const rnd = (n) => crypto.randomBytes(n);
let passed = 0;
const ok = (name) => { passed++; console.log('  ok  ' + name); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function idle(e) { for (let i = 0; i < 400 && (e.queue.length || e.running); i++) await wait(25); }
async function collect(gen) { const a = []; for await (const b of gen) a.push(b); return Buffer.concat(a); }

(async () => {
  // ---- 1. frames: every range of many sizes
  for (const size of [0, 1, 100, C.FRAME - 1, C.FRAME, C.FRAME + 1, C.FRAME * 3, C.FRAME * 3 + 777]) {
    const key = rnd(32), prefix = rnd(4), plain = rnd(size);
    const enc = new C.FrameEncryptor(key, prefix, size);
    const out = [];
    for (let i = 0; i < size; i += 10007) out.push(enc.push(plain.subarray(i, i + 10007)));
    out.push(enc.end());
    const all = Buffer.concat(out);
    assert.strictEqual(all.length, C.encryptedSize(size));
    for (const [s, e] of [[0, size - 1], [Math.floor(size / 3), size - 1], [Math.floor(size / 2), Math.floor(size / 2)], [size > 1 ? 1 : 0, Math.max(0, size - 2)]]) {
      if (size === 0 || e < s) continue;
      const p = C.planRange(size, s, e);
      assert.deepStrictEqual(C.decryptRange(key, prefix, size, s, e, all.subarray(p.encStart, p.encEnd + 1)), plain.subarray(s, e + 1));
    }
  }
  // tampering / truncation / reordering are detected
  {
    const size = C.FRAME * 2 + 5, key = rnd(32), prefix = rnd(4), plain = rnd(size);
    const enc = new C.FrameEncryptor(key, prefix, size);
    const all = Buffer.concat([enc.push(plain), enc.end()]);
    const bad = Buffer.from(all); bad[100] ^= 1;
    assert.throws(() => C.decryptRange(key, prefix, size, 0, size - 1, bad), /corrupt/);
    const swapped = Buffer.concat([all.subarray(C.FRAME_ENC, C.FRAME_ENC * 2), all.subarray(0, C.FRAME_ENC), all.subarray(C.FRAME_ENC * 2)]);
    assert.throws(() => C.decryptRange(key, prefix, size, 0, size - 1, swapped), /corrupt/);
  }
  ok('frame encryption: all ranges, tamper and reorder detected');

  // ---- 2. the engine on a local folder, small parts so one file spans several
  const store = path.join(tmp, 'store');
  const data1 = path.join(tmp, 'pc1');
  const mk = (dir, extra) => new Engine({ dataDir: dir, allowLocal: true, partMax: C.FRAME_ENC * 3, ...extra });
  let e = mk(data1);
  assert.strictEqual(e.state(), 'needs-setup');
  await assert.rejects(e.setupLocal(store, 'short'), (x) => x.code === 'weak-password');
  await e.setupLocal(store, 'correct horse battery');
  assert.strictEqual(e.state(), 'ready');
  ok('setup needs a password of 8+ characters');

  const src = path.join(tmp, 'src'); fs.mkdirSync(path.join(src, 'photos', 'inner'), { recursive: true });
  const big = rnd(C.FRAME * 7 + 1234);
  fs.writeFileSync(path.join(src, 'film-secret-name.mp4'), big);
  fs.writeFileSync(path.join(src, 'empty.txt'), '');
  fs.writeFileSync(path.join(src, 'photos', 'a.jpg'), rnd(5000));
  fs.writeFileSync(path.join(src, 'photos', 'inner', 'b.png'), rnd(70000));
  await e.uploadPaths([path.join(src, 'film-secret-name.mp4'), path.join(src, 'empty.txt'), path.join(src, 'photos')], 'root');
  await idle(e);
  assert.deepStrictEqual(e.jobList().map((j) => j.state), ['done', 'done', 'done', 'done']);
  let l = e.list('root');
  assert.strictEqual(l.files.length, 2); assert.strictEqual(l.folders.length, 1);
  const film = l.files.find((f) => f.name === 'film-secret-name.mp4');
  const rec = e.index.file(film.id);
  assert.ok(rec.parts.length >= 3, 'file is split in parts: ' + rec.parts.length);
  assert.strictEqual(film.key, undefined); // keys never go to the page
  ok('upload: folders, empty file, multi-part file');

  assert.deepStrictEqual(await collect(e.readPlain(rec, 0, big.length - 1)), big);
  for (const [s, en] of [[0, 0], [C.FRAME * 3 - 5, C.FRAME * 3 + 5], [C.FRAME * 6, big.length - 1], [1234, 99999], [big.length - 1, big.length - 1]]) {
    assert.deepStrictEqual(await collect(e.readPlain(rec, s, en)), big.subarray(s, en + 1), `range ${s}-${en}`);
  }
  ok('streaming: full file and ranges across parts decrypt correctly');

  // nothing readable in the storage
  const blobs = fs.readdirSync(store).map((n) => fs.readFileSync(path.join(store, n)));
  const joined = Buffer.concat(blobs);
  assert.ok(!joined.includes(Buffer.from('film-secret-name')) && !joined.includes(Buffer.from('photos')) && !joined.includes(big.subarray(1000, 1064)));
  ok('storage holds no names and no plaintext');

  // folder operations + unique names
  const f1 = await e.mkdir('root', 'Docs');
  const f2 = await e.mkdir('root', 'Docs');
  assert.strictEqual(f2.name, 'Docs (2)');
  await e.move([{ kind: 'file', id: film.id }], f1.id);
  await assert.rejects(e.move([{ kind: 'folder', id: f1.id }], f1.id), /itself/);
  await e.rename('file', film.id, 'movie.mp4');
  assert.strictEqual(e.list(f1.id).files[0].name, 'movie.mp4');
  ok('folders: create, unique names, move, rename, cycle guard');

  // lock / unlock / wrong password
  await e.lock();
  assert.strictEqual(e.state(), 'locked');
  await assert.rejects(e.unlock('wrong password!!'), (x) => x.code === 'wrong-password');
  e.nextTry = 0;
  await e.unlock('correct horse battery');
  assert.strictEqual(e.list(f1.id).files[0].name, 'movie.mp4');
  ok('lock, wrong password refused, unlock restores everything');

  // another computer with the same storage
  const e2 = mk(path.join(tmp, 'pc2'));
  await assert.rejects(e2.setupLocal(store, 'not the password'), (x) => x.code === 'wrong-password');
  await e2.setupLocal(store, 'correct horse battery');
  assert.strictEqual(e2.list(f1.id).files[0].name, 'movie.mp4');
  const recB = e2.index.file(film.id);
  assert.deepStrictEqual(await collect(e2.readPlain(recB, 100, 200000)), big.subarray(100, 200001));
  // a change on pc2 shows up on pc1 before pc1 changes something
  await e2.mkdir('root', 'FromPC2');
  await e.mkdir('root', 'FromPC1');
  assert.ok(e.list('root').folders.some((f) => f.name === 'FromPC2') && e.list('root').folders.some((f) => f.name === 'FromPC1'));
  ok('second computer reads the same drive; changes merge');

  // delete frees the parts
  const before = fs.readdirSync(store).filter((n) => n.startsWith('part_')).length;
  const res = await e.remove([{ kind: 'folder', id: f1.id }]);
  await wait(100);
  assert.strictEqual(res.removed, 1);
  assert.ok(fs.readdirSync(store).filter((n) => n.startsWith('part_')).length < before);
  ok('delete removes the encrypted parts');

  // change password; the other computer notices
  await assert.rejects(e.changePassword('bad old password', 'brand new password'), (x) => x.code === 'wrong-password');
  await e.changePassword('correct horse battery', 'brand new password');
  await e.lock(); e.nextTry = 0;
  await assert.rejects(e.unlock('correct horse battery'), (x) => x.code === 'wrong-password');
  e.nextTry = 0;
  await e.unlock('brand new password');
  await e2.lock(); e2.nextTry = 0;
  await assert.rejects(e2.unlock('correct horse battery'), (x) => x.code === 'password-changed');
  await e2.unlock('correct horse battery', 'brand new password');
  assert.strictEqual(e2.state(), 'ready');
  await e2.lock(); e2.nextTry = 0;
  await e2.unlock('brand new password'); // from now on the new password works there too
  ok('password change: old refused, other computer asked for the new password once');

  // ---- 3. HTTP
  await e.lock(); e.nextTry = 0; await e.unlock('brand new password');
  const rec2 = e.index.file(e.list('root').files.find((f) => f.name === 'empty.txt').id);
  const a = e.list('root').folders.find((f) => f.name === 'photos');
  const pic = e.list(a.id).files[0];
  const token = crypto.randomBytes(24).toString('hex');
  const server = createServer({ engine: e, token, port: 0, onQuit() {} });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const req = (method, p, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      const parts = []; res.on('data', (c) => parts.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    });
    r.on('error', reject); if (body) r.write(body); r.end();
  });
  assert.strictEqual((await req('GET', '/api/state')).status, 401);
  assert.strictEqual((await req('GET', '/api/state', { headers: { 'x-hd-token': 'x'.repeat(48) } })).status, 401);
  assert.strictEqual((await req('GET', '/api/state', { headers: { 'x-hd-token': token, host: 'evil.com' } })).status, 403);
  assert.strictEqual((await req('GET', '/api/state', { headers: { 'x-hd-token': token, origin: 'https://evil.com' } })).status, 403);
  const good = await req('GET', '/api/state', { headers: { 'x-hd-token': token, origin: 'hadidrive://app' } });
  assert.strictEqual(good.status, 200); assert.strictEqual(good.headers['access-control-allow-origin'], 'hadidrive://app');
  ok('http: token, host and origin checks');

  const r1 = await req('GET', `/api/file/${pic.id}?t=${token}`, { headers: { range: 'bytes=10-99' } });
  assert.strictEqual(r1.status, 206); assert.strictEqual(r1.headers['content-range'], `bytes 10-99/${pic.size}`); assert.strictEqual(r1.body.length, 90);
  const full = await req('GET', `/api/file/${pic.id}?t=${token}`);
  assert.strictEqual(full.body.length, pic.size); assert.strictEqual(full.headers['content-type'], 'image/jpeg');
  assert.deepStrictEqual(full.body.subarray(10, 100), r1.body);
  assert.strictEqual((await req('GET', `/api/file/${pic.id}?t=${token}`, { headers: { range: 'bytes=99999999-' } })).status, 416);
  assert.strictEqual((await req('GET', `/api/file/${rec2.id}?t=${token}`)).body.length, 0);
  ok('http: file streaming with Range, 416, empty file');

  // raw upload through HTTP, then a list call
  const raw = rnd(300000);
  const up = await req('PUT', '/api/upload', { headers: { 'x-hd-token': token, 'x-hd-name': encodeURIComponent('رسید.bin'), 'x-hd-folder': 'root', 'content-length': raw.length }, body: raw });
  assert.strictEqual(up.status, 200); await idle(e);
  const lst = JSON.parse((await req('GET', '/api/list?folder=root', { headers: { 'x-hd-token': token } })).body);
  const up1 = lst.files.find((f) => f.name === 'رسید.bin');
  assert.ok(up1); assert.deepStrictEqual((await req('GET', `/api/file/${up1.id}?t=${token}`)).body, raw);
  ok('http: raw upload with a Persian file name');

  // export to disk
  const outDir = path.join(tmp, 'out');
  const jid = e.exportTo([{ kind: 'folder', id: a.id }, { kind: 'file', id: up1.id }], outDir);
  await idle(e);
  assert.strictEqual(e.jobs.get(jid).state, 'done');
  assert.ok(fs.existsSync(path.join(outDir, 'photos', 'inner', 'b.png')) && fs.readFileSync(path.join(outDir, 'رسید.bin')).equals(raw));
  ok('export: folders and files saved to disk');

  // search
  assert.strictEqual(e.search('b.png').files.length, 1);
  ok('search by name');

  await e.shutdown(); await e2.shutdown(); server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\nall ${passed} groups passed`);
})().catch((err) => { console.error('\nFAILED:', err); process.exit(1); });
