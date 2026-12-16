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

// the key a cookie list is stored under, for this computer's Spaces: 'default' | 'n:<name>' | (unknown old-style id: unchanged)
function canonKey(key, profiles) {
  if (key === 'default' || /^n:/.test(String(key))) return key;
  const p = sArr(profiles).find((x) => x && x.id === key);
  return p ? keyOfName(p.name) : key;
}
// the local Space ids (null = the general space) that a key stands for
function targets(key, profiles) {
  if (key === 'default') return [null];
  const list = sArr(profiles).filter((p) => p && typeof p.name === 'string');
  if (/^n:/.test(String(key))) return list.filter((p) => keyOfName(p.name) === key).map((p) => p.id);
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

// Space list of another computer -> the same list with ids/names matched to the local Spaces (by id first, then by name).
// profileSites rules (which Space opens a site) are renamed the same way.
function reidSpaces(d, localProfiles) {
  const local = sArr(localProfiles);
  const rem = sArr(d && d.profiles).filter((p) => p && typeof p === 'object');
  const map = new Map();
  const taken = new Set();
  for (const rp of rem) if (local.some((x) => x.id === rp.id)) { map.set(rp.id, rp.id); taken.add(rp.id); }
  for (const rp of rem) {
    if (map.has(rp.id)) continue;
    const l = local.find((x) => !taken.has(x.id) && sameName(x.name, rp.name));
    if (l) { map.set(rp.id, l.id); taken.add(l.id); }
  }
  const fix = (id) => (map.has(id) ? map.get(id) : id);
  return {
    ...d,
    profiles: rem.map((p) => ({ ...p, id: fix(p.id) })),
    profileSites: sArr(d && d.profileSites).map((r) => (r && typeof r === 'object' ? { ...r, profiles: [...new Set(sArr(r.profiles).map(fix))], last: r.last ? fix(r.last) : r.last } : r))
  };
}

module.exports = { norm, sameName, keyOfName, canonKey, targets, mergeLists, canonCookies, reidSpaces };
