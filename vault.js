'use strict';
// Files that hold browsing information (history, downloads list, open tabs) are stored encrypted:
// AES-256-GCM with a random 256-bit key. The key itself is protected by Windows (safeStorage / DPAPI,
// bound to this Windows account) and kept in <userData>/vault.key. Files written by older versions
// (plain JSON) are still read, and are converted the next time they are saved.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAGIC = 'HADIVAULT1:';
let dir = '';
let ss = null; // electron safeStorage
let key = null;

function init(userDataDir, safeStorage) {
  dir = userDataDir;
  ss = safeStorage;
  key = null;
  loadKey();
}

function loadKey() {
  if (key) return key;
  try {
    if (!ss || !ss.isEncryptionAvailable()) return null;
  } catch {
    return null;
  }
  const f = path.join(dir, 'vault.key');
  try {
    if (fs.existsSync(f)) {
      const k = Buffer.from(ss.decryptString(Buffer.from(fs.readFileSync(f, 'utf8'), 'base64')), 'base64');
      if (k.length === 32) return (key = k);
      throw new Error('bad key length');
    }
  } catch {
    // unreadable (another Windows account, damaged file): keep it aside and start with a new key.
    // Only history / downloads list / open tabs are lost; logins are not stored with this key.
    try {
      fs.renameSync(f, f + '.bad-' + Date.now());
    } catch {
      /* ignore */
    }
  }
  try {
    const k = crypto.randomBytes(32);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(f, ss.encryptString(k.toString('base64')).toString('base64'));
    return (key = k);
  } catch {
    return null;
  }
}

const active = () => !!loadKey();

function seal(text) {
  const k = loadKey();
  if (!k) return text;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return MAGIC + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}

// -> plain text, or null when the file is encrypted and can not be opened
function open(text) {
  if (typeof text !== 'string' || !text.startsWith(MAGIC)) return text;
  const k = loadKey();
  if (!k) return null;
  try {
    const raw = Buffer.from(text.slice(MAGIC.length), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', k, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

// { text, plain } text = file content (null if missing / unreadable), plain = it was an unencrypted file
function readText(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return { text: null, plain: false };
  }
  return { text: open(raw), plain: !raw.startsWith(MAGIC) };
}

function writeText(file, text) {
  fs.writeFileSync(file + '.tmp', seal(text));
  fs.renameSync(file + '.tmp', file);
}

module.exports = { init, active, seal, open, readText, writeText };
