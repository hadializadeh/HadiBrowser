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
  const mk = (dir, extra) => new Engine({ dataDir: dir, allowLocal: true, partMax: C.FRAME_ENC * 3, logN: 12, ...extra }); // logN 12 only to keep the tests quick
  let e = mk(data1);
  assert.strictEqual(e.state(), 'needs-setup');
  for (const bad of ['short', '12345678901234', 'aaaaaaaaaaaaaaaa', 'abababababab']) await assert.rejects(e.setupLocal(store, bad), (x) => x.code === 'weak-password', bad);
  const made = await e.setupLocal(store, 'correct horse battery');
  assert.strictEqual(e.state(), 'ready');
  const SK = made.newSecretKey;
  assert.ok(/^([A-Z2-7]{4}-){6}[A-Z2-7]{2}$/.test(SK), 'secret key shown once: ' + SK);
  assert.strictEqual(made.secretKey, true);
  assert.ok(C.parseSalt(Buffer.from(JSON.parse(fs.readFileSync(path.join(data1, 'config.json'), 'utf8')).salt, 'base64')).logN === 12);
  ok('new drive: weak passwords refused, Secret Key made, cost recorded in the salt');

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

  // v59: encrypted disk cache
  {
    const cdir = path.join(data1, 'cache');
    const segs = fs.readdirSync(cdir);
    assert.ok(segs.length > 0 && segs.every((n) => /^[0-9a-f]{40}\.seg$/.test(n)), 'cache pieces have meaningless names');
    const cjoined = Buffer.concat(segs.map((n) => fs.readFileSync(path.join(cdir, n))));
    assert.ok(!cjoined.includes(big.subarray(1000, 1064)) && !cjoined.includes(Buffer.from('film-secret-name')), 'no plaintext in the cache');
    // the cache is the same encrypted bytes as the storage: a stolen cache folder gives nothing without the index key
    // take the storage away: the film must still play from the cache
    const hidden = path.join(tmp, 'store-hidden');
    fs.renameSync(store, hidden);
    assert.deepStrictEqual(await collect(e.readPlain(rec, 0, big.length - 1)), big);
    assert.deepStrictEqual(await collect(e.readPlain(rec, C.FRAME * 2 + 5, C.FRAME * 5)), big.subarray(C.FRAME * 2 + 5, C.FRAME * 5 + 1));
    // damage one cached piece: it is noticed (GCM), dropped and a clean copy is downloaded again
    fs.renameSync(hidden, store);
    const victim = path.join(cdir, segs[0]);
    const bad = fs.readFileSync(victim); bad[10] ^= 1; fs.writeFileSync(victim, bad);
    e.cacheIdx = null;
    assert.deepStrictEqual(await collect(e.readPlain(rec, 0, big.length - 1)), big);
    // a piece copied over another one is refused too
    if (segs.length > 1) {
      e.cacheIdx = null;
      fs.copyFileSync(path.join(cdir, segs[1]), path.join(cdir, segs[0]));
      assert.deepStrictEqual(await collect(e.readPlain(rec, 0, big.length - 1)), big);
    }
    // limit + clear
    const info = e.cacheInfo();
    assert.ok(info.used > 0 && info.files > 0);
    await e.cacheSet(C.FRAME_ENC * 4);
    assert.ok(e.cacheInfo().used <= C.FRAME_ENC * 4);
    assert.deepStrictEqual(await collect(e.readPlain(rec, 0, big.length - 1)), big);
    await e.cacheSet(0);
    assert.strictEqual(fs.readdirSync(cdir).length, 0);
    assert.deepStrictEqual(await collect(e.readPlain(rec, 0, big.length - 1)), big);
    assert.strictEqual(fs.readdirSync(cdir).length, 0, 'cache off: nothing is kept');
    await e.cacheSet(5 * 1024 * 1024 * 1024);
    ok('encrypted cache: no plaintext, plays without the storage, damaged / swapped pieces refused, limit + clear');
  }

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
  await assert.rejects(e2.setupLocal(store, 'correct horse battery'), (x) => x.code === 'need-secret-key'); // password alone is not enough on a new computer
  await assert.rejects(e2.setupLocal(store, 'correct horse battery', { secretKey: C.newSecretKey() }), (x) => x.code === 'wrong-password');
  await assert.rejects(e2.setupLocal(store, 'not the password!!', { secretKey: SK }), (x) => x.code === 'wrong-password');
  await e2.setupLocal(store, 'correct horse battery', { secretKey: SK });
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
  await assert.rejects(e.changePassword('correct horse battery', 'brand new password'), (x) => x.code === 'too-fast'); // guessing is slowed down
  e.nextTry = 0;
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

  // ---- 2-step code (Authenticator), with a clock we can move
  const totp = require('../src/totp');
  {
    let clock = Date.now();
    e.now = () => clock;
    const tick = () => { clock += 30000; };
    const t = e.totpStart();
    assert.ok(/^[A-Z2-7]{32}$/.test(t.secret) && t.uri.startsWith('otpauth://totp/'));
    const codeNow = () => totp.codeAt(t.secret, totp.stepNow(clock));
    await assert.rejects(e.totpEnable('000000'), (x) => x.code === 'totp-wrong');
    await e.totpEnable(codeNow());
    assert.strictEqual(e.status().totp, true);
    await e.lock(); e.nextTry = 0;
    assert.strictEqual(e.status().totp, true); // the lock screen knows a code is needed
    await assert.rejects(e.unlock('brand new password'), (x) => x.code === 'totp-required');
    await assert.rejects(e.unlock('brand new password', undefined, '123456'), (x) => x.code === 'totp-wrong');
    e.nextTry = 0;
    tick();
    const c1 = codeNow();
    await e.unlock('brand new password', undefined, c1);
    await e.lock(); e.nextTry = 0;
    await assert.rejects(e.unlock('brand new password', undefined, c1), (x) => x.code === 'totp-wrong'); // the same code twice: refused
    e.nextTry = 0;
    await assert.rejects(e.unlock('wrong password here', undefined, codeNow()), (x) => x.code === 'wrong-password');
    e.nextTry = 0; tick();
    await e.unlock('brand new password', undefined, codeNow());
    // sensitive actions ask for the password and a fresh code
    await assert.rejects(e.showSecretKey('brand new password'), (x) => x.code === 'totp-required');
    e.nextTry = 0; tick();
    assert.strictEqual((await e.showSecretKey('brand new password', codeNow())).secretKey, SK);
    await assert.rejects(e.totpDisable('wrong password here', codeNow()), (x) => x.code === 'wrong-password');
    e.nextTry = 0; tick();
    await assert.rejects(e.totpDisable('brand new password', '111111'), (x) => x.code === 'totp-wrong');
    e.nextTry = 0; tick();
    await e.totpDisable('brand new password', codeNow());
    assert.strictEqual(e.status().totp, false);
    await e.lock(); e.nextTry = 0; await e.unlock('brand new password'); // no code needed any more
    e.now = () => Date.now();
  }
  ok('2-step code: needed to unlock, a used code is refused, password + code needed for sensitive actions');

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

  // v58: one password + Secret Key for everything: the browser can hand over its Secret Key for a NEW drive,
  // and an EXISTING drive (with its own Secret Key) can be re-keyed to it
  {
    const mySk = C.newSecretKey();
    const e3 = mk(path.join(tmp, 'pc3'));
    const m3 = await e3.setupLocal(path.join(tmp, 'store3'), 'one password for all', { secretKey: mySk });
    assert.strictEqual(m3.newSecretKey, mySk);
    await e3.lock(); e3.nextTry = 0;
    await e3.unlock('one password for all', undefined, undefined, mySk);
    assert.strictEqual(e3.state(), 'ready');
    await assert.rejects(mk(path.join(tmp, 'pc3b')).setupLocal(path.join(tmp, 'store3b'), 'one password for all', { secretKey: 'nonsense' }), (x) => x.code === 'wrong-password');
    const e4 = mk(path.join(tmp, 'pc4'));
    const m4 = await e4.setupLocal(path.join(tmp, 'store4'), 'old drive password');
    await e4.changePassword('old drive password', 'one password for all', undefined, mySk);
    await e4.lock(); e4.nextTry = 0;
    await assert.rejects(e4.unlock('one password for all', undefined, undefined, m4.newSecretKey), (x) => x.code === 'wrong-password');
    e4.nextTry = 0;
    await e4.unlock('one password for all', undefined, undefined, mySk);
    assert.strictEqual(e4.state(), 'ready');
    await e3.shutdown(); await e4.shutdown();
    ok('one password + Secret Key: handed over for a new drive, and an old drive re-keyed to it');
  }

  // v60: a missing index (e.g. Telegram search not answering) must never be replaced by an empty one
  {
    const e5 = mk(path.join(tmp, 'pc5'));
    const store5 = path.join(tmp, 'store5');
    await e5.setupLocal(store5, 'index guard password');
    await e5.lock(); e5.nextTry = 0;
    await e5.unlock('index guard password', undefined, undefined, fs.readFileSync(path.join(tmp, 'pc5', 'secret.key'), 'utf8')); // remembers "this drive had an index"
    await e5.lock(); e5.nextTry = 0;
    const idx = path.join(store5, 'index.bin');
    const keep = fs.readFileSync(idx);
    fs.rmSync(idx);
    await assert.rejects(e5.unlock('index guard password'), (x) => x.code === 'index-missing');
    assert.ok(!fs.existsSync(idx), 'no empty index was written');
    fs.writeFileSync(idx, keep);
    await e5.unlock('index guard password');
    assert.strictEqual(e5.state(), 'ready');
    await e5.shutdown();
    ok('index guard: a missing index stops the unlock, nothing is overwritten');
  }

  await e.shutdown(); await e2.shutdown(); server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\nall ${passed} groups passed`);
})().catch((err) => { console.error('\nFAILED:', err); process.exit(1); });
