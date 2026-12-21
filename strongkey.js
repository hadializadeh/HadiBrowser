'use strict';
// The key for the browser sync, made from the password the user types (no Secret Key).
// Same recipe as Hadi Drive (hadidrive/src/crypto.js): scrypt (128 MB, about half a second per guess).
// salt as stored: 16 random bytes + log2(N) + a flags byte (always 0).
const crypto = require('crypto');

const LOGN = 17;

const makeSalt = (logN = LOGN) => Buffer.concat([crypto.randomBytes(16), Buffer.from([logN, 0])]);
function parseSalt(buf) {
  if (buf.length >= 18) return { salt: buf.subarray(0, 16), logN: buf[16], flags: buf[17] };
  return { salt: buf.subarray(0, 16), logN: 15, flags: 0 };
}
const scryptAsync = (pw, salt, logN) => new Promise((resolve, reject) => {
  const N = 1 << logN;
  crypto.scrypt(pw, salt, 32, { N, r: 8, p: 1, maxmem: 160 * N * 8 + 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
});
async function derive(password, saltBuf) {
  const si = parseSalt(saltBuf);
  if (si.logN < 14 || si.logN > 20) throw Object.assign(new Error('تنظیم کلید معتبر نیست'), { code: 'bad-cost' }); // the cost is read from a file somebody else may have changed
  return scryptAsync(Buffer.from(String(password).normalize('NFKC'), 'utf8'), si.salt, si.logN);
}
// a new password: 12+ characters, nothing trivial
function checkPassword(p) {
  p = String(p || '');
  if (p.length < 12) return 'پسورد باید حداقل ۱۲ حرف باشد (یک جملهٔ بلند بهتر از یک کلمهٔ پیچیده است)';
  if (/^\d+$/.test(p) || /^(.)\1+$/.test(p) || new Set(p.toLowerCase()).size < 5) return 'این پسورد خیلی ساده است';
  return '';
}
module.exports = { LOGN, makeSalt, parseSalt, derive, checkPassword };
