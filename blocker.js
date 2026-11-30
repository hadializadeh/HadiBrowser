'use strict';
// "Block this element": the rules are CSS selectors per site, applied again every time the site opens.
// This only HIDES the element (like uBlock's element picker); the page still downloads it.

const hostKey = (h) => String(h || '').toLowerCase().replace(/^www\./, '');

function cssFor(rules) {
  return rules.map((r) => `${r.sel}{display:none!important}`).join('\n');
}

// runs inside the web page: finds the element at (x, y), optionally climbs to its parent(s), returns a selector
function pick(x, y, climb) {
  var escp = function (s) {
    return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/[^\w-]/g, '\\$&');
  };
  var el = document.elementFromPoint(x, y);
  if (!el) return null;
  for (var i = 0; i < climb; i++) {
    var p = el.parentElement;
    if (!p || p === document.body || p === document.documentElement) break;
    el = p;
  }
  if (el === document.documentElement || el === document.body) return { error: 'body' };
  var count = function (sel) {
    try {
      return document.querySelectorAll(sel).length;
    } catch (e) {
      return 0;
    }
  };
  var stableClass = function (c) {
    return /^[A-Za-z][\w-]{1,38}$/.test(c) && !/\d{3,}/.test(c) && !/^(css|sc|jsx|svelte|ng)[-_]/i.test(c);
  };
  var seg = function (node) {
    if (node.id && !/\d{4,}/.test(node.id)) {
      var byId = '#' + escp(node.id);
      if (count(byId) === 1) return { s: byId, abs: true };
    }
    var s = node.tagName.toLowerCase();
    var cls = Array.prototype.filter.call(node.classList, stableClass).slice(0, 2);
    for (var k = 0; k < cls.length; k++) s += '.' + escp(cls[k]);
    return { s: s, abs: false };
  };
  var info = function (sel) {
    var t = (el.innerText || el.alt || el.title || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    return { selector: sel, tag: el.tagName.toLowerCase(), text: t, matches: count(sel) };
  };
  var own = seg(el);
  if (count(own.s) === 1) return info(own.s);
  var parts = [];
  var node = el;
  var sel = '';
  for (var depth = 0; node && node !== document.documentElement && depth < 30; depth++) {
    var sg = seg(node);
    var s2 = sg.s;
    if (!sg.abs && node.parentElement) {
      var tag = node.tagName;
      var sibs = Array.prototype.filter.call(node.parentElement.children, function (c) {
        return c.tagName === tag;
      });
      if (sibs.length > 1) s2 += ':nth-of-type(' + (Array.prototype.indexOf.call(sibs, node) + 1) + ')';
    }
    parts.unshift(s2);
    sel = parts.join(' > ');
    if (sg.abs || count(sel) === 1) return info(sel);
    node = node.parentElement;
  }
  return info(sel);
}

const pickScript = (x, y, climb) => `(${pick.toString()})(${Math.round(+x) || 0},${Math.round(+y) || 0},${climb ? 1 : 0})`;

module.exports = { hostKey, cssFor, pickScript };
