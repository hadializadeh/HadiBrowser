'use strict';
// A storage that is just a folder. Used for tests and development (no Telegram needed).
// It behaves like the Telegram backend: parts are "messages" with an id, the index is a special blob with a salt.
const fs = require('fs');
const path = require('path');

class LocalBackend {
  constructor({ dir }) {
    this.dir = dir;
    this.kind = 'local';
  }
  async connect() {
    fs.mkdirSync(this.dir, { recursive: true });
    this.next = 1 + Math.max(0, ...fs.readdirSync(this.dir).map((n) => +(/^part_(\d+)\.bin$/.exec(n) || [])[1] || 0));
  }
  async close() {}
  async getIndexRef() {
    try {
      return String(fs.statSync(path.join(this.dir, 'index.bin')).mtimeMs);
    } catch {
      return null;
    }
  }
  async getIndex() {
    try {
      const salt = Buffer.from(fs.readFileSync(path.join(this.dir, 'index.salt'), 'utf8'), 'base64');
      return { salt, blob: fs.readFileSync(path.join(this.dir, 'index.bin')), ref: await this.getIndexRef() };
    } catch {
      return null;
    }
  }
  async putIndex(salt, blob) {
    fs.writeFileSync(path.join(this.dir, 'index.salt'), salt.toString('base64'));
    fs.writeFileSync(path.join(this.dir, 'index.tmp'), blob);
    fs.renameSync(path.join(this.dir, 'index.tmp'), path.join(this.dir, 'index.bin'));
    return this.getIndexRef();
  }
  async putPart(localPath, size, onProgress) {
    const id = String(this.next++);
    fs.copyFileSync(localPath, path.join(this.dir, `part_${id}.bin`));
    if (onProgress) onProgress(size);
    return id;
  }
  async *getRange(id, start, end) {
    const f = path.join(this.dir, `part_${id}.bin`);
    for await (const b of fs.createReadStream(f, { start, end, highWaterMark: 256 * 1024 })) yield b;
  }
  async deleteParts(ids) {
    for (const id of ids) fs.rmSync(path.join(this.dir, `part_${id}.bin`), { force: true });
  }
}
module.exports = { LocalBackend };
