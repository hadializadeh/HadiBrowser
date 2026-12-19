// v89: Spaces and their cookies are matched by NAME between computers (the ids are random on every computer)
const assert = require('assert');
const K = require('../spacekeys.js');
const ck = (name, value, domain = '.claude.ai', exp = 2e9) => ({ name, value, domain, hostOnly: false, path: '/', secure: true, httpOnly: true, expirationDate: exp });

// 1. the same Space, two computers, two ids: both write the same key
const pa = [{ id: 'pA1', name: 'Claude' }];
const pb = [{ id: 'pB2', name: ' claude ' }];
const fromA = K.canonCookies({ default: [ck('g', '1', '.google.com')], pA1: [ck('sessionKey', 'sk-A')] }, pa);
assert.deepStrictEqual(Object.keys(fromA).sort(), ['default', 'n:claude']);
assert.deepStrictEqual(K.targets('n:claude', pb), ['pB2']);
assert.deepStrictEqual(K.targets('default', pb), [null]);
assert.deepStrictEqual(K.targets('pA1', pb), []); // an old-style id that does not exist here: nothing (as before)
console.log('ok  the login made in "Claude" at home goes to the Space "Claude" here, whatever the ids are');

// 2. two Spaces with the same name on one computer (left over from the old sync): both get the login, and what they have is united
const dup = [{ id: 'pB2', name: 'Claude' }, { id: 'pA1', name: 'Claude' }];
assert.deepStrictEqual(K.targets('n:claude', dup).sort(), ['pA1', 'pB2']);
const u = K.canonCookies({ pA1: [ck('sessionKey', 'sk-A', '.claude.ai', 2e9)], pB2: [ck('x', '1'), ck('sessionKey', 'old', '.claude.ai', 1e9)] }, dup);
assert.strictEqual(u['n:claude'].length, 2);
assert.strictEqual(u['n:claude'].find((c) => c.name === 'sessionKey').value, 'sk-A'); // the longer-living one
console.log('ok  duplicate Spaces with one name: united, the longer-living cookie wins');

// 3. an old file (keys are ids of the writer): ids known here are translated; unknown ones are kept, not lost
const old = K.canonCookies({ pB2: [ck('a', '1')], pZZ: [ck('b', '2')] }, pb);
assert.ok(old['n:claude'] && old.pZZ);
console.log('ok  old files (id keys) still read; unknown ids are kept');

// 4. merge keeps both sides, the other computer's cookie wins only when it lives longer
const m = K.mergeLists([ck('s', 'remote', '.x.com', 5)], [ck('s', 'local', '.x.com', 5)]);
assert.strictEqual(m[0].value, 'local');
assert.strictEqual(K.mergeLists([ck('s', 'remote', '.x.com', 9)], [ck('s', 'local', '.x.com', 5)])[0].value, 'remote');
console.log('ok  merge');

// 5. Space lists: same name = same Space, no duplicate; rules follow the local id
const local = [{ id: 'pB2', name: 'Claude' }, { id: 'pC3', name: 'Work' }];
const remote = { profiles: [{ id: 'pA1', name: 'claude' }, { id: 'pC3', name: 'Work' }, { id: 'pN9', name: 'New' }], profileSites: [{ domain: 'claude.ai', mode: 'last', profiles: ['pA1'], last: 'pA1' }] };
const r = K.reidSpaces(remote, local);
assert.deepStrictEqual(r.profiles.map((p) => p.id), ['pB2', 'pC3', 'pN9']);
assert.deepStrictEqual(r.profileSites[0].profiles, ['pB2']);
assert.strictEqual(r.profileSites[0].last, 'pB2');
assert.deepStrictEqual(K.reidSpaces(r, local), r); // doing it twice changes nothing
// a genuinely second Space with the same name stays a second Space
const two = K.reidSpaces({ profiles: [{ id: 'pA1', name: 'Claude' }, { id: 'pA2', name: 'Claude' }], profileSites: [] }, [{ id: 'pB2', name: 'Claude' }]);
assert.deepStrictEqual(two.profiles.map((p) => p.id), ['pB2', 'pA2']);
console.log('ok  Space lists: same name is the same Space (no duplicates), rules renamed, repeatable');
// 6. v91.9: a fixed sync key per Space; renaming the title keeps the link, a deleted key never comes back
const A = [{ id: 'pA1', name: 'Claude', sk: 'n:claude' }];        // computer A: an old Space, key frozen from its name
const B = [{ id: 'pB2', name: 'Claude' }];                         // computer B: same Space, not migrated yet (key derived from the name)
assert.strictEqual(K.skOf(B[0]), 'n:claude');
B[0].sk = K.skOf(B[0]);
A[0].name = 'My Claude (renamed)';                                  // renamed on A: the key stays
assert.strictEqual(K.skOf(A[0]), 'n:claude');
assert.deepStrictEqual(K.reidSpaces({ profiles: A, profileSites: [] }, B).profiles.map((p) => p.id), ['pB2']); // still the same Space on B
assert.deepStrictEqual(K.targets('n:claude', A), ['pA1']);          // cookies follow the key, not the title
assert.ok(K.canonCookies({ pA1: [ck('a', '1')] }, A)['n:claude']);
const nk = K.newSk();
assert.ok(/^k:[0-9a-f]{10}$/.test(nk) && nk !== K.newSk());
const withNew = [{ id: 'pN1', name: 'Same title', sk: nk }];
assert.deepStrictEqual(K.targets(nk, withNew), ['pN1']);
assert.ok(K.canonCookies({ pN1: [ck('a', '1')] }, withNew)[nk]);
// deleted keys: union, newest time kept, junk ignored
const dl = K.mergeDeleted([{ sk: 'n:old', t: 5 }, { sk: 'bad' }, null], [{ sk: 'n:old', t: 9 }, { sk: nk, t: 1 }]);
assert.deepStrictEqual(dl.map((x) => [x.sk, x.t]).sort(), [['n:old', 9], [nk, 1]].sort());
// a new Space with the same TITLE as a deleted one has another key, so it is not affected by the tombstone
const dead = new Set(dl.map((x) => x.sk));
assert.ok(dead.has(K.skOf({ name: 'Old' })) && !dead.has(K.skOf({ name: 'Old', sk: K.newSk() })));
console.log('ok  fixed Space key: rename keeps the link, new keys are unique, deleted keys are remembered');
console.log('all passed');
