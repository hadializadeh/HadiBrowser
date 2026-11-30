'use strict';
// Backup container: gzip(JSON), optionally encrypted with a password (scrypt + AES-256-GCM).
const crypto = require('crypto');
const zlib = require('zlib');

// scrypt cost for new files (128 MB of memory, well under a second); older files use Node's default (N = 16384)
const KDF = { N: 131072, r: 8, p: 1 };
const kdfKey = (password, salt, k) => crypto.scryptSync(password, salt, 32, { N: k.N, r: k.r, p: k.p, maxmem: 512 * 1024 * 1024 });

function pack(obj, password) {
  const raw = zlib.gzipSync(Buffer.from(JSON.stringify(obj), 'utf8'));
  if (!password) return JSON.stringify({ format: 'HadiBackup', v: 1, enc: false, data: raw.toString('base64') });
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = kdfKey(password, salt, KDF);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(raw), c.final()]);
  return JSON.stringify({
    format: 'HadiBackup', v: 2, enc: true, kdf: KDF,
    salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'),
    data: data.toString('base64')
  });
}

// throws Error with message NOT_BACKUP | NEED_PASSWORD | BAD_PASSWORD
function unpack(text, password) {
  let f;
  try {
    f = JSON.parse(text);
  } catch {
    throw new Error('NOT_BACKUP');
  }
  if (!f || f.format !== 'HadiBackup' || typeof f.data !== 'string') throw new Error('NOT_BACKUP');
  let raw = Buffer.from(f.data, 'base64');
  if (f.enc) {
    if (!password) throw new Error('NEED_PASSWORD');
    try {
      const key = kdfKey(password, Buffer.from(f.salt, 'base64'), f.kdf || { N: 16384, r: 8, p: 1 });
      const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(f.iv, 'base64'));
      d.setAuthTag(Buffer.from(f.tag, 'base64'));
      raw = Buffer.concat([d.update(raw), d.final()]);
    } catch {
      throw new Error('BAD_PASSWORD');
    }
  }
  try {
    return JSON.parse(zlib.gunzipSync(raw).toString('utf8'));
  } catch {
    throw new Error('NOT_BACKUP');
  }
}

module.exports = { pack, unpack };
