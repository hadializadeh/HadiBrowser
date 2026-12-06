'use strict';
// The index: folders and files (names, sizes, per-file keys, where the parts live).
// It is the only place with real names. It is sealed with the password-derived key before it leaves the computer.
const zlib = require('zlib');
const crypto = require('crypto');
const C = require('./crypto');

const ROOT = 'root';
const newId = () => crypto.randomBytes(8).toString('hex');
const lockErr = (code, message) => Object.assign(new Error(message), { code });

class DriveIndex {
  constructor(data) {
    this.d = data || { v: 1, created: Date.now(), rev: 0, folders: {}, files: {} };
    if (!this.d.cards || typeof this.d.cards !== 'object') this.d.cards = {}; // v67: diary cards (old drives get an empty list)
    // v68: locked topics. d.locks[folderId] = { id, v, kid, rec, blob, created }: `blob` is the content of the topic (sub-topics, cards, files with their
    // keys) sealed with the topic's own key. While a topic is closed that content is NOT in d at all (only the stub folder is); while it is open it is
    // merged into d, and seal() takes it out again and re-seals it. The topic keys live only in lockKeys (memory), never in the index.
    if (!this.d.locks || typeof this.d.locks !== 'object') this.d.locks = {};
    this.lockKeys = new Map();
  }
  static empty() {
    return new DriveIndex();
  }
  static open(indexKey, blob) {
    const raw = C.open(indexKey, blob, 'index');
    const d = JSON.parse(zlib.gunzipSync(raw).toString('utf8'));
    if (!d || d.v !== 1 || typeof d.folders !== 'object' || typeof d.files !== 'object') throw new Error('bad-index');
    return new DriveIndex(d);
  }
  seal(indexKey) {
    this.d.rev = (this.d.rev || 0) + 1;
    return C.seal(indexKey, zlib.gzipSync(Buffer.from(JSON.stringify(this.sealedView()), 'utf8')), 'index');
  }
  // what is written: the index without the content of the open locked topics (that content goes into each topic's own sealed blob)
  sealedView() {
    const hide = { folders: new Set(), files: new Set(), cards: new Set() };
    for (const id of this.lockKeys.keys()) {
      if (!this.d.locks[id] || !this.d.folders[id]) continue;
      const sub = this.subtree(id);
      sub.folders.forEach((f) => hide.folders.add(f.id));
      sub.files.forEach((f) => hide.files.add(f.id));
      sub.cards.forEach((c) => hide.cards.add(c.id));
      this.refreshBlob(id, sub);
    }
    if (!hide.folders.size && !hide.files.size && !hide.cards.size) return this.d;
    const keep = (obj, set) => Object.fromEntries(Object.entries(obj).filter(([id]) => !set.has(id)));
    return { ...this.d, folders: keep(this.d.folders, hide.folders), files: keep(this.d.files, hide.files), cards: keep(this.d.cards, hide.cards) };
  }

