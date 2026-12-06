'use strict';
// Hadi Drive - encryption.
//
//  password --scrypt(salt)--> master key (32 bytes)
//  master --HKDF--> index key  (encrypts the index: names, folders, the per-file keys)
//  master --HKDF--> vault key  (encrypts the local vault: Telegram session, api id/hash)
//  every file gets its own random 32-byte key (kept only inside the encrypted index)
//
// File container (what Telegram stores): a row of frames. Frame i = AES-256-GCM(plaintext chunk i) + 16-byte tag.
//   nonce  = noncePrefix(4 bytes, random per file) || frameIndex (8 bytes, big endian)
//   aad    = "HDF1" || frameIndex || lastFlag      (reordering / truncating frames is detected)
// Every frame is independent, so any byte range of a file can be decrypted without the rest (video seeking).
const crypto = require('crypto');
const randomBytes = (n) => crypto.randomBytes(n);

const FRAME = 64 * 1024; // plaintext bytes per frame
const TAG = 16;
const FRAME_ENC = FRAME + TAG;
// scrypt, memory-hard: N = 2^17 needs 128 MB and about half a second per guess, so guessing passwords offline is very expensive.
// The cost is stored with the salt (byte 16 = log2 N), so a drive made with other settings still opens.
const LOGN = 17;
const KDF = { N: 1 << LOGN, r: 8, p: 1 };

// "salt" as stored: 16 random bytes + logN + flags (bit 0 = a Secret Key is mixed in). Old drives have 16 bytes (logN 15, no flags).
function makeSalt(logN = LOGN, flags = 0) {
  return Buffer.concat([randomBytes(16), Buffer.from([logN, flags])]);
}
function parseSalt(buf) {
  if (buf.length >= 18) return { salt: buf.subarray(0, 16), logN: buf[16], flags: buf[17], raw: buf };
  return { salt: buf.subarray(0, 16), logN: 15, flags: 0, raw: buf };
}

