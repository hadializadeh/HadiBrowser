'use strict';
// Bookmark tree kept in cfg.bookmarks: a flat array, order = order inside the parent.
// item: { id, type: 'bookmark' | 'folder', title, parent: 'bar' | 'other' | <folder id>, url?, profile?, space, created }
// v16: every item belongs to one list ("space"): 'general' or a profile id. The two roots ('bar', 'other') exist in every list.
const crypto = require('crypto');

const ROOTS = ['bar', 'other'];
const isHttp = (u) => /^https?:\/\//i.test(String(u || ''));

function norm(u) {
  try {
    const x = new URL(u);
    x.hash = '';
    let s = x.href;
    if (s.endsWith('/')) s = s.slice(0, -1);
    return s.toLowerCase();
  } catch {
    return String(u || '').toLowerCase();
  }
}

const spaceOf = (i) => (i && i.space) || 'general';
const inSpace = (i, space) => space === undefined || spaceOf(i) === space;

function validParent(list, parent, selfId, space) {
  if (ROOTS.includes(parent)) return true;
  if (!list.some((i) => i.id === parent && i.type === 'folder' && inSpace(i, space))) return false;
  // a folder can not be moved into itself or one of its own sub-folders
  const seen = new Set();
  let p = parent;
  while (p && !ROOTS.includes(p)) {
    if (p === selfId || seen.has(p)) return false;
    seen.add(p);
    const n = list.find((i) => i.id === p);
    p = n && n.parent;
  }
  return true;
}

// -> { item } | { error }
function upsert(list, d, profileOk) {
  const type = d.type === 'folder' ? 'folder' : 'bookmark';
  let it = d.id ? list.find((i) => i.id === d.id) : null;
  const title = String(d.title || '').trim().slice(0, 200);
  if (type === 'bookmark' && !isHttp(d.url)) return { error: 'آدرس بوکمارک باید با http:// یا https:// شروع شود' };
  if (type === 'folder' && !title) return { error: 'نام پوشه خالی است' };
  const parent = d.parent !== undefined ? d.parent : it ? it.parent : 'bar';
  const space = it ? spaceOf(it) : d.space ? String(d.space) : 'general';
  if (!validParent(list, parent, it && it.id, space)) return { error: 'پوشهٔ مقصد معتبر نیست' };
  if (it && it.type !== type) return { error: 'نوع مورد عوض نمی‌شود' };
  if (!it) {
    it = { id: (type === 'folder' ? 'f' : 'b') + crypto.randomBytes(5).toString('hex'), type, space, created: Date.now() };
    list.push(it);
  }
  it.parent = parent;
  if (type === 'bookmark') {
    it.url = String(d.url).trim();
    it.title = title || it.url.replace(/^https?:\/\//i, '').slice(0, 200);
    if (d.profile !== undefined) it.profile = d.profile && profileOk(d.profile) ? d.profile : null;
    else if (it.profile === undefined) it.profile = null;
  } else {
    it.title = title;
  }
  return { item: it };
}

function removeDeep(list, id) {
  const gone = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const i of list) {
      if (!gone.has(i.id) && gone.has(i.parent)) {
        gone.add(i.id);
        grew = true;
      }
    }
  }
  return list.filter((i) => !gone.has(i.id));
}

const children = (list, parent, space) => list.filter((i) => i.parent === parent && inSpace(i, space));
const findByUrl = (list, url, space) => list.find((i) => i.type === 'bookmark' && inSpace(i, space) && norm(i.url) === norm(url));

// swap with the previous (-1) / next (+1) sibling
function move(list, id, delta) {
  const it = list.find((i) => i.id === id);
  if (!it) return false;
  const sibs = children(list, it.parent, spaceOf(it));
  const k = sibs.indexOf(it);
  const other = sibs[k + (delta < 0 ? -1 : 1)];
  if (!other) return false;
  const a = list.indexOf(it);
  const b = list.indexOf(other);
  list[a] = other;
  list[b] = it;
  return true;
}

