'use strict';
// Export / import of everything as one ZIP:  docs.db  +  File/...  +  manifest.json
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const yazl = require('yazl');
const yauzl = require('yauzl');
const { DatabaseSync } = require('node:sqlite');

const STORED = new Set(['.zip', '.rar', '.7z', '.jpg', '.jpeg', '.png', '.gif', '.webp', '.pdf', '.pptx', '.docx', '.xlsx', '.mp4', '.mp3', '.gz']);

async function* walk(dir, rel = '') {
  let list;
  try { list = await fs.promises.readdir(path.join(dir, rel), { withFileTypes: true }); } catch (_) { return; }
  for (const e of list) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) yield* walk(dir, r);
    else if (e.isFile()) yield r;
  }
}

async function exportZip({ app, filesDir, includeFiles, outFile, version, onProgress }) {
  const tmp = path.join(os.tmpdir(), `note-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.db`);
  app.snapshot(tmp);
  const zip = new yazl.ZipFile();
  let files = 0;
  zip.addFile(tmp, 'docs.db');
  if (includeFiles) {
    for await (const rel of walk(filesDir)) {
      const full = path.join(filesDir, rel);
      zip.addFile(full, 'File/' + rel, { compress: !STORED.has(path.extname(rel).toLowerCase()) });
      files++;
    }
  }
  zip.addBuffer(Buffer.from(JSON.stringify({ app: 'Note', version, exportedAt: new Date().toISOString(), includesFiles: !!includeFiles, files }, null, 2)), 'manifest.json');
  zip.end();
  const out = fs.createWriteStream(outFile);
  let written = 0;
  zip.outputStream.on('data', c => { written += c.length; onProgress && onProgress(written); });
  try {
    await new Promise((resolve, reject) => { zip.outputStream.on('error', reject); out.on('error', reject); out.on('close', resolve); zip.outputStream.pipe(out); });
  } finally { fs.promises.unlink(tmp).catch(() => {}); }
  return { files, bytes: written };
}

function openZip(file) {
  return new Promise((resolve, reject) => yauzl.open(file, { lazyEntries: true, autoClose: false }, (e, z) => e ? reject(e) : resolve(z)));
}
function listEntries(zip) {
  return new Promise((resolve, reject) => {
    const out = [];
    zip.on('entry', en => { out.push(en); zip.readEntry(); });
    zip.on('end', () => resolve(out));
    zip.on('error', reject);
    zip.readEntry();
  });
}
const openStream = (zip, en) => new Promise((resolve, reject) => zip.openReadStream(en, (e, s) => e ? reject(e) : resolve(s)));
async function extractTo(zip, en, dest) {
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  const s = await openStream(zip, en);
  await new Promise((resolve, reject) => { const w = fs.createWriteStream(dest); s.on('error', reject); w.on('error', reject); w.on('close', resolve); s.pipe(w); });
}

const cleanRel = rel => {
  const parts = rel.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.some(p => p === '..' || p === '.' || /[<>:"|?*\x00-\x1f]/.test(p) || /[. ]$/.test(p) || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(p)) ? null : parts.join('/');
};

// Looks inside the ZIP (accepts our own export and the old HadiDoc folder zipped as-is).
async function inspectZip(zipFile) {
  const zip = await openZip(zipFile);
  let tmpDb = null;
  try {
    const entries = await listEntries(zip);
    const names = entries.filter(e => !e.fileName.endsWith('/'));
    const dbs = names.filter(e => /(^|\/)docs\.db$/i.test(e.fileName) && !/(^|\/)backups\//i.test(e.fileName))
      .sort((a, b) => a.fileName.split('/').length - b.fileName.split('/').length);
    const files = [];
    for (const e of names) {
      const m = /(^|\/)File\/(.+)$/.exec(e.fileName);
      if (m && !/(^|\/)backups\//i.test(e.fileName)) { const rel = cleanRel(m[2]); if (rel) files.push({ entry: e, rel }); }
    }
    let pages = null, dbEntry = dbs[0] || null;
    if (dbEntry) {
      tmpDb = path.join(os.tmpdir(), `note-import-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.db`);
      await extractTo(zip, dbEntry, tmpDb);
      try {
        const d = new DatabaseSync(tmpDb, { readOnly: true });
        try {
          const fields = new Set(d.prepare('PRAGMA table_info(pages)').all().map(r => r.name));
          if (!['id','title','label','content','text','position','created_at','updated_at'].every(k => fields.has(k))) throw new Error('bad schema');
          if (d.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('bad database');
          pages = d.prepare('SELECT COUNT(*) AS c FROM pages').get().c;
        } finally { d.close(); }
      } catch (_) { await fs.promises.unlink(tmpDb).catch(() => {}); throw new Error('فایل docs.db داخل ZIP یک بانک معتبر ZargarDoc/HadiDoc نیست.'); }
    }
    if (!dbEntry && !files.length) throw new Error('داخل این ZIP نه docs.db پیدا شد و نه پوشه‌ی File.');
    return { zip, tmpDb, pages, files, size: files.reduce((n, f) => n + f.entry.uncompressedSize, 0) };
  } catch (e) { zip.close(); if (tmpDb) fs.rmSync(tmpDb, { force: true }); throw e; }
}

// copies files out of the ZIP; existing files with the same name are kept
async function extractFiles(info, filesDir, onProgress) {
  let added = 0, skipped = 0;
  for (const { entry, rel } of info.files) {
    const base = path.resolve(filesDir), dest = path.resolve(base, rel);
    if (!dest.startsWith(base + path.sep)) continue;
    fs.mkdirSync(base, { recursive: true });
    let parent = base;
    for (const part of rel.split('/').slice(0, -1)) {
      parent = path.join(parent, part);
      try { fs.mkdirSync(parent); } catch (e) { if (e.code !== 'EEXIST') throw e; }
      const st = fs.lstatSync(parent);
      if (!st.isDirectory() || st.isSymbolicLink()) throw new Error('مسیر فایل پیوست نامعتبر است: ' + rel);
    }
    try { fs.lstatSync(dest); skipped++; continue; } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const staged = path.join(parent, '.note-stage-' + crypto.randomBytes(8).toString('hex'));
    try {
      await extractTo(info.zip, entry, staged);
      fs.copyFileSync(staged, dest, fs.constants.COPYFILE_EXCL);
      added++;
    } finally { fs.rmSync(staged, { force: true }); }
    onProgress && onProgress(added + skipped, info.files.length);
  }
  return { added, skipped };
}

module.exports = { exportZip, inspectZip, extractFiles };
