'use strict';
// v91.3: manual cookie export/import. The person picks a Space and a list of sites, gets one encrypted file, and
// brings it to another computer to be logged in there right away, without waiting for the automatic pCloud sync
// (sync.js) or depending on it working. This does NOT touch the automatic cookie sync; it is a separate, on-demand
// copy for "I need this login moved right now".
// No master password: like the portable passwords file (passwords.js, MAGIC3), the file is AES-256-GCM encrypted
// with a key derived from a secret built into HadiBrowser itself, so any HadiBrowser opens it with no typing, but a
// program that only has the file (not HadiBrowser's source) cannot read it. This only protects the FILE at rest;
// treat it like a password file; it is real, live login sessions, so keep it private and delete it once moved.
const crypto = require('crypto');
const fs = require('fs');

const MAGIC = 'HADICK1';
const SECRET = 'HadiBrowser/portable-cookies/v91.3/9e2b7a44-6f31-4ad0-8a7a-9c1f5e6d2b90';
const KDF = { N: 16384, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const portableKey = (salt) => crypto.scryptSync(SECRET, salt, 32, KDF);

// "google.com" from a cookie's domain (".google.com" or "accounts.google.com" alike)
const siteOf = (domain) => String(domain || '').replace(/^\./, '').trim().toLowerCase();

// v91.5: group cookie domains into the "site" a person actually means by a site name. Google alone sets cookies
// on several exact domains (".google.com", "accounts.google.com", "myaccount.google.com", ...); without this, each
// one is a separate, confusing checklist entry and it is easy to tick the wrong one and leave the real sign-in
// cookie behind. Not a full public-suffix-list — just the common two-part country-code suffixes, good enough for a
// checklist of sites, same spirit as the rest of this file (a practical helper, not a legal-grade implementation).
const SECOND_LEVEL = new Set([
  'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'me.uk', 'co.ir', 'ac.ir', 'gov.ir', 'co.jp', 'ne.jp', 'or.jp', 'co.kr',
  'co.in', 'co.nz', 'com.au', 'net.au', 'org.au', 'co.za', 'com.br', 'com.tr', 'com.cn', 'net.cn', 'org.cn',
  'com.mx', 'com.sa', 'com.eg'
]);
function registrableDomain(domain) {
  const h = siteOf(domain);
  const parts = h.split('.').filter(Boolean);
  if (parts.length <= 2) return h;
  const lastTwo = parts.slice(-2).join('.');
  return SECOND_LEVEL.has(lastTwo) && parts.length >= 3 ? parts.slice(-3).join('.') : lastTwo;
}

// does a cookie's domain belong to one of the chosen sites (exact, or any sub-domain of it)?
function matches(domain, sites) {
  const d = siteOf(domain);
  if (!d) return false;
  return sites.some((s) => d === s || d.endsWith('.' + s));
}

// keep only the fields needed to recreate the cookie (same shape collectCookies()/the sync "cookies" category use)
function pick(list, sites) {
  return (Array.isArray(list) ? list : [])
    .filter((c) => c && matches(c.domain, sites))
    .map((c) => ({
      name: c.name, value: c.value, domain: c.domain, hostOnly: c.hostOnly, path: c.path,
      secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, session: c.session, expirationDate: c.expirationDate
    }));
}

function buildFile(filePath, { appVersion, spaceName, sites, cookies }) {
  const salt = crypto.randomBytes(16);
  const k = portableKey(salt);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const payload = JSON.stringify({
    spaceName: String(spaceName || ''),
    sites: Array.isArray(sites) ? sites : [],
    cookies: Array.isArray(cookies) ? cookies : [],
    date: Date.now(),
    appVersion: String(appVersion || '')
  });
  const enc = Buffer.concat([c.update(payload, 'utf8'), c.final()]);
  k.fill(0);
  const body = JSON.stringify({
    format: MAGIC,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: c.getAuthTag().toString('base64'),
    data: enc.toString('base64')
  });
  fs.writeFileSync(filePath + '.tmp', body, 'utf8');
  fs.renameSync(filePath + '.tmp', filePath);
}

function readFile(filePath) {
  let f;
  try {
    f = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return { ok: false, error: 'فایل خوانده نشد' };
  }
  if (!f || f.format !== MAGIC) return { ok: false, error: 'این فایل کوکی HadiBrowser نیست' };
  try {
    const k = portableKey(Buffer.from(f.salt, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(f.iv, 'base64'));
    d.setAuthTag(Buffer.from(f.tag, 'base64'));
    const raw = Buffer.concat([d.update(Buffer.from(f.data, 'base64')), d.final()]).toString('utf8');
    k.fill(0);
    const j = JSON.parse(raw);
    return {
      ok: true,
      spaceName: String(j.spaceName || ''),
      sites: Array.isArray(j.sites) ? j.sites.map(String) : [],
      cookies: Array.isArray(j.cookies) ? j.cookies : [],
      date: j.date || 0,
      appVersion: String(j.appVersion || '')
    };
  } catch {
    return { ok: false, error: 'فایل کوکی خراب است (یا با نسخهٔ دیگری از HadiBrowser ساخته شده)' };
  }
}

// v91.4: merge decision for import — should the cookie ALREADY in the destination win over the one from the file?
// There is no "last changed" timestamp on a cookie, so this is a best-effort guess from what a cookie does carry:
//   - no existing cookie at all -> nothing to keep, the file's cookie always goes in
//   - both are session-only (no expiry) -> cannot tell which is newer; keep the destination's (a session cookie
//     there means someone is using that login right now on this computer)
//   - one is session-only and the other persists (has an expiry) -> the persisting one is the more complete login
//     (a fresh sign-in is what sets the long expiry), so it wins, whichever side it is on
//   - both persist -> whichever expires further in the future is the newer sign-in; it wins
function existingWins(existing, incoming) {
  if (!existing) return false;
  const eSession = !!existing.session, iSession = !!incoming.session;
  if (eSession && iSession) return true;
  if (eSession !== iSession) return eSession ? false : true; // the persisting side wins, no matter which it is
  return (existing.expirationDate || 0) > (incoming.expirationDate || 0);
}

module.exports = { siteOf, matches, pick, buildFile, readFile, existingWins, registrableDomain };