// folders as a flat list with depth, for pickers
function folderChoices(list, space) {
  const out = [{ id: 'bar', title: 'نوار بوکمارک', depth: 0 }, { id: 'other', title: 'سایر بوکمارک‌ها', depth: 0 }];
  const walk = (parent, depth) => {
    for (const f of children(list, parent, space).filter((i) => i.type === 'folder')) {
      out.push({ id: f.id, title: f.title, depth });
      walk(f.id, depth + 1);
    }
  };
  walk('bar', 1);
  walk('other', 1);
  return out;
}

// ---- v17: moving bookmarks between computers / browsers
// JSON (all lists, keeps profiles by name) and the usual Netscape HTML file that Chrome, Edge and Firefox use.
const EXPORT_FORMAT = 'hadibrowser-bookmarks';
function exportJson(list, lists) {
  return JSON.stringify(
    {
      format: EXPORT_FORMAT,
      version: 1,
      date: new Date().toISOString(),
      lists: lists.map((l) => ({
        id: l.id,
        name: l.name,
        items: list
          .filter((i) => spaceOf(i) === l.id)
          .map((i) => ({ id: i.id, type: i.type, title: i.title, parent: i.parent, ...(i.url ? { url: i.url } : {}), created: i.created }))
      }))
    },
    null,
    1
  );
}
const escH = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function exportHtml(list, space) {
  const mine = list.filter((i) => spaceOf(i) === space);
  const out = ['<!DOCTYPE NETSCAPE-Bookmark-file-1>', '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">', '<TITLE>Bookmarks</TITLE>', '<H1>Bookmarks</H1>', '<DL><p>'];
  const walk = (parent, depth) => {
    const pad = '    '.repeat(depth);
    for (const i of mine.filter((x) => x.parent === parent)) {
      if (i.type === 'folder') {
        out.push(`${pad}<DT><H3>${escH(i.title)}</H3>`, `${pad}<DL><p>`);
        walk(i.id, depth + 1);
        out.push(`${pad}</DL><p>`);
      } else out.push(`${pad}<DT><A HREF="${escH(i.url)}">${escH(i.title)}</A>`);
    }
  };
  out.push('    <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>', '    <DL><p>');
  walk('bar', 2);
  out.push('    </DL><p>', '    <DT><H3>Other bookmarks</H3>', '    <DL><p>');
  walk('other', 2);
  out.push('    </DL><p>', '</DL><p>');
  return out.join('\n');
}

const MAX_IMPORT = 20000;
const newId = (type) => (type === 'folder' ? 'f' : 'b') + crypto.randomBytes(5).toString('hex');
// adds one bookmark / folder unless the same one is already there; returns its id
function addImported(list, it, counters) {
  const space = it.space;
  if (it.type === 'folder') {
    const ex = list.find((x) => x.type === 'folder' && x.parent === it.parent && spaceOf(x) === space && x.title === it.title);
    if (ex) return ex.id;
    const f = { id: newId('folder'), type: 'folder', title: it.title, parent: it.parent, space, created: it.created || Date.now() };
    list.push(f);
    counters.folders++;
    return f.id;
  }
  if (list.some((x) => x.type === 'bookmark' && spaceOf(x) === space && norm(x.url) === norm(it.url))) {
    counters.skipped++;
    return null;
  }
  list.push({ id: newId('bookmark'), type: 'bookmark', title: it.title || it.url, url: it.url, parent: it.parent, space, created: it.created || Date.now() });
  counters.added++;
  return null;
}
const goodUrl = (u) => typeof u === 'string' && /^(https?|ftp):\/\//i.test(u.trim()) && u.length < 4000;
const goodTitle = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 300);

