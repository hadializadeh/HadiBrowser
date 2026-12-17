'use strict';
// Browsing history, kept in <userData>/history.json (newest last). Entries remember their profile.
const fs = require('fs');
const path = require('path');
const vault = require('./vault');

let file = '';
let items = [];
let nextId = 1;
let timer = null;
let device = ''; // v88: id of this computer; every new row remembers which computer made it

function init(dir, dev) {
  device = String(dev || '');
  file = path.join(dir, 'history.json');
  let plain = false;
  try {
    const r = vault.readText(file);
    plain = r.plain;
    const d = JSON.parse(r.text);
    items = Array.isArray(d) ? d : [];
  } catch {
    items = [];
    plain = false;
  }
  nextId = items.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1;
  if (plain && items.length && vault.active()) flush(); // an old unencrypted file: store it encrypted now
}

function flush() {
  clearTimeout(timer);
  timer = null;
  if (!file) return;
  try {
    vault.writeText(file, JSON.stringify(items));
  } catch {
    /* disk full / locked: try again on the next change */
  }
}
const save = () => {
  if (!timer) timer = setTimeout(flush, 4000);
};

function add(url, title, profile, max) {
  if (!/^https?:\/\//i.test(url)) return;
  const now = Date.now();
  const p = profile || null;
  const last = items[items.length - 1];
  if (last && last.url === url && last.profile === p && (last.dev || '') === device && now - last.time < 30 * 60 * 1000) {
    last.time = now;
    if (title) last.title = title;
  } else {
    items.push({ id: nextId++, url, title: title || '', time: now, profile: p, dev: device || undefined });
    const cap = Math.max(500, max || 20000);
    if (items.length > cap) items.splice(0, items.length - cap);
  }
  save();
}

function setTitle(url, title, profile) {
  if (!title) return;
  const p = profile || null;
  for (let i = items.length - 1; i >= 0 && i >= items.length - 30; i--) {
    if (items[i].url === url && items[i].profile === p) {
      items[i].title = title;
      save();
      return;
    }
  }
}

function list({ q, profile, limit, offset, from, to } = {}) {
  const terms = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (from && it.time < from) continue;
    if (to && it.time > to) continue;
    if (profile !== undefined && profile !== '*' && (it.profile || null) !== (profile || null)) continue;
    if (terms.length) {
      const hay = (it.title + ' ' + it.url).toLowerCase();
      if (!terms.every((t) => hay.includes(t))) continue;
    }
    out.push(it);
  }
  const off = offset || 0;
  return { total: out.length, items: out.slice(off, off + (limit || 300)) };
}

function remove(id) {
  items = items.filter((i) => i.id !== id);
  save();
}

// range: all | today | week
function clear(range) {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (range === 'today') items = items.filter((i) => i.time < startOfDay);
  else if (range === 'week') items = items.filter((i) => i.time < Date.now() - 7 * 86400000);
  else items = [];
  flush();
}

// number of visits per local day, {'2026-10-21': 12, ...}, for the history calendar
function dayCounts(from, to) {
  const out = {};
  for (const it of items) {
    if (it.time < from || it.time > to) continue;
    const d = new Date(it.time);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    out[key] = (out[key] || 0) + 1;
  }
  return out;
}

// v91.1: the rows of one site (the broom popup): same host (www. does not matter) in the same Space
const hostKey = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const ofHost = (host, profile) => items.filter((i) => hostKey(i.url) === host && (i.profile || null) === (profile || null));
function forHost(host, profile) {
  return ofHost(host, profile).sort((a, b) => b.time - a.time);
}
function removeHost(host, profile) {
  const gone = new Set(ofHost(host, profile));
  if (!gone.size) return 0;
  items = items.filter((i) => !gone.has(i));
  flush();
  return gone.size;
}

const count = () => items.length;

// v52: sync between computers: every entry without its local number, and a replacement of the whole list
const validDev = (d) => (typeof d === 'string' && /^[\w-]{1,40}$/.test(d) ? d : undefined);
function snapshot() {
  return items.map((i) => ({ url: i.url, title: i.title || '', time: i.time, profile: i.profile || null, dev: i.dev || undefined }));
}
function replaceAll(list, max) {
  if (!Array.isArray(list)) return;
  const sorted = list.filter((i) => i && /^https?:\/\//i.test(i.url) && i.time).sort((a, b) => a.time - b.time);
  const cap = Math.max(500, max || 20000);
  items = sorted.slice(-cap).map((i, n) => ({ id: n + 1, url: i.url, title: i.title || '', time: i.time, profile: i.profile || null, dev: validDev(i.dev) }));
  nextId = items.length + 1;
  flush();
}

module.exports = { forHost, removeHost, hostKey, snapshot, replaceAll, init, add, setTitle, list, remove, clear, count, dayCounts, flush };
