// v91.3: manual cookie export/import (cookieport.js) — domain matching, filtering, and the encrypted file round trip
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ck = require('../cookieport.js');

(async () => {
  // 1) site matching: exact domain and any sub-domain of it, "." leading dot ignored, other sites untouched
  assert.ok(ck.matches('google.com', ['google.com']));
  assert.ok(ck.matches('.google.com', ['google.com']));
  assert.ok(ck.matches('accounts.google.com', ['google.com']));
  assert.ok(!ck.matches('notgoogle.com', ['google.com']));
  assert.ok(!ck.matches('google.com.evil.com', ['google.com']));
  assert.ok(!ck.matches('example.com', ['google.com']));
  console.log('ok  site matching: exact + sub-domains only, no look-alikes');

  // 2) siteOf() normalizes a cookie's domain to a plain site name
  assert.strictEqual(ck.siteOf('.Google.com'), 'google.com');
  assert.strictEqual(ck.siteOf('accounts.google.com'), 'accounts.google.com');
  console.log('ok  siteOf() strips the leading dot and lower-cases');

  // 3) pick() keeps only cookies of the chosen sites, and only the fields needed to recreate them
  const all = [
    { name: 'SID', value: 'TOPSECRET-SESSION-TOKEN-AAAA', domain: '.google.com', hostOnly: false, path: '/', secure: true, httpOnly: true, sameSite: 'no_restriction', session: false, expirationDate: 1234, extra: 'should be dropped' },
    { name: '_ga', value: 'TOPSECRET-SESSION-TOKEN-BBBB', domain: 'www.google.com', hostOnly: true, path: '/', secure: true, httpOnly: false, session: false, expirationDate: 5555 },
    { name: 'x', value: 'TOPSECRET-SESSION-TOKEN-CCCC', domain: 'example.com', hostOnly: true, path: '/', secure: true, httpOnly: true, session: false }
  ];
  const picked = ck.pick(all, ['google.com']);
  assert.strictEqual(picked.length, 2);
  assert.ok(picked.every((c) => !('extra' in c)));
  assert.strictEqual(picked[0].name, 'SID');
  console.log('ok  pick(): only the chosen sites\' cookies, only the portable fields');

  // 4) encrypted round trip: build a file, read it back, same spaceName / sites / cookies
  const tmp = path.join(os.tmpdir(), 'hb-cookieport-test-' + Date.now() + '.hbck');
  ck.buildFile(tmp, { appVersion: '91.3.0', spaceName: 'Global', sites: ['google.com'], cookies: picked });
  const r1 = ck.readFile(tmp);
  assert.ok(r1.ok);
  assert.strictEqual(r1.spaceName, 'Global');
  assert.deepStrictEqual(r1.sites, ['google.com']);
  assert.strictEqual(r1.cookies.length, 2);
  assert.strictEqual(r1.appVersion, '91.3.0');
  assert.ok(r1.date > 0);
  console.log('ok  encrypted file: write then read back gives the same Space / sites / cookies');

  // 5) a file is not plain text on disk (no cookie name/value visible in the raw bytes)
  const raw = fs.readFileSync(tmp, 'utf8');
  assert.ok(!raw.includes('SID') && !raw.includes('TOPSECRET-SESSION-TOKEN-AAAA'));
  console.log('ok  the cookie values are not readable in the file itself');

  // 6) tampering with the ciphertext is caught (GCM auth tag), not silently accepted
  const body = JSON.parse(raw);
  const bad = Buffer.from(body.data, 'base64');
  bad[0] ^= 0xff;
  body.data = bad.toString('base64');
  const tamperPath = tmp + '.bad';
  fs.writeFileSync(tamperPath, JSON.stringify(body));
  const r2 = ck.readFile(tamperPath);
  assert.strictEqual(r2.ok, false);
  console.log('ok  a tampered file is refused, not silently decrypted');

  // 7) a file that is not HadiBrowser's format at all is refused, not crashed on
  const otherPath = tmp + '.other';
  fs.writeFileSync(otherPath, JSON.stringify({ format: 'SOMETHING_ELSE' }));
  assert.strictEqual(ck.readFile(otherPath).ok, false);
  assert.strictEqual(ck.readFile(path.join(os.tmpdir(), 'does-not-exist-' + Date.now() + '.hbck')).ok, false);
  console.log('ok  a foreign or missing file is refused, not crashed on');

  for (const p of [tmp, tamperPath, otherPath]) { try { fs.unlinkSync(p); } catch { /* ignore */ } }

  // 8) merge decision (v91.4): no cookie in the destination yet -> nothing to keep, the file's cookie always goes in
  assert.strictEqual(ck.existingWins(undefined, { session: true }), false);
  // both session-only (no way to tell which is newer) -> keep the destination's, it is in active use right now
  assert.strictEqual(ck.existingWins({ session: true }, { session: true }), true);
  // destination persists (has signed in for real), file's cookie is only session-scoped -> destination wins
  assert.strictEqual(ck.existingWins({ session: false, expirationDate: 1000 }, { session: true }), true);
  // destination is only session-scoped, file's cookie persists -> the file (the more complete sign-in) wins
  assert.strictEqual(ck.existingWins({ session: true }, { session: false, expirationDate: 1000 }), false);
  // both persist: whichever expires further in the future is the newer sign-in and wins
  assert.strictEqual(ck.existingWins({ session: false, expirationDate: 2000 }, { session: false, expirationDate: 1000 }), true);
  assert.strictEqual(ck.existingWins({ session: false, expirationDate: 1000 }, { session: false, expirationDate: 2000 }), false);
  console.log('ok  existingWins(): merge keeps whichever side is the newer sign-in');

  // 9) registrableDomain() groups Google's several exact cookie domains under one site (v91.5)
  assert.strictEqual(ck.registrableDomain('.google.com'), 'google.com');
  assert.strictEqual(ck.registrableDomain('accounts.google.com'), 'google.com');
  assert.strictEqual(ck.registrableDomain('myaccount.google.com'), 'google.com');
  assert.strictEqual(ck.registrableDomain('example.com'), 'example.com');
  assert.strictEqual(ck.registrableDomain('mail.example.co.uk'), 'example.co.uk'); // a two-part country suffix stays whole
  assert.strictEqual(ck.registrableDomain('localhost'), 'localhost');
  console.log('ok  registrableDomain(): groups a site\'s several cookie domains, keeps co.uk-style suffixes whole');

  // 10) ticking the registrable domain as the "site" still matches every one of its exact cookie domains (pick())
  const googleFamily = [
    { name: 'SID', value: 'a', domain: '.google.com', hostOnly: false, path: '/', secure: true, httpOnly: true, session: false, expirationDate: 1 },
    { name: 'LSID', value: 'b', domain: 'accounts.google.com', hostOnly: true, path: '/', secure: true, httpOnly: true, session: false, expirationDate: 1 },
    { name: 'OTHER', value: 'c', domain: 'notgoogle.com', hostOnly: true, path: '/', secure: true, httpOnly: true, session: false, expirationDate: 1 }
  ];
  const pickedGoogle = ck.pick(googleFamily, [ck.registrableDomain('accounts.google.com')]);
  assert.strictEqual(pickedGoogle.length, 2);
  assert.deepStrictEqual(pickedGoogle.map((c) => c.name).sort(), ['LSID', 'SID']);
  console.log('ok  ticking one grouped site exports every exact cookie domain under it, nothing else');

  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
