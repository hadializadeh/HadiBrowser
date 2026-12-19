// v92: HadiPlayer play statistics = events, merged by union (no computer named, nothing counted twice, nothing lost)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const a = src.indexOf('const PLAY_EV_RE');
const b = src.indexOf('function loadPlays()');
const c = src.indexOf('function mergePlays');
const d = src.indexOf('function addPlay');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(src.slice(a, b) + '\n' + src.slice(c, d) + '\nthis.normPlays = normPlays; this.mergePlays = mergePlays; this.playsView = playsView;', ctx);
const { normPlays, mergePlays, playsView } = ctx;
const total = (x) => Object.values(x.s).reduce((t, s) => t + Object.values(s.e).reduce((u, l) => u + l.length, 0), 0);

// old files (per computer counters) -> events; same on every computer
const v1A = { songs: { x: { n: 'X', a: 'A', m: { '1405-09': { PCA: 5, PCB: 3 }, old: { PCA: 10 } } } } };
const v1B = { songs: { x: { n: 'X', a: 'A', m: { '1405-09': { PCA: 4, PCC: 2 } } } } };
const A = normPlays(v1A), B = normPlays(v1B);
assert.strictEqual(total(A), 18);
const M = mergePlays(A, B); // PCA 5 (max), PCB 3, PCC 2, old 10
assert.strictEqual(total(M), 20);
assert.deepStrictEqual(mergePlays(B, A), M, 'merge is commutative');
assert.deepStrictEqual(mergePlays(M, M), M, 'merge is idempotent');
assert.deepStrictEqual(normPlays(M), M, 'normalizing the new format changes nothing');

// new plays on two computers
const p1 = normPlays({ s: { x: { n: 'X', a: '', e: { '1405-09': ['k1a', 'k1b'] } } } });
const p2 = normPlays({ s: { x: { n: '', a: 'A', e: { '1405-09': ['k2a'] } } } });
const m = mergePlays(p1, p2);
assert.strictEqual(m.s.x.e['1405-09'].length, 3);
assert.strictEqual(m.s.x.n, 'X'); assert.strictEqual(m.s.x.a, 'A');
assert.strictEqual(mergePlays(m, p1).s.x.e['1405-09'].length, 3, 'taking an old copy again adds nothing');
assert.strictEqual(playsView(m).songs.x.m['1405-09'].all, 3);

// rubbish is dropped
assert.strictEqual(total(normPlays({ s: { x: { e: { bad: ['a'], '1405-09': ['a b', 5, 'ok'] } } } })), 1);
assert.strictEqual(total(normPlays(null)), 0);
console.log('test-plays ok');
