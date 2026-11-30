// Applies the English translation to a page when the browser language is English (window.hadiLang, set by the preload).
(function () {
  if (window.hadiLang !== 'en' || !window.HadiI18n || !window.HADI_EN) return;
  const tr = window.HadiI18n.make(window.HADI_EN);
  const ATTRS = ['title', 'placeholder', 'alt', 'aria-label', 'data-tip'];
  const skip = (n) => n.parentNode && /^(SCRIPT|STYLE|TEXTAREA)$/.test(n.parentNode.nodeName);
  function node(n) {
    if (n.nodeType === 3) {
      if (skip(n)) return;
      const v = n.nodeValue;
      if (/[\u0600-\u06FF]/.test(v)) {
        const o = tr(v);
        if (o !== v) n.nodeValue = o;
      }
    } else if (n.nodeType === 1) {
      for (const a of ATTRS) {
        const v = n.getAttribute(a);
        if (v && /[\u0600-\u06FF]/.test(v)) {
          const o = tr(v);
          if (o !== v) n.setAttribute(a, o);
        }
      }
      if (n.nodeName === 'INPUT' && /^(button|submit)$/.test(n.type) && /[\u0600-\u06FF]/.test(n.value)) n.value = tr(n.value);
      for (let c = n.firstChild; c; c = c.nextSibling) node(c);
    }
  }
  function start() {
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    if (document.title) document.title = tr(document.title);
    node(document.documentElement);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') node(m.target);
        else if (m.type === 'attributes') node(m.target);
        else m.addedNodes.forEach(node);
      }
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  const oc = window.confirm.bind(window);
  const oa = window.alert.bind(window);
  window.confirm = (m) => oc(tr(String(m)));
  window.alert = (m) => oa(tr(String(m)));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