  // ---- locked topics (v68)
  // the nearest folder (itself or an ancestor) that has a lock, or null
  lockOf(fid) {
    let cur = this.d.folders[fid];
    let guard = 0;
    while (cur && guard++ < 200) {
      if (this.d.locks[cur.id]) return cur.id;
      cur = this.d.folders[cur.parent];
    }
    return null;
  }
  // a lock in this folder or below it, or null
  lockIn(fid) {
    if (this.d.locks[fid] && this.d.folders[fid]) return fid;
    for (const f of Object.values(this.d.folders)) {
      if (f.parent === fid) { const r = this.lockIn(f.id); if (r) return r; }
    }
    return null;
  }
  closedLockIn(fid) {
    if (this.d.locks[fid] && this.d.folders[fid] && !this.lockKeys.has(fid)) return fid;
    for (const f of Object.values(this.d.folders)) {
      if (f.parent === fid) { const r = this.closedLockIn(f.id); if (r) return r; }
    }
    return null;
  }
  isOpen(id) {
    return this.lockKeys.has(id);
  }
  // nothing may be written into a topic that is closed (its stub is in the index, its content is not)
  needOpen(fid) {
    const l = this.lockOf(fid);
    if (l && !this.lockKeys.has(l)) throw lockErr('lock-closed', 'این تاپیک قفل است؛ اول بازش کن');
  }
  folderIds(fid) {
    const ids = new Set([fid]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of Object.values(this.d.folders)) if (!ids.has(f.id) && ids.has(f.parent)) { ids.add(f.id); grew = true; }
    }
    return ids;
  }
  // everything below the stub folder (not the stub itself)
  subtree(fid) {
    const ids = this.folderIds(fid);
    return {
      folders: Object.values(this.d.folders).filter((f) => ids.has(f.id) && f.id !== fid),
      files: Object.values(this.d.files).filter((f) => ids.has(f.parent)),
      cards: Object.values(this.d.cards).filter((c) => ids.has(c.folder))
    };
  }
  refreshBlob(id, sub) {
    const key = this.lockKeys.get(id);
    const s = sub || this.subtree(id);
    const plain = Buffer.from(JSON.stringify({ v: 1, folders: s.folders, files: s.files, cards: s.cards }), 'utf8');
    this.d.locks[id].blob = C.seal(key, zlib.gzipSync(plain), 'lock:' + id).toString('base64');
  }
  // open a closed topic: its content comes back into d (only in memory)
  openLock(id, key) {
    const L = this.d.locks[id];
    if (!L || !this.d.folders[id]) throw lockErr('not-locked', 'این تاپیک قفل ندارد');
    if (this.lockKeys.has(id)) return;
    let plain;
    try {
      plain = JSON.parse(zlib.gunzipSync(C.open(key, Buffer.from(L.blob || '', 'base64'), 'lock:' + id)).toString('utf8'));
    } catch {
      throw lockErr('lock-damaged', 'محتوای این تاپیک با این کلید باز نشد (کلید قدیمی است یا داده خراب شده)');
    }
    for (const f of plain.folders || []) this.d.folders[f.id] = f;
    for (const f of plain.files || []) this.d.files[f.id] = f;
    for (const c of plain.cards || []) this.d.cards[c.id] = c;
    this.lockKeys.set(id, Buffer.from(key));
  }
  // close it: the latest content is sealed into the blob first, then it leaves d and the key is wiped
  closeLock(id) {
    if (!this.lockKeys.has(id)) return false;
    if (this.d.locks[id] && this.d.folders[id]) {
      const sub = this.subtree(id);
      this.refreshBlob(id, sub);
      for (const f of sub.folders) delete this.d.folders[f.id];
      for (const f of sub.files) delete this.d.files[f.id];
      for (const c of sub.cards) delete this.d.cards[c.id];
    }
    this.lockKeys.get(id).fill(0);
    this.lockKeys.delete(id);
    return true;
  }
  closeAllLocks() {
    const n = [...this.lockKeys.keys()].filter((id) => this.closeLock(id)).length;
    for (const k of this.lockKeys.values()) k.fill(0);
    this.lockKeys.clear();
    return n;
  }
  // a freshly loaded index (another computer saved): the topics that are open here stay open
  adopt(old) {
    if (!old || !old.lockKeys) return;
    for (const [id, key] of old.lockKeys) {
      try { if (this.d.locks[id]) this.openLock(id, key); } catch { /* the topic was re-keyed elsewhere: it stays closed */ }
      key.fill(0);
    }
    old.lockKeys.clear();
  }
  setLock(id, rec, key) {
    if (!this.d.folders[id]) throw lockErr('not-found', 'تاپیک پیدا نشد');
    const old = this.lockKeys.get(id);
    if (old) old.fill(0);
    this.d.locks[id] = rec;
    this.lockKeys.set(id, Buffer.from(key));
    this.refreshBlob(id);
  }
  removeLock(id) {
    if (!this.lockKeys.has(id)) throw lockErr('lock-closed', 'اول تاپیک را باز کن');
    this.lockKeys.get(id).fill(0);
    this.lockKeys.delete(id);
    delete this.d.locks[id];
  }
  fpub(f) {
    const L = this.d.locks[f.id];
    return L ? { ...f, locked: true, open: this.lockKeys.has(f.id) } : { ...f };
  }
  cardCounts() {
    const m = new Map();
    for (const c of Object.values(this.d.cards)) if (!c.trash) m.set(c.folder, (m.get(c.folder) || 0) + 1);
    for (const f of Object.values(this.d.files)) if (!(f.card && this.d.cards[f.card])) m.set(f.parent, (m.get(f.parent) || 0) + 1);
    return m;
  }

  // ---- reading
  folder(id) {
    return id === ROOT ? { id: ROOT, name: '', parent: null } : this.d.folders[id] || null;
  }
  pathOf(id) {
    const out = [];
    let cur = this.folder(id);
    let guard = 0;
    while (cur && cur.id !== ROOT && guard++ < 200) {
      out.unshift({ id: cur.id, name: cur.name });
      cur = this.folder(cur.parent);
    }
    return [{ id: ROOT, name: '' }, ...out];
  }
  list(id) {
    const folders = Object.values(this.d.folders).filter((f) => f.parent === id);
    const files = Object.values(this.d.files).filter((f) => f.parent === id);
    return { folders: folders.map((f) => this.fpub(f)), files: files.map((f) => this.pub(f)) };
  }
  pub(f) {
    // never send keys to the page
    const { key, prefix, parts, pf, ...rest } = f; // eslint-disable-line no-unused-vars
    return rest;
  }
  file(id) {
    return this.d.files[id] || null;
  }
  tree() {
    return Object.values(this.d.folders).map((f) => ({ id: f.id, name: f.name, parent: f.parent, ...(f.color ? { color: f.color } : {}), ...(f.noFlip ? { noFlip: true } : {}), ...(this.d.locks[f.id] ? { locked: true, open: this.lockKeys.has(f.id) } : {}) }));
  }
  search(q, limit = 200) {
    const s = String(q || '').trim().toLowerCase();
    if (!s) return { folders: [], files: [] };
    const folders = Object.values(this.d.folders).filter((f) => f.name.toLowerCase().includes(s)).slice(0, limit);
    const files = Object.values(this.d.files).filter((f) => f.name.toLowerCase().includes(s)).slice(0, limit);
    return { folders: folders.map((f) => this.fpub(f)), files: files.map((f) => ({ ...this.pub(f), path: this.pathOf(f.parent).map((p) => p.name).filter(Boolean).join('/') })) };
  }
  stats() {
    const files = Object.values(this.d.files);
    return { files: files.length, folders: Object.keys(this.d.folders).length, bytes: files.reduce((a, f) => a + f.size, 0) };
  }

  // ---- names must be unique in a folder: "a.mp4" -> "a (2).mp4"
  clean(name) {
    return String(name || '').replace(/[\\/\0]/g, '_').replace(/[\x00-\x1f]/g, '').trim().slice(0, 200);
  }
  uniqueName(parent, name, exceptId) {
    const base = this.clean(name) || 'بدون نام';
    const taken = new Set([...Object.values(this.d.folders), ...Object.values(this.d.files)].filter((x) => x.parent === parent && x.id !== exceptId).map((x) => x.name.toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    const dot = base.lastIndexOf('.');
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const ext = dot > 0 ? base.slice(dot) : '';
    for (let i = 2; i < 10000; i++) {
      const n = `${stem} (${i})${ext}`;
      if (!taken.has(n.toLowerCase())) return n;
    }
    return stem + '-' + newId() + ext;
  }

  // ---- writing
  mkdir(parent, name) {
    if (!this.folder(parent)) throw new Error('no-folder');
    this.needOpen(parent);
    const f = { id: newId(), name: this.uniqueName(parent, name), parent, created: Date.now() };
    this.d.folders[f.id] = f;
    return f;
  }
  addFile(rec) {
    if (!this.folder(rec.parent)) throw new Error('no-folder');
    this.needOpen(rec.parent);
    const f = { ...rec, id: newId(), name: this.uniqueName(rec.parent, rec.name), created: Date.now() };
    this.d.files[f.id] = f;
    return f;
  }
  rename(kind, id, name) {
    const it = kind === 'folder' ? this.d.folders[id] : this.d.files[id];
    if (!it) throw new Error('not-found');
    it.name = this.uniqueName(it.parent, name, id);
    return it;
  }
  isInside(id, ancestor) {
    let cur = this.folder(id);
    let guard = 0;
    while (cur && guard++ < 200) {
      if (cur.id === ancestor) return true;
      cur = this.folder(cur.parent);
    }
    return false;
  }
  move(items, to) {
    if (!this.folder(to)) throw new Error('no-folder');
    this.needOpen(to);
    for (const { kind, id } of items) {
      if (kind === 'folder') {
        const f = this.d.folders[id];
        if (!f) continue;
        if (this.isInside(to, id)) throw new Error('into-itself');
        if (this.lockIn(id) && this.lockOf(to) && this.lockOf(to) !== this.lockOf(id)) throw lockErr('lock-nested', 'قفل داخل قفل ممکن نیست');
        f.parent = to;
        f.name = this.uniqueName(to, f.name, id);
      } else {
        const f = this.d.files[id];
        if (!f) continue;
        f.parent = to;
        delete f.card; // v67: moved by hand = no longer attached to a card (it shows as a card of its own in the new folder)
        f.name = this.uniqueName(to, f.name, id);
      }
    }
  }
  // remove items; returns the file records whose parts must be deleted from the storage
  remove(items) {
    const gone = [];
    for (const { kind, id } of items) {
      if (kind === 'folder' && this.closedLockIn(id)) throw lockErr('lock-closed', 'این پوشه (یا چیزی داخلش) قفل است؛ اول بازش کن');
    }
    const dropFolder = (id) => {
      if (this.d.locks[id]) { delete this.d.locks[id]; const k = this.lockKeys.get(id); if (k) { k.fill(0); this.lockKeys.delete(id); } }
      for (const f of Object.values(this.d.files)) if (f.parent === id) { gone.push(f); delete this.d.files[f.id]; }
      for (const c of Object.values(this.d.cards)) if (c.folder === id) delete this.d.cards[c.id];
      for (const sub of Object.values(this.d.folders)) if (sub.parent === id) dropFolder(sub.id);
      delete this.d.folders[id];
    };
    for (const { kind, id } of items) {
      if (kind === 'folder') dropFolder(id);
      else if (this.d.files[id]) { gone.push(this.d.files[id]); delete this.d.files[id]; }
    }
    return gone;
  }
  // ---- diary cards (v67). A card = text (Telegram-like markers, plain text) + tags + star + attached files (files whose `card` is the card id).
  // Files of the drive that belong to no card show as "virtual" cards (id "f:<file id>") so nothing old disappears.
  cardFiles(id) {
    return Object.values(this.d.files).filter((f) => f.card === id);
  }
  cardsIn(folder) {
    const out = Object.values(this.d.cards).filter((c) => c.folder === folder && !c.trash).map((c) => ({ ...c, files: this.cardFiles(c.id).map((f) => this.pub(f)) }));
    for (const f of Object.values(this.d.files)) {
      if (f.parent === folder && !(f.card && this.d.cards[f.card])) out.push({ id: 'f:' + f.id, folder, text: '', tags: [], star: false, created: f.mtime || f.created || 0, updated: f.created || 0, virtual: true, files: [this.pub(f)] });
    }
    return out;
  }
  cleanTags(t) {
    const seen = new Set();
    const out = [];
    for (const x of Array.isArray(t) ? t : String(t || '').split(/[,،\s]+/)) {
      const v = String(x).replace(/^#+/, '').replace(/[\x00-\x1f]/g, '').trim().slice(0, 40);
      if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v); }
      if (out.length >= 12) break;
    }
    return out;
  }
  // create or update a card; `fromFile` turns a virtual card (a plain file) into a real one
  saveCard(p) {
    const now = Date.now();
    let c = p.id && !String(p.id).startsWith('f:') ? this.d.cards[p.id] : null;
    if (p.id && !String(p.id).startsWith('f:') && !c) throw new Error('not-found');
    if (!c) {
      const file = p.fromFile ? this.d.files[p.fromFile] : null;
      const folder = file ? file.parent : p.folder || ROOT;
      if (!this.folder(folder)) throw new Error('no-folder');
      this.needOpen(folder);
      c = { id: newId(), folder, text: '', tags: [], star: false, created: file ? file.mtime || file.created || now : now };
      this.d.cards[c.id] = c;
      if (file) file.card = c.id;
    }
    if (p.text !== undefined) c.text = String(p.text).replace(/\r\n/g, '\n').slice(0, 30000);
    if (p.tags !== undefined) c.tags = this.cleanTags(p.tags);
    if (p.star !== undefined) c.star = !!p.star;
    if (p.folder && p.folder !== c.folder) this.moveCard(c.id, p.folder);
    c.updated = now;
    return c;
  }
  moveCard(id, to) {
    const c = this.d.cards[id];
    if (!c) throw new Error('not-found');
    if (!this.folder(to)) throw new Error('no-folder');
    this.needOpen(to);
    c.folder = to;
    for (const f of this.cardFiles(id)) { f.parent = to; f.name = this.uniqueName(to, f.name, f.id); }
    return c;
  }
  trashCard(id, on) {
    const c = this.d.cards[id];
    if (!c) throw new Error('not-found');
    if (on) c.trash = Date.now(); else delete c.trash;
    return c;
  }
  trashed() {
    return Object.values(this.d.cards).filter((c) => c.trash).map((c) => ({ ...c, files: this.cardFiles(c.id).map((f) => this.pub(f)) }));
  }
  setFolderProps(id, p) {
    const f = this.d.folders[id];
    if (!f) throw new Error('not-found');
    if (p.noFlip !== undefined) f.noFlip = !!p.noFlip;
    if (p.color !== undefined) { if (/^#[0-9a-f]{6}$/i.test(String(p.color))) f.color = String(p.color); else delete f.color; }
    return f;
  }
  inNoFlip(folderId) {
    let cur = this.folder(folderId);
    let guard = 0;
    while (cur && cur.id !== ROOT && guard++ < 200) {
      if (cur.noFlip) return true;
      cur = this.folder(cur.parent);
    }
    return false;
  }
  searchCards(q, limit = 200) {
    const s = String(q || '').trim().toLowerCase().replace(/^#/, '');
    if (!s) return [];
    const out = [];
    for (const c of Object.values(this.d.cards)) {
      if (c.trash) continue;
      const files = this.cardFiles(c.id);
      if ((c.text || '').toLowerCase().includes(s) || (c.tags || []).some((t) => t.toLowerCase().includes(s)) || files.some((f) => f.name.toLowerCase().includes(s))) out.push({ ...c, files: files.map((f) => this.pub(f)) });
    }
    for (const f of Object.values(this.d.files)) {
      if (!(f.card && this.d.cards[f.card]) && f.name.toLowerCase().includes(s)) out.push({ id: 'f:' + f.id, folder: f.parent, text: '', tags: [], star: false, created: f.mtime || f.created || 0, virtual: true, files: [this.pub(f)] });
    }
    return out.slice(0, limit);
  }
  tagCounts() {
    const m = new Map();
    for (const c of Object.values(this.d.cards)) if (!c.trash) for (const t of c.tags || []) m.set(t, (m.get(t) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([tag, n]) => ({ tag, n }));
  }
  // one card for "flip the page": real cards only, not trashed, not in a folder (or under one) that is left out; a star counts three times
  randomCard(exclude, not) {
    const ex = new Set(exclude || []);
    const pool = Object.values(this.d.cards).filter((c) => !c.trash && c.id !== not && !ex.has(c.folder) && !this.inNoFlip(c.folder) && !this.lockOf(c.folder) && ((c.text || '').trim() || this.cardFiles(c.id).length));
    if (!pool.length) return null;
    const total = pool.reduce((a, c) => a + (c.star ? 3 : 1), 0);
    let r = Math.random() * total;
    for (const c of pool) { r -= c.star ? 3 : 1; if (r < 0) return { ...c, files: this.cardFiles(c.id).map((f) => this.pub(f)) }; }
    const c = pool[pool.length - 1];
    return { ...c, files: this.cardFiles(c.id).map((f) => this.pub(f)) };
  }
  filesUnder(id) {
    const out = [];
    const walk = (fid, rel) => {
      for (const f of Object.values(this.d.files)) if (f.parent === fid) out.push({ file: f, rel: rel ? rel + '/' + f.name : f.name });
      for (const sub of Object.values(this.d.folders)) if (sub.parent === fid) walk(sub.id, rel ? rel + '/' + sub.name : sub.name);
    };
    walk(id, '');
    return out;
  }
}

module.exports = { DriveIndex, ROOT, newId };
