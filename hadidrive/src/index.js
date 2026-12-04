'use strict';
// The index: folders and files (names, sizes, per-file keys, where the parts live).
// It is the only place with real names. It is sealed with the password-derived key before it leaves the computer.
const zlib = require('zlib');
const crypto = require('crypto');
const C = require('./crypto');

const ROOT = 'root';
const newId = () => crypto.randomBytes(8).toString('hex');

class DriveIndex {
  constructor(data) {
    this.d = data || { v: 1, created: Date.now(), rev: 0, folders: {}, files: {} };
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
    return C.seal(indexKey, zlib.gzipSync(Buffer.from(JSON.stringify(this.d), 'utf8')), 'index');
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
    return { folders: folders.map((f) => ({ ...f })), files: files.map((f) => this.pub(f)) };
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
    return Object.values(this.d.folders).map((f) => ({ id: f.id, name: f.name, parent: f.parent }));
  }
  search(q, limit = 200) {
    const s = String(q || '').trim().toLowerCase();
    if (!s) return { folders: [], files: [] };
    const folders = Object.values(this.d.folders).filter((f) => f.name.toLowerCase().includes(s)).slice(0, limit);
    const files = Object.values(this.d.files).filter((f) => f.name.toLowerCase().includes(s)).slice(0, limit);
    return { folders: folders.map((f) => ({ ...f })), files: files.map((f) => ({ ...this.pub(f), path: this.pathOf(f.parent).map((p) => p.name).filter(Boolean).join('/') })) };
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
    const f = { id: newId(), name: this.uniqueName(parent, name), parent, created: Date.now() };
    this.d.folders[f.id] = f;
    return f;
  }
  addFile(rec) {
    if (!this.folder(rec.parent)) throw new Error('no-folder');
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
    for (const { kind, id } of items) {
      if (kind === 'folder') {
        const f = this.d.folders[id];
        if (!f) continue;
        if (this.isInside(to, id)) throw new Error('into-itself');
        f.parent = to;
        f.name = this.uniqueName(to, f.name, id);
      } else {
        const f = this.d.files[id];
        if (!f) continue;
        f.parent = to;
        f.name = this.uniqueName(to, f.name, id);
      }
    }
  }
  // remove items; returns the file records whose parts must be deleted from the storage
  remove(items) {
    const gone = [];
    const dropFolder = (id) => {
      for (const f of Object.values(this.d.files)) if (f.parent === id) { gone.push(f); delete this.d.files[f.id]; }
      for (const sub of Object.values(this.d.folders)) if (sub.parent === id) dropFolder(sub.id);
      delete this.d.folders[id];
    };
    for (const { kind, id } of items) {
      if (kind === 'folder') dropFolder(id);
      else if (this.d.files[id]) { gone.push(this.d.files[id]); delete this.d.files[id]; }
    }
    return gone;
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
