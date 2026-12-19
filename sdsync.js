'use strict';
// v91.6: speed dials are ONE list shared by every computer (before: one list per computer, { byDevice: { id: { name, t, apps } } }).
// Pure helpers (no Electron), so they can be tested: tools/test-sdsync.js. `clean(list)` = main.js sdCleanApps, `key(url)` = main.js sdKey.
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// the tiles inside a sync file: the new shape { apps: [...] }, or the old per-computer shape (all computers' tiles together, same site once)
function appsOf(d, clean, key) {
  const x = obj(d);
  if (Array.isArray(x.apps)) return clean(x.apps);
  const by = obj(x.byDevice);
  const seen = new Set();
  const out = [];
  // the newest list first, so its order is the one that is kept
  const lists = Object.values(by).filter((e) => e && typeof e === 'object').sort((a, b) => (b.t || 0) - (a.t || 0));
  for (const e of lists) {
    for (const a of clean(e.apps)) {
      const k = key(a.url);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(a);
    }
  }
  return out;
}
const valid = (d) => !!d && typeof d === 'object' && (Array.isArray(d.apps) || (d.byDevice && typeof d.byDevice === 'object' && !Array.isArray(d.byDevice)));

// both sides changed since the last sync: this computer's tiles in their order, then the tiles only the other computer has
function merge(l, r, clean, key) {
  const mine = appsOf(l, clean, key);
  const have = new Set(mine.map((a) => key(a.url)));
  const extra = appsOf(r, clean, key).filter((a) => !have.has(key(a.url)));
  return { apps: [...mine, ...extra] };
}
// v91.7: with the base (what both sides agreed on last time) a tile deleted on one side is deleted on the other too
function merge3(base, l, r, clean, key) {
  const { list3 } = require('./merge3');
  const b = base ? appsOf(base, clean, key) : null;
  return { apps: list3(b, appsOf(l, clean, key), appsOf(r, clean, key), (a) => key(a.url)) };
}
module.exports = { appsOf, merge, merge3, valid };
