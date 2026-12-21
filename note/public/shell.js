(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const body = document.body;

  // ---- theme toggle ----
  const themeBtn = $('#theme');
  if (themeBtn) themeBtn.addEventListener('click', function () {
    const root = document.documentElement;
    const cur = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = cur === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('hd-theme', next); } catch (e) {}
  });

  // ---- mobile menu ----
  const setMenu = o => body.classList.toggle('menu-open', o);
  const menu = $('#menu'), scrim = $('#scrim');
  if (menu) menu.addEventListener('click', () => setMenu(!body.classList.contains('menu-open')));
  if (scrim) scrim.addEventListener('click', () => setMenu(false));

  // ---- dates (Persian calendar) ----
  $$('time[datetime]').forEach(function (t) {
    const d = new Date(t.getAttribute('datetime'));
    if (!isNaN(d)) t.textContent = (t.dataset.prefix || '') + d.toLocaleDateString('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' });
  });

  // ---- show the outline column only when the content area is wide enough for it ----
  (function () {
    const wrap = $('.content-wrap');
    if (!wrap) return;
    const fit = () => wrap.classList.toggle('roomy', wrap.clientWidth >= 1040);
    fit();
    if (window.ResizeObserver) new ResizeObserver(fit).observe(wrap); else window.addEventListener('resize', fit);
  })();

  // ---- "in this page" outline ----
  (function () {
    const content = $('#content'), toc = $('#toc');
    if (!content || !toc) return;
    let heads = $$('h2', content);
    if (heads.length < 2) heads = $$('h4', content);
    heads = heads.filter(h => h.textContent.trim());
    if (heads.length < 2) { toc.style.display = 'none'; return; }
    const title = document.createElement('p'); title.className = 'toc-title'; title.textContent = 'در این صفحه';
    const ul = document.createElement('ul');
    heads.forEach(function (h) {
      const li = document.createElement('li'), a = document.createElement('a');
      a.href = '#'; a.textContent = h.textContent.trim();
      a.addEventListener('click', e => { e.preventDefault(); h.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      li.appendChild(a); ul.appendChild(li);
    });
    toc.append(title, ul);
    const links = $$('a', ul);
    const io = new IntersectionObserver(function (es) {
      es.forEach(function (en) {
        if (en.isIntersecting) { links.forEach(l => l.classList.remove('on')); links[heads.indexOf(en.target)].classList.add('on'); }
      });
    }, { rootMargin: '-80px 0px -70% 0px' });
    heads.forEach(h => io.observe(h));
  })();

  // ---- copy button on code blocks (floating, never part of the saved content) ----
  (function () {
    const btn = document.createElement('button');
    btn.id = 'copybtn'; btn.type = 'button'; btn.textContent = 'کپی';
    document.body.appendChild(btn);
    let target = null, hideT = null;
    const hide = () => { btn.classList.remove('on'); target = null; };
    function show(pre) {
      if (body.classList.contains('editing')) return hide();
      clearTimeout(hideT);
      target = pre;
      const r = pre.getBoundingClientRect();
      btn.style.top = Math.max(r.top, 60) + 8 + 'px';
      btn.style.right = (innerWidth - r.right + 10) + 'px';
      btn.classList.add('on');
    }
    document.addEventListener('mouseover', function (e) {
      const pre = e.target.closest && e.target.closest('#content code > pre, #content xmp');
      if (pre) show(pre);
      else if (!e.target.closest('#copybtn')) { clearTimeout(hideT); hideT = setTimeout(hide, 250); }
    });
    window.addEventListener('scroll', hide, { passive: true });
    btn.addEventListener('click', async function () {
      if (!target) return;
      const text = target.innerText.replace(/\n$/, '');
      try { await navigator.clipboard.writeText(text); }
      catch (e) {
        const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      }
      btn.textContent = 'کپی شد ✓';
      setTimeout(() => { btn.textContent = 'کپی'; hide(); }, 1000);
    });
  })();

  // ---- quick search palette (Ctrl+K or "/") ----
  let pal = null;
  function openPalette() {
    if (pal) return;
    const returnTo = document.activeElement;
    pal = document.createElement('div');
    pal.className = 'palette';
    pal.innerHTML = '<div class="pal-box" role="dialog" aria-label="جستجو">' +
      '<input class="pal-input" type="search" placeholder="جستجو در همه‌ی صفحه‌ها یا پرش به یک صفحه…" autocomplete="off">' +
      '<div class="pal-list" role="listbox"></div>' +
      '<div class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd>انتخاب</span><span><kbd>Enter</kbd>باز کردن</span><span><kbd>Esc</kbd>بستن</span></div></div>';
    document.body.appendChild(pal);
    const input = $('.pal-input', pal), list = $('.pal-list', pal);
    let items = [], sel = 0, timer = null, seq = 0;

    const quick = $$('.side .pages a').map(a => ({ href: a.getAttribute('href'), title: a.textContent.trim(), snippet: '' }));
    function render() {
      if (!items.length) { list.innerHTML = '<div class="pal-empty">نتیجه‌ای پیدا نشد</div>'; return; }
      list.innerHTML = '';
      items.forEach(function (it, i) {
        const a = document.createElement('a');
        a.className = 'pal-item' + (i === sel ? ' sel' : '');
        a.href = it.href;
        const t = document.createElement('span'); t.className = 't'; t.textContent = it.title; a.appendChild(t);
        if (it.snippet) { const s = document.createElement('span'); s.className = 's'; s.innerHTML = it.snippet; a.appendChild(s); }
        a.addEventListener('mousemove', () => { if (sel !== i) { sel = i; mark(); } });
        list.appendChild(a);
      });
    }
    function mark() {
      $$('.pal-item', list).forEach((el, i) => el.classList.toggle('sel', i === sel));
      const el = $$('.pal-item', list)[sel]; if (el) el.scrollIntoView({ block: 'nearest' });
    }
    async function search() {
      const q = input.value.trim();
      if (!q) { items = quick; sel = 0; render(); return; }
      const my = ++seq;
      try {
        const r = await fetch('/api/search?q=' + encodeURIComponent(q));
        const d = await r.json();
        if (my !== seq) return;
        items = (d.hits || []).map(h => ({ href: '/page/' + h.id, title: h.title, snippet: h.snippet }));
        sel = 0; render();
      } catch (e) {}
    }
    function close() { pal.remove(); pal = null; if (returnTo && returnTo.focus) returnTo.focus(); }
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 120); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { sel = (sel + 1) % items.length; mark(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { sel = (sel - 1 + items.length) % items.length; mark(); } }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (items[sel] && (input.value.trim() === '' || !e.shiftKey)) location.href = items[sel].href;
        else if (input.value.trim()) location.href = '/search?q=' + encodeURIComponent(input.value.trim());
      }
    });
    pal.addEventListener('mousedown', e => { if (e.target === pal) close(); });
    items = quick; render(); input.focus();
  }
  document.addEventListener('click', e => { if (e.target.closest('[data-open-palette]')) { setMenu(false); openPalette(); } });
  document.addEventListener('keydown', function (e) {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
    else if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) { e.preventDefault(); openPalette(); }
  });
})();
