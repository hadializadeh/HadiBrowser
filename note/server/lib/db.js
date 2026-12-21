'use strict';
const fs = require('fs');
const path = require('path');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (e) {
  console.error('\n  This program needs Node.js 22.13 or newer (you have ' + process.version + ').');
  console.error('  Download the LTS version from https://nodejs.org and run it again.\n');
  throw new Error('SQLite is unavailable in this Electron runtime.');
}

function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Do not turn an unrelated database into a Note database by creating tables in it.
  if (fs.existsSync(file)) {
    const check = new DatabaseSync(file, { readOnly: true });
    try {
      const columns = new Set(check.prepare('PRAGMA table_info(pages)').all().map(r => r.name));
      if (!['id','title','label','content','text','position','created_at','updated_at'].every(k => columns.has(k))) throw new Error('فایل docs.db با دیتابیس Note سازگار نیست.');
    } finally { check.close(); }
  }
  const db = new DatabaseSync(file);
  try { db.exec(`
    CREATE TABLE IF NOT EXISTS pages (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      title      TEXT NOT NULL,
      label      TEXT NOT NULL DEFAULT '',
      content    TEXT NOT NULL DEFAULT '',
      text       TEXT NOT NULL DEFAULT '',
      position   INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS versions (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      page_id  INTEGER NOT NULL,
      title    TEXT NOT NULL,
      content  TEXT NOT NULL,
      saved_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_versions_page ON versions(page_id, id);
    CREATE TABLE IF NOT EXISTS meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `); } catch (e) { db.close(); throw e; }
  return db;
}

function tx(db, fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch (_) {} throw e; }
}

const pad = n => String(n).padStart(2, '0');
function stamp(d, withTime) {
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return withTime ? `${day}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}` : day;
}

// Consistent copy of the whole database (safe while the server is running).
function backup(db, dir, tag) {
  fs.mkdirSync(dir, { recursive: true });
  const name = tag ? `docs-${stamp(new Date(), true)}-${tag}.db` : `docs-${stamp(new Date(), false)}.db`;
  const target = path.join(dir, name);
  if (fs.existsSync(target)) return target;
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  // keep the newest 14 daily backups and 10 before-delete backups
  const all = fs.readdirSync(dir).filter(f => f.startsWith('docs-') && f.endsWith('.db'));
  for (const [re, keep] of [[/^docs-\d{4}-\d\d-\d\d\.db$/, 14], [/-before-delete\.db$/, 10]]) {
    all.filter(f => re.test(f)).sort().reverse().slice(keep).forEach(f => {
      try { fs.unlinkSync(path.join(dir, f)); } catch (_) {}
    });
  }
  return target;
}

module.exports = { openDb, tx, backup };
