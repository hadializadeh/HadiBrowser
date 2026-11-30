'use strict';
// Address-bar suggestions: sites / pages from the browsing history, plus Google search suggestions.
const { net } = require('electron');

// history items (newest first) -> up to 3 sites + 3 pages that match what is being typed
function fromHistory(items, query) {
  const needle = String(query || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
  if (!needle) return [];
  const sites = new Map();
  const pages = [];
  const now = Date.now();
  for (const it of items) {
    let u;
    try {
      u = new URL(it.url);
    } catch {
      continue;
    }
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    const path = (host + u.pathname + u.search).toLowerCase();
    const title = String(it.title || '').toLowerCase();
    const hostHit = host.includes(needle);
    const pageHit = path.includes(needle) || title.includes(needle);
    if (!hostHit && !pageHit) continue;
    const isRoot = u.pathname === '/' && !u.search;
    if (hostHit) {
      let s = sites.get(u.origin);
      if (!s) sites.set(u.origin, (s = { origin: u.origin, host, count: 0, last: it.time, title: '', prefix: host.startsWith(needle) }));
      s.count++;
      if (!s.title && isRoot && it.title) s.title = it.title;
      if (it.time > s.last) s.last = it.time;
    }
    if (pageHit && !isRoot && pages.length < 40) pages.push(it);
  }
  const days = (t) => (now - t) / 86400000;
  const siteList = [...sites.values()]
    .map((s) => ({ s, score: (s.prefix ? 100 : 40) + Math.min(s.count, 30) + Math.max(0, 10 - days(s.last)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ s }) => ({ type: 'site', text: s.origin + '/', title: s.title || s.host, sub: s.origin }));
  const seen = new Set(siteList.map((x) => x.text));
  const pageList = [];
  for (const it of pages) {
    if (seen.has(it.url)) continue;
    seen.add(it.url);
    let host = '';
    try {
      host = new URL(it.url).hostname;
    } catch {
      /* ignore */
    }
    pageList.push({ type: 'page', text: it.url, title: it.title || host, sub: it.url });
    if (pageList.length >= 3) break;
  }
  return [...siteList, ...pageList];
}

// Google's suggestion service (goes through the browser's proxy rules like any other request)
async function google(query, timeoutMs = 2500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await net.fetch('https://suggestqueries.google.com/complete/search?client=firefox&q=' + encodeURIComponent(query), { signal: ctrl.signal });
    if (!res.ok) return [];
    const data = JSON.parse(new TextDecoder('utf-8').decode(await res.arrayBuffer()));
    return Array.isArray(data) && Array.isArray(data[1]) ? data[1].filter((x) => typeof x === 'string' && x).slice(0, 8) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { fromHistory, google };
