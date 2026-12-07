'use strict';
// v57: the key for the browser sync, made from a password the user types (+ an optional Secret Key).
// Same recipe as Hadi Drive (hadidrive/src/crypto.js): scrypt (128 MB, about half a second per guess), then HKDF with the Secret Key.
// salt as stored: 16 random bytes + log2(N) + flags (bit 0 = a Secret Key is mixed in).
const crypto = require('crypto');

const LOGN = 17;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const makeSalt = (logN = LOGN, flags = 0) => Buffer.concat([crypto.randomBytes(16), Buffer.from([logN, flags])]);
function parseSalt(buf) {
  if (buf.length >= 18) return { salt: buf.subarray(0, 16), logN: buf[16], flags: buf[17] };
  return { salt: buf.subarray(0, 16), logN: 15, flags: 0 };
}
function newSecretKey() {
  const raw = crypto.randomBytes(16);
  let bits = 0, val = 0, out = '';
  for (const b of raw) {
    val = (val << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out.slice(0, 26).match(/.{1,4}/g).join('-');
}
function secretKeyBytes(text) {
  const clean = String(text || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  if (clean.length !== 26) throw Object.assign(new Error('Secret Key درست نیست (۲۶ حرف و عدد)'), { code: 'bad-secret-key' });
  let bits = 0, val = 0;
  const out = [];
  for (const ch of clean) {
    val = (val << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out.slice(0, 16));
}
const scryptAsync = (pw, salt, logN) => new Promise((resolve, reject) => {
  const N = 1 << logN;
  crypto.scrypt(pw, salt, 32, { N, r: 8, p: 1, maxmem: 160 * N * 8 + 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
});
async function derive(password, saltBuf, secretKey) {
  const si = parseSalt(saltBuf);
  if (si.logN < 14 || si.logN > 20) throw Object.assign(new Error('تنظیم کلید معتبر نیست'), { code: 'bad-cost' }); // the cost is read from a file somebody else may have changed
  const k = await scryptAsync(Buffer.from(String(password).normalize('NFKC'), 'utf8'), si.salt, si.logN);
  if (!(si.flags & 1)) return k;
  if (!secretKey) throw Object.assign(new Error('این همگام‌سازی Secret Key دارد؛ آن را هم وارد کن'), { code: 'need-secret-key' });
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.concat([k, secretKeyBytes(secretKey)]), si.salt, 'HadiSync/key+secretkey', 32));
}
// a new password: 12+ characters, nothing trivial
function checkPassword(p) {
  p = String(p || '');
  if (p.length < 12) return 'پسورد باید حداقل ۱۲ حرف باشد (یک جملهٔ بلند بهتر از یک کلمهٔ پیچیده است)';
  if (/^\d+$/.test(p) || /^(.)\1+$/.test(p) || new Set(p.toLowerCase()).size < 5) return 'این پسورد خیلی ساده است';
  return '';
}
module.exports = { LOGN, makeSalt, parseSalt, newSecretKey, secretKeyBytes, derive, checkPassword };
