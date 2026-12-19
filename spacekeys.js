'use strict';
// v89: a Space gets a random id on every computer (p + hex), so the SAME Space made on two computers has two different ids.
// Cookies used to travel under that id: the login made at home landed in the other computer's second, same-named Space and the
// Space you really use there stayed logged out. Now Spaces are matched by NAME between computers:
//   - cookies travel under the key 'default' or 'n:<name>'; every local Space with that name gets them
//   - when a Space list comes from another computer, an entry with another id but the same name is that same Space (not a new one)
const sArr = (v) => (Array.isArray(v) ? v : []);
const sObj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

const norm = (n) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();
const sameName = (a, b) => norm(a) === norm(b);
const keyOfName = (name) => 'n:' + norm(name);
// v91.9: a Space has a fixed sync key `sk` (the title `name` can be renamed freely). Spaces made before v91.9 get 'n:<name at that time>' —
// the same on every computer, so two computers that upgrade on their own still agree. New Spaces get a random 'k:<hex>'.
const newSk = () => 'k:' + require('crypto').randomBytes(5).toString('hex');
const skOf = (p) => (p && typeof p.sk === 'string' && /^[nk]:.+/.test(p.sk) ? p.sk : keyOfName(p && p.name));
const isKey = (k) => /^[nk]:/.test(String(k));
// the deleted Spaces: [{ sk, t }] — a key stays here for ever, so the Space can never come back from another computer
function mergeDeleted(...lists) {
  const m = new Map();
  for (const l of lists) for (const x of sArr(l)) if (x && typeof x.sk === 'string' && isKey(x.sk)) { const o = m.get(x.sk); if (!o || (x.t || 0) > (o.t || 0)) m.set(x.sk, { sk: x.sk, t: Number(x.t) || 0 }); }
  return [...m.values()].slice(-500);
}

// the key a cookie list is stored under, for this computer's Spaces: 'default' | 'n:<name>' | (unknown old-style id: unchanged)
function canonKey(key, profiles) {
  if (key === 'default' || isKey(key)) return key;
  const p = sArr(profiles).find((x) => x && x.id === key);
  return p ? skOf(p) : key;
}
// the local Space ids (null = the general space) that a key stands for
function targets(key, profiles) {
  if (key === 'default') return [null];
  const list = sArr(profiles).filter((p) => p && typeof p.name === 'string');
  if (isKey(key)) return list.filter((p) => skOf(p) === key).map((p) => p.id);
  return list.some((p) => p.id === key) ? [key] : [];
}
const cookieKey = (c) => [c.name, String(c.domain || '').replace(/^\./, ''), c.path || '/'].join('|');
// the same cookie from two places: the one that lives longer wins; a tie goes to the LAST list given
function mergeLists(...lists) {
  const map = new Map();
  for (const l of lists) {
    for (const c of sArr(l)) {
      const k = cookieKey(c);
      const o = map.get(k);
      if (!o || (c.expirationDate || 0) >= (o.expirationDate || 0)) map.set(k, c);
    }
  }
  return [...map.values()];
}
// { id | 'default' | 'n:name': [cookies] } -> { 'default' | 'n:name' | unknown: [cookies] }  (Spaces with the same name become one list)
function canonCookies(d, profiles) {
  const out = {};
  for (const [key, list] of Object.entries(sObj(d))) {
    const k = canonKey(key, profiles);
    out[k] = out[k] ? mergeLists(out[k], list) : sArr(list);
  }
  return out;
}

// Space list of another computer -> the same list with ids/names matched to the local Spaces (by id first, then by the sync key `sk`).
// profileSites rules (which Space opens a site) are renamed the same way.
function reidSpaces(d, localProfiles) {
  const local = sArr(localProfiles);
  const rem = sArr(d && d.profiles).filter((p) => p && typeof p === 'object');
  const map = new Map();
  const taken = new Set();
  for (const rp of rem) if (local.some((x) => x.id === rp.id)) { map.set(rp.id, rp.id); taken.add(rp.id); }
  for (const rp of rem) {
    if (map.has(rp.id)) continue;
    const l = local.find((x) => !taken.has(x.id) && skOf(x) === skOf(rp));
    if (l) { map.set(rp.id, l.id); taken.add(l.id); }
  }
  const fix = (id) => (map.has(id) ? map.get(id) : id);
  return {
    ...d,
    profiles: rem.map((p) => ({ ...p, id: fix(p.id), sk: skOf(p) })),
    profileSites: sArr(d && d.profileSites).map((r) => (r && typeof r === 'object' ? { ...r, profiles: [...new Set(sArr(r.profiles).map(fix))], last: r.last ? fix(r.last) : r.last } : r))
  };
}

module.exports = { newSk, skOf, isKey, mergeDeleted, norm, sameName, keyOfName, canonKey, targets, mergeLists, canonCookies, reidSpaces };
