// v91.10: synced deletions of history (history.js purges): matching, merge of purge lists, and that they win over the safety valve of merge3
const assert = require('assert');
const H = require('../history.js');
const M3 = require('../merge3.js');

const D = 86400000;
const now = Date.now();
const row = (url, time, ps, extra) => ({ url, title: '', time, profile: ps ? 'p1' : null, ps, ...extra });
const rows = [
  row('https://a.com/1', now - 10 * D, ''), row('https://www.a.com/2', now - 2 * D, ''), row('https://a.com/3', now - 1000, ''),
  row('https://a.com/w', now - 2 * D, 'n:work'), row('https://b.com/1', now - 2 * D, '')
];

// 1. clear everything up to t: a visit made after t survives
const all = { t: now - 500 };
assert.deepStrictEqual(H.applyPurges(rows.concat([row('https://c.com/', now, '')]), [all]).map((r) => r.url), ['https://c.com/']);
// 2. 'today' / 'week' = a range
const week = { t: now, from: now - 7 * D };
assert.deepStrictEqual(H.applyPurges(rows, [week]).map((r) => r.url), ['https://a.com/1']);
// 3. one site in one Space (the broom): www. ignored, other Spaces and other sites stay
const sweep = { t: now, host: 'a.com', ps: '' };
assert.deepStrictEqual(H.applyPurges(rows, [sweep]).map((r) => r.url), ['https://a.com/w', 'https://b.com/1']);
// 4. one row
const one = { t: rows[1].time, from: rows[1].time, url: rows[1].url, ps: '' };
assert.strictEqual(H.applyPurges(rows, [one]).length, rows.length - 1);
// 5. rows that carry no ps (an old file) are matched by the Space id of the computer that did the purge
assert.strictEqual(H.applyPurges([{ url: 'https://a.com/x', time: now - D, profile: 'pX' }], [{ t: now, host: 'a.com', ps: 'n:work', pid: 'pX' }]).length, 0);
assert.strictEqual(H.applyPurges([{ url: 'https://a.com/x', time: now - D, profile: 'pY' }], [{ t: now, host: 'a.com', ps: 'n:work', pid: 'pX' }]).length, 1);
console.log('ok  purge matching: clear / range / site in a Space / one row / old rows without a Space key');

// 6. purge lists: union, repeatable, junk ignored, old ones dropped, capped
const m = H.mergePurges([all, week, null, { t: 'x' }, { host: 5 }], [week, sweep]);
assert.strictEqual(m.length, 3);
assert.deepStrictEqual(H.mergePurges(m, m), m);
assert.strictEqual(H.mergePurges([{ t: now - 400 * D }]).length, 0);
assert.strictEqual(H.mergePurges(Array.from({ length: 500 }, (_, i) => ({ t: now - i * 1000 }))).length, 300);
console.log('ok  purge list: union, repeatable, junk / too old dropped, capped');

// 7. a whole-history clear on one computer is NOT undone by the safety valve of merge3 (it ignores mass deletions of rows by itself)
const key = (i) => i.ps + '|' + i.time + '|' + i.url;
const base = Array.from({ length: 100 }, (_, i) => row('https://s.com/' + i, now - (i + 5) * D, ''));
const pick = (x) => x;
const mergedRows = M3.list3(base, [], base, key, pick); // the computer that cleared holds nothing, the other still holds all
assert.strictEqual(mergedRows.length, 100, 'precondition: the valve brought every row back');
const out = H.applyPurges(mergedRows, H.mergePurges([{ t: now }]));
assert.strictEqual(out.length, 0);
// ...but a visit made on the other computer AFTER the clear survives
const later = mergedRows.concat([row('https://s.com/new', now + 5000, '')]);
assert.deepStrictEqual(H.applyPurges(later, [{ t: now }]).map((r) => r.url), ['https://s.com/new']);
console.log('ok  mass clear wins over the safety valve; later visits survive');
console.log('all passed');
