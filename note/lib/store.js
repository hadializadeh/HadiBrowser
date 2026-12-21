'use strict';
// Small JSON settings file kept in the user's profile (not in the data folders, so it survives moving them).
const fs = require('fs');
const path = require('path');

class Store {
  constructor(file, defaults) { this.file = file; this.defaults = defaults; this.exists = fs.existsSync(file); this.data = this._read(); }
  _read() {
    try { return Object.assign({}, this.defaults, JSON.parse(fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, ''))); }
    catch (_) { return Object.assign({}, this.defaults); }
  }
  get(k) { return this.data[k]; }
  all() { return Object.assign({}, this.data); }
  set(patch) {
    const next = Object.assign({}, this.data, patch);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
    fs.renameSync(tmp, this.file);
    this.data = next;
    this.exists = true;
  }
}
module.exports = { Store };
