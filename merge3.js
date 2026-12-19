'use strict';
// v91.7: three-way merge with DELETIONS. `base` = what this computer and the cloud agreed on at the last sync (sync.js keeps a sealed copy per part),
// `l` = this computer now, `r` = the other computer now. An item that is in base but gone from one side was DELETED there (not "never had it").
//   - deleted on one side, unchanged on the other   -> gone
//   - deleted on one side, edited on the other      -> kept (an edit is never silently lost)
//   - added / unchanged                              -> kept; both edited -> `pick(l, r)` (default: this computer)
// Without a base (first merge after the upgrade) it falls back to a plain union: nothing is deleted on a guess.
// Safety valve: if one side "deleted" almost everything (a part that was read half-empty), deletions are ignored and the result is the union.
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
const same = (a, b) => stable(a) === stable(b);
const MASS_MIN = 20, MASS_FRAC = 0.6;

// lists of items with a key. base === undefined/null: no base known.
function list3(base, l, r, key, pick) {
  l = arr(l); r = arr(r);
  const hasBase = Array.isArray(base);
  const idx = (list) => { const m = new Map(); for (const x of list) { const k = key(x); if (k !== undefined && k !== '' && !m.has(k)) m.set(k, x); } return m; };
  const L = idx(l), R = idx(r), B = hasBase ? idx(base) : new Map();
  // how many items would be dropped as deletions?
  let del = 0;
  if (hasBase) for (const [k, b] of B) { const inL = L.has(k), inR = R.has(k); if ((!inL && inR && same(R.get(k), b)) || (!inR && inL && same(L.get(k), b))) del++; }
  const trust = hasBase && !(del >= MASS_MIN && del > B.size * MASS_FRAC);
  const out = [];
  const seen = new Set();
  const take = (k) => {
    seen.add(k);
    const inL = L.has(k), inR = R.has(k), inB = B.has(k);
    const lv = L.get(k), rv = R.get(k), bv = B.get(k);
    if (inL && inR) {
      if (same(lv, rv)) return lv;
      if (trust && inB) { if (same(lv, bv)) return rv; if (same(rv, bv)) return lv; }
      return pick ? pick(lv, rv) : lv;
    }
    if (inL) return trust && inB && same(lv, bv) ? undefined : lv; // gone on the other side
    return trust && inB && same(rv, bv) ? undefined : rv; // gone on this side
  };
  for (const x of l) { const k = key(x); if (k === undefined || k === '') { out.push(x); continue; } if (seen.has(k)) continue; const v = take(k); if (v !== undefined) out.push(v); }
  for (const x of r) { const k = key(x); if (k === undefined || k === '') { if (!l.some((y) => same(y, x))) out.push(x); continue; } if (seen.has(k)) continue; const v = take(k); if (v !== undefined) out.push(v); }
  return out;
}

// objects used as maps { key: value } (or a settings object: every field is its own "item")
function map3(base, l, r, pick) {
  l = obj(l); r = obj(r);
  const hasBase = base && typeof base === 'object' && !Array.isArray(base);
  const B = hasBase ? base : {};
  const keys = [...new Set([...Object.keys(l), ...Object.keys(r)])];
  const out = {};
  for (const k of keys) {
    const inL = k in l, inR = k in r, inB = k in B;
    if (inL && inR) {
      if (same(l[k], r[k])) out[k] = l[k];
      else if (hasBase && inB && same(l[k], B[k])) out[k] = r[k];
      else if (hasBase && inB && same(r[k], B[k])) out[k] = l[k];
      else out[k] = pick ? pick(l[k], r[k]) : l[k];
    } else if (inL) { if (!(hasBase && inB && same(l[k], B[k]))) out[k] = l[k]; }
    else if (!(hasBase && inB && same(r[k], B[k]))) out[k] = r[k];
  }
  return out;
}
module.exports = { list3, map3, same, stable };
