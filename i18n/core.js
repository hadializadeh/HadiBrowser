// Tiny translator shared by the pages (window.HadiI18n) and the main process (require).
// translate(text): exact match first, then patterns that contain {0} {1} placeholders.
(function (g) {
  function make(dict) {
    const exact = new Map();
    const pats = [];
    const frags = []; // keys that start with '~': pieces of messages that code joins with other text; replaced inside a longer text when nothing else matched
    for (const k of Object.keys(dict)) {
      if (k[0] === '~') { frags.push([k.slice(1), dict[k]]); continue; }
      if (/\{\d+\}/.test(k)) {
        const re = new RegExp('^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d+\}/g, '([\\s\\S]+?)') + '$');
        pats.push([re, dict[k]]);
      } else exact.set(k, dict[k]);
    }
    pats.sort((a, b) => b[0].source.length - a[0].source.length);
    frags.sort((a, b) => b[0].length - a[0].length);
    return function translate(s) {
      if (typeof s !== 'string' || !s) return s;
      const t = s.trim();
      if (!t) return s;
      let out = exact.get(t);
      if (out === undefined) {
        for (const [re, en] of pats) {
          const m = t.match(re);
          if (m) {
            out = en.replace(/\{(\d+)\}/g, (_x, i) => (m[+i + 1] !== undefined ? (/[\u0600-\u06FF]/.test(m[+i + 1]) ? translate(m[+i + 1]) : m[+i + 1]) : ''));
            break;
          }
        }
      }
      if (out === undefined && frags.length && /[\u0600-\u06FF]/.test(t)) {
        let x = t;
        for (const [f, en] of frags) if (x.includes(f)) x = x.split(f).join(en);
        if (x !== t) out = x;
      }
      if (out === undefined) return s;
      const lead = s.match(/^\s*/)[0];
      const tail = s.match(/\s*$/)[0];
      return lead + out + tail;
    };
  }
  const api = { make };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.HadiI18n = api;
})(typeof window !== 'undefined' ? window : globalThis);
