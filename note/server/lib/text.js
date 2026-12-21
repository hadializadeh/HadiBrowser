'use strict';
// Small text helpers shared by the server and the importer.

const ENT = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// HTML -> plain text (used for search and snippets)
function stripHtml(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/pre|\/small|\/article|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(lt|gt|amp|quot|#39|nbsp);/g, m => ENT[m])
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Normalise Persian/Arabic variants so search finds both spellings.
// IMPORTANT: every replacement keeps the string length (highlighting relies on it).
const DIGITS = '0123456789';
function norm(s) {
  return String(s)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/[٠-٩]/g, c => DIGITS[c.charCodeAt(0) - 0x0660])
    .replace(/[۰-۹]/g, c => DIGITS[c.charCodeAt(0) - 0x06f0])
    .replace(/[A-Z]/g, c => c.toLowerCase());
}

function highlight(s, terms) {
  const ns = norm(s);
  const marks = new Array(s.length).fill(false);
  for (const t of terms) {
    if (!t) continue;
    let i = ns.indexOf(t);
    while (i !== -1) {
      for (let k = i; k < i + t.length; k++) marks[k] = true;
      i = ns.indexOf(t, i + t.length);
    }
  }
  let out = '', open = false;
  for (let i = 0; i < s.length; i++) {
    if (marks[i] && !open) { out += '<mark>'; open = true; }
    if (!marks[i] && open) { out += '</mark>'; open = false; }
    out += esc(s[i]);
  }
  if (open) out += '</mark>';
  return out;
}

module.exports = { esc, stripHtml, norm, highlight };