// Secret Key: 128 random bits, shown once, never uploaded. It is mixed into the key, so even a very weak password
// cannot be guessed from the copy of the data that sits in the cloud / Telegram.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function newSecretKey() {
  const raw = randomBytes(16);
  let bits = 0, val = 0, out = '';
  for (const b of raw) {
    val = (val << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out.slice(0, 26).match(/.{1,4}/g).join('-'); // 26 letters/digits
}
function secretKeyBytes(text) {
  const clean = String(text || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  if (clean.length !== 26) throw new Error('bad-secret-key');
  let bits = 0, val = 0;
  const out = [];
  for (const ch of clean) {
    val = (val << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out.slice(0, 16));
}

// v68: the recovery code of a locked topic: 160 random bits written on paper (32 letters/digits in 8 groups of 4).
// It is random and long, so it needs no slow KDF: a plain HKDF makes the key that wraps the topic key.
function b32(raw) {
  let bits = 0, val = 0, out = '';
  for (const b of raw) {
    val = ((val << 8) | b) & 0xffff; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function newRecoveryCode() {
  return b32(randomBytes(20)).match(/.{1,4}/g).join('-');
}
function recoveryBytes(text) {
  const clean = String(text || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  if (clean.length !== 32) throw new Error('bad-recovery');
  let bits = 0, val = 0;
  const out = [];
  for (const ch of clean) {
    val = ((val << 5) | B32.indexOf(ch)) & 0xffff; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out.slice(0, 20));
}
const recoveryKey = (text) => Buffer.from(crypto.hkdfSync('sha256', recoveryBytes(text), Buffer.alloc(0), 'HadiDrive/lock-recovery', 32));

function scryptAsync(pw, salt, logN) {
  return new Promise((resolve, reject) => {
    const N = 1 << logN;
    crypto.scrypt(pw, salt, 32, { N, r: 8, p: 1, maxmem: 160 * N * 8 + 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}
// password (+ Secret Key) -> master key
async function deriveMaster(password, saltBuf, secretKey) {
  const si = parseSalt(saltBuf);
  const pw = Buffer.from(String(password).normalize('NFKC'), 'utf8');
  const k = await scryptAsync(pw, si.salt, si.logN);
  if (!(si.flags & 1)) return k;
  if (!secretKey) throw Object.assign(new Error('need-secret-key'), { code: 'need-secret-key' });
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.concat([k, secretKeyBytes(secretKey)]), si.salt, 'HadiDrive/master+secretkey', 32));
}
const sub = (master, label) => Buffer.from(crypto.hkdfSync('sha256', master, Buffer.alloc(0), 'HadiDrive/' + label, 32));

// small sealed blobs (index, vault): JSON(+gzip) -> AES-256-GCM.  format: "HDB1" | iv(12) | tag(16) | data
function seal(key, buf, aad) {
  const iv = randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) c.setAAD(Buffer.from(aad));
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([Buffer.from('HDB1'), iv, c.getAuthTag(), enc]);
}
function open(key, blob, aad) {
  if (blob.length < 32 || blob.subarray(0, 4).toString() !== 'HDB1') throw new Error('bad-format');
  const d = crypto.createDecipheriv('aes-256-gcm', key, blob.subarray(4, 16));
  d.setAuthTag(blob.subarray(16, 32));
  if (aad) d.setAAD(Buffer.from(aad));
  try {
    return Buffer.concat([d.update(blob.subarray(32)), d.final()]);
  } catch {
    throw new Error('wrong-password'); // GCM tag mismatch: wrong password or damaged data
  }
}

// ---- frames
function frameNonce(prefix, i) {
  const n = Buffer.alloc(12);
  prefix.copy(n, 0, 0, 4);
  n.writeBigUInt64BE(BigInt(i), 4);
  return n;
}
function frameAad(i, last) {
  const a = Buffer.alloc(13);
  a.write('HDF1', 0);
  a.writeBigUInt64BE(BigInt(i), 4);
  a[12] = last ? 1 : 0;
  return a;
}
const frameCount = (size) => Math.max(1, Math.ceil(size / FRAME)); // an empty file is one empty frame
const encryptedSize = (size) => size + frameCount(size) * TAG;

function encryptFrame(key, prefix, i, last, plain) {
  const c = crypto.createCipheriv('aes-256-gcm', key, frameNonce(prefix, i));
  c.setAAD(frameAad(i, last));
  const enc = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([enc, c.getAuthTag()]);
}
function decryptFrame(key, prefix, i, last, blob) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, frameNonce(prefix, i));
  d.setAAD(frameAad(i, last));
  d.setAuthTag(blob.subarray(blob.length - TAG));
  try {
    return Buffer.concat([d.update(blob.subarray(0, blob.length - TAG)), d.final()]);
  } catch {
    throw new Error('corrupt-frame-' + i);
  }
}

// Encrypt a stream of plaintext into frames. size must be known (it decides which frame is the last one).
// usage: const enc = new FrameEncryptor(key, prefix, size); for each chunk: out = enc.push(chunk); at the end: out = enc.end()
class FrameEncryptor {
  constructor(key, prefix, size) {
    this.key = key;
    this.prefix = prefix;
    this.total = frameCount(size);
    this.i = 0;
    this.buf = Buffer.alloc(0);
    this.size = size;
    this.seen = 0;
  }
  push(chunk) {
    this.seen += chunk.length;
    if (this.seen > this.size) throw new Error('size-mismatch');
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out = [];
    // keep the last (possibly full) frame back until we know it is the last one
    while (this.buf.length > FRAME) {
      out.push(encryptFrame(this.key, this.prefix, this.i, this.i === this.total - 1, this.buf.subarray(0, FRAME)));
      this.i++;
      this.buf = this.buf.subarray(FRAME);
    }
    return out.length ? Buffer.concat(out) : Buffer.alloc(0);
  }
  end() {
    if (this.seen !== this.size) throw new Error('size-mismatch');
    const last = encryptFrame(this.key, this.prefix, this.i, true, this.buf);
    this.i++;
    this.buf = Buffer.alloc(0);
    return last;
  }
}

// Which encrypted bytes are needed to give plaintext bytes [start, end] (inclusive) of a file of `size` bytes?
function planRange(size, start, end) {
  const first = Math.floor(start / FRAME);
  const last = Math.floor(end / FRAME);
  return { first, last, encStart: first * FRAME_ENC, encEnd: Math.min(encryptedSize(size), (last + 1) * FRAME_ENC) - 1 };
}
// decrypt the bytes planRange asked for (concatenated) and cut out exactly [start, end]
function decryptRange(key, prefix, size, start, end, enc) {
  const { first, last } = planRange(size, start, end);
  const total = frameCount(size);
  const out = [];
  let pos = 0;
  for (let i = first; i <= last; i++) {
    const plainLen = i === total - 1 ? size - i * FRAME : FRAME;
    const encLen = plainLen + TAG;
    out.push(decryptFrame(key, prefix, i, i === total - 1, enc.subarray(pos, pos + encLen)));
    pos += encLen;
  }
  const all = Buffer.concat(out);
  const skip = start - first * FRAME;
  return all.subarray(skip, skip + (end - start + 1));
}

module.exports = { newRecoveryCode, recoveryBytes, recoveryKey, FRAME, TAG, FRAME_ENC, KDF, LOGN, makeSalt, parseSalt, newSecretKey, secretKeyBytes, randomBytes, deriveMaster, sub, seal, open, FrameEncryptor, frameCount, encryptedSize, planRange, decryptRange, decryptFrame };
