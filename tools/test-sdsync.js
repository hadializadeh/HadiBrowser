'use strict';
// v91.6: the shared speed dial list (sdsync.js)
const assert = require('assert');
const sd = require('../sdsync');
const key = (u) => String(u).replace(/\/+$/, '').toLowerCase();
const clean = (l) => (Array.isArray(l) ? l : []).filter((a) => a && a.name && a.url).map((a) => ({ name: a.name, url: a.url }));
const ok = (m) => console.log('ok  ' + m);

const A = { apps: [{ name: 'A1', url: 'https://a.com' }, { name: 'S', url: 'https://s.com' }] };
const B = { apps: [{ name: 'B1', url: 'https://b.com' }, { name: 'S2', url: 'https://S.com/' }] };
const m = sd.merge(A, B, clean, key);
assert.deepStrictEqual(m.apps.map((a) => a.name), ['A1', 'S', 'B1']);
ok('merge: my order first, then only the tiles the other side has (same site once)');

const old = { byDevice: { h: { name: 'home', t: 5, apps: [{ name: 'H', url: 'https://h.com' }, { name: 'X', url: 'https://x.com' }] }, w: { name: 'work', t: 9, apps: [{ name: 'W', url: 'https://w.com' }, { name: 'X2', url: 'https://X.com' }] } } };
assert.deepStrictEqual(sd.appsOf(old, clean, key).map((a) => a.name), ['W', 'X2', 'H']);
ok('old per-computer file: every computer\'s tiles together, newest list first, same site once');

assert.ok(sd.valid(A) && sd.valid(old) && !sd.valid({}) && !sd.valid(null) && !sd.valid({ byDevice: [] }));
ok('valid: new and old shape accepted, junk refused');
assert.deepStrictEqual(sd.merge(old, A, clean, key).apps.map((a) => a.name), ['W', 'X2', 'H', 'A1', 'S']);
ok('an old file merged with a new one (the upgrade moment)');
const base = { apps: [{ name: 'A1', url: 'https://a.com' }, { name: 'D', url: 'https://d.com' }] };
const m3 = sd.merge3(base, { apps: [{ name: 'A1', url: 'https://a.com' }] }, { apps: [{ name: 'A1', url: 'https://a.com' }, { name: 'D', url: 'https://d.com' }, { name: 'N', url: 'https://n.com' }] }, clean, key);
assert.deepStrictEqual(m3.apps.map((a) => a.name), ['A1', 'N']);
ok('merge3: a tile deleted here is gone, a tile added there arrives');
console.log('all passed');