// text = the content of a .json (from HadiBrowser) or .html (from any browser) file.
// resolveSpace(list entry) -> the list ('general' / profile id) it goes to; htmlSpace = where an .html file goes.
function importFile(list, text, resolveSpace, htmlSpace) {
  const counters = { added: 0, folders: 0, skipped: 0 };
  const t = String(text || '');
  if (t.trimStart().startsWith('{')) {
    let data;
    try {
      data = JSON.parse(t);
    } catch {
      return { error: 'فایل خراب است' };
    }
    if (!data || data.format !== EXPORT_FORMAT || !Array.isArray(data.lists)) return { error: 'این فایل، فایل بوکمارک HadiBrowser نیست' };
    let n = 0;
    for (const l of data.lists) {
      const space = resolveSpace(l);
      const items = Array.isArray(l.items) ? l.items : [];
      const idMap = new Map();
      let pending = items.filter((i) => i && (i.type === 'folder' || goodUrl(i.url)));
      for (let pass = 0; pass < 12 && pending.length; pass++) {
        const rest = [];
        for (const i of pending) {
          if (++n > MAX_IMPORT) return { error: 'فایل بیش از حد بزرگ است' };
          const parent = ROOTS.includes(i.parent) ? i.parent : idMap.get(i.parent);
          if (parent === undefined) {
            rest.push(i);
            continue;
          }
          const id = addImported(list, { type: i.type === 'folder' ? 'folder' : 'bookmark', title: goodTitle(i.title), url: i.url && i.url.trim(), parent, space, created: i.created }, counters);
          if (i.type === 'folder') idMap.set(i.id, id);
        }
        pending = rest;
      }
    }
    return { ok: true, ...counters };
  }
  // Netscape HTML
  const space = htmlSpace;
  const stack = ['bar']; // parent for what comes next
  const pendingFolder = [];
  const re = /<(\/?)(DL|H3|A)\b([^>]*)>([^<]*)/gi;
  let m;
  let n = 0;
  let nextFolder = null; // { title, parent }
  let depthFolders = []; // ids pushed per <DL>
  while ((m = re.exec(t))) {
    if (++n > MAX_IMPORT * 3) return { error: 'فایل بیش از حد بزرگ است' };
    const close = !!m[1];
    const tag = m[2].toUpperCase();
    const attrs = m[3];
    const text = m[4].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    if (tag === 'H3' && !close) {
      // the folder name is the text up to </H3>
      const title = goodTitle(text);
      let parent = stack[stack.length - 1];
      if (/PERSONAL_TOOLBAR_FOLDER\s*=\s*"?true/i.test(attrs)) nextFolder = { fixed: 'bar' };
      else if (/^(other bookmarks|other favorites|سایر)/i.test(title) && stack.length <= 2) nextFolder = { fixed: 'other' };
      else if (stack.length === 1 && /^(bookmarks|favorites|bookmarks menu|علاقه‌مندی‌ها|نشانک‌ها)$/i.test(title)) nextFolder = { fixed: 'bar', wrapper: true };
      else nextFolder = { title, parent };
    } else if (tag === 'DL' && !close) {
      let id = stack[stack.length - 1];
      if (nextFolder) {
        if (nextFolder.fixed) id = nextFolder.fixed;
        else id = addImported(list, { type: 'folder', title: nextFolder.title || 'پوشه', parent: nextFolder.parent, space }, counters);
        nextFolder = null;
      }
      stack.push(id);
    } else if (tag === 'DL' && close) {
      if (stack.length > 1) stack.pop();
    } else if (tag === 'A' && !close) {
      const href = /HREF\s*=\s*"([^"]*)"/i.exec(attrs);
      const url = href && href[1].replace(/&amp;/g, '&').trim();
      if (goodUrl(url)) addImported(list, { type: 'bookmark', title: goodTitle(text), url, parent: stack[stack.length - 1], space }, counters);
    }
  }
  if (!counters.added && !counters.folders && !counters.skipped) return { error: 'بوکمارکی در فایل پیدا نشد' };
  return { ok: true, ...counters };
}

module.exports = { exportJson, exportHtml, importFile, spaceOf, inSpace, ROOTS, isHttp, norm, upsert, removeDeep, children, findByUrl, move, folderChoices };
