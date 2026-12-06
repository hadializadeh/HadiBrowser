'use strict';
// Hadi Drive v67: the diary. Folders (like Telegram topics) with cards (text + tags + star + attached files).
// A card is shown as a list (Telegram posts) or side by side (Pinterest). Entering a card is "blind" (nothing old is shown);
// seeing is by flipping pages. The old file explorer is still there (button "پوشه‌ها").
(() => {
  const P = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>',
    flip: '<rect x="4" y="5" width="13" height="15" rx="2"/><path d="M8 3h11a1 1 0 0 1 1 1v13"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4-4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    back: '<path d="M9 6l6 6-6 6"/>',
    fwd: '<path d="M15 6l-6 6 6 6"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
    cloud: '<path d="M7 18a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 8.5 4.5 4.5 0 0 1 17.5 18z"/>',
    sort: '<path d="M7 4v14M3 14l4 4 4-4M17 20V6M13 10l4-4 4 4"/>',
    bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
    italic: '<path d="M10 5h8M6 19h8M14 5l-4 14"/>',
    strike: '<path d="M5 12h14M16 7a4 4 0 0 0-4-2c-2.5 0-4 1.2-4 3 0 1.5 1 2.3 4 3M8 17a4 4 0 0 0 4 2c2.5 0 4-1.2 4-3"/>',
    code: '<path d="M9 7l-5 5 5 5M15 7l5 5-5 5"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    bullet: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
    clip: '<path d="M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7"/>',
    undo: '<path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>'
  };
  const COLORS = ['#2fb3a6', '#4f8cff', '#e0558a', '#f2a33a', '#9b6bff', '#3ecf8e', '#e5604d', '#8a96ad'];

  function mount(ctx) {
    const { root, h, api, fileUrl, toast, sure } = ctx;
    const NS = 'http://www.w3.org/2000/svg';
    const ic = (n) => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = P[n] || P.file; return s; };
    const fa = new Intl.NumberFormat('fa');
    const jdate = (t) => (t ? new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(t)) : '');
    const jtime = (t) => (t ? new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' }).format(new Date(t)) : '');
    const off = () => !!(ctx.status() && ctx.status().offline);
    const D = { view: 'home', folder: 'root', data: null, tree: [], flip: { hist: [], at: -1 }, q: '', tag: '', composer: null, timer: null, upBusy: 0 };
    const alive = () => document.body.contains(D.el);

    // ------------------------------------------------------------ text: Telegram-like markers, drawn safely (everything is escaped, only our own tags are made)
    const URL_OK = /^https?:\/\//i;
    function inline(raw, into) {
      const re = /`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^\n]+?)\*\*|__([^\n]+?)__|~~([^\n]+?)~~|(https?:\/\/[^\s<]*[^\s<.,;:!?)\]،؛])/g;
      let last = 0;
      let m;
      while ((m = re.exec(raw))) {
        if (m.index > last) into.append(document.createTextNode(raw.slice(last, m.index)));
        if (m[1] !== undefined) into.append(h('code', { text: m[1] }));
        else if (m[2] !== undefined && URL_OK.test(m[3])) { const a = h('a', { href: m[3], target: '_blank', rel: 'noopener noreferrer' }); inline(m[2], a); into.append(a); }
        else if (m[4] !== undefined) { const b = h('b'); inline(m[4], b); into.append(b); }
        else if (m[5] !== undefined) { const i = h('i'); inline(m[5], i); into.append(i); }
        else if (m[6] !== undefined) { const s = h('s'); inline(m[6], s); into.append(s); }
        else if (m[7] !== undefined) into.append(h('a', { href: m[7], target: '_blank', rel: 'noopener noreferrer', text: m[7] }));
        else into.append(document.createTextNode(m[0]));
        last = re.lastIndex;
      }
      if (last < raw.length) into.append(document.createTextNode(raw.slice(last)));
    }
    function richText(text) {
      const box = h('div', { class: 'rt' });
      let ul = null;
      for (const line of String(text || '').split('\n')) {
        const li = /^\s*[-•]\s+(.*)$/.exec(line);
        if (li) { if (!ul) { ul = h('ul'); box.append(ul); } const e = h('li', { dir: 'auto' }); inline(li[1], e); ul.append(e); continue; }
        ul = null;
        if (!line.trim()) { box.append(h('div', { class: 'gap' })); continue; }
        const e = h('div', { class: 'ln', dir: 'auto' });
        inline(line, e);
        box.append(e);
      }
      return box;
    }

    // ------------------------------------------------------------ small dialogs and menus
    function closeMenu() { document.querySelectorAll('.dmenu').forEach((x) => x.remove()); }
    function menu(anchor, items) {
      closeMenu();
      const m = h('div', { class: 'dmenu' }, items.filter(Boolean).map(([label, fn, bad]) => h('button', { class: 'dmi' + (bad ? ' bad' : ''), onclick: (e) => { e.stopPropagation(); closeMenu(); fn(); } }, label)));
      document.body.append(m);
      const r = anchor.getBoundingClientRect();
      m.style.top = Math.min(window.innerHeight - m.offsetHeight - 8, r.bottom + 4) + 'px';
      m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.left)) + 'px';
      setTimeout(() => { document.onclick = closeMenu; }, 0);
    }
    function askText(title, initial, ph) {
      return new Promise((resolve) => {
        const inp = h('input', { value: initial || '', placeholder: ph || '' });
        const done = (v) => { m.remove(); resolve(v); };
        const m = h('div', { class: 'modal' }, h('div', { class: 'card' }, h('h1', { text: title }), inp, h('div', { class: 'row' }, h('button', { onclick: () => done(inp.value.trim() || null) }, 'تأیید'), h('button', { class: 'ghost', onclick: () => done(null) }, 'انصراف'))));
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(inp.value.trim() || null); else if (e.key === 'Escape') done(null); });
        document.body.append(m);
        inp.focus();
        inp.select();
      });
    }
    const guard = async (fn) => {
      try { return await fn(); } catch (e) { if (e.code === 'locked') ctx.lock(); else toast(e.message); return undefined; }
    };
    const offBlock = () => { if (!off()) return false; toast('آفلاین است؛ نوشتن و تغییر فقط با اینترنت ممکن است'); return true; };

    // ------------------------------------------------------------ data
    const pathName = (id) => {
      const by = new Map(D.tree.map((f) => [f.id, f]));
      const out = [];
      let cur = by.get(id);
      let g = 0;
      while (cur && g++ < 50) { out.unshift(cur.name); cur = by.get(cur.parent); }
      return out.join(' › ');
    };
    async function loadTree() { try { D.tree = (await api('GET', '/api/tree')).folders || []; } catch { /* the list is only for names */ } }
    async function loadFolder() {
      const d = await guard(() => api('GET', '/api/cards?folder=' + encodeURIComponent(D.folder)));
      if (d) { D.data = d; render(); }
    }
    async function refresh() {
      if (D.view === 'home' || D.view === 'folder') await loadFolder();
      else if (D.view === 'trash') await showTrash();
      else if (D.view === 'search') await runSearch();
    }

    // ------------------------------------------------------------ shell
    function shell() {
      D.upChip = h('span', { class: 'dchip', hidden: true });
      D.main = h('main', { class: 'dmain' });
      D.el = h('div', { class: 'diary' },
        h('header', { class: 'dhead' },
          h('div', { class: 'title' }, ic('book'), 'دفترچه'),
          h('button', { onclick: () => openComposer({ folder: D.view === 'folder' ? D.folder : localStorage.getItem('hd.lastFolder') || 'root' }) }, ic('plus'), 'کارت جدید'),
          h('button', { class: 'ghost', onclick: flipOpen }, ic('flip'), 'ورق بزن'),
          h('span', { class: 'sp' }),
          D.upChip,
          h('button', { class: 'ghost ib', title: 'جستجو', onclick: searchOpen }, ic('search')),
          h('button', { class: 'ghost ib', title: 'زباله‌دان', onclick: trashOpen }, ic('trash')),
          h('button', { class: 'ghost', title: 'نمای قدیمی با پوشه و فایل', onclick: () => ctx.toFiles() }, ic('folder'), 'پوشه‌ها'),
          h('button', { class: 'ghost ib', title: 'تنظیمات', onclick: () => ctx.settings() }, ic('gear')),
          h('button', { class: 'ghost ib', title: 'قفل کردن', onclick: () => ctx.lockNow() }, ic('lock'))),
        D.banner = h('div', { class: 'offbar', hidden: true }),
        D.main);
      root.replaceChildren(D.el);
    }
    function banner() {
      D.banner.hidden = !off();
      D.banner.replaceChildren();
      if (off()) D.banner.append(ic('cloud'), h('span', { class: 'sp', text: 'آفلاین هستی — خواندن و ورق زدن کار می‌کند، نوشتن و تغییر نه' }), h('button', { onclick: ctx.reconnect }, 'دوباره وصل شو'));
    }

    // ------------------------------------------------------------ cards
    const ext = (f) => (f.name.split('.').pop() || '').toLowerCase();
    const hereFile = (f) => !(off() && f.size > 0 && !(f.cached > 0));
    function lightbox(imgs, i) {
      const v = h('div', { id: 'viewer' });
      const body = h('div', { class: 'vb' });
      const show = () => {
        body.replaceChildren(h('img', { src: fileUrl(imgs[i].id), alt: imgs[i].name }));
        if (imgs.length > 1) body.append(h('button', { class: 'nav prev', onclick: () => { i = (i - 1 + imgs.length) % imgs.length; show(); } }, ic('back')), h('button', { class: 'nav next', onclick: () => { i = (i + 1) % imgs.length; show(); } }, ic('fwd')));
      };
      const close = () => { v.remove(); document.removeEventListener('keydown', key); };
      const key = (e) => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft') { i = (i + 1) % imgs.length; show(); } else if (e.key === 'ArrowRight') { i = (i - 1 + imgs.length) % imgs.length; show(); } };
      document.addEventListener('keydown', key);
      v.append(h('div', { class: 'vt' }, h('span', { class: 'nm', text: imgs[i].name }), h('a', { class: 'ib', href: fileUrl(imgs[i].id, true), title: 'ذخیره' }, ic('file')), h('button', { class: 'ib', onclick: close }, ic('x'))), body);
      document.body.append(v);
      show();
    }
    function media(c) {
      const files = c.files || [];
      const box = h('div', { class: 'dmedia' });
      const imgs = files.filter((f) => (f.mime || '').startsWith('image/') && hereFile(f));
      if (imgs.length) {
        const g = h('div', { class: 'gal n' + Math.min(imgs.length, 4) });
        imgs.slice(0, 4).forEach((f, i) => g.append(h('button', { class: 'gi', onclick: () => lightbox(imgs, i) }, h('img', { src: fileUrl(f.id), loading: 'lazy', alt: f.name }), i === 3 && imgs.length > 4 ? h('span', { class: 'more', text: '+' + fa.format(imgs.length - 4) }) : null)));
        box.append(g);
      }
      for (const f of files) {
        const m = (f.mime || '').toLowerCase();
        if (m.startsWith('image/') && hereFile(f)) continue;
        if (!hereFile(f)) { box.append(h('div', { class: 'dfile off' }, ic('file'), h('span', { class: 'nm', text: f.name }), h('span', { class: 'sz', text: 'آفلاین' }))); continue; }
        if (m.startsWith('video/')) box.append(h('video', { class: 'dvid', src: fileUrl(f.id), controls: true, preload: 'metadata' }));
        else if (m.startsWith('audio/')) box.append(h('div', { class: 'daud' }, h('span', { class: 'nm', text: f.name }), h('audio', { src: fileUrl(f.id), controls: true, preload: 'none' })));
        else box.append(h('a', { class: 'dfile', href: fileUrl(f.id, true), title: 'ذخیره' }, ic('file'), h('span', { class: 'nm', text: f.name }), h('span', { class: 'sz', text: ctx.sizeText(f.size || 0) })));
      }
      return box.childNodes.length ? box : null;
    }
    async function toggleStar(c) {
      if (offBlock()) return;
      const r = await guard(() => api('POST', '/api/card/save', { id: c.id, star: !c.star }));
      if (r) { c.star = r.card.star; if (c.id !== r.card.id) { c.id = r.card.id; c.virtual = false; } if (D.view === 'home' || D.view === 'folder' || D.view === 'flip') render(); else refresh(); }
    }
    function cardMenu(c, anchor, inTrash) {
      if (inTrash) {
        return menu(anchor, [['برگرداندن', async () => { await guard(() => api('POST', '/api/card/trash', { ids: [c.id], on: false })); showTrash(); }], ['حذف برای همیشه', () => purge([c], showTrash), true]]);
      }
      menu(anchor, [
        ['ویرایش', () => openComposer({ edit: c })],
        ['انتقال به فولدر دیگر', () => moveCard(c)],
        [c.virtual ? 'حذف برای همیشه' : 'حذف (به زباله‌دان)', () => (c.virtual ? purge([c], refresh) : trashCard(c)), true]
      ]);
    }
    async function purge(cards, after) {
      if (offBlock()) return;
      if (!(await sure('حذف برای همیشه', `${fa.format(cards.length)} کارت با فایل‌های پیوست برای همیشه از درایو حذف می‌شود.`, 'حذف'))) return;
      await guard(() => api('POST', '/api/card/purge', { ids: cards.map((c) => c.id) }));
      after();
    }
    async function trashCard(c) {
      if (offBlock()) return;
      await guard(() => api('POST', '/api/card/trash', { ids: [c.id], on: true }));
      toast('به زباله‌دان رفت');
      refresh();
    }
    async function moveCard(c) {
      if (offBlock()) return;
      await loadTree();
      const sel = folderSelect(c.folder);
      const m = h('div', { class: 'modal' }, h('div', { class: 'card' }, h('h1', { text: 'انتقال به…' }), sel, h('div', { class: 'row' },
        h('button', { onclick: async () => {
          m.remove();
          if (c.virtual) await guard(() => api('POST', '/api/move', { items: [{ kind: 'file', id: c.id.slice(2) }], to: sel.value }));
          else await guard(() => api('POST', '/api/card/move', { id: c.id, to: sel.value }));
          refresh();
        } }, 'انتقال'), h('button', { class: 'ghost', onclick: () => m.remove() }, 'انصراف'))));
      document.body.append(m);
    }
    function folderSelect(cur) {
      const sel = h('select', {}, h('option', { value: 'root', text: '(بدون فولدر)' }));
      for (const f of D.tree.slice().sort((a, b) => pathName(a.id).localeCompare(pathName(b.id), 'fa'))) sel.append(h('option', { value: f.id, text: pathName(f.id) }));
      sel.value = D.tree.some((f) => f.id === cur) ? cur : 'root';
      return sel;
    }
    function cardEl(c, o) {
      o = o || {};
      const when = c.created;
      const el = h('article', { class: 'dcard' + (c.star ? ' starred' : '') + (c.virtual ? ' virt' : '') });
      el.append(h('div', { class: 'dch' },
        h('span', { class: 'dd', title: jtime(when), text: jdate(when) }),
        o.where ? h('span', { class: 'dwhere', text: pathName(c.folder) || 'بدون فولدر' }) : null,
        h('span', { class: 'sp' }),
        o.trash ? null : h('button', { class: 'ib ghost sm' + (c.star ? ' on' : ''), title: 'ستاره (بیشتر در ورق زدن می‌آید)', onclick: () => toggleStar(c) }, ic('star')),
        h('button', { class: 'ib ghost sm', onclick: (e) => { e.stopPropagation(); cardMenu(c, e.currentTarget, !!o.trash); } }, ic('more'))));
      const md = media(c);
      if (md) el.append(md);
      if ((c.text || '').trim()) {
        const t = richText(c.text);
        if (o.clamp) {
          t.classList.add('clamp');
          el.append(t);
          if (c.text.split('\n').length > 7 || c.text.length > 420) el.append(h('button', { class: 'more-btn', onclick: (e) => { t.classList.toggle('clamp'); e.currentTarget.textContent = t.classList.contains('clamp') ? 'بیشتر' : 'کمتر'; } }, 'بیشتر'));
        } else el.append(t);
      }
      if ((c.tags || []).length) el.append(h('div', { class: 'dtags' }, c.tags.map((t) => h('button', { class: 'tag', onclick: () => { D.tag = D.tag === t ? '' : t; if (D.view === 'folder' || D.view === 'home') render(); else searchOpen(t); } }, '#' + t))));
      return el;
    }

    // ------------------------------------------------------------ home / folder
    function folderTile(f, small) {
      const col = f.color || '#8a96ad';
      const t = h('div', { class: 'tile' + (small ? ' small' : '') + (f.noFlip ? ' noflip' : ''), style: `--fc:${col}`, onclick: () => goFolder(f.id) },
        h('div', { class: 'tb' }, ic('folder')),
        h('div', { class: 'tn', text: f.name, dir: 'auto' }),
        h('div', { class: 'tc', text: fa.format(f.n || 0) + ' کارت' + (f.noFlip ? ' · بیرون از ورق زدن' : '') }),
        h('button', { class: 'ib ghost sm tm', onclick: (e) => { e.stopPropagation(); folderMenu(f, e.currentTarget); } }, ic('more')));
      return t;
    }
    function folderMenu(f, anchor) {
      menu(anchor, [
        ['تغییر نام', async () => { if (offBlock()) return; const n = await askText('تغییر نام', f.name); if (n) { await guard(() => api('POST', '/api/rename', { kind: 'folder', id: f.id, name: n })); refresh(); } }],
        ['رنگ', () => colorPick(f)],
        [f.noFlip ? 'به ورق زدن برگردان' : 'از ورق زدن بیرون بگذار', async () => { if (offBlock()) return; await guard(() => api('POST', '/api/folder/set', { id: f.id, noFlip: !f.noFlip })); refresh(); }],
        ['حذف فولدر و همهٔ کارت‌هایش', async () => { if (offBlock()) return; if (await sure('حذف فولدر', `«${f.name}» با همهٔ کارت‌ها و فایل‌هایش برای همیشه حذف می‌شود.`, 'حذف')) { await guard(() => api('POST', '/api/delete', { items: [{ kind: 'folder', id: f.id }] })); await loadTree(); refresh(); } }, true]
      ]);
    }
    function colorPick(f) {
      const m = h('div', { class: 'modal', onclick: (e) => e.target === m && m.remove() }, h('div', { class: 'card' }, h('h1', { text: 'رنگ فولدر' }),
        h('div', { class: 'colors' }, [...COLORS, ''].map((c) => h('button', { class: 'cdot' + (c === (f.color || '') ? ' on' : ''), style: c ? `background:${c}` : '', title: c || 'بدون رنگ', onclick: async () => { m.remove(); if (offBlock()) return; await guard(() => api('POST', '/api/folder/set', { id: f.id, color: c })); refresh(); } }, c ? '' : '×')))));
      document.body.append(m);
    }
    async function newFolder(parent) {
      if (offBlock()) return;
      const n = await askText('فولدر جدید', '', 'مثلاً: شعرها');
      if (!n) return;
      await guard(() => api('POST', '/api/folder', { parent, name: n }));
      await loadTree();
      refresh();
    }
    function goFolder(id) { D.folder = id; D.tag = ''; D.view = id === 'root' ? 'home' : 'folder'; D.data = null; render(); loadFolder(); }
    const viewKey = () => 'hd.dv.' + D.folder;
    const sortDir = () => localStorage.getItem('hd.dsort') || 'new';
    function renderFolder() {
      const d = D.data;
      D.main.replaceChildren();
      if (!d) { D.main.append(h('div', { class: 'spin' })); return; }
      const home = D.view === 'home';
      if (!home) {
        D.main.append(h('div', { class: 'crumbs dcr' }, h('button', { onclick: () => goFolder('root') }, 'دفترچه'), ...d.path.filter((p) => p.id !== 'root').flatMap((p) => [h('span', { class: 'sep' }, '›'), h('button', { onclick: () => goFolder(p.id) }, p.name)])));
      }
      if (d.folders.length || home) {
        D.main.append(h('div', { class: 'tiles' }, ...d.folders.slice().sort((a, b) => a.name.localeCompare(b.name, 'fa', { numeric: true })).map((f) => folderTile(f, !home)),
          h('button', { class: 'tile add', onclick: () => newFolder(D.folder) }, ic('plus'), h('span', { text: 'فولدر جدید' }))));
      }
      let cards = d.cards.slice();
      if (!home || cards.length) {
        const tags = new Map();
        for (const c of cards) for (const t of c.tags || []) tags.set(t, (tags.get(t) || 0) + 1);
        if (D.tag) cards = cards.filter((c) => (c.tags || []).includes(D.tag));
        const mode = localStorage.getItem(viewKey()) || 'list';
        const nw = sortDir() === 'new';
        cards.sort((a, b) => (nw ? 1 : -1) * ((b.created || 0) - (a.created || 0)));
        D.main.append(h('div', { class: 'dtool' },
          home ? h('b', { class: 'dsec', text: 'بدون فولدر' }) : null,
          ...[...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([t]) => h('button', { class: 'tag' + (D.tag === t ? ' on' : ''), onclick: () => { D.tag = D.tag === t ? '' : t; render(); } }, '#' + t)),
          h('span', { class: 'sp' }),
          h('button', { class: 'ghost ib', title: nw ? 'جدیدترین بالا' : 'قدیمی‌ترین بالا', onclick: () => { localStorage.setItem('hd.dsort', nw ? 'old' : 'new'); render(); } }, ic('sort')),
          h('button', { class: 'ghost ib', title: mode === 'list' ? 'نمایش کنار هم (پینترستی)' : 'نمایش لیستی (تلگرامی)', onclick: () => { localStorage.setItem(viewKey(), mode === 'list' ? 'grid' : 'list'); render(); } }, ic(mode === 'list' ? 'grid' : 'list'))));
        if (!cards.length) D.main.append(h('div', { class: 'empty' }, h('b', { text: D.tag ? 'کارتی با این برچسب نیست' : 'این فولدر هنوز کارتی ندارد' }), D.tag ? '' : 'با «کارت جدید» اولین کارت را بنداز.'));
        else D.main.append(h('div', { class: mode === 'list' ? 'dlist' : 'dgrid' }, cards.map((c) => cardEl(c, { clamp: mode === 'grid' }))));
      } else if (!d.folders.length) D.main.append(h('div', { class: 'empty' }, h('b', { text: 'دفترچه خالی است' }), 'یک فولدر بساز (مثلاً «شعرها») و با «کارت جدید» چیز بریز.'));
    }

    // ------------------------------------------------------------ composer: blind entry (nothing old is shown)
    async function openComposer(o) {
      await loadTree();
      const edit = o.edit || null;
      D.view = 'compose';
      D.composer = { edit, pending: [] };
      const C = D.composer;
      const ta = h('textarea', { class: 'dta', dir: 'auto', placeholder: 'بنویس…', rows: 8 });
      ta.value = edit ? edit.text || '' : '';
      const folder = folderSelect(edit ? edit.folder : o.folder);
      const tags = h('input', { dir: 'auto', placeholder: 'برچسب‌ها (با فاصله یا ویرگول جدا کن، مثلاً: شعر ایده)', value: edit ? (edit.tags || []).join(' ') : '' });
      let star = !!(edit && edit.star);
      const starBtn = h('button', { class: 'ghost' + (star ? ' on' : ''), onclick: () => { star = !star; starBtn.classList.toggle('on', star); } }, ic('star'), 'ستاره');
      const att = h('div', { class: 'datt' });
      const drawAtt = () => {
        att.replaceChildren(...(edit ? (edit.files || []).map((f) => h('span', { class: 'achip' }, ic('file'), h('span', { class: 'nm', text: f.name }), h('button', { class: 'ib ghost sm', title: 'حذف این فایل از کارت', onclick: async () => { if (offBlock()) return; if (await sure('حذف فایل', `«${f.name}» برای همیشه حذف می‌شود.`, 'حذف')) { await guard(() => api('POST', '/api/delete', { items: [{ kind: 'file', id: f.id }] })); edit.files = edit.files.filter((x) => x.id !== f.id); drawAtt(); } } }, ic('x')))) : []),
          ...C.pending.map((p, i) => h('span', { class: 'achip new' }, ic('clip'), h('span', { class: 'nm', text: p.name }), h('button', { class: 'ib ghost sm', onclick: () => { C.pending.splice(i, 1); drawAtt(); } }, ic('x')))));
      };
      const wrap = (a, b) => { const s = ta.selectionStart, e = ta.selectionEnd; const v = ta.value; ta.value = v.slice(0, s) + a + v.slice(s, e) + (b === undefined ? a : b) + v.slice(e); ta.focus(); ta.setSelectionRange(s + a.length, e + a.length); };
      const bullet = () => { const s = ta.selectionStart, e = ta.selectionEnd; const v = ta.value; const from = v.lastIndexOf('\n', s - 1) + 1; const mid = v.slice(from, e).split('\n').map((l) => (/^\s*[-•]\s/.test(l) ? l : '- ' + l)).join('\n'); ta.value = v.slice(0, from) + mid + v.slice(e); ta.focus(); ta.setSelectionRange(from, from + mid.length); };
      const link = async () => { const s = ta.selectionStart, e = ta.selectionEnd; const txt = ta.value.slice(s, e); const u = await askText('آدرس لینک', 'https://'); if (!u || !/^https?:\/\//i.test(u)) { if (u) toast('آدرس باید با http یا https شروع شود'); ta.focus(); return; } ta.value = ta.value.slice(0, s) + `[${txt || u}](${u})` + ta.value.slice(e); ta.focus(); };
      ta.addEventListener('keydown', (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        const k = e.key.toLowerCase();
        if (k === 'b') { e.preventDefault(); wrap('**'); } else if (k === 'i') { e.preventDefault(); wrap('__'); } else if (k === 'k') { e.preventDefault(); link(); } else if (e.shiftKey && k === 'x') { e.preventDefault(); wrap('~~'); } else if (k === 'enter') { e.preventDefault(); save(); }
      });
      const tb = h('div', { class: 'dtb' },
        h('button', { class: 'ghost ib', title: 'پررنگ (Ctrl+B)', onclick: () => wrap('**') }, ic('bold')),
        h('button', { class: 'ghost ib', title: 'کج (Ctrl+I)', onclick: () => wrap('__') }, ic('italic')),
        h('button', { class: 'ghost ib', title: 'خط‌خورده', onclick: () => wrap('~~') }, ic('strike')),
        h('button', { class: 'ghost ib', title: 'کد', onclick: () => wrap('`') }, ic('code')),
        h('button', { class: 'ghost ib', title: 'لینک (Ctrl+K)', onclick: link }, ic('link')),
        h('button', { class: 'ghost ib', title: 'فهرست', onclick: bullet }, ic('bullet')),
        h('span', { class: 'sp' }),
        h('button', { class: 'ghost', onclick: attach }, ic('clip'), 'افزودن فایل'));
      async function attach() {
        if (ctx.host && ctx.host.pickFiles) { const ps = await ctx.host.pickFiles(); (ps || []).forEach((p) => C.pending.push({ path: p, name: String(p).split(/[\\/]/).pop() })); drawAtt(); } else { const inp = h('input', { type: 'file', multiple: true }); inp.onchange = () => { [...inp.files].forEach((f) => C.pending.push({ file: f, name: f.name })); drawAtt(); }; inp.click(); }
      }
      C.drop = (files) => { files.forEach((f) => { const p = ctx.host && ctx.host.pathsOf ? ctx.host.pathsOf(f) : null; C.pending.push(p ? { path: p, name: f.name } : { file: f, name: f.name }); }); drawAtt(); };
      let saving = false;
      async function save() {
        if (saving || offBlock()) return;
        const hasFiles = C.pending.length || (edit && (edit.files || []).length);
        if (!ta.value.trim() && !hasFiles) { toast('چیزی ننوشته‌ای و فایلی هم نیست'); return; }
        saving = true;
        saveBtn.disabled = true;
        const r = await guard(() => api('POST', '/api/card/save', { id: edit ? edit.id : undefined, folder: folder.value, text: ta.value, tags: tags.value, star }));
        if (!r) { saving = false; saveBtn.disabled = false; return; }
        localStorage.setItem('hd.lastFolder', folder.value);
        const paths = C.pending.filter((p) => p.path).map((p) => p.path);
        if (paths.length) await guard(() => api('POST', '/api/upload-path', { paths, folder: r.card.folder, card: r.card.id }));
        for (const p of C.pending.filter((x) => x.file)) {
          try { await fetch(`http://127.0.0.1:${ctx.port()}/api/upload`, { method: 'PUT', headers: { 'x-hd-token': ctx.token(), 'x-hd-name': encodeURIComponent(p.file.name), 'x-hd-folder': r.card.folder, 'x-hd-card': r.card.id }, body: p.file }); } catch (e) { toast(e.message); }
        }
        saving = false;
        if (edit) { toast('ذخیره شد'); closeComposer(); return; }
        // blind entry: clear everything and stay, so the next one can be thrown in at once
        toast('ذخیره شد' + (C.pending.length ? ' — فایل‌ها در حال آپلودند' : ''));
        ta.value = ''; tags.value = ''; star = false; starBtn.classList.remove('on'); C.pending = []; drawAtt(); saveBtn.disabled = false; ta.focus();
        pollUp();
      }
      const saveBtn = h('button', { onclick: save }, ic('check'), edit ? 'ذخیرهٔ تغییرها' : 'ذخیره');
      D.main.replaceChildren(h('div', { class: 'compose' },
        h('div', { class: 'crumbs dcr' }, h('button', { onclick: closeComposer }, ic('back'), 'برگشت'), h('b', { text: edit ? 'ویرایش کارت' : 'کارت جدید' }), edit ? null : h('span', { class: 'hint', text: 'اینجا چیزی از کارت‌های قبلی دیده نمی‌شود' })),
        h('div', { class: 'cbox' }, h('label', { text: 'فولدر' }), folder, tb, ta, att, h('label', { text: 'برچسب' }), tags, h('div', { class: 'row' }, saveBtn, starBtn,
          h('span', { class: 'hint', text: 'Ctrl+Enter = ذخیره' })))));
      drawAtt();
      ta.focus();
    }
    function closeComposer() { D.composer = null; D.view = D.folder === 'root' ? 'home' : 'folder'; render(); loadFolder(); }

    // ------------------------------------------------------------ flip the pages
    async function flipOpen() { D.view = 'flip'; D.flip = { hist: [], at: -1 }; await flipNext(); }
    async function flipNext() {
      const cur = D.flip.hist[D.flip.at];
      if (D.flip.at < D.flip.hist.length - 1) { D.flip.at++; return render(); }
      const d = await guard(() => api('GET', '/api/cards/random?not=' + encodeURIComponent(cur ? cur.id : '')));
      if (!d) return;
      if (d.card) { D.flip.hist.push(d.card); D.flip.at = D.flip.hist.length - 1; } else D.flip.empty = !cur;
      render();
    }
    function flipBack() { if (D.flip.at > 0) { D.flip.at--; render(); } }
    function renderFlip() {
      const c = D.flip.hist[D.flip.at];
      D.main.replaceChildren(h('div', { class: 'flip' },
        h('div', { class: 'crumbs dcr' }, h('button', { onclick: () => goFolder('root') }, ic('back'), 'برگشت به دفترچه'), h('span', { class: 'hint', text: 'فلش چپ یا فاصله = ورق بعدی، فلش راست = قبلی' })),
        c ? h('div', { class: 'fcard' }, cardEl(c, { where: true })) : h('div', { class: 'empty' }, h('b', { text: 'کارتی برای ورق زدن نیست' }), 'یا هنوز کارتی نداری یا همهٔ فولدرها از ورق زدن بیرون گذاشته شده‌اند.'),
        h('div', { class: 'row fnav' }, h('button', { class: 'ghost', disabled: D.flip.at <= 0, onclick: flipBack }, 'قبلی'), h('button', { onclick: flipNext }, ic('flip'), 'ورق بعدی'),
          c ? h('button', { class: 'ghost', onclick: () => { goFolder(c.folder); } }, ic('folder'), 'برو به فولدرش') : null)));
    }

    // ------------------------------------------------------------ search (one step back on purpose) and trash
    function searchOpen(q) {
      D.view = 'search'; D.q = typeof q === 'string' ? q : '';
      const inp = h('input', { dir: 'auto', placeholder: 'جستجو در متن، برچسب و نام فایل…', value: D.q });
      D.sres = h('div', { class: 'sres' });
      let t;
      inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { D.q = inp.value.trim(); runSearch(); }, 300); });
      D.main.replaceChildren(h('div', { class: 'crumbs dcr' }, h('button', { onclick: () => goFolder('root') }, ic('back'), 'برگشت')), h('div', { class: 'sbox' }, inp), D.sres);
      inp.focus();
      loadTags();
      if (D.q) runSearch();
    }
    async function loadTags() {
      const d = await guard(() => api('GET', '/api/cards/tags'));
      if (d && D.view === 'search' && !D.q) D.sres.replaceChildren(h('div', { class: 'dtags big' }, d.tags.length ? d.tags.map((t) => h('button', { class: 'tag', onclick: () => searchOpen(t.tag) }, '#' + t.tag + ' · ' + fa.format(t.n))) : h('span', { class: 'hint', text: 'هنوز برچسبی نداری' })));
    }
    async function runSearch() {
      if (!D.q) return loadTags();
      const d = await guard(() => api('GET', '/api/cards/search?q=' + encodeURIComponent(D.q)));
      if (!d || D.view !== 'search') return;
      D.sres.replaceChildren(d.cards.length ? h('div', { class: 'dlist' }, d.cards.map((c) => cardEl(c, { where: true }))) : h('div', { class: 'empty' }, h('b', { text: 'چیزی پیدا نشد' })));
    }
    function trashOpen() { D.view = 'trash'; showTrash(); }
    async function showTrash() {
      const d = await guard(() => api('GET', '/api/cards/trash'));
      if (!d) return;
      D.main.replaceChildren(h('div', { class: 'crumbs dcr' }, h('button', { onclick: () => goFolder('root') }, ic('back'), 'برگشت'), h('b', { text: 'زباله‌دان' }), h('span', { class: 'sp' }),
        d.cards.length ? h('button', { class: 'danger', onclick: async () => { if (offBlock()) return; if (await sure('خالی کردن زباله‌دان', 'همهٔ کارت‌های زباله‌دان با فایل‌هایشان برای همیشه حذف می‌شوند.', 'حذف')) { await guard(() => api('POST', '/api/cards/purge-trash')); showTrash(); } } }, 'خالی کردن زباله‌دان') : null),
      d.cards.length ? h('div', { class: 'dlist' }, d.cards.map((c) => cardEl(c, { where: true, trash: true }))) : h('div', { class: 'empty' }, h('b', { text: 'زباله‌دان خالی است' })));
    }

    // ------------------------------------------------------------ main render + upload progress
    function render() {
      if (!alive()) return;
      banner();
      closeMenu();
      if (D.view === 'home' || D.view === 'folder') renderFolder();
      else if (D.view === 'flip') renderFlip();
    }
    async function pollUp() {
      clearInterval(D.timer);
      const tick = async () => {
        if (!alive()) { clearInterval(D.timer); return; }
        let jobs = [];
        try { jobs = (await api('GET', '/api/jobs')).jobs || []; ctx.setStatus(await api('GET', '/api/state')); } catch { return; }
        const n = jobs.filter((j) => j.kind === 'upload' && (j.state === 'running' || j.state === 'queued')).length;
        D.upChip.hidden = !n;
        D.upChip.textContent = n ? fa.format(n) + ' آپلود در جریان…' : '';
        if (D.upBusy && !n && (D.view === 'home' || D.view === 'folder')) loadFolder();
        D.upBusy = n;
        banner();
      };
      D.timer = setInterval(tick, 3000);
      tick();
    }
    document.onkeydown = (e) => {
      if (D.view !== 'flip' || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '') || document.querySelector('.modal,#viewer')) return;
      if (e.key === ' ' || e.key === 'ArrowLeft') { e.preventDefault(); flipNext(); } else if (e.key === 'ArrowRight') { e.preventDefault(); flipBack(); } else if (e.key === 'Escape') goFolder('root');
    };
    document.onclick = closeMenu;
    // dropping files on the composer attaches them to the card; elsewhere a drop does nothing
    let depth = 0;
    window.ondragenter = () => { depth++; };
    window.ondragleave = () => { depth = Math.max(0, depth - 1); };
    window.ondragover = (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); };
    window.ondrop = (e) => {
      depth = 0;
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault();
      if (D.view === 'compose' && D.composer && D.composer.drop) D.composer.drop([...e.dataTransfer.files]);
    };

    shell();
    D.main.append(h('div', { class: 'spin' }));
    loadTree().then(() => loadFolder());
    pollUp();
    return { refresh };
  }

  window.HDDiary = { mount };
})();
