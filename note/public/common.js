(function () {
  'use strict';
  window.api = async function (method, url, body) {
    const generation = document.querySelector('meta[name="note-generation"]');
    const opt = { method, headers: { 'X-Note-Generation': generation ? generation.content : '' } };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    const r = await fetch(url, opt);
    let data = null;
    try { data = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error((data && data.error) || ('خطا ' + r.status));
    return data;
  };

  // In-page dialogs: native prompt()/confirm() are blocked in some browsers/webviews/PWAs.
  function dialog(title, opts) {
    return new Promise(function (resolve) {
      const m = document.createElement('div'); m.className = 'modal';
      const box = document.createElement('div'); box.className = 'box';
      const h = document.createElement('h3'); h.className = 'ttl'; h.style.whiteSpace = 'pre-line'; h.textContent = title;
      box.appendChild(h);
      let inp = null;
      if (opts.input) {
        inp = document.createElement('input'); inp.type = 'text'; inp.value = opts.value || '';
        inp.style.cssText = 'width:100%;box-sizing:border-box;padding:8px 10px;margin:4px 0 12px;border:1px solid var(--line-strong);border-radius:10px;background:var(--surface);color:var(--ink);font:inherit';
        box.appendChild(inp);
      }
      const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;justify-content:flex-start;margin-top:8px';
      const ok = document.createElement('button'); ok.type = 'button'; ok.textContent = opts.okText || 'تأیید';
      const no = document.createElement('button'); no.type = 'button'; no.textContent = 'انصراف';
      row.appendChild(ok); row.appendChild(no); box.appendChild(row); m.appendChild(box); document.body.appendChild(m);
      function done(v) { m.remove(); resolve(v); }
      ok.onclick = function () { done(inp ? inp.value : true); };
      no.onclick = function () { done(inp ? null : false); };
      m.addEventListener('mousedown', function (e) { if (e.target === m) no.onclick(); });
      m.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') no.onclick();
        else if (e.key === 'Enter' && inp) { e.preventDefault(); ok.onclick(); }
      });
      (inp || ok).focus(); if (inp) inp.select();
    });
  }
  window.askText = function (title, value) { return dialog(title, { input: true, value: value }); };
  window.askConfirm = function (title) { return dialog(title, { okText: 'بله' }); };
  window.toast = function (msg, isErr) {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.className = 'show' + (isErr ? ' err' : '');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.className = ''; }, 2800);
  };
})();
