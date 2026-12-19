'use strict';
// v91.7: two computers end up IDENTICAL, deletions included (three-way merge with a base kept by sync.js)
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const B = path.join(__dirname, '..') + '/';
const M3 = require(B + 'merge3.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd3-'));
function pc(name, items) {
  delete require.cache[require.resolve(B + 'sync.js')];
  const sync = require(B + 'sync.js');
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ud3-'));
  const box = { items, key: null };
  const norm = (d) => (d && Array.isArray(d.items) ? d.items : []);
  sync.init({ userData: ud, getCfg: () => ({ enabled: true, dir, deviceId: name, deviceName: name, interval: 10, cats: {} }),
    cats: { marks: { label: 'marks', get: async () => ({ items: box.items.slice() }), apply: async (d) => { box.items = norm(d).slice(); }, valid: (d) => d && Array.isArray(d.items),
      merge: (l, r) => ({ items: [...new Set([...norm(l), ...norm(r)])] }),
      merge3: (b, l, r) => ({ items: M3.list3(b ? norm(b) : null, norm(l), norm(r), (x) => x, undefined) }) } },
    loadKey: () => box.key, storeKey: (k) => { box.key = k; } });
  return { sync, box };
}
const both = async (a, b) => { await a.sync.run('manual'); await b.sync.run('manual'); await a.sync.run('manual'); await b.sync.run('manual'); };
(async () => {
  const A = pc('A', ['x', 'y', 'z']);
  const r = await A.sync.setPassword('correct horse battery staple', true);
  await A.sync.run('manual');
  const Bc = pc('B', ['old']);
  await Bc.sync.joinPassword('correct horse battery staple', r.secretKey);
  await both(A, Bc);
  assert.deepStrictEqual([...A.box.items].sort(), [...Bc.box.items].sort());
  console.log('ok  first contact: both computers hold the same list:', A.box.items.join(','));

  // only A deletes -> B gets the deletion (receive path)
  A.box.items = A.box.items.filter((x) => x !== 'x');
  await both(A, Bc);
  assert.ok(!Bc.box.items.includes('x') && !A.box.items.includes('x'));
  console.log('ok  deleted on one computer: gone on the other');

  // both change between two syncs: A deletes y, B adds n  -> y gone, n everywhere (before v91.7 y came back)
  A.box.items = A.box.items.filter((x) => x !== 'y');
  Bc.box.items = [...Bc.box.items, 'n'];
  await both(A, Bc);
  assert.deepStrictEqual([...A.box.items].sort(), [...Bc.box.items].sort());
  assert.ok(!A.box.items.includes('y') && A.box.items.includes('n'), A.box.items.join(','));
  console.log('ok  both changed in the same window (A deleted, B added): deletion kept, addition kept, identical:', A.box.items.join(','));
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
