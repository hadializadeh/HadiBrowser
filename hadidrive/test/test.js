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
  const made = await e.setupLocal(store, 'correct horse battery', { useSecretKey: true });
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
    const m4 = await e4.setupLocal(path.join(tmp, 'store4'), 'old drive password', { useSecretKey: true });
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
    await e5.setupLocal(store5, 'index guard password', { useSecretKey: true });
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

  // =====================================================================================================================
  // v63: cache badge (`cached`) and offline mode. The network is simulated by a storage whose connect() fails like a dead internet.
  // =====================================================================================================================
  const { LocalBackend } = require('../src/backends/local');
  const { OfflineBackend } = require('../src/backends/offline');
  const { DriveIndex } = require('../src/index');
  class Flaky {
    constructor(inner, ctl) { this.inner = inner; this.ctl = ctl; this.kind = 'local'; }
    async connect() {
      if (this.ctl.authFail) throw new Error('نشست تلگرام منقضی شده؛ دوباره وارد شو');
      if (this.ctl.down) throw Object.assign(new Error('getaddrinfo ENOTFOUND api.telegram.org'), { code: 'ENOTFOUND' });
      return this.inner.connect();
    }
    close() { return this.inner.close(); }
    getIndexRef() { return this.inner.getIndexRef(); }
    getIndex() { if (this.ctl.hangIndex) return new Promise(() => {}); return this.inner.getIndex(); }
    async putIndex(a, b) { this.ctl.writes++; return this.inner.putIndex(a, b); }
    async putPart(a, b, c) { this.ctl.writes++; return this.inner.putPart(a, b, c); }
    getRange(a, b, c) { return this.inner.getRange(a, b, c); }
    async deleteParts(a) { this.ctl.writes++; return this.inner.deleteParts(a); }
  }
  const snap = (dir) => fs.readdirSync(dir).sort().map((n) => { const st = fs.statSync(path.join(dir, n)); return `${n}:${st.size}:${st.mtimeMs}`; }).join('|');
  const isOffline = (x) => x && x.code === 'offline';
  const rej = (fn, check) => assert.rejects(async () => fn(), check || isOffline);
  async function makeDrive(name, extra, { unlockOnce = true } = {}) {
    const ctl = { down: false, hangIndex: false, authFail: false, writes: 0 };
    const dataDir = path.join(tmp, 'o-' + name);
    const store = path.join(tmp, 'ostore-' + name);
    const eng = mk(dataDir, { retryMs: 5, ...extra });
    eng.makeBackend = (v) => new Flaky(new LocalBackend({ dir: v.dir }), ctl);
    const pw = 'offline mode password';
    await eng.setupLocal(store, pw, { useSecretKey: true });
    if (unlockOnce) { await eng.lock(); eng.nextTry = 0; await eng.unlock(pw); } // from now on "this drive had an index"
    return { eng, ctl, dataDir, store, pw, bk: path.join(dataDir, 'index-local.bin') };
  }
  const bigO = rnd(C.FRAME * 7 + 1234); // 8 frames = 3 parts = 3 cache pieces
  const srcO = path.join(tmp, 'osrc');
  fs.mkdirSync(srcO, { recursive: true });
  fs.writeFileSync(path.join(srcO, 'secret-holiday-film.mp4'), bigO);
  const mid = rnd(70000), never = rnd(70000), halfBytes = rnd(C.FRAME * 5), tax = rnd(3000);
  fs.writeFileSync(path.join(srcO, 'cached-doc.bin'), mid);
  fs.writeFileSync(path.join(srcO, 'never-read.bin'), never);
  fs.writeFileSync(path.join(srcO, 'half-read.bin'), halfBytes); // 5 frames = 2 parts
  fs.writeFileSync(path.join(srcO, 'tax-papers.pdf'), tax);
  fs.writeFileSync(path.join(srcO, 'empty-one.txt'), '');
  const putAll = async (eng) => { await eng.uploadPaths(fs.readdirSync(srcO).map((n) => path.join(srcO, n)), 'root'); await idle(eng); await eng.flush(); };
  const fileOf = (eng, name) => eng.list('root').files.find((f) => f.name === name);

  // ---- feature 1: the `cached` field (0 / part / 1), kept per file and dropped when the cache changes
  {
    const D = await makeDrive('cached');
    const ec = D.eng;
    await putAll(ec);
    const cf = (n) => fileOf(ec, n).cached;
    assert.strictEqual(cf('secret-holiday-film.mp4'), 0, 'nothing read yet: nothing cached');
    assert.strictEqual(cf('empty-one.txt'), 0);
    const rec = ec.index.file(fileOf(ec, 'secret-holiday-film.mp4').id);
    await collect(ec.readPlain(rec, 0, 100)); // inside the first piece only
    const part = cf('secret-holiday-film.mp4');
    assert.ok(part > 0 && part < 1, 'one piece of three: ' + part);
    assert.strictEqual(ec.search('secret-holiday').files[0].cached, part, 'search has the same field');
    await collect(ec.readPlain(rec, 0, bigO.length - 1));
    assert.strictEqual(cf('secret-holiday-film.mp4'), 1, 'all pieces: complete');
    const names = [...ec.cacheScan().keys()];
    ec.cacheDel(names[0]); // one piece gone -> the answer is not stale
    const lost = cf('secret-holiday-film.mp4');
    assert.ok(lost > 0 && lost < 1, 'a deleted piece lowers it: ' + lost);
    await collect(ec.readPlain(rec, 0, bigO.length - 1));
    assert.strictEqual(cf('secret-holiday-film.mp4'), 1);
    ec.cacheClear();
    assert.strictEqual(cf('secret-holiday-film.mp4'), 0, 'clearing the cache sets it to 0');
    await collect(ec.readPlain(rec, 0, bigO.length - 1));
    assert.strictEqual(cf('secret-holiday-film.mp4'), 1);
    await ec.cacheSet(0); // cache off
    assert.strictEqual(cf('secret-holiday-film.mp4'), 0, 'cache off: 0');
    await collect(ec.readPlain(rec, 0, bigO.length - 1));
    assert.strictEqual(cf('secret-holiday-film.mp4'), 0, 'cache off: nothing is kept');
    await ec.cacheSet(5 * 1024 * 1024 * 1024);
    // keys and prefixes never go to the page
    const dump = JSON.stringify([ec.list('root'), ec.search('a')]);
    assert.ok(!dump.includes(rec.key) && !dump.includes(rec.prefix) && !/"(key|prefix|parts|pf)"/.test(dump));
    assert.ok(ec.list('root').folders.every((f) => f.cached === undefined));
    // deleting a file drops its pieces (and the ratio)
    await collect(ec.readPlain(rec, 0, bigO.length - 1));
    assert.ok(ec.cacheInfo().files > 0);
    await ec.remove([{ kind: 'file', id: rec.id }]);
    assert.strictEqual(ec.cacheInfo().files, 0, 'delete removes the cached pieces');
    await ec.shutdown();
    ok('cached field: 0, part, 1; follows put / delete / clear / off; no keys in the answer; delete drops the pieces');
  }

  // ---- feature 2.1: the local copy of the index is exactly what is in the storage, encrypted
  {
    const D = await makeDrive('bk');
    await putAll(D.eng);
    await D.eng.mkdir('root', 'Private Folder Name');
    await D.eng.flush();
    const raw = fs.readFileSync(D.bk);
    for (const w of ['secret-holiday-film', 'tax-papers', 'Private Folder', 'never-read', '"folders"', '"files"']) assert.ok(!raw.includes(Buffer.from(w)), 'plaintext in the copy: ' + w);
    const n = raw.readUInt16BE(4);
    assert.ok(raw.subarray(6, 6 + n).equals(Buffer.from(fs.readFileSync(path.join(D.store, 'index.salt'), 'utf8'), 'base64')), 'its salt = the storage salt');
    assert.ok(raw.subarray(6 + n).equals(fs.readFileSync(path.join(D.store, 'index.bin'))), 'its blob = the very bytes of the storage');
    assert.ok(DriveIndex.open(D.eng.keys.index, raw.subarray(6 + n)).stats().files === 6, 'opens with the key of the password');
    assert.throws(() => DriveIndex.open(rnd(32), raw.subarray(6 + n)), 'a wrong key does not open it');
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(D.bk).mode & 0o777, 0o600);
    const left = fs.readdirSync(D.dataDir).filter((x) => x.startsWith('index-local'));
    assert.ok(left.every((x) => x === 'index-local.bin' || x === 'index-local.prev') && left.length <= 2, 'no temporary leftovers, at most 2 copies: ' + left);
    await D.eng.mkdir('root', 'Another');
    await D.eng.flush();
    const raw2 = fs.readFileSync(D.bk);
    assert.ok(!raw2.equals(raw) && raw2.subarray(6 + raw2.readUInt16BE(4)).equals(fs.readFileSync(path.join(D.store, 'index.bin'))), 'every save refreshes the copy');
    // read from Telegram again (unlock) rewrites it too
    await D.eng.lock(); fs.rmSync(D.bk); D.eng.nextTry = 0;
    await D.eng.unlock(D.pw);
    assert.ok(fs.readFileSync(D.bk).subarray(6 + raw2.readUInt16BE(4)).equals(fs.readFileSync(path.join(D.store, 'index.bin'))), 'unlock writes it');
    // refresh() (a change made on another computer) too
    const other = mk(path.join(tmp, 'o-bk-pc2'));
    await other.setupLocal(D.store, D.pw, { secretKey: fs.readFileSync(path.join(D.dataDir, 'secret.key'), 'utf8').trim() });
    await other.mkdir('root', 'ByOther');
    await D.eng.reload();
    assert.ok(fs.readFileSync(D.bk).subarray(6 + raw2.readUInt16BE(4)).equals(fs.readFileSync(path.join(D.store, 'index.bin'))), 'refresh writes it');
    await other.shutdown(); await D.eng.shutdown();
    ok('offline copy of the index: the same encrypted bytes as the storage, no names, 0600, atomic, refreshed on save / unlock / refresh');
  }

  // ---- feature 2.2 + 2.3: no network -> opens from the copy; cached files play, the rest say "offline"; nothing changes
  {
    const D = await makeDrive('off');
    const eng = D.eng;
    await putAll(eng);
    const docs = await eng.mkdir('root', 'Docs');
    const movie = eng.index.file(fileOf(eng, 'secret-holiday-film.mp4').id);
    const doc = eng.index.file(fileOf(eng, 'cached-doc.bin').id);
    const half = eng.index.file(fileOf(eng, 'half-read.bin').id);
    const nev = eng.index.file(fileOf(eng, 'never-read.bin').id);
    await collect(eng.readPlain(movie, 0, bigO.length - 1));
    await collect(eng.readPlain(doc, 0, doc.size - 1));
    await collect(eng.readPlain(half, 0, 100)); // only its first part
    await eng.flush();
    await eng.lock(); D.ctl.down = true; eng.nextTry = 0;
    await assert.rejects(eng.unlock('wrong password!!'), (x) => x.code === 'wrong-password'); // the password is still checked
    eng.nextTry = 0;
    assert.strictEqual(eng.state(), 'locked');
    const st = await eng.unlock(D.pw);
    assert.strictEqual(st.state, 'ready'); assert.strictEqual(st.offline, true); assert.strictEqual(eng.status().offline, true);
    assert.ok(eng.backend instanceof OfflineBackend);
    const names = eng.list('root').files.map((f) => f.name).sort();
    assert.deepStrictEqual(names, ['cached-doc.bin', 'empty-one.txt', 'half-read.bin', 'never-read.bin', 'secret-holiday-film.mp4', 'tax-papers.pdf']);
    assert.strictEqual(fileOf(eng, 'secret-holiday-film.mp4').cached, 1);
    assert.strictEqual(fileOf(eng, 'never-read.bin').cached, 0);
    assert.ok(fileOf(eng, 'half-read.bin').cached > 0 && fileOf(eng, 'half-read.bin').cached < 1);
    assert.strictEqual(eng.search('half').files.length, 1); assert.strictEqual(eng.tree().length, 1);
    // playing
    assert.deepStrictEqual(await collect(eng.readPlain(movie, 0, bigO.length - 1)), bigO);
    assert.deepStrictEqual(await collect(eng.readPlain(movie, C.FRAME * 3, C.FRAME * 5)), bigO.subarray(C.FRAME * 3, C.FRAME * 5 + 1));
    assert.deepStrictEqual(await collect(eng.readPlain(doc, 0, doc.size - 1)), mid);
    assert.deepStrictEqual(await collect(eng.readPlain(half, 5, 99)), halfBytes.subarray(5, 100));
    await rej(() => collect(eng.readPlain(half, 0, halfBytes.length - 1))); // the part that was never read
    await rej(() => collect(eng.readPlain(nev, 0, 10)));
    // the HTTP side: 206 from the cache, 503 + Persian message otherwise
    const tk = crypto.randomBytes(24).toString('hex');
    const srv = createServer({ engine: eng, token: tk, port: 0, onQuit() {} });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const pt = srv.address().port;
    const get = (method, p, headers = {}, body) => new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port: pt, method, path: p, headers: { host: `127.0.0.1:${pt}`, 'x-hd-token': tk, ...headers } }, (res) => {
        const parts = []; res.on('data', (c) => parts.push(c)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(parts) }));
      });
      r.on('error', reject); if (body) r.write(body); r.end();
    });
    const g1 = await get('GET', `/api/file/${movie.id}`, { range: 'bytes=10-99' });
    assert.strictEqual(g1.status, 206); assert.deepStrictEqual(g1.body, bigO.subarray(10, 100));
    assert.deepStrictEqual((await get('GET', `/api/file/${doc.id}`)).body, mid);
    const g2 = await get('GET', `/api/file/${nev.id}`);
    assert.strictEqual(g2.status, 503);
    const j2 = JSON.parse(g2.body);
    assert.strictEqual(j2.error, 'offline'); assert.ok(j2.message.includes('آفلاین است'));
    const g3 = await get('POST', '/api/folder', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ parent: 'root', name: 'nope' })));
    assert.strictEqual(g3.status, 503); assert.strictEqual(JSON.parse(g3.body).error, 'offline');
    assert.strictEqual(JSON.parse((await get('GET', '/api/state')).body).offline, true);
    srv.close();
    // nothing may change: no mutation, no save, the storage is not touched
    const before = snap(D.store); const listBefore = JSON.stringify(eng.list('root')); const w0 = D.ctl.writes;
    const outDir = path.join(tmp, 'o-out');
    await rej(() => eng.mkdir('root', 'X'));
    await rej(() => eng.rename('file', nev.id, 'renamed'));
    await rej(() => eng.move([{ kind: 'file', id: nev.id }], docs.id));
    await rej(() => eng.remove([{ kind: 'file', id: nev.id }]));
    await rej(() => eng.uploadPaths([path.join(srcO, 'never-read.bin')], 'root'));
    await rej(() => eng.uploadStream(null, 'root', 'x'));
    await rej(() => eng.changePassword(D.pw, 'another long password'));
    await rej(() => eng.exportTo([{ kind: 'file', id: nev.id }], outDir)); // not in the cache
    await rej(() => eng.exportTo([{ kind: 'file', id: half.id }], outDir)); // only partly
    const jid = eng.exportTo([{ kind: 'file', id: movie.id }], outDir); // completely in the cache: possible
    await idle(eng);
    assert.strictEqual(eng.jobs.get(jid).state, 'done');
    assert.deepStrictEqual(fs.readFileSync(path.join(outDir, 'secret-holiday-film.mp4')), bigO);
    await rej(() => eng.saveIndex().then(() => { throw new Error('should not be called'); }), (x) => true); // never writes
    assert.strictEqual(eng.dirty, false);
    assert.strictEqual(snap(D.store), before, 'the storage is untouched'); assert.strictEqual(D.ctl.writes, w0);
    assert.strictEqual(JSON.stringify(eng.list('root')), listBefore, 'the index is untouched');
    // lock wipes the memory (as before) and stops the reconnect timer
    await eng.lock();
    assert.strictEqual(eng.state(), 'locked'); assert.strictEqual(eng.keys, null); assert.strictEqual(eng.index, null); assert.strictEqual(eng.vault, null);
    assert.strictEqual(eng.offline, false); assert.strictEqual(eng.reconnectTimer, null);
    await eng.shutdown();
    ok('offline: opens with the password, lists, plays what is cached (HTTP 206 / 503), every change refused, storage and index untouched');
  }

  // ---- the 2-step code (and the password) are still needed offline
  {
    const D = await makeDrive('totp');
    const eng = D.eng;
    let clock = Date.now();
    eng.now = () => clock;
    const tick = () => { clock += 30000; };
    const t = eng.totpStart();
    await eng.totpEnable(totp.codeAt(t.secret, totp.stepNow(clock)));
    await eng.lock(); eng.nextTry = 0; D.ctl.down = true;
    await assert.rejects(eng.unlock(D.pw), (x) => x.code === 'totp-required');
    await assert.rejects(eng.unlock(D.pw, undefined, '123456'), (x) => x.code === 'totp-wrong');
    eng.nextTry = 0; tick();
    const c = totp.codeAt(t.secret, totp.stepNow(clock));
    assert.strictEqual((await eng.unlock(D.pw, undefined, c)).offline, true);
    await eng.lock(); eng.nextTry = 0;
    await assert.rejects(eng.unlock(D.pw, undefined, c), (x) => x.code === 'totp-wrong'); // a used code is refused offline too
    eng.nextTry = 0; tick();
    await assert.rejects(eng.unlock('wrong password here', undefined, totp.codeAt(t.secret, totp.stepNow(clock))), (x) => x.code === 'wrong-password');
    assert.strictEqual(eng.state(), 'locked');
    await eng.shutdown();
    ok('offline keeps the password, Secret Key and 2-step code requirements');
  }

  // ---- no copy / no network: the old behaviour (an error), an empty index is never made
  {
    const D = await makeDrive('nobk');
    await putAll(D.eng);
    await D.eng.lock(); D.eng.nextTry = 0;
    const bkFiles = () => fs.readdirSync(D.dataDir).filter((x) => x.startsWith('index-local'));
    for (const f of bkFiles()) fs.rmSync(path.join(D.dataDir, f));
    D.ctl.down = true;
    const before = snap(D.store); const writes0 = D.ctl.writes;
    await assert.rejects(D.eng.unlock(D.pw), (x) => x.code === 'offline');
    assert.strictEqual(D.eng.state(), 'locked'); assert.ok(!D.eng.status().offline);
    D.eng.nextTry = 0;
    fs.writeFileSync(D.bk, rnd(500)); // a damaged copy
    await assert.rejects(D.eng.unlock(D.pw), (x) => x.code === 'offline');
    fs.writeFileSync(D.bk, Buffer.concat([Buffer.from('HDL1'), Buffer.from([0, 18]), rnd(18), rnd(400)])); // looks right, does not open
    await assert.rejects(D.eng.unlock(D.pw), (x) => x.code === 'offline');
    assert.strictEqual(D.eng.state(), 'locked'); assert.strictEqual(snap(D.store), before, 'no empty index was written anywhere'); assert.strictEqual(D.ctl.writes, writes0);
    // a drive that never had an index opened (vault.hadIndex is false) is not opened offline, even with a real copy
    const N = await makeDrive('new', {}, { unlockOnce: false });
    assert.ok(fs.existsSync(N.bk)); await N.eng.lock(); N.eng.nextTry = 0; N.ctl.down = true;
    await assert.rejects(N.eng.unlock(N.pw), (x) => x.code === 'offline');
    // Telegram answering "your session expired" is not offline: the old error stays, the copy is not used
    const A = await makeDrive('auth');
    await A.eng.lock(); A.eng.nextTry = 0; A.ctl.authFail = true;
    await assert.rejects(A.eng.unlock(A.pw), (x) => x.code === 'offline' && /منقضی/.test(x.message));
    assert.strictEqual(A.eng.state(), 'locked'); assert.ok(!A.eng.status().offline);
    // a hanging Telegram (the index never arrives) -> timeout -> offline from the copy
    const H = await makeDrive('hang', { netTimeout: 150, indexTimeout: 150 });
    await H.eng.lock(); H.eng.nextTry = 0; H.ctl.hangIndex = true;
    assert.strictEqual((await H.eng.unlock(H.pw)).offline, true);
    for (const x of [D, N, A, H]) await x.eng.shutdown();
    ok('no copy / damaged copy / never-opened drive: the old "offline" error, nothing written; auth errors are not offline; timeouts are');
  }

  // ---- coming back online: Telegram's index wins, the v60 guard still holds, the timer does it by itself
  {
    const D = await makeDrive('back');
    const eng = D.eng;
    await putAll(eng);
    await eng.lock(); eng.nextTry = 0; D.ctl.down = true;
    assert.strictEqual((await eng.unlock(D.pw)).offline, true);
    assert.ok(eng.reconnectTimer, 'a reconnect timer is running');
    // meanwhile another computer changes the drive
    const other = mk(path.join(tmp, 'o-back-pc2'));
    await other.setupLocal(D.store, D.pw, { secretKey: fs.readFileSync(path.join(D.dataDir, 'secret.key'), 'utf8').trim() });
    await other.mkdir('root', 'FromOtherPC');
    // still no internet: the button says so and nothing changes
    let st = await eng.goOnline();
    assert.strictEqual(st.offline, true); assert.ok(st.reconnectError && st.reconnectError.length > 0);
    assert.ok(!eng.list('root').folders.some((f) => f.name === 'FromOtherPC'));
    // internet is back but the index message is not found: stay offline, keep the copy's index, write nothing
    D.ctl.down = false;
    const idxf = path.join(D.store, 'index.bin'); const keep = fs.readFileSync(idxf); fs.rmSync(idxf);
    st = await eng.goOnline();
    assert.strictEqual(st.offline, true); assert.ok(!fs.existsSync(idxf), 'no empty index was written');
    assert.strictEqual(eng.list('root').files.length, 6);
    fs.writeFileSync(idxf, keep);
    // now it works: back online, Telegram's index is the one that is used
    st = await eng.goOnline();
    assert.strictEqual(st.offline, false);
    assert.ok(!(eng.backend instanceof OfflineBackend)); assert.strictEqual(eng.reconnectTimer, null);
    assert.ok(eng.list('root').folders.some((f) => f.name === 'FromOtherPC'), 'the index of Telegram won');
    await eng.mkdir('root', 'AfterReturn'); // changes are possible again
    assert.ok(eng.list('root').folders.some((f) => f.name === 'AfterReturn'));
    assert.ok(fs.readFileSync(D.bk).subarray(6 + fs.readFileSync(D.bk).readUInt16BE(4)).equals(fs.readFileSync(idxf)), 'the copy follows again');
    const f1 = await eng.uploadPaths([path.join(srcO, 'tax-papers.pdf')], 'root'); await idle(eng); assert.strictEqual(eng.jobs.get(f1[0]).state, 'done');
    // the 30-second timer (here 120 ms) does it by itself
    const T = await makeDrive('auto', { reconnectMs: 120 });
    await T.eng.lock(); T.eng.nextTry = 0; T.ctl.down = true;
    assert.strictEqual((await T.eng.unlock(T.pw)).offline, true);
    T.ctl.down = false;
    for (let i = 0; i < 100 && T.eng.offline; i++) await wait(50);
    assert.strictEqual(T.eng.offline, false, 'it went online by itself'); assert.strictEqual(T.eng.reconnectTimer, null);
    await other.shutdown(); await eng.shutdown(); await T.eng.shutdown();
    ok('back online: the button and the timer reconnect, Telegram wins, a missing index keeps it offline, changes work again');
  }

  // ---- a new password re-writes (or removes) the old copy; the old password never opens it
  {
    const D = await makeDrive('pw');
    await putAll(D.eng);
    const old = fs.readFileSync(D.bk);
    const oldKeys = await D.eng.keysFor(D.pw, old.subarray(6, 6 + old.readUInt16BE(4)), fs.readFileSync(path.join(D.dataDir, 'secret.key'), 'utf8').trim());
    D.eng.nextTry = 0;
    await D.eng.changePassword(D.pw, 'brand new offline password');
    const now = fs.readFileSync(D.bk);
    assert.ok(!now.equals(old)); assert.ok(!fs.existsSync(path.join(D.dataDir, 'index-local.prev')), 'no copy of the old password is left');
    const blob = now.subarray(6 + now.readUInt16BE(4));
    assert.ok(DriveIndex.open(D.eng.keys.index, blob).stats().files === 6);
    assert.throws(() => DriveIndex.open(oldKeys.index, blob), 'the old key does not open the new copy');
    await D.eng.lock(); D.eng.nextTry = 0; D.ctl.down = true;
    await assert.rejects(D.eng.unlock(D.pw), (x) => x.code === 'wrong-password');
    D.eng.nextTry = 0;
    const st = await D.eng.unlock('brand new offline password');
    assert.strictEqual(st.offline, true); assert.strictEqual(D.eng.list('root').files.length, 6);
    await D.eng.shutdown();
    ok('password change: the local copy is re-written with the new key, no copy of the old one stays');
  }

  // =====================================================================================================================
  // v64: pin (keep a file / folder on this computer by hand)
  // =====================================================================================================================
  const allFilesUnder = (dir) => { const out = []; const walk = (d) => { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) walk(p); else out.push(p); } }; walk(dir); return out; };
  const GB5 = 5 * 1024 * 1024 * 1024;
  const pinJobs = (eng) => eng.jobList().filter((j) => j.kind === 'pin');
  const recOf = (eng, name) => eng.index.file(fileOf(eng, name).id);

  // ---- pin: a background job fetches every piece; the list of pins is kept in the encrypted vault
  {
    const D = await makeDrive('pin1');
    const ep = D.eng;
    await putAll(ep);
    let film = fileOf(ep, 'secret-holiday-film.mp4');
    assert.strictEqual(film.pinned, false); assert.strictEqual(film.cached, 0);
    const r = await ep.pin([{ kind: 'file', id: film.id }]);
    assert.ok(r.job && r.files === 1);
    await idle(ep);
    const jb = pinJobs(ep)[0];
    assert.strictEqual(jb.kind, 'pin'); assert.strictEqual(jb.state, 'done'); assert.ok(jb.progress > 0.999, 'progress reaches 100 %: ' + jb.progress);
    film = fileOf(ep, 'secret-holiday-film.mp4');
    assert.strictEqual(film.pinned, true); assert.strictEqual(film.cached, 1);
    assert.strictEqual(ep.search('holiday').files[0].pinned, true, 'search has the field too');
    let ci = ep.cacheInfo();
    assert.strictEqual(ci.pin.files, 1); assert.strictEqual(ci.pin.segs, 3); assert.strictEqual(ci.pin.bytes, C.encryptedSize(bigO.length));
    assert.strictEqual(ci.used, 0, 'pinned pieces do not count against the cache limit'); assert.strictEqual(ci.files, 0);
    assert.deepStrictEqual(ep.vault.pins, [film.id]); assert.strictEqual(ep.status().pins, 1);
    // pinning what is already complete starts nothing
    assert.strictEqual((await ep.pin([{ kind: 'file', id: film.id }])).job, null);
    assert.strictEqual(pinJobs(ep).length, 1);
    // the pins survive lock / unlock (they are in the vault)
    await ep.lock(); ep.nextTry = 0; await ep.unlock(D.pw);
    film = fileOf(ep, 'secret-holiday-film.mp4');
    assert.strictEqual(film.pinned, true); assert.strictEqual(film.cached, 1); assert.strictEqual(ep.cacheInfo().pin.bytes, ci.pin.bytes);
    assert.strictEqual(pinJobs(ep).length, 1, 'nothing is missing: unlock starts no new job');
    await ep.shutdown();
    ok('pin: a background job with progress fetches every piece; counted apart from the cache; kept in the vault over lock / unlock');
  }

  // ---- clearing the cache, turning it off, and a full cache never remove pinned pieces
  {
    const D = await makeDrive('pin2');
    const ep = D.eng;
    await putAll(ep);
    const film = fileOf(ep, 'secret-holiday-film.mp4');
    await ep.pin([{ kind: 'file', id: film.id }]); await idle(ep);
    const pinBytes = ep.cacheInfo().pin.bytes;
    // read an unpinned file: it is normal cache; clearing the cache removes it and keeps the pin
    const doc = recOf(ep, 'cached-doc.bin');
    await collect(ep.readPlain(doc, 0, doc.size - 1));
    assert.strictEqual(fileOf(ep, 'cached-doc.bin').cached, 1);
    ep.cacheClear();
    assert.strictEqual(fileOf(ep, 'cached-doc.bin').cached, 0, 'the normal cache is cleared');
    assert.strictEqual(fileOf(ep, 'secret-holiday-film.mp4').cached, 1, 'the pin is not');
    assert.strictEqual(ep.cacheInfo().pin.bytes, pinBytes);
    // cache off (limit 0): pins stay, and the pinned file plays without Telegram
    await ep.cacheSet(0);
    assert.strictEqual(ep.cacheInfo().on, false);
    assert.strictEqual(fileOf(ep, 'secret-holiday-film.mp4').cached, 1); assert.strictEqual(ep.cacheInfo().pin.bytes, pinBytes);
    const hidden = D.store + '-hidden';
    fs.renameSync(D.store, hidden);
    assert.deepStrictEqual(await collect(ep.readPlain(recOf(ep, 'secret-holiday-film.mp4'), 0, bigO.length - 1)), bigO);
    fs.renameSync(hidden, D.store);
    await collect(ep.readPlain(doc, 0, doc.size - 1));
    assert.strictEqual(fileOf(ep, 'cached-doc.bin').cached, 0, 'cache off: unpinned files are not kept');
    // a small limit that is filled up many times over: the cache is trimmed, the pin is not
    const cap = C.FRAME_ENC * 4;
    await ep.cacheSet(cap);
    let totalEnc = 0;
    for (const n of ['cached-doc.bin', 'never-read.bin', 'half-read.bin', 'tax-papers.pdf']) { const rec = recOf(ep, n); totalEnc += C.encryptedSize(rec.size); await collect(ep.readPlain(rec, 0, rec.size - 1)); }
    const ci = ep.cacheInfo();
    assert.ok(totalEnc > cap * 1.5, 'more than the limit was read: ' + totalEnc);
    assert.ok(ci.used <= cap && ci.used < totalEnc, 'the normal cache is trimmed: ' + ci.used);
    assert.strictEqual(ci.pin.bytes, pinBytes); assert.strictEqual(ci.pin.segs, 3);
    assert.strictEqual(fileOf(ep, 'secret-holiday-film.mp4').cached, 1);
    assert.strictEqual(fs.readdirSync(path.join(D.dataDir, 'cache')).length, ci.files + ci.pin.segs, 'on disk: normal pieces + pinned pieces');
    // a smaller limit later never touches them either (the pins alone are bigger than the limit)
    await ep.cacheSet(C.FRAME_ENC);
    assert.ok(pinBytes > C.FRAME_ENC);
    assert.strictEqual(ep.cacheInfo().pin.bytes, pinBytes); assert.strictEqual(fileOf(ep, 'secret-holiday-film.mp4').cached, 1);
    await ep.shutdown();
    ok('pin: clearing the cache, cache off and a full cache (trim) never remove pinned pieces; the pin is not part of the limit');
  }

  // ---- unpin: the pieces go from this computer, the file stays in the drive
  {
    const D = await makeDrive('pin3');
    const ep = D.eng;
    await putAll(ep);
    const film = fileOf(ep, 'secret-holiday-film.mp4');
    await ep.pin([{ kind: 'file', id: film.id }]); await idle(ep);
    await collect(ep.readPlain(recOf(ep, 'cached-doc.bin'), 0, 69999)); // some normal cache next to it
    const normal = ep.cacheInfo().files;
    assert.ok(normal > 0);
    assert.deepStrictEqual(await ep.unpin([{ kind: 'file', id: fileOf(ep, 'never-read.bin').id }]), { unpinned: 0 });
    assert.deepStrictEqual(await ep.unpin([{ kind: 'file', id: film.id }]), { unpinned: 1 });
    const f = fileOf(ep, 'secret-holiday-film.mp4');
    assert.strictEqual(f.pinned, false); assert.strictEqual(f.cached, 0);
    assert.deepStrictEqual(ep.vault.pins, []);
    const ci = ep.cacheInfo();
    assert.strictEqual(ci.pin.bytes, 0); assert.strictEqual(ci.pin.files, 0); assert.strictEqual(ci.files, normal, 'the normal cache is not touched');
    assert.strictEqual(fs.readdirSync(path.join(D.dataDir, 'cache')).length, normal, 'the pieces are gone from the disk');
    assert.deepStrictEqual(await collect(ep.readPlain(recOf(ep, 'secret-holiday-film.mp4'), 0, bigO.length - 1)), bigO, 'the file is still in the drive');
    // the pin is also gone after lock / unlock
    await ep.lock(); ep.nextTry = 0; await ep.unlock(D.pw);
    assert.strictEqual(fileOf(ep, 'secret-holiday-film.mp4').pinned, false);
    await ep.shutdown();
    ok('unpin: the pieces are removed from this computer, the normal cache is untouched, the file stays in the drive');
  }

  // ---- folders: all files below; a file deleted from the drive loses its pin
  {
    const D = await makeDrive('pin4');
    const ep = D.eng;
    const srcT = path.join(tmp, 'osrc-trip'); fs.mkdirSync(srcT, { recursive: true });
    fs.writeFileSync(path.join(srcT, 'one.bin'), rnd(C.FRAME * 4 + 9)); fs.writeFileSync(path.join(srcT, 'two.bin'), rnd(3000)); fs.writeFileSync(path.join(srcT, 'zero.txt'), '');
    const trip = await ep.mkdir('root', 'Trip');
    const sub = await ep.mkdir(trip.id, 'Inner');
    await ep.uploadPaths([path.join(srcT, 'one.bin'), path.join(srcT, 'zero.txt')], trip.id);
    await ep.uploadPaths([path.join(srcT, 'two.bin')], sub.id); await idle(ep); await ep.flush();
    const tripFolder = () => ep.list('root').folders.find((x) => x.name === 'Trip');
    assert.strictEqual(tripFolder().pinned, false); assert.ok(!tripFolder().pinSome);
    const r = await ep.pin([{ kind: 'folder', id: trip.id }]);
    assert.strictEqual(r.files, 3); await idle(ep);
    const one = ep.list(trip.id).files.find((x) => x.name === 'one.bin'); const zero = ep.list(trip.id).files.find((x) => x.name === 'zero.txt'); const two = ep.list(sub.id).files[0];
    assert.ok([one, zero, two].every((x) => x.pinned === true), 'every file below the folder is pinned');
    assert.strictEqual(one.cached, 1); assert.strictEqual(two.cached, 1);
    assert.strictEqual(tripFolder().pinned, true);
    assert.strictEqual(ep.vault.pins.length, 3);
    await ep.unpin([{ kind: 'file', id: two.id }]);
    assert.strictEqual(tripFolder().pinned, false); assert.strictEqual(tripFolder().pinSome, true);
    // delete one pinned file: its pin and its pieces go at once
    await ep.remove([{ kind: 'file', id: one.id }]); await wait(50);
    assert.ok(!ep.vault.pins.includes(one.id) && !ep.isPinned(one.id));
    assert.strictEqual(ep.cacheInfo().pin.bytes, 0); assert.strictEqual(fs.readdirSync(path.join(D.dataDir, 'cache')).length, 0);
    // delete the folder: the other pin goes too
    await ep.remove([{ kind: 'folder', id: trip.id }]);
    assert.deepStrictEqual(ep.vault.pins, []);
    await ep.shutdown();
    ok('pin on a folder: all files below, folder state (all / some); a deleted file or folder loses its pin and its pieces');
  }

  // ---- a file deleted on ANOTHER computer loses its pin here too
  {
    const D = await makeDrive('pin5');
    await putAll(D.eng);
    const other = mk(path.join(tmp, 'o-pin5-pc2'));
    await other.setupLocal(D.store, D.pw, { secretKey: fs.readFileSync(path.join(D.dataDir, 'secret.key'), 'utf8').trim() });
    const doc = fileOf(D.eng, 'cached-doc.bin'); const tax = fileOf(D.eng, 'tax-papers.pdf');
    await D.eng.pin([{ kind: 'file', id: doc.id }, { kind: 'file', id: tax.id }]); await idle(D.eng);
    assert.strictEqual(D.eng.vault.pins.length, 2);
    await other.remove([{ kind: 'file', id: doc.id }]);
    await D.eng.mkdir('root', 'trigger refresh'); // the next change here reloads the index first
    assert.ok(!D.eng.isPinned(doc.id) && D.eng.isPinned(tax.id));
    assert.deepStrictEqual(D.eng.vault.pins, [tax.id]);
    assert.strictEqual(D.eng.cacheInfo().pin.bytes, C.encryptedSize(tax.size), 'only the pieces of the remaining pin are left');
    assert.strictEqual(fs.readdirSync(path.join(D.dataDir, 'cache')).length, D.eng.cacheInfo().pin.segs);
    // and when this computer was locked meanwhile: the unlock drops the pin
    await D.eng.lock(); D.eng.nextTry = 0;
    await other.remove([{ kind: 'file', id: tax.id }]);
    await D.eng.unlock(D.pw);
    assert.deepStrictEqual(D.eng.vault.pins, []); assert.strictEqual(D.eng.cacheInfo().pin.files, 0);
    await other.shutdown(); await D.eng.shutdown();
    ok('pin: a file deleted on another computer loses its pin (on refresh and on unlock)');
  }

  // ---- offline: pinned files are complete without Telegram, even when the cache is off
  {
    const D = await makeDrive('pin6');
    const eng = D.eng;
    await putAll(eng);
    const film = fileOf(eng, 'secret-holiday-film.mp4'); const taxF = fileOf(eng, 'tax-papers.pdf');
    await eng.pin([{ kind: 'file', id: film.id }, { kind: 'file', id: taxF.id }]); await idle(eng);
    await eng.cacheSet(0);
    await eng.lock(); eng.nextTry = 0; D.ctl.down = true;
    const st = await eng.unlock(D.pw);
    assert.strictEqual(st.offline, true);
    const l = eng.list('root').files;
    assert.ok(l.find((x) => x.name === film.name).pinned && l.find((x) => x.name === film.name).cached === 1);
    assert.strictEqual(l.find((x) => x.name === 'never-read.bin').cached, 0);
    assert.deepStrictEqual(await collect(eng.readPlain(recOf(eng, 'secret-holiday-film.mp4'), 0, bigO.length - 1)), bigO);
    assert.deepStrictEqual(await collect(eng.readPlain(recOf(eng, 'secret-holiday-film.mp4'), C.FRAME * 3 + 5, C.FRAME * 6)), bigO.subarray(C.FRAME * 3 + 5, C.FRAME * 6 + 1));
    assert.deepStrictEqual(await collect(eng.readPlain(recOf(eng, 'tax-papers.pdf'), 0, tax.length - 1)), tax, 'a pinned small file too');
    await rej(() => collect(eng.readPlain(recOf(eng, 'never-read.bin'), 0, 100)));
    const out = path.join(tmp, 'pin6-out');
    eng.exportTo([{ kind: 'file', id: film.id }], out); await idle(eng);
    assert.ok(fs.readFileSync(path.join(out, film.name)).equals(bigO), 'saving a pinned file works offline');
    assert.ok(eng.jobList().every((j) => j.state !== 'error'));
    const w = D.ctl.writes;
    await rej(() => eng.pin([{ kind: 'file', id: fileOf(eng, 'never-read.bin').id }])); // pinning needs Telegram
    assert.strictEqual(D.ctl.writes, w); assert.ok(!eng.isPinned(fileOf(eng, 'never-read.bin').id));
    // taking a pin off is local: possible offline
    assert.deepStrictEqual(await eng.unpin([{ kind: 'file', id: taxF.id }]), { unpinned: 1 });
    assert.strictEqual(fileOf(eng, 'tax-papers.pdf').cached, 0);
    assert.strictEqual(fileOf(eng, 'secret-holiday-film.mp4').cached, 1);
    // back online: pinning works again
    D.ctl.down = false; await eng.goOnline(); assert.strictEqual(eng.offline, false);
    await eng.pin([{ kind: 'file', id: taxF.id }]); await idle(eng);
    assert.strictEqual(fileOf(eng, 'tax-papers.pdf').cached, 1);
    await eng.shutdown();
    ok('pin offline: pinned files are complete and can be saved (even with the cache off); pin needs Telegram, unpin does not');
  }

  // ---- cancel: what is not complete is not pinned; pinning again goes on with the pieces that are there
  {
    const D = await makeDrive('pin7');
    const eng = D.eng;
    await putAll(eng);
    const film = fileOf(eng, 'secret-holiday-film.mp4');
    const orig = eng.backend.getRange.bind(eng.backend);
    eng.backend.getRange = (a, b, c) => { const g = orig(a, b, c); return (async function* () { await wait(60); yield* g; })(); }; // slow storage
    const r = await eng.pin([{ kind: 'file', id: film.id }]);
    assert.ok(eng.isPinned(film.id), 'marked at once');
    for (let i = 0; i < 300 && !(fileOf(eng, 'secret-holiday-film.mp4').cached > 0); i++) await wait(10); // the first piece has arrived
    assert.strictEqual(eng.cancel(r.job), true); await idle(eng);
    assert.strictEqual(eng.jobs.get(r.job).state, 'cancelled');
    assert.ok(!eng.isPinned(film.id) && eng.vault.pins.length === 0, 'a cancelled pin is taken back');
    const part = fileOf(eng, 'secret-holiday-film.mp4');
    assert.strictEqual(part.pinned, false); assert.ok(part.cached > 0 && part.cached < 1, 'what arrived stays as normal cache: ' + part.cached);
    assert.strictEqual(eng.cacheInfo().pin.bytes, 0); assert.ok(eng.cacheInfo().used > 0);
    eng.backend.getRange = orig;
    await eng.pin([{ kind: 'file', id: film.id }]); await idle(eng);
    const done = fileOf(eng, 'secret-holiday-film.mp4');
    assert.strictEqual(done.pinned, true); assert.strictEqual(done.cached, 1);
    assert.strictEqual(eng.cacheInfo().used, 0, 'the piece that was already there became part of the pin'); assert.strictEqual(eng.cacheInfo().pin.bytes, C.encryptedSize(bigO.length));
    // an error in the middle (storage gone) also takes the pin back
    await eng.unpin([{ kind: 'file', id: film.id }]);
    const hidden = D.store + '-hidden'; fs.renameSync(D.store, hidden);
    const r2 = await eng.pin([{ kind: 'file', id: film.id }]); await idle(eng);
    fs.renameSync(hidden, D.store);
    assert.strictEqual(eng.jobs.get(r2.job).state, 'error'); assert.ok(!eng.isPinned(film.id));
    await eng.shutdown();
    ok('pin: cancel / error take the unfinished pin back, arrived pieces stay as normal cache, pinning again goes on');
  }

  // ---- a pin that was not finished (engine closed) goes on at the next unlock
  {
    const D = await makeDrive('pin8');
    const eng = D.eng;
    await putAll(eng);
    const film = fileOf(eng, 'secret-holiday-film.mp4');
    await eng.ensureCacheKey(); await eng.savePins([film.id]); // marked, but nothing fetched: what a closed engine leaves
    assert.strictEqual(fileOf(eng, 'secret-holiday-film.mp4').cached, 0);
    await eng.lock(); eng.nextTry = 0; await eng.unlock(D.pw);
    assert.strictEqual(pinJobs(eng).length, 1, 'unlock started a job');
    await idle(eng);
    assert.strictEqual(fileOf(eng, 'secret-holiday-film.mp4').cached, 1); assert.strictEqual(fileOf(eng, 'secret-holiday-film.mp4').pinned, true);
    await eng.shutdown();
    ok('pin: an unfinished pin is continued when the drive is unlocked');
  }

  // ---- nothing readable on the disk; the list is only file ids inside the sealed vault
  {
    const D = await makeDrive('pin9');
    const eng = D.eng;
    await putAll(eng);
    const film = fileOf(eng, 'secret-holiday-film.mp4'); const taxF = fileOf(eng, 'tax-papers.pdf');
    await eng.pin([{ kind: 'file', id: film.id }, { kind: 'file', id: taxF.id }]); await idle(eng);
    await collect(eng.readPlain(recOf(eng, 'cached-doc.bin'), 0, 69999));
    const files = allFilesUnder(D.dataDir);
    const all = Buffer.concat(files.map((f) => fs.readFileSync(f)));
    for (const id of eng.vault.pins) assert.ok(!all.includes(Buffer.from(id)), 'no file id in plain text on the disk');
    for (const word of ['secret-holiday-film', 'tax-papers', 'cached-doc', 'pins', 'pinned', '.mp4']) assert.ok(!all.includes(Buffer.from(word)), 'no readable "' + word + '" on the disk');
    const fk = recOf(eng, 'tax-papers.pdf').key;
    assert.ok(!all.includes(bigO.subarray(1000, 1064)) && !all.includes(tax.subarray(100, 164)), 'no file content');
    assert.ok(!all.includes(Buffer.from(fk)) && !all.includes(Buffer.from(fk, 'base64')), 'no file key');
    for (const n of fs.readdirSync(path.join(D.dataDir, 'cache'))) assert.ok(/^[0-9a-f]{40}\.seg$/.test(n), 'pinned pieces have meaningless names too: ' + n);
    assert.ok(!('pins' in JSON.parse(fs.readFileSync(path.join(D.dataDir, 'config.json'), 'utf8'))), 'config.json says nothing about pins');
    // the list is inside the sealed vault, as file ids only
    const sealed = fs.readFileSync(path.join(D.dataDir, 'vault.bin'));
    const v = JSON.parse(C.open(eng.keys.vault, sealed, 'vault').toString('utf8'));
    assert.deepStrictEqual([...v.pins].sort(), [film.id, taxF.id].sort());
    assert.ok(!JSON.stringify(v.pins).includes('film') && !JSON.stringify(v.pins).includes('tax'));
    const sk = fs.readFileSync(path.join(D.dataDir, 'secret.key'), 'utf8').trim();
    const cfgSalt = Buffer.from(JSON.parse(fs.readFileSync(path.join(D.dataDir, 'config.json'), 'utf8')).salt, 'base64');
    const wrongPw = C.sub(await C.deriveMaster('some other password', cfgSalt, sk), 'vault');
    assert.throws(() => C.open(wrongPw, sealed, 'vault'), 'the vault does not open with a wrong password');
    const noSk = C.sub(await C.deriveMaster(D.pw, cfgSalt, C.newSecretKey()), 'vault');
    assert.throws(() => C.open(noSk, sealed, 'vault'), 'nor with a wrong Secret Key');
    // removing every pin leaves no pinned piece behind
    await eng.pinClearAll();
    assert.deepStrictEqual(eng.vault.pins, []);
    assert.deepStrictEqual(JSON.parse(C.open(eng.keys.vault, fs.readFileSync(path.join(D.dataDir, 'vault.bin')), 'vault').toString('utf8')).pins, []);
    assert.strictEqual(eng.cacheInfo().pin.bytes, 0); assert.strictEqual(fs.readdirSync(path.join(D.dataDir, 'cache')).length, eng.cacheInfo().files);
    await eng.shutdown();
    ok('pin: no file id, name, key or content readable on the disk; the list is file ids inside the sealed vault');
  }

  // ---- the HTTP API
  {
    const D = await makeDrive('pin10');
    await putAll(D.eng);
    const tok = crypto.randomBytes(24).toString('hex');
    const srv = createServer({ engine: D.eng, token: tok, port: 0, onQuit() {} });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const prt = srv.address().port;
    const call = (method, p, body) => new Promise((resolve, reject) => {
      const data = body ? Buffer.from(JSON.stringify(body)) : null;
      const rq = http.request({ host: '127.0.0.1', port: prt, method, path: p, headers: { host: `127.0.0.1:${prt}`, 'x-hd-token': tok, ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}) } }, (res) => {
        const parts = []; res.on('data', (c) => parts.push(c)); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') }));
      });
      rq.on('error', reject); if (data) rq.write(data); rq.end();
    });
    const rootFile = async (n) => (await call('GET', '/api/list?folder=root')).json.files.find((x) => x.name === n);
    const film = await rootFile('secret-holiday-film.mp4');
    const p1 = await call('POST', '/api/pin', { items: [{ kind: 'file', id: film.id }] });
    assert.strictEqual(p1.status, 200); assert.ok(p1.json.job); await idle(D.eng);
    assert.deepStrictEqual([(await rootFile('secret-holiday-film.mp4')).pinned, (await rootFile('secret-holiday-film.mp4')).cached], [true, 1]);
    assert.ok(!/"(key|prefix|parts|pf)"/.test(JSON.stringify((await call('GET', '/api/list?folder=root')).json)), 'no keys in the answer');
    let c = (await call('GET', '/api/cache')).json;
    assert.ok(c.pin.bytes > 0 && c.used === 0 && c.pin.files === 1);
    assert.strictEqual((await call('POST', '/api/cache/clear', {})).status, 200);
    assert.strictEqual((await rootFile('secret-holiday-film.mp4')).cached, 1, '"clear the cache" keeps the pin');
    assert.strictEqual((await call('POST', '/api/unpin', { items: [{ kind: 'file', id: film.id }] })).json.unpinned, 1);
    assert.strictEqual((await rootFile('secret-holiday-film.mp4')).cached, 0);
    await call('POST', '/api/pin', { items: [{ kind: 'file', id: film.id }] }); await idle(D.eng);
    c = (await call('POST', '/api/cache/clear', { pins: true })).json;
    assert.strictEqual(c.pin.files, 0); assert.strictEqual(c.pin.bytes, 0);
    assert.deepStrictEqual([(await rootFile('secret-holiday-film.mp4')).pinned, (await rootFile('secret-holiday-film.mp4')).cached], [false, 0], 'only "clear with pins" removes them');
    // offline: 503
    await D.eng.lock(); D.eng.nextTry = 0; D.ctl.down = true; await D.eng.unlock(D.pw);
    assert.strictEqual((await call('POST', '/api/pin', { items: [{ kind: 'file', id: film.id }] })).status, 503);
    await D.eng.shutdown(); srv.close();
    ok('http: /api/pin, /api/unpin, cache info with pin, clear keeps pins unless asked, 503 offline');
  }

  // ---- v66: storage management (breakdown by kind, clear by kind, keep-for-N-days, pins untouched)
  {
    const D = await makeDrive('stor');
    const es = D.eng;
    await putAll(es);
    const rd = async (n) => { const r = es.index.file(fileOf(es, n).id); await collect(es.readPlain(r, 0, r.size - 1)); return r; };
    const film = await rd('secret-holiday-film.mp4'); // video/mp4
    await rd('tax-papers.pdf');                       // other file kind
    const info = es.cacheInfo();
    let b = es.cacheBreakdown();
    assert.ok(b.cats.videos.bytes > 0 && b.cats.videos.segs === 3, 'film = 3 video pieces');
    assert.ok(b.cats.files.bytes > 0, 'the pdf is in files');
    assert.strictEqual(b.cats.photos.bytes + b.cats.music.bytes + b.cats.other.bytes, 0);
    assert.strictEqual(b.cats.videos.bytes + b.cats.files.bytes, info.used, 'kinds add up to the cache size');
    assert.strictEqual(b.dir, es.cacheDir);
    // clear only the videos: the pdf stays
    b = es.cacheClearCats(['videos']);
    assert.strictEqual(b.cats.videos.bytes, 0); assert.ok(b.cats.files.bytes > 0);
    assert.strictEqual(fileOf(es, 'secret-holiday-film.mp4').cached, 0);
    assert.ok(fileOf(es, 'tax-papers.pdf').cached > 0);
    // a leftover piece that belongs to no file is counted as "other" and can be cleared
    fs.writeFileSync(path.join(es.cacheDir, 'ffff.seg'), rnd(500));
    es.cacheIdx = null;
    b = es.cacheBreakdown();
    assert.strictEqual(b.cats.other.bytes, 500);
    b = es.cacheClearCats(['other']);
    assert.strictEqual(b.cats.other.bytes, 0); assert.ok(b.cats.files.bytes > 0, 'other cleared, files stay');
    // pinned pieces are not in the kinds and survive a clear of every kind
    await es.pin([{ kind: 'file', id: film.id }]); await idle(es);
    b = es.cacheBreakdown();
    assert.strictEqual(b.cats.videos.bytes, 0, 'pinned pieces are not counted as cache');
    assert.ok(b.pin.bytes > 0);
    b = es.cacheClearCats(['photos', 'videos', 'music', 'files', 'other']);
    assert.ok(b.pin.bytes > 0 && fileOf(es, 'secret-holiday-film.mp4').cached === 1, 'pins survive');
    assert.strictEqual(b.cats.files.bytes, 0);
    // keep for N days: pieces not used for that long go, pinned ones stay
    await rd('tax-papers.pdf');
    assert.ok(es.cacheBreakdown().cats.files.bytes > 0);
    await es.cacheKeepSet(3);
    assert.strictEqual(es.cacheBreakdown().keepDays, 3);
    assert.ok(es.cacheBreakdown().cats.files.bytes > 0, 'just used: kept');
    for (const [n, e] of es.cacheScan()) { e.t = Date.now() - 4 * 86400000; } // pretend nothing was opened for 4 days
    assert.ok(es.cacheSweep() >= 1);
    assert.strictEqual(es.cacheBreakdown().cats.files.bytes, 0, 'older than 3 days: removed');
    assert.strictEqual(fileOf(es, 'secret-holiday-film.mp4').cached, 1, 'pinned file never swept');
    await assert.rejects(() => es.cacheKeepSet(-1)); await assert.rejects(() => es.cacheKeepSet('x'));
    await es.cacheKeepSet(0);
    assert.strictEqual(es.cacheBreakdown().keepDays, 0);
    // the setting is in the encrypted vault and survives lock / unlock
    await es.cacheKeepSet(7); await es.lock(); es.nextTry = 0; await es.unlock(D.pw);
    assert.strictEqual(es.cacheBreakdown().keepDays, 7);
    // "no limit" is accepted as a size
    assert.strictEqual((await es.cacheSet(1e14)).max, 1e14);
    await es.shutdown();
    ok('storage: breakdown by kind adds up; clear by kind; leftovers = other; pins untouched; keep N days sweeps; settings kept in the vault');
  }

  // ---- v67: diary cards (text, tags, star, attached files, virtual cards for old files, trash, flip, folder flags)
  {
    const D = await makeDrive('cards');
    const ed = D.eng;
    await putAll(ed); // old files -> virtual cards
    let l = ed.cardsList('root');
    assert.ok(l.cards.length >= 5 && l.cards.every((c) => c.virtual && c.files.length === 1), 'old files show as virtual cards');
    const topic = (await ed.mkdir('root', 'متن‌های دوست‌داشتنی')).id || ed.cardsList('root').folders.find((f) => f.name === 'متن‌های دوست‌داشتنی').id;
    const sv = (await ed.cardSave({ folder: topic, text: '**سلام** دنیا\n- یک\n- دو', tags: ['#شعر', 'شعر', ' ایده ', ''], star: true })).card;
    assert.deepStrictEqual(sv.tags, ['شعر', 'ایده']); assert.strictEqual(sv.star, true); assert.strictEqual(sv.virtual, undefined);
    // attach a file to the card through an upload
    const src = path.join(tmp, 'card-att.bin'); fs.writeFileSync(src, rnd(5000));
    await ed.uploadPaths([src], topic, sv.id); await idle(ed); await ed.flush();
    let cl = ed.cardsList(topic);
    assert.strictEqual(cl.cards.length, 1, 'the attachment is part of the card, not a card of its own');
    assert.strictEqual(cl.cards[0].files.length, 1); assert.strictEqual(cl.cards[0].files[0].name, 'card-att.bin');
    assert.ok(!JSON.stringify(cl).includes('"key"') && !/"prefix"|"parts"/.test(JSON.stringify(cl)), 'no keys in the answer');
    // folder counts
    assert.strictEqual(ed.cardsList('root').folders.find((f) => f.id === topic).n, 1);
    // edit text; turn a virtual card into a real one (description for an old file)
    await ed.cardSave({ id: sv.id, text: 'عوض شد' });
    assert.strictEqual(ed.cardsList(topic).cards[0].text, 'عوض شد');
    const v = ed.cardsList('root').cards.find((c) => c.virtual && c.files[0].name === 'tax-papers.pdf');
    const real = (await ed.cardSave({ id: v.id, text: 'مدارک مالیات', tags: ['شرکت'] })).card;
    assert.ok(!real.virtual && real.files.length === 1 && real.files[0].name === 'tax-papers.pdf');
    assert.ok(!ed.cardsList('root').cards.some((c) => c.virtual && c.files[0].name === 'tax-papers.pdf'), 'no second (virtual) copy');
    // search by text, tag and file name; tags list
    assert.strictEqual(ed.cardsSearch('عوض').cards.length, 1);
    assert.strictEqual(ed.cardsSearch('#شرکت').cards.length, 1);
    assert.strictEqual(ed.cardsSearch('card-att').cards.length, 1);
    assert.deepStrictEqual(ed.cardTags().tags.map((x) => x.tag).sort(), ['ایده', 'شرکت', 'شعر'].sort());
    // move the card: its files follow
    const other = (await ed.mkdir('root', 'دیگر')); const oid = other.id || ed.cardsList('root').folders.find((f) => f.name === 'دیگر').id;
    await ed.cardMove(sv.id, oid);
    assert.strictEqual(ed.cardsList(oid).cards[0].files.length, 1); assert.strictEqual(ed.cardsList(topic).cards.length, 0);
    // flip: stars count, trashed / left-out folders never come
    await ed.folderSet(oid, { noFlip: true });
    assert.strictEqual(ed.cardRandom([], '').card.id, real.id, 'only the card outside the left-out folder');
    await ed.folderSet(oid, { noFlip: false, color: '#2fb3a6' });
    assert.strictEqual(ed.cardsList('root').folders.find((f) => f.id === oid).color, '#2fb3a6');
    const seen = new Set(); for (let i = 0; i < 60; i++) seen.add(ed.cardRandom([], '').card.id);
    assert.ok(seen.has(sv.id) && seen.has(real.id));
    assert.notStrictEqual(ed.cardRandom([], sv.id).card.id, sv.id, 'not the same card twice');
    assert.strictEqual(ed.cardRandom([oid, real.folder], '').card, null);
    // trash -> restore -> purge (the file is deleted from the storage too)
    await ed.cardTrash([sv.id], true);
    assert.strictEqual(ed.cardsList(oid).cards.length, 0); assert.strictEqual(ed.cardsTrash().cards.length, 1);
    for (let i = 0; i < 30; i++) assert.notStrictEqual(ed.cardRandom([], '').card && ed.cardRandom([], '').card.id, sv.id);
    await ed.cardTrash([sv.id], false);
    assert.strictEqual(ed.cardsList(oid).cards.length, 1);
    await ed.cardTrash([sv.id], true);
    const before = Object.keys(ed.index.d.files).length;
    assert.strictEqual((await ed.cardsPurgeTrash()).removed, 1);
    assert.strictEqual(Object.keys(ed.index.d.files).length, before - 1); assert.strictEqual(ed.cardsTrash().cards.length, 0);
    // deleting a folder deletes its cards; a hand-moved file leaves its card
    const c2 = (await ed.cardSave({ folder: topic, text: 'x' })).card;
    await ed.remove([{ kind: 'folder', id: topic }]);
    assert.ok(!ed.index.d.cards[c2.id]);
    // cards survive lock / unlock (they are inside the encrypted index)
    await ed.lock(); ed.nextTry = 0; await ed.unlock(D.pw);
    assert.strictEqual(ed.cardsList('root').cards.find((c) => c.id === real.id).text, 'مدارک مالیات');
    // offline: reading works, writing is refused
    await ed.lock(); ed.nextTry = 0; D.ctl.down = true; await ed.unlock(D.pw);
    assert.strictEqual(ed.cardsList('root').cards.find((c) => c.id === real.id).text, 'مدارک مالیات');
    await assert.rejects(() => ed.cardSave({ folder: 'root', text: 'no' }), (e) => e.code === 'offline');
    await ed.shutdown();
    ok('diary cards: save / tags / star, attachments, virtual cards for old files, search, move, flip rules, trash / restore / purge, folder delete, lock / unlock, offline read-only');
  }

  // ---- v68: locked topics (key file on a flash + lock password + lock Secret Key, recovery code, auto close)
  {
    const D = await makeDrive('locks');
    const ed = D.eng;
    const SECRET = 'راز-فوق-محرمانه-۱۲۳';
    const flash = path.join(tmp, 'flash1'); const flash2 = path.join(tmp, 'flash2');
    fs.mkdirSync(flash); fs.mkdirSync(flash2);
    const top = (await ed.mkdir('root', 'خصوصی')).id;
    const sub = (await ed.mkdir(top, 'زیرتاپیک-نهان')).id;
    const attData = rnd(9000); const att = path.join(tmp, 'lock-att.bin'); fs.writeFileSync(att, attData);
    const c1 = (await ed.cardSave({ folder: top, text: SECRET, tags: ['نهان'] })).card;
    await ed.cardSave({ folder: sub, text: 'کارت داخل زیرتاپیک' });
    await ed.uploadPaths([att], top, c1.id); await idle(ed); await ed.flush();
    const pub = (await ed.mkdir('root', 'عمومی')).id; await ed.cardSave({ folder: pub, text: 'کارت عمومی' });
    const reopen = async () => { await ed.lock(); ed.nextTry = 0; await ed.unlock(D.pw); };
    const attFile = () => ed.cardsList(top).cards.find((c) => c.id === c1.id).files[0];

    // 1. prepare / key file / commit: nothing is locked until the recovery code is typed again from the paper
    await assert.rejects(() => ed.lockPrepare(top, 'short'), (x) => x.code === 'weak-password');
    await assert.rejects(() => ed.lockPrepare('root', 'a long enough lock password'), (x) => x.code === 'not-found');
    const pr = await ed.lockPrepare(top, 'lock password one', { legacy: true });
    assert.ok(/^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/.test(pr.recovery), 'recovery code: 160 bits in 8 groups');
    assert.ok(/^([A-Z2-7]{4}-){6}[A-Z2-7]{2}$/.test(pr.secretKey));
    assert.deepStrictEqual(C.recoveryBytes(pr.recovery).length, 20);
    await assert.rejects(() => ed.lockCommit(pr.pending, pr.recovery), (x) => x.code === 'lock-nofile');
    await assert.rejects(() => ed.lockKeyfileSave(pr.pending, 'relative/path'), (x) => x.code === 'lock-drive');
    await assert.rejects(() => ed.lockKeyfileSave(pr.pending, path.join(tmp, 'no-such-drive')), (x) => x.code === 'lock-drive');
    await ed.lockKeyfileSave(pr.pending, flash);
    assert.strictEqual((await ed.lockKeyfileSave(pr.pending, flash2)).saved.length, 2, 'a second copy on another flash');
    const kfile = path.join(flash, 'HadiDrive', pr.keyName);
    const kraw = fs.readFileSync(kfile, 'utf8');
    assert.ok(!kraw.includes('خصوصی') && !kraw.includes(SECRET) && !kraw.includes(pr.secretKey) && !kraw.includes(pr.recovery), 'the key file tells nothing');
    await assert.rejects(() => ed.lockCommit(pr.pending, 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA'), (x) => x.code === 'lock-recovery');
    await assert.rejects(() => ed.lockCommit(pr.pending, 'abc'), (x) => x.code === 'lock-recovery');
    assert.strictEqual(ed.index.d.locks[top], undefined, 'still not locked');
    await ed.lockCommit(pr.pending, pr.recovery.toLowerCase().replace(/-/g, ' '));
    assert.deepStrictEqual([ed.cardsList(top).lock.open, ed.cardsList(top).lock.self, ed.cardsList(top).lock.via], [true, true, 'file']);
    assert.ok(ed.status().locks.open.includes(top));
    await assert.rejects(() => ed.lockPrepare(sub, 'lock password one'), (x) => x.code === 'lock-nested', 'no lock inside a lock');
    ok('locked topic: key + Secret Key + recovery code made, key file written and read back (two flashes), nothing changes until the code is retyped');

    // 2. closed: the content is not in the index at all
    await assert.rejects(() => ed.pin([{ kind: 'file', id: attFile().id }]), (x) => x.code === 'lock-pin');
    assert.ok(ed.cardsSearch('نهان').cards.length === 1 && ed.cardTags().tags.some((t) => t.tag === 'نهان'), 'open: found');
    for (let i = 0; i < 40; i++) { const r = ed.cardRandom([], '').card; assert.ok(!r || (r.text || '') !== SECRET, 'flip never shows a locked topic'); }
    await ed.flush();
    assert.strictEqual((await ed.lockClose(top)).locks.open.length, 0);
    const cl = ed.cardsList(top);
    assert.deepStrictEqual([cl.cards.length, cl.folders.length, cl.lock.open], [0, 0, false]);
    assert.ok(!JSON.stringify(ed.index.d).includes(SECRET) && !JSON.stringify(ed.index.sealedView()).includes('زیرتاپیک-نهان'), 'the content is gone from memory');
    assert.strictEqual(ed.cardsSearch('نهان').cards.length, 0); assert.ok(!ed.cardTags().tags.some((t) => t.tag === 'نهان'));
    assert.ok(!ed.tree().some((f) => f.id === sub)); assert.deepStrictEqual([ed.tree().find((f) => f.id === top).locked, ed.tree().find((f) => f.id === top).open], [true, false]);
    assert.ok(ed.tree().find((f) => f.id === pub).n === 1, 'counts of normal topics');
    await assert.rejects(() => ed.cardSave({ folder: top, text: 'x' }), (x) => x.code === 'lock-closed');
    await assert.rejects(() => ed.mkdir(top, 'x'), (x) => x.code === 'lock-closed');
    await assert.rejects(() => ed.mutate((ix) => ix.addFile({ name: 'a', parent: top, size: 0, parts: [] })), (x) => x.code === 'lock-closed');
    await assert.rejects(() => ed.cardMove(c1.id, top), () => true);
    await assert.rejects(() => ed.remove([{ kind: 'folder', id: top }]), (x) => x.code === 'lock-closed', 'a closed topic cannot be deleted');
    const par = (await ed.mkdir('root', 'والد')).id;
    await ed.move([{ kind: 'folder', id: top }], par);
    await assert.rejects(() => ed.remove([{ kind: 'folder', id: par }]), (x) => x.code === 'lock-closed', 'nor a folder that has one inside');
    await assert.rejects(() => ed.lockPrepare(par, 'lock password two'), (x) => x.code === 'lock-nested');
    await ed.move([{ kind: 'folder', id: top }], 'root'); await ed.remove([{ kind: 'folder', id: par }]);
    ok('closed topic: no content in the index, absent from search / tags / counts, nothing can be written, deleted or nested');

    // 3. opening: every wrong thing is refused, with a delay after a wrong try
    const good = { path: flash, password: 'lock password one', secretKey: pr.secretKey };
    await assert.rejects(() => ed.lockOpen(top, { ...good, password: 'wrong password here' }), (x) => x.code === 'lock-wrong');
    await assert.rejects(() => ed.lockOpen(top, good), (x) => x.code === 'too-fast');
    ed.lockNext.clear();
    await assert.rejects(() => ed.lockOpen(top, { ...good, secretKey: C.newSecretKey() }), (x) => x.code === 'lock-wrong'); ed.lockNext.clear();
    await assert.rejects(() => ed.lockOpen(top, { ...good, secretKey: undefined }), (x) => x.code === 'lock-need-sk');
    const emptyFlash = path.join(tmp, 'flash-empty'); fs.mkdirSync(emptyFlash);
    await assert.rejects(() => ed.lockOpen(top, { ...good, path: emptyFlash }), (x) => x.code === 'lock-nokey');
    await assert.rejects(() => ed.lockOpen(top, { ...good, path: path.join(tmp, 'gone') }), (x) => x.code === 'lock-drive');
    await assert.rejects(() => ed.lockOpen(top, { ...good, path: undefined }), (x) => x.code === 'lock-nokey');
    const bent = path.join(tmp, 'flash-bent', 'HadiDrive'); fs.mkdirSync(bent, { recursive: true });
    const kj = JSON.parse(kraw); const ctb = Buffer.from(kj.ct, 'base64'); ctb[ctb.length - 1] ^= 1; kj.ct = ctb.toString('base64');
    fs.writeFileSync(path.join(bent, pr.keyName), JSON.stringify(kj));
    await assert.rejects(() => ed.lockOpen(top, { ...good, path: path.dirname(bent) }), (x) => x.code === 'lock-wrong', 'a damaged key file');
    ed.lockNext.clear();
    const okr = await ed.lockOpen(top, good);
    assert.deepStrictEqual([okr.open, okr.via], [true, 'file']);
    const op = ed.cardsList(top);
    assert.strictEqual(op.cards.length, 1); assert.strictEqual(op.cards[0].text, SECRET); assert.deepStrictEqual(op.folders.map((f) => f.id), [sub]);
    const rec = ed.index.file(attFile().id);
    assert.ok((await collect(ed.readPlain(rec, 0, rec.size - 1))).equals(attData), 'the attachment of a locked card is readable when open');
    ok('opening: wrong password / Secret Key / drive / damaged key file refused, delay after a wrong try; right ones bring everything back');

    // 4. closing the drive closes every topic; the key file can be given as the file itself; the Secret Key can be remembered (inside the sealed vault)
    await reopen();
    assert.deepStrictEqual([ed.cardsList(top).lock.open, ed.cardsList(top).cards.length], [false, 0], 'a locked drive keeps no topic open');
    await ed.lockOpen(top, { ...good, path: kfile, remember: true });
    assert.strictEqual(ed.cardsList(top).cards.length, 1);
    assert.ok(!fs.readFileSync(path.join(D.dataDir, 'vault.bin')).includes(Buffer.from(pr.secretKey)), 'the remembered Secret Key is inside the sealed vault');
    await reopen();
    await ed.lockOpen(top, { path: flash, password: 'lock password one' });
    assert.strictEqual(ed.cardsList(top).cards.length, 1, 'remembered Secret Key');
    await ed.lockClose(top);
    await ed.lockOpen(top, { path: flash, password: 'lock password one', remember: false });
    await ed.lockClose(top);
    await assert.rejects(() => ed.lockOpen(top, { path: flash, password: 'lock password one' }), (x) => x.code === 'lock-need-sk', 'forgotten again');
    ok('drive lock closes all topics; key file as a file or a drive; remembered Secret Key lives in the sealed vault and can be forgotten');

    // 5. auto close: flash pulled out (4 checks), idle time, settings
    await ed.lockOpen(top, good);
    fs.renameSync(kfile, kfile + '.gone');
    for (let i = 0; i < 3; i++) { await ed.lockTick(); assert.ok(ed.index.isOpen(top), 'a few misses are not enough (a USB hiccup)'); }
    await ed.lockTick(); assert.ok(!ed.index.isOpen(top)); assert.deepStrictEqual([ed.status().locks.note.id, ed.status().locks.note.reason], [top, 'flash']);
    fs.renameSync(kfile + '.gone', kfile);
    await ed.lockOpen(top, good);
    await ed.lockCfgSet({ watch: false }); fs.renameSync(kfile, kfile + '.gone');
    await ed.lockTick(); await ed.lockTick(); await ed.lockTick(); assert.ok(ed.index.isOpen(top), 'flash watching can be switched off');
    fs.renameSync(kfile + '.gone', kfile); await ed.lockCfgSet({ watch: true });
    ed.now = () => Date.now() + 31 * 60000; await ed.lockTick(); // default idle time is 30 minutes (v71)
    assert.ok(!ed.index.isOpen(top)); assert.strictEqual(ed.status().locks.note.reason, 'idle');
    ed.now = () => Date.now();
    await ed.lockOpen(top, good); await ed.lockCfgSet({ idleMin: 0 });
    ed.now = () => Date.now() + 5 * 86400000; await ed.lockTick(); assert.ok(ed.index.isOpen(top), 'idle time "never"');
    ed.now = () => Date.now(); await ed.lockCfgSet({ idleMin: 10 }); ed.lockTouch();
    await assert.rejects(() => ed.lockCfgSet({ idleMin: -3 }), (x) => x.code === 'bad-value');
    assert.deepStrictEqual(ed.lockCfg(), { idleMin: 10, watch: true });
    // closing seals the latest changes first: nothing written while it was open is lost
    const c3 = (await ed.cardSave({ folder: sub, text: 'نوشته شد وقتی باز بود' })).card;
    await ed.lockClose(top); await ed.flush(); await reopen();
    await ed.lockOpen(top, good);
    assert.ok(ed.cardsList(sub).cards.some((c) => c.id === c3.id), 'a change made while open is in the sealed topic');
    // another computer saved a new index: the topic that is open stays open
    await ed.flush(); await ed.reload();
    assert.ok(ed.index.isOpen(top) && ed.cardsList(sub).cards.some((c) => c.id === c3.id), 'reload keeps the open topic');
    ok('auto close: flash pulled out, idle time, settings in the vault; changes made while open are sealed on close; reload keeps an open topic open');

    // 6. recovery code, re-keying (the old key file and the old paper stop working)
    await ed.lockClose(top);
    await assert.rejects(() => ed.lockOpen(top, { recovery: 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA' }), (x) => x.code === 'lock-wrong'); ed.lockNext.clear();
    assert.strictEqual((await ed.lockOpen(top, { recovery: pr.recovery })).via, 'recovery');
    fs.renameSync(kfile, kfile + '.gone'); await ed.lockTick(); await ed.lockTick(); assert.ok(ed.index.isOpen(top), 'opened with the paper: no flash to watch');
    fs.renameSync(kfile + '.gone', kfile);
    const pr2 = await ed.lockPrepare(top, 'lock password two', { legacy: true });
    assert.strictEqual(pr2.rekey, true);
    await ed.lockKeyfileSave(pr2.pending, flash); await ed.lockCommit(pr2.pending, pr2.recovery);
    assert.strictEqual(ed.cardsList(top).cards.length, 1);
    await ed.lockClose(top);
    await assert.rejects(() => ed.lockOpen(top, { path: flash2, password: 'lock password one', secretKey: pr.secretKey }), (x) => x.code === 'lock-nokey', 'the old key file (second flash) is dead');
    await assert.rejects(() => ed.lockOpen(top, { recovery: pr.recovery }), (x) => x.code === 'lock-wrong', 'the old paper is dead'); ed.lockNext.clear();
    await ed.lockOpen(top, { path: flash, password: 'lock password two', secretKey: pr2.secretKey });
    assert.strictEqual(ed.cardsList(top).cards.length, 1);
    await ed.lockClose(top); await ed.lockOpen(top, { recovery: pr2.recovery });
    ok('recovery code opens without a flash; re-keying kills the old key file, the old password and the old paper');

    // 7. HTTP
    const tok = crypto.randomBytes(24).toString('hex');
    const srv = createServer({ engine: ed, token: tok, port: 0, onQuit() {} });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const prt = srv.address().port;
    const call = (method, p, body) => new Promise((resolve, reject) => {
      const data = body ? Buffer.from(JSON.stringify(body)) : null;
      const rq = http.request({ host: '127.0.0.1', port: prt, method, path: p, headers: { host: `127.0.0.1:${prt}`, 'x-hd-token': tok, ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}) } }, (res) => {
        const parts = []; res.on('data', (c) => parts.push(c)); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') }));
      });
      rq.on('error', reject); if (data) rq.write(data); rq.end();
    });
    ed.extraDriveRoots = [flash];
    const dr = (await call('GET', '/api/lock/drives')).json.drives;
    assert.ok(dr.some((d) => d.path === flash && d.ready === true));
    assert.strictEqual((await call('POST', '/api/lock/close', { folder: top })).json.locks.open.length, 0);
    const bad = await call('POST', '/api/lock/open', { folder: top, path: flash, password: 'nope nope nope nope', secretKey: pr2.secretKey });
    assert.deepStrictEqual([bad.status, bad.json.error], [403, 'lock-wrong']);
    ed.lockNext.clear();
    assert.strictEqual((await call('POST', '/api/lock/open', { folder: top, path: flash, password: 'lock password two', secretKey: pr2.secretKey })).json.via, 'file');
    assert.ok(!/"(key|prefix|parts|pf|blob|rec)"/.test(JSON.stringify((await call('GET', '/api/cards?folder=' + top)).json)), 'no keys in the answer');
    assert.strictEqual((await call('POST', '/api/lock/touch', {})).status, 200);
    assert.strictEqual((await call('GET', '/api/state')).json.locks.open[0], top);
    srv.close();
    ok('http: drives list, open / close / touch, errors are 403 with a code, no keys in the answers');

    // 8. taking the lock away, deleting an open locked topic, locked topic of a second kind (nested folders inside stay together)
    await ed.lockRemove(top);
    assert.strictEqual(ed.index.d.locks[top], undefined);
    await reopen();
    assert.strictEqual(ed.cardsList(top).cards.length, 1, 'no lock any more: it opens by itself');
    const t2 = (await ed.mkdir('root', 'دوم')).id; await ed.cardSave({ folder: t2, text: 'دومی' });
    const p2 = await ed.lockPrepare(t2, 'lock password three', { legacy: true }); await ed.lockKeyfileSave(p2.pending, flash2); await ed.lockCommit(p2.pending, p2.recovery);
    await ed.remove([{ kind: 'folder', id: t2 }]);
    assert.ok(!ed.index.d.locks[t2] && !ed.index.lockKeys.has(t2) && !ed.index.d.folders[t2], 'an open locked topic can be deleted');
    await reopen();
    assert.ok(!Object.keys(ed.index.d.locks).length);
    await ed.shutdown();
    ok('lock removed for good; an open locked topic can be deleted; no lock records left behind');
  }

  // ---- v92.5: a new drive opens with the password alone; an old drive can drop its Secret Key
  {
    const pwd = 'only a password here';
    const pcA = path.join(tmp, 'pc925a'); const storeA = path.join(tmp, 'store925a');
    const a = mk(pcA);
    const made = await a.setupLocal(storeA, pwd);
    assert.ok(!made.newSecretKey && made.secretKey === false, 'no Secret Key is made by default');
    assert.ok(!fs.existsSync(path.join(pcA, 'secret.key')));
    await a.lock(); a.nextTry = 0;
    await assert.rejects(a.unlock('some wrong password!'), (x) => x.code === 'wrong-password'); a.nextTry = 0;
    await a.unlock(pwd);
    assert.strictEqual(a.state(), 'ready');
    const b = mk(path.join(tmp, 'pc925b'));
    await b.setupLocal(storeA, pwd); // a second computer: the password is enough
    assert.strictEqual(b.state(), 'ready');
    // an old drive made with a Secret Key drops it
    const pcC = path.join(tmp, 'pc925c'); const storeC = path.join(tmp, 'store925c');
    const c = mk(pcC);
    const mc = await c.setupLocal(storeC, pwd, { useSecretKey: true });
    assert.strictEqual(mc.secretKey, true);
    const stale = mk(path.join(tmp, 'pc925stale'));
    await stale.setupLocal(storeC, pwd, { secretKey: mc.newSecretKey });
    await c.changePassword(pwd, pwd, undefined, undefined, true);
    assert.strictEqual(c.status().secretKey, false);
    assert.ok(!fs.existsSync(path.join(pcC, 'secret.key')), 'the Secret Key file is removed');
    await c.lock(); c.nextTry = 0;
    await c.unlock(pwd);
    assert.strictEqual(c.state(), 'ready');
    const d = mk(path.join(tmp, 'pc925d'));
    await d.setupLocal(storeC, pwd); // a new computer needs no key any more
    assert.strictEqual(d.state(), 'ready');
    await stale.lock(); stale.nextTry = 0; // the computer that still had the old key is told to type the password once more, then follows
    await assert.rejects(stale.unlock(pwd), (x) => x.code === 'password-changed'); stale.nextTry = 0;
    await stale.unlock(pwd, pwd);
    assert.strictEqual(stale.state(), 'ready');
    for (const x of [a, b, c, d, stale]) await x.shutdown();
    ok('v92.5: a new drive needs only the password (also on a second computer); an old drive can drop its Secret Key and other computers follow');
  }

  // ---- v92.5: a locked topic = key file + lock password (no Secret Key, no recovery code); remembered once
  {
    const D = await makeDrive('locks925');
    const ed = D.eng;
    const flash = path.join(tmp, 'flash925'); fs.mkdirSync(flash);
    const LP = 'lock password 925!';
    const top = (await ed.mkdir('root', 'private925')).id;
    await ed.cardSave({ folder: top, text: 'secret card text 925' });
    const pr = await ed.lockPrepare(top, LP);
    assert.ok(!pr.secretKey && !pr.recovery, 'no Secret Key and no recovery code are made');
    await ed.lockKeyfileSave(pr.pending, flash);
    const kfName = fs.readdirSync(path.join(flash, 'HadiDrive')).find((n) => /\.hdlock$/.test(n));
    const kf = JSON.parse(fs.readFileSync(path.join(flash, 'HadiDrive', kfName), 'utf8'));
    assert.strictEqual(C.parseSalt(Buffer.from(kf.salt, 'base64')).flags, 0, 'the key file has no Secret Key in it');
    await ed.lockCommit(pr.pending); // nothing to type again
    assert.ok(ed.index.d.locks[top] && !ed.index.d.locks[top].rec, 'no recovery wrap in the index');
    await ed.lockClose(top);
    assert.ok(!ed.index.isOpen(top));
    await assert.rejects(() => ed.lockOpen(top, { path: flash, password: 'wrong wrong wrong!' }), (x) => x.code === 'lock-wrong'); ed.lockNext.clear();
    await assert.rejects(() => ed.lockOpen(top, { path: flash }), (x) => x.code === 'lock-wrong'); ed.lockNext.clear(); // no password typed, none remembered yet
    await assert.rejects(() => ed.lockOpen(top, { recovery: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH' }), (x) => x.code === 'lock-wrong'); ed.lockNext.clear(); // there is no recovery code for this topic
    await ed.lockOpen(top, { path: flash, password: LP, remember: true });
    assert.ok(ed.index.isOpen(top));
    assert.strictEqual(ed.lockPub(top).pw, true, 'the password is remembered');
    assert.ok(!fs.readFileSync(path.join(D.dataDir, 'vault.bin')).includes(Buffer.from(LP)), 'the remembered password is inside the sealed vault');
    await ed.lockClose(top);
    await ed.lockOpen(top, { path: flash }); // the flash alone opens it now
    assert.ok(ed.index.isOpen(top));
    await ed.lockClose(top);
    await ed.lockOpen(top, { path: flash, password: LP, remember: false }); // forgotten again
    await ed.lockClose(top);
    assert.strictEqual(ed.lockPub(top).pw, false);
    await assert.rejects(() => ed.lockOpen(top, { path: flash }), (x) => x.code === 'lock-wrong'); ed.lockNext.clear();
    await ed.lockOpen(top, { path: flash, password: LP, remember: true });
    await ed.lockClose(top);
    // a remembered password that stops fitting (the key file was replaced by a new key) is dropped by itself
    await ed.lockOpen(top, { path: flash });
    const pr2 = await ed.lockPrepare(top, 'another lock password!');
    await ed.lockKeyfileSave(pr2.pending, flash); await ed.lockCommit(pr2.pending);
    assert.strictEqual(ed.lockPub(top).pw, false, 're-keying forgets the remembered password');
    await ed.lockClose(top);
    await assert.rejects(() => ed.lockOpen(top, { path: flash, password: LP }), (x) => x.code === 'lock-wrong'); ed.lockNext.clear();
    await ed.lockOpen(top, { path: flash, password: 'another lock password!' });
    assert.ok(ed.index.isOpen(top));
    await ed.shutdown();
    ok('v92.5: topic lock = key file + password only; no Secret Key, no recovery code; remembered once; re-key forgets it; old locks still work');
  }

  await e.shutdown(); await e2.shutdown(); server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\nall ${passed} groups passed`);
})().catch((err) => { console.error('\nFAILED:', err); process.exit(1); });
