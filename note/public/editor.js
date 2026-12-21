(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const body = document.body;
  const id = body.dataset.pageId;
  const content = $('#content'), source = $('#source'), titleH = $('#page-title');
  const fTitle = $('#f-title'), fLabel = $('#f-label');
  let editing = false, dirty = false, srcMode = false, savedRange = null;

  const escHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function setDirty(v) { dirty = v !== false; body.classList.toggle('dirty', dirty); }

  // ---------- enter / leave edit mode ----------
  function enter() {
    if (editing) return;
    editing = true;
    body.classList.add('editing');
    content.contentEditable = 'true';
    content.spellcheck = false;
    ensureTail();
    history.replaceState(null, '', location.pathname + '?edit=1');
    content.focus();
  }
  async function leave() {
    if (dirty && !(await askConfirm('تغییرات ذخیره‌نشده از بین می‌رود. ادامه می‌دهید؟'))) return;
    setDirty(false);
    location.href = location.pathname;
  }

  // keep an empty paragraph at the end so there is always somewhere to click and type
  function ensureTail() {
    const l = content.lastElementChild;
    if (!l || l.tagName !== 'P' || l.textContent.trim() || l.querySelector('img')) {
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      content.appendChild(p);
    }
  }

  function domHtml() {
    const c = content.cloneNode(true);
    c.removeAttribute('contenteditable');
    c.removeAttribute('spellcheck');
    while (c.lastElementChild && c.lastElementChild.tagName === 'P' && !c.lastElementChild.textContent.trim() && !c.lastElementChild.querySelector('img')) {
      c.removeChild(c.lastElementChild);
    }
    return c.innerHTML.trim();
  }
  const getHtml = () => (srcMode ? source.value.trim() : domHtml());

  // ---------- save ----------
  async function save() {
    if (!fTitle.value.trim()) { toast('عنوان صفحه خالی است', true); fTitle.focus(); return; }
    const btn = $('#btn-save');
    btn.disabled = true;
    try {
      const r = await api('PUT', '/api/pages/' + id, { title: fTitle.value.trim(), label: fLabel.value.trim(), content: getHtml() });
      setDirty(false);
      titleH.textContent = r.title;
      document.title = r.title + ' · Note';
      toast('ذخیره شد ✓');
    } catch (e) {
      toast('ذخیره نشد: ' + e.message, true);
    } finally { btn.disabled = false; }
  }

  // ---------- selection helpers ----------
  document.addEventListener('selectionchange', function () {
    const s = getSelection();
    if (s.rangeCount && content.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange();
  });
  function restore() {
    content.focus();
    if (savedRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); }
  }
  function topOf(node) {
    while (node && node.parentNode !== content) node = node.parentNode;
    return node;
  }
  // top-level blocks touched by the current selection
  function topNodes() {
    const s = getSelection();
    if (!s.rangeCount) return [];
    const kids = [...content.childNodes];
    let a = kids.indexOf(topOf(s.anchorNode)), b = kids.indexOf(topOf(s.focusNode));
    if (a < 0 && b < 0) return kids.length ? [kids[kids.length - 1]] : [];
    if (a < 0) a = b; if (b < 0) b = a;
    return kids.slice(Math.min(a, b), Math.max(a, b) + 1);
  }
  const exec = (cmd, val) => document.execCommand(cmd, false, val);

  // ---------- commands ----------
  function block(tag) {
    const cur = (document.queryCommandValue('formatBlock') || '').toLowerCase().replace(/[<>]/g, '');
    exec('formatBlock', cur === tag && tag !== 'p' ? '<p>' : '<' + tag + '>');
  }
  function toggleBox() {
    const nodes = topNodes();
    if (!nodes.length) return;
    if (nodes.length === 1 && nodes[0].tagName === 'SMALL') {
      const n = nodes[0];
      while (n.firstChild) n.before(n.firstChild);
      n.remove();
    } else {
      const sm = document.createElement('small');
      nodes[0].before(sm);
      nodes.forEach(n => sm.appendChild(n));
    }
    setDirty(); ensureTail();
  }
  function codeBlock() {
    const nodes = topNodes();
    const sm = document.createElement('small'), code = document.createElement('code'), pre = document.createElement('pre');
    const text = nodes.map(n => (n.innerText !== undefined ? n.innerText : n.textContent)).join('\n').replace(/\n+$/, '');
    const hasText = nodes.some(n => (n.textContent || '').trim());
    if (hasText) pre.textContent = text; else pre.innerHTML = '<br>';
    code.appendChild(pre); sm.appendChild(code);
    if (!nodes.length) content.appendChild(sm);
    else if (hasText) { nodes[0].before(sm); nodes.forEach(n => n.remove()); }
    else nodes[nodes.length - 1].after(sm);
    setDirty(); ensureTail();
  }
  function setDir(dir) {
    topNodes().forEach(n => {
      if (n.nodeType !== 1) return;
      if (dir === 'ltr') { n.style.direction = 'ltr'; n.style.textAlign = 'left'; }
      else { n.style.removeProperty('direction'); n.style.removeProperty('text-align'); if (!n.getAttribute('style')) n.removeAttribute('style'); }
    });
    setDirty();
  }
  async function link() {
    const u = await askText('آدرس لینک برای متن انتخاب‌شده (برای برداشتن لینک، خالی بگذارید):', 'https://');
    if (u === null) return;
    restore();
    if (!u.trim() || u.trim() === 'https://') exec('unlink'); else exec('createLink', u.trim());
  }

  // ---------- uploads ----------
  async function upload(file) {
    const r = await fetch('/api/upload', {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name || ''), 'X-Note-Generation': document.querySelector('meta[name=note-generation]').content },
      body: file
    });
    let d = null; try { d = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error((d && d.error) || 'بارگذاری ناموفق بود');
    return d;
  }
  async function insertFiles(files) {
    for (const f of files) {
      try {
        toast('در حال بارگذاری ' + (f.name || 'تصویر') + ' …');
        const d = await upload(f);
        restore();
        exec('insertHTML', d.isImage ? '<img src="' + d.url + '">' : '<a href="' + d.url + '">' + escHtml(d.name) + '</a>');
        setDirty();
        toast('بارگذاری شد ✓');
      } catch (e) { toast(e.message, true); }
    }
  }

  // ---------- source (HTML) mode ----------
  function toggleSource() {
    if (!srcMode) {
      source.value = domHtml();
      content.style.display = 'none';
      source.style.display = 'block';
      srcMode = true;
      source.focus();
    } else {
      content.innerHTML = source.value;
      source.style.display = 'none';
      content.style.display = '';
      srcMode = false;
      ensureTail();
    }
    body.classList.toggle('src-mode', srcMode);
  }

  // ---------- version history ----------
  async function openHistory() {
    let list;
    try { list = (await api('GET', '/api/pages/' + id + '/versions')).versions; }
    catch (e) { toast(e.message, true); return; }
    const m = document.createElement('div');
    m.className = 'modal';
    const fmt = iso => new Date(iso).toLocaleString('fa-IR');
    m.innerHTML = '<div class="box"><p class="ttl">نسخه‌های قبلی این صفحه</p>' +
      (list.length ? list.map(v => '<div class="vrow"><span>' + escHtml(fmt(v.saved_at)) + '</span><button data-v="' + v.id + '">بارگذاری در ویرایشگر</button></div>').join('')
        : '<p class="note">هنوز نسخه‌ی قبلی‌ای وجود ندارد. بعد از اولین ذخیره‌ی تغییرات، نسخه‌ها اینجا نمایش داده می‌شوند.</p>') +
      '<p class="note"><button data-close="1">بستن</button></p></div>';
    m.addEventListener('click', async function (e) {
      if (e.target === m || e.target.dataset.close) return m.remove();
      const vid = e.target.dataset.v;
      if (!vid) return;
      try {
        const v = await api('GET', '/api/versions/' + vid);
        if (srcMode) source.value = v.content; else { content.innerHTML = v.content; ensureTail(); }
        fTitle.value = v.title;
        titleH.textContent = v.title;
        setDirty();
        m.remove();
        toast('نسخه‌ی قدیمی بارگذاری شد؛ برای برگرداندن، «ذخیره» را بزنید.');
      } catch (err) { toast(err.message, true); }
    });
    document.body.appendChild(m);
  }

  // ---------- wiring ----------
  const tools = $('#tools');
  tools.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
  tools.addEventListener('click', function (e) {
    const b = e.target.closest('button[data-cmd]');
    if (!b) return;
    const c = b.dataset.cmd;
    if (c === 'source') return toggleSource();
    if (c === 'history') return openHistory();
    if (srcMode) return;
    if (c === 'img') { restore(); return $('#pick-img').click(); }
    if (c === 'file') { restore(); return $('#pick-file').click(); }
    restore();
    switch (c) {
      case 'bold': case 'italic': case 'undo': case 'redo': exec(c); break;
      case 'p': case 'h2': case 'h3': case 'h4': case 'h6': block(c); break;
      case 'ul': exec('insertUnorderedList'); break;
      case 'ol': exec('insertOrderedList'); break;
      case 'hr': exec('insertHorizontalRule'); break;
      case 'box': toggleBox(); break;
      case 'code': codeBlock(); break;
      case 'ltr': case 'rtl': setDir(c); break;
      case 'link': link(); break;
    }
  });

  ['#pick-img', '#pick-file'].forEach(sel => {
    const el = $(sel);
    el.addEventListener('change', () => { insertFiles([...el.files]); el.value = ''; });
  });

  content.addEventListener('input', () => setDirty());
  source.addEventListener('input', () => setDirty());
  fTitle.addEventListener('input', () => { titleH.textContent = fTitle.value; setDirty(); });
  fLabel.addEventListener('input', () => setDirty());

  // paste: images are uploaded, everything else is inserted as plain text
  content.addEventListener('paste', function (e) {
    if (!editing) return;
    const cd = e.clipboardData;
    if (cd.files && cd.files.length) { e.preventDefault(); insertFiles([...cd.files]); return; }
    const t = cd.getData('text/plain');
    if (t) { e.preventDefault(); exec('insertText', t); }
  });
  content.addEventListener('dragover', e => { if (editing && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  content.addEventListener('drop', function (e) {
    if (!editing || !e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(e.clientX, e.clientY); if (r) savedRange = r; }
    insertFiles([...e.dataTransfer.files]);
  });

  $('#btn-edit').addEventListener('click', enter);
  $('#btn-save').addEventListener('click', save);
  $('#btn-close').addEventListener('click', leave);
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (editing) save(); }
  });
  window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  if (new URLSearchParams(location.search).get('edit') === '1') enter();
})();
