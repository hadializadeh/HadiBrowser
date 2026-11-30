'use strict';
// Single source of truth for "which route does this host use?".
// routeFor() is also embedded (via toString) into the PAC script given to Chromium,
// so it must stay plain ES5-style code with no outside references.

function routeFor(c, host) {
  host = String(host || '').toLowerCase().replace(/\.$/, '');
  if (
    !host || host === 'localhost' || host === '::1' || host.indexOf('.') < 0 ||
    /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2[0-9]|3[01])\./.test(host) || /^169\.254\./.test(host) || /\.local$/.test(host)
  ) return 'local';
  if (c.mode === 'all-proxy') return 'proxy';
  if (c.mode === 'all-direct') return 'direct';
  var best = -1;
  var res = c.fallback === 'direct' ? 'direct' : 'proxy';
  function scan(list, r) {
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!p) continue;
      if (host === p || host.slice(-(p.length + 1)) === '.' + p) {
        // longest (most specific) match wins; on a tie "direct" wins
        if (p.length > best || (p.length === best && r === 'direct')) { best = p.length; res = r; }
      }
    }
  }
  scan(c.directSites || [], 'direct');
  scan(c.proxySites || [], 'proxy');
  return res;
}

function proxyString(c) {
  const kind = c.type === 'http' ? 'PROXY ' : c.type === 'https' ? 'HTTPS ' : 'SOCKS5 ';
  return kind + c.host + ':' + c.port;
}

function buildPac(c) {
  const cfg = { mode: c.mode, fallback: c.fallback, directSites: c.directSites, proxySites: c.proxySites };
  return (
    'var C = ' + JSON.stringify(cfg) + ';\n' +
    'var routeFor = ' + routeFor.toString() + ';\n' +
    'function FindProxyForURL(url, host) {\n' +
    '  return routeFor(C, host) === "proxy" ? ' + JSON.stringify(proxyString(c)) + ' : "DIRECT";\n' +
    '}\n'
  );
}

// "https://www.YouTube.com/x", "*.ir", ".ir" -> "www.youtube.com", "ir", "ir"
function normPattern(p) {
  return String(p || '')
    .trim().toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[\/:?#\s].*$/, '')
    .replace(/^\*\./, '')
    .replace(/^\./, '');
}

function cleanList(arr) {
  const out = [];
  for (const x of Array.isArray(arr) ? arr : []) {
    const n = normPattern(x);
    if (n && /^[a-z0-9.\-]+$/.test(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

module.exports = { routeFor, buildPac, proxyString, normPattern, cleanList };
