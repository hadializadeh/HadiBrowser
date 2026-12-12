'use strict';
// Hadi Drive v68: the diary. Like a Telegram group with topics: the topics (with sub-topics) are in the side column, the chosen topic
// is shown in the display pane as a feed (Telegram posts) or as cards (Pinterest). Entering a card is "blind" (nothing old is shown);
// seeing is by flipping pages. A topic can be locked: key file on a flash + lock password + lock Secret Key (recovery code on paper).
// The old file explorer is still there (button "پوشه‌ها").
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
    play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
    lockopen: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/>',
    usb: '<rect x="8" y="3" width="8" height="7" rx="1"/><path d="M6 10h12v10a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z"/><path d="M10.5 6.5h.01M13.5 6.5h.01"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>'
  };
  const COLORS = ['#2fb3a6', '#4f8cff', '#e0558a', '#f2a33a', '#9b6bff', '#3ecf8e', '#e5604d', '#8a96ad'];

  // v69: the drive chooser + the lock screen are shared by the diary and the old files view (both need to open a locked topic)
  function lockTools(env) {
    const { ctx, h, ic, api, askText } = env;
    // a drive / folder / key-file chooser (the drive list comes from the engine; "other…" opens a native dialog)
    function drivePicker(o) {
      const sel = h('select', { class: 'ltr' });
      const info = h('div', { class: 'hint' });
      const KIND = { removable: 'فلش', fixed: 'دیسک ثابت', network: 'شبکه', cd: 'نوری', other: 'درایو' };
      let list = [];
      let custom = '';
      let last = o.key ? localStorage.getItem(o.key) || '' : '';
      const draw = () => {
        const keep = sel.value && sel.value !== '__other' ? sel.value : last;
        sel.replaceChildren(
          ...list.map((x) => h('option', { value: x.path, text: `${x.letter || x.path}  ${x.label || ''}  (${KIND[x.kind] || 'درایو'}${x.ready ? '' : '، آماده نیست'})` })),
          custom ? h('option', { value: custom, text: custom }) : null,
          h('option', { value: '__other', text: o.file ? 'فایل کلید را خودم انتخاب می‌کنم…' : 'پوشهٔ دیگر…' }));
        const opts = [...sel.options].map((x) => x.value);
        if (keep && opts.includes(keep)) sel.value = keep;
        else { const best = list.find((x) => x.kind === 'removable' && x.ready) || list.find((x) => x.ready); sel.value = best ? best.path : opts[0]; }
      };
      sel.addEventListener('change', async () => {
        if (sel.value === '__other') {
          let p = null;
          if (ctx.host && ctx.host.pickSaveDir) {
            if (o.file) { const r = ctx.host.pickKey ? await ctx.host.pickKey() : (await ctx.host.pickFiles()) || []; p = Array.isArray(r) ? r[0] : r; } else p = await ctx.host.pickSaveDir();
          } else p = await askText(o.file ? 'مسیر کامل فایل کلید' : 'مسیر پوشه', '', 'E:\\HadiDrive');
          if (p) { custom = p; last = p; }
          draw();
          if (p) sel.value = p;
        } else last = sel.value;
        if (o.key && sel.value && sel.value !== '__other') localStorage.setItem(o.key, sel.value);
      });
      async function refreshList() {
        info.textContent = 'در حال خواندن درایوها…';
        try { list = (await api('GET', '/api/lock/drives')).drives || []; info.textContent = list.length ? '' : 'درایوی پیدا نشد؛ فلش را وصل کن و تازه‌سازی را بزن'; } catch (e) { list = []; info.textContent = e.message; }
        draw();
      }
      draw();
      refreshList();
      return { el: h('div', { class: 'dpick' }, h('div', { class: 'row1' }, sel, h('button', { class: 'ghost ib', title: 'تازه‌سازی فهرست درایوها', onclick: refreshList }, ic('refresh'))), info), value: () => (sel.value === '__other' ? '' : sel.value), refresh: refreshList };
    }
    function lockScreen(f, lk, onOpened) {
      const err = h('div', { class: 'err' });
      const pick = drivePicker({ key: 'hd.lkdrive', file: true });
      const pw = h('input', { type: 'password', placeholder: 'رمز قفل', autocomplete: 'off' });
      const sk = h('input', { class: 'ltr', placeholder: lk.sk ? 'Secret Key روی این کامپیوتر یادداشت شده (خالی بگذار)' : 'Secret Key این قفل (XXXX-XXXX-…)', autocomplete: 'off', spellcheck: 'false' });
      const rem = h('input', { type: 'checkbox' });
      rem.checked = !!lk.sk;
      const rec = h('input', { class: 'ltr', placeholder: 'کد بازیابی (۸ گروه چهارتایی)', autocomplete: 'off', spellcheck: 'false' });
      const recBox = h('div', { hidden: true }, h('label', { text: 'کد بازیابی روی برگه' }), rec, h('p', { class: 'hint', text: 'با این کد بدون فلش و رمز باز می‌شود؛ بعد از باز شدن بهتر است «کلید جدید» بسازی.' }));
      const mainBox = h('div', {}, h('label', { text: 'فلش / درایوی که فایل کلید رویش است' }), pick.el,
        h('label', { text: 'رمز قفل' }), pw, h('label', { text: 'Secret Key قفل' }), sk,
        h('label', { class: 'check' }, rem, h('span', { text: 'Secret Key را روی این کامپیوتر نگه دار (داخل خزانهٔ رمزشدهٔ درایو)' })));
      let busy = false;
      const openBtn = h('button', { onclick: () => doOpen() }, ic('lockopen'), 'باز کن');
      async function doOpen() {
        if (busy) return;
        busy = true; openBtn.disabled = true; err.textContent = '';
        try {
          const body = !recBox.hidden ? { folder: lk.id, recovery: rec.value } : { folder: lk.id, path: pick.value(), password: pw.value, secretKey: sk.value.trim(), remember: rem.checked };
          await api('POST', '/api/lock/open', body);
          pw.value = ''; sk.value = ''; rec.value = '';
          await onOpened();
        } catch (e) {
          if (e.code === 'locked') { ctx.lock(); return; }
          err.textContent = e.message;
          if (e.code === 'lock-nokey' || e.code === 'lock-drive') pick.refresh();
          if (e.code === 'lock-need-sk') sk.focus();
        } finally { busy = false; openBtn.disabled = false; }
      }
      for (const i of [pw, sk, rec]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') doOpen(); });
      setTimeout(() => pw.focus(), 50);
      const swap = h('button', { class: 'ghost', onclick: () => { const on = recBox.hidden; recBox.hidden = !on; mainBox.hidden = on; swap.textContent = on ? 'با فلش و رمز' : 'کد بازیابی دارم'; (on ? rec : pw).focus(); } }, 'کد بازیابی دارم');
      return h('div', { class: 'lockscreen' }, h('div', { class: 'lcard' },
        h('div', { class: 'lbig' }, ic('lock')),
        h('h2', { text: f.name || 'تاپیک قفل‌دار', dir: 'auto' }),
        h('p', { class: 'hint', text: 'این تاپیک قفل است. فلش را وصل کن (اگر BitLocker دارد اول بازش کن)، درایو را انتخاب کن و رمز و Secret Key این قفل را بده.' }),
        h('div', { class: 'lform' }, mainBox, recBox, err, h('div', { class: 'row' }, openBtn, swap))));
    }
    return { drivePicker, lockScreen };
  }

  const mkIc = (n) => { const x = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); x.setAttribute('viewBox', '0 0 24 24'); x.innerHTML = P[n] || P.file; return x; };

  function mount(ctx) {
    const { root, h, api, fileUrl, toast, sure } = ctx;
    const NS = 'http://www.w3.org/2000/svg';
    const ic = (n) => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = P[n] || P.file; return s; };
    const fa = new Intl.NumberFormat('fa');
    const jdate = (t) => (t ? new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(t)) : '');
    const jtime = (t) => (t ? new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' }).format(new Date(t)) : '');
    const off = () => !!(ctx.status() && ctx.status().offline);
    const D = { view: 'folder', folder: localStorage.getItem('hd.lastTopic') || 'root', data: null, tree: [], rootN: 0, exp: null, pane: 'list', locks: (ctx.status() && ctx.status().locks) || { open: [], note: null }, seenNote: ((ctx.status() && ctx.status().locks && ctx.status().locks.note) || {}).at || 0, lastTouch: 0, flip: { hist: [], at: -1 }, q: '', tag: '', composer: null, timer: null, upBusy: 0 };
    const alive = () => document.body.contains(D.el);
    const LT = lockTools({ ctx, h, ic, api, askText });
    const drivePicker = LT.drivePicker;
    const lockScreen = (f, lk) => LT.lockScreen(f, lk, async () => { await loadTree(); await loadFolder(); });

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
    async function loadTree() {
      try { const r = await api('GET', '/api/tree'); D.tree = r.folders || []; D.rootN = r.rootN || 0; } catch { /* the list is only for names */ }
      if (D.folder !== 'root' && !D.tree.some((f) => f.id === D.folder)) D.folder = 'root';
      if (D.side) renderSide();
    }
    async function loadFolder() {
      const d = await guard(() => api('GET', '/api/cards?folder=' + encodeURIComponent(D.folder)));
      if (d) { D.data = d; render(); }
    }
    async function refresh() {
      await loadTree();
      if (D.view === 'folder') await loadFolder();
      else if (D.view === 'trash') await showTrash();
      else if (D.view === 'search') await runSearch();
    }

    // ------------------------------------------------------------ shell
    function newCardFolder() {
      const f = D.view === 'folder' && D.folder !== 'root' ? D.tree.find((x) => x.id === D.folder) : null;
      return f && !(f.locked && !f.open) ? f.id : localStorage.getItem('hd.lastFolder') || 'root';
    }
    function shell() {
      D.upChip = h('span', { class: 'dchip', hidden: true });
      D.main = h('main', { class: 'dmain' });
      D.side = h('aside', { class: 'dside' });
      D.split = h('div', { class: 'dsplit pane-list' }, D.side, D.main); // v85 (RTL: the first child is on the right = the topics column)
      D.el = h('div', { class: 'diary' },
        h('header', { class: 'dhead' },
          h('div', { class: 'title' }, ic('book'), 'دفترچه'),
          h('button', { onclick: () => openComposer({ folder: newCardFolder() }) }, ic('plus'), 'کارت جدید'),
          h('button', { class: 'ghost', onclick: flipOpen }, ic('flip'), 'ورق بزن'),
          h('span', { class: 'sp' }),
          D.upChip,
          h('button', { class: 'ghost ib', title: 'جستجو', onclick: searchOpen }, ic('search')),
          h('button', { class: 'ghost ib', title: 'زباله‌دان', onclick: trashOpen }, ic('trash')),
          h('button', { class: 'ghost', title: 'نمای قدیمی با پوشه و فایل', onclick: () => ctx.toFiles() }, ic('folder'), 'پوشه‌ها'),
          h('button', { class: 'ghost ib', title: 'تنظیمات', onclick: () => ctx.settings() }, ic('gear')),
          h('button', { class: 'ghost ib', title: 'قفل کردن درایو (همهٔ تاپیک‌های قفل‌دار هم بسته می‌شوند)', onclick: () => ctx.lockNow() }, ic('lock'))),
        D.banner = h('div', { class: 'offbar', hidden: true }),
        D.split);
      root.replaceChildren(D.el);
    }
    function banner() {
      D.banner.hidden = !off();
      D.banner.replaceChildren();
      if (off()) D.banner.append(ic('cloud'), h('span', { class: 'sp', text: 'آفلاین هستی — خواندن و ورق زدن کار می‌کند، نوشتن و تغییر نه' }), h('button', { onclick: ctx.reconnect }, 'دوباره وصل شو'));
    }
    function setPane(p) { D.pane = p; D.split.className = 'dsplit pane-' + p; }
    function enter(view) { D.view = view; setPane('view'); renderSide(); } // flip / search / trash / compose fill the display pane (on a narrow window it is shown instead of the list)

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
      if (r) { c.star = r.card.star; if (c.id !== r.card.id) { c.id = r.card.id; c.virtual = false; } if (D.view === 'folder' || D.view === 'flip') render(); else refresh(); }
    }
    function cardMenu(c, anchor, inTrash) {
      if (inTrash) {
        return menu(anchor, [['برگرداندن', async () => { await guard(() => api('POST', '/api/card/trash', { ids: [c.id], on: false })); showTrash(); }], ['حذف برای همیشه', () => purge([c], showTrash), true]]);
      }
      menu(anchor, [
        ['ویرایش', () => openComposer({ edit: c })],
        ['انتقال به تاپیک دیگر', () => moveCard(c)],
        [c.virtual ? 'حذف برای همیشه' : 'حذف (به زباله‌دان)', () => (c.virtual ? purge([c], refresh) : trashCard(c)), true]
      ]);
    }
    async function purge(cards, after) {
      if (offBlock()) return;
      if (!(await sure('حذف برای همیشه', `${fa.format(cards.length)} کارت با فایل‌های پیوست برای همیشه از درایو حذف می‌شود.`, 'حذف'))) return;
      const r = await guard(() => api('POST', '/api/card/purge', { ids: cards.map((c) => c.id) }));
      if (r && r.pending) toast(`${fa.format(r.pending)} پست هنوز از تلگرام پاک نشده${r.error ? ' (' + r.error + ')' : ''}؛ خودکار دوباره تلاش می‌شود`);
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
      const sel = h('select', {}, h('option', { value: 'root', text: '(عمومی، بدون تاپیک)' }));
      for (const f of D.tree.filter((x) => !closedLock(x)).sort((a, b) => pathName(a.id).localeCompare(pathName(b.id), 'fa'))) sel.append(h('option', { value: f.id, text: pathName(f.id) }));
      sel.value = D.tree.some((f) => f.id === cur) ? cur : 'root';
      return sel;
    }
    function cardEl(c, o) {
      o = o || {};
      const when = c.created;
      const el = h('article', { class: 'dcard' + (c.star ? ' starred' : '') + (c.virtual ? ' virt' : '') });
      el.append(h('div', { class: 'dch' },
        h('span', { class: 'dd', title: jtime(when), text: jdate(when) }),
        o.where ? h('span', { class: 'dwhere', text: pathName(c.folder) || 'عمومی' }) : null,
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
      if ((c.tags || []).length) el.append(h('div', { class: 'dtags' }, c.tags.map((t) => h('button', { class: 'tag', onclick: () => { D.tag = D.tag === t ? '' : t; if (D.view === 'folder') render(); else searchOpen(t); } }, '#' + t))));
      return el;
    }

    // ------------------------------------------------------------ topics (the side column)
    const byName = (a, b) => a.name.localeCompare(b.name, 'fa', { numeric: true });
    const treeBy = () => new Map(D.tree.map((f) => [f.id, f]));
    const closedLock = (f) => !!(f && f.locked && !f.open);
    const lockedAbove = (id) => { const by = treeBy(); let cur = by.get(id); let g = 0; while (cur && g++ < 50) { if (cur.locked) return cur; cur = by.get(cur.parent); } return null; };
    const hasLockBelow = (id) => D.tree.some((f) => f.parent === id && (f.locked || hasLockBelow(f.id)));
    const expSet = () => D.exp || (D.exp = new Set((() => { try { return JSON.parse(localStorage.getItem('hd.exp') || '[]'); } catch { return []; } })()));
    const saveExp = () => localStorage.setItem('hd.exp', JSON.stringify([...expSet()]));
    function toggleExp(id) { const e = expSet(); if (e.has(id)) e.delete(id); else e.add(id); saveExp(); renderSide(); }
    function topicRow(f, depth) {
      const kids = D.tree.some((x) => x.parent === f.id) && !closedLock(f);
      const shut = closedLock(f);
      const sel = D.folder === f.id && (D.view === 'folder' || D.view === 'compose');
      return h('div', { class: 'trow' + (sel ? ' on' : '') + (f.noFlip ? ' noflip' : '') + (shut ? ' shut' : ''), style: `--fc:${f.color || '#8a96ad'};padding-inline-start:${6 + depth * 16}px`, title: f.name, onclick: () => goFolder(f.id), oncontextmenu: (e) => { e.preventDefault(); folderMenu(f, e.currentTarget); } },
        h('button', { class: 'tw' + (kids ? '' : ' none') + (expSet().has(f.id) ? ' exp' : ''), tabindex: '-1', onclick: (e) => { e.stopPropagation(); toggleExp(f.id); } }, ic('fwd')),
        h('span', { class: 'tdot' }, ic(f.locked ? (f.open ? 'lockopen' : 'lock') : 'folder')),
        h('span', { class: 'tnm', text: f.name, dir: 'auto' }),
        shut ? null : h('span', { class: 'tcn', text: f.n ? fa.format(f.n) : '' }),
        h('button', { class: 'ib ghost sm tm', tabindex: '-1', onclick: (e) => { e.stopPropagation(); folderMenu(f, e.currentTarget); } }, ic('more')));
    }
    function renderSide() {
      if (!D.side) return;
      const rows = [h('div', { class: 'trow root' + (D.folder === 'root' && (D.view === 'folder' || D.view === 'compose') ? ' on' : ''), onclick: () => goFolder('root') },
        h('span', { class: 'tw none' }), h('span', { class: 'tdot' }, ic('book')), h('span', { class: 'tnm', text: 'عمومی (بدون تاپیک)' }), h('span', { class: 'tcn', text: D.rootN ? fa.format(D.rootN) : '' }))];
      const walk = (pid, depth) => {
        for (const f of D.tree.filter((x) => x.parent === pid).sort(byName)) {
          rows.push(topicRow(f, depth));
          if (expSet().has(f.id) && !closedLock(f)) walk(f.id, depth + 1);
        }
      };
      walk('root', 0);
      D.side.replaceChildren(
        h('div', { class: 'sh' }, h('b', { text: 'تاپیک‌ها' }), h('span', { class: 'sp' }),
          h('button', { class: 'ghost ib sm', title: 'تاپیک جدید', onclick: () => newFolder('root') }, ic('plus')),
          h('button', { class: 'ghost ib sm', title: 'تنظیمات قفل‌ها', onclick: lockSettings }, ic('key'))),
        h('div', { class: 'tlist' }, rows));
    }
    function folderMenu(f, anchor) {
      const above = lockedAbove(f.id);
      const items = [];
      if (f.locked) {
        if (f.open) items.push(['قفل کن (ببند)', () => closeTopic(f.id)], ['کلید جدید (فلش، رمز و کد بازیابی تازه)…', () => lockWizard(f, true)], ['برداشتن قفل…', () => removeLock(f)]);
        else items.push(['باز کردن…', () => goFolder(f.id)]);
      } else if (!above && !hasLockBelow(f.id)) items.push(['قفل سخت‌افزاری…', () => lockWizard(f, false)]);
      if (!closedLock(f)) items.push(['زیرتاپیک جدید…', () => newFolder(f.id)]);
      items.push(
        ['تغییر نام', async () => { if (offBlock()) return; const n = await askText('تغییر نام', f.name); if (n) { await guard(() => api('POST', '/api/rename', { kind: 'folder', id: f.id, name: n })); refresh(); } }],
        ['رنگ', () => colorPick(f)],
        [f.noFlip ? 'به ورق زدن برگردان' : 'از ورق زدن بیرون بگذار', async () => { if (offBlock()) return; await guard(() => api('POST', '/api/folder/set', { id: f.id, noFlip: !f.noFlip })); refresh(); }],
        ['حذف تاپیک و همهٔ کارت‌هایش', async () => { if (offBlock()) return; if (await sure('حذف تاپیک', `«${f.name}» با همهٔ زیرتاپیک‌ها، کارت‌ها و فایل‌هایش برای همیشه حذف می‌شود.`, 'حذف')) { const r = await guard(() => api('POST', '/api/delete', { items: [{ kind: 'folder', id: f.id }] })); if (r && D.folder === f.id) D.folder = 'root'; await refresh(); if (r) render(); } }, true]);
      menu(anchor, items);
    }
    function colorPick(f) {
      const m = h('div', { class: 'modal', onclick: (e) => e.target === m && m.remove() }, h('div', { class: 'card' }, h('h1', { text: 'رنگ تاپیک' }),
        h('div', { class: 'colors' }, [...COLORS, ''].map((c) => h('button', { class: 'cdot' + (c === (f.color || '') ? ' on' : ''), style: c ? `background:${c}` : '', title: c || 'بدون رنگ', onclick: async () => { m.remove(); if (offBlock()) return; await guard(() => api('POST', '/api/folder/set', { id: f.id, color: c })); refresh(); } }, c ? '' : '×')))));
      document.body.append(m);
    }
    async function newFolder(parent) {
      if (offBlock()) return;
      const n = await askText(parent === 'root' ? 'تاپیک جدید' : 'زیرتاپیک جدید', '', 'مثلاً: شعرها');
      if (!n) return;
      await guard(() => api('POST', '/api/folder', { parent, name: n }));
      if (parent !== 'root') { expSet().add(parent); saveExp(); }
      await loadTree();
      if (D.view === 'folder') loadFolder();
    }
    async function goFolder(id) {
      if (D.view === 'compose' && D.composer && D.composer.dirty && D.composer.dirty()) {
        if (!(await sure('رها کردن نوشته', 'چیزی که نوشته‌ای هنوز ذخیره نشده؛ اگر بیرون بروی از بین می‌رود.', 'بیرون برو'))) return;
      }
      D.composer = null;
      D.folder = id;
      D.tag = '';
      D.view = 'folder';
      D.data = null;
      D.pane = 'view';
      const by = treeBy();
      let cur = by.get(id);
      let g = 0;
      while (cur && by.get(cur.parent) && g++ < 50) { expSet().add(cur.parent); cur = by.get(cur.parent); }
      saveExp();
      localStorage.setItem('hd.lastTopic', id);
      render();
      loadFolder();
    }

    // ------------------------------------------------------------ the display pane: feed (Telegram) or cards (Pinterest)
    const viewKey = () => 'hd.dv.' + D.folder;
    const sortDir = () => localStorage.getItem('hd.dsort') || 'new';
    async function closeTopic(id) {
      await guard(() => api('POST', '/api/lock/close', { folder: id }));
      await loadTree();
      if (D.view === 'folder') await loadFolder();
      toast('تاپیک قفل شد');
    }
    async function removeLock(f) {
      if (offBlock()) return;
      if (!(await sure('برداشتن قفل', `«${f.name}» دیگر قفل نخواهد داشت و بدون فلش و رمز قفل، فقط با رمز خود درایو باز می‌شود. فایل‌های کلید قبلی بی‌اثر می‌شوند.`, 'قفل را بردار'))) return;
      if (await guard(() => api('POST', '/api/lock/remove', { folder: f.id }))) { toast('قفل برداشته شد'); await refresh(); }
    }
    function renderFolder() {
      const d = D.data;
      D.main.replaceChildren();
      if (!d) { D.main.append(h('div', { class: 'spin' })); return; }
      const f = D.tree.find((x) => x.id === D.folder);
      const lk = d.lock;
      const crumbs = d.path.filter((p) => p.id !== 'root');
      const mode = localStorage.getItem(viewKey()) || 'list';
      const nw = sortDir() === 'new';
      const shut = !!(lk && !lk.open);
      const top = h('div', { class: 'dtop' },
        h('button', { class: 'ghost ib nb', title: 'تاپیک‌ها', onclick: () => setPane('list') }, ic('back')),
        h('div', { class: 'ttl' }, h('b', { text: crumbs.length ? crumbs[crumbs.length - 1].name : 'عمومی (بدون تاپیک)', dir: 'auto' }),
          crumbs.length > 1 ? h('span', { class: 'hint', text: crumbs.slice(0, -1).map((p) => p.name).join(' › ') }) : null),
        h('span', { class: 'sp' }),
        lk && lk.open ? h('span', { class: 'lkchip', title: lk.via === 'recovery' ? 'با کد بازیابی باز شده؛ فلشی برای پایش نیست' : 'تا وقتی فلش وصل است و بی‌کار نشده‌ای باز می‌ماند' }, ic('lockopen'), lk.via === 'recovery' ? 'باز (کد بازیابی)' : 'باز') : null,
        lk && lk.open ? h('button', { class: 'ghost', onclick: () => closeTopic(lk.id) }, ic('lock'), 'قفل کن') : null,
        shut ? null : h('button', { class: 'ghost ib', title: nw ? 'جدیدترین بالا' : 'قدیمی‌ترین بالا', onclick: () => { localStorage.setItem('hd.dsort', nw ? 'old' : 'new'); render(); } }, ic('sort')),
        shut ? null : h('div', { class: 'seg' },
          h('button', { class: 'ghost' + (mode === 'list' ? ' act' : ''), title: 'فید: کارت‌ها زیر هم، مثل تلگرام', onclick: () => { localStorage.setItem(viewKey(), 'list'); render(); } }, ic('list'), 'فید'),
          h('button', { class: 'ghost' + (mode === 'grid' ? ' act' : ''), title: 'کارتی: چند ستون، مثل پینترست', onclick: () => { localStorage.setItem(viewKey(), 'grid'); render(); } }, ic('grid'), 'کارتی')));
      D.main.append(top);
      if (shut) { D.main.append(lockScreen(f || { id: lk.id, name: crumbs.length ? crumbs[crumbs.length - 1].name : '' }, lk)); return; }
      const body = h('div', { class: 'dbody' });
      D.main.append(body);
      let cards = d.cards.slice();
      const tags = new Map();
      for (const c of cards) for (const t of c.tags || []) tags.set(t, (tags.get(t) || 0) + 1);
      if (D.tag) cards = cards.filter((c) => (c.tags || []).includes(D.tag));
      cards.sort((a, b) => (nw ? 1 : -1) * ((b.created || 0) - (a.created || 0)));
      if (tags.size) body.append(h('div', { class: 'dtool' }, ...[...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([t]) => h('button', { class: 'tag' + (D.tag === t ? ' on' : ''), onclick: () => { D.tag = D.tag === t ? '' : t; render(); } }, '#' + t))));
      if (!cards.length) {
        const hasKids = D.tree.some((x) => x.parent === D.folder);
        const emptyAll = D.folder === 'root' && !D.tree.length;
        body.append(h('div', { class: 'empty' }, h('b', { text: D.tag ? 'کارتی با این برچسب نیست' : emptyAll ? 'دفترچه خالی است' : 'این تاپیک هنوز کارتی ندارد' }),
          D.tag ? '' : emptyAll ? 'با «+» بالای ستون کناری یک تاپیک بساز (مثلاً «شعرها») و با «کارت جدید» چیز بریز.' : hasKids ? 'زیرتاپیک‌هایش در ستون کناری‌اند؛ یا با «کارت جدید» اولین کارت را بنداز.' : 'با «کارت جدید» اولین کارت را بنداز.'));
      } else body.append(h('div', { class: mode === 'list' ? 'dlist' : 'dgrid' }, cards.map((c) => cardEl(c, { clamp: mode === 'grid' }))));
    }

    // ------------------------------------------------------------ locked topics
    function lockWizard(f, rekey) {
      if (offBlock()) return;
      let pending = null;
      const card = h('div', { class: 'card wide' });
      const m = h('div', { class: 'modal' }, card);
      document.body.append(m);
      const cancel = () => { if (pending) api('POST', '/api/lock/cancel', { pending }).catch(() => {}); pending = null; m.remove(); };
      const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('کپی شد'); } catch { toast('کپی نشد؛ دستی بنویس'); } };
      const keybox = (label, val) => h('div', { class: 'kb' }, h('label', { text: label }), h('div', { class: 'kv' }, h('code', { text: val }), h('button', { class: 'ghost sm', onclick: () => copy(val) }, 'کپی')));
      function step1() {
        const err = h('div', { class: 'err' });
        const p1 = h('input', { type: 'password', placeholder: 'رمز قفل (حداقل ۱۲ حرف)', autocomplete: 'off' });
        const p2 = h('input', { type: 'password', placeholder: 'رمز قفل را دوباره بنویس', autocomplete: 'off' });
        const go = h('button', { onclick: async () => {
          err.textContent = '';
          if (p1.value !== p2.value) { err.textContent = 'دو رمز یکی نیستند'; return; }
          go.disabled = true;
          try { const r = await api('POST', '/api/lock/prepare', { folder: f.id, password: p1.value }); pending = r.pending; step2(r); } catch (e) { err.textContent = e.message; go.disabled = false; }
        } }, 'ادامه');
        card.replaceChildren(h('h1', {}, ic('lock'), rekey ? `کلید جدید برای «${f.name}»` : `قفل کردن «${f.name}»`),
          h('p', { text: 'برای باز شدن این تاپیک چهار چیز لازم می‌شود: باز بودن خود درایو، فایل کلید روی فلش، رمز قفل، و Secret Key این قفل (که الان ساخته می‌شود).' }),
          rekey ? h('p', { class: 'warn', text: 'با کلید جدید، فایل کلید قبلی (هر چند کپی)، رمز قبلی و کد بازیابی قبلی از کار می‌افتند.' }) : null,
          h('label', { text: 'رمز قفل (جدا از رمز درایو انتخاب کن)' }), p1, p2, err,
          h('div', { class: 'row' }, go, h('button', { class: 'ghost', onclick: cancel }, 'انصراف')));
        p1.focus();
      }
      function step2(r) {
        const saved = h('div', { class: 'savedlist' });
        const pick = drivePicker({ key: 'hd.lkdrive' });
        const next = h('button', { disabled: true, onclick: () => step3(r) }, 'ادامه');
        const err = h('div', { class: 'err' });
        const save = h('button', { class: 'ghost', onclick: async () => {
          err.textContent = '';
          const t = pick.value();
          if (!t) { err.textContent = 'یک درایو انتخاب کن'; return; }
          save.disabled = true;
          try {
            const x = await api('POST', '/api/lock/keyfile', { pending, target: t });
            saved.replaceChildren(...x.saved.map((p) => h('div', { class: 'sv' }, ic('check'), h('span', { class: 'ltr', text: p }))));
            next.disabled = !x.saved.length;
          } catch (e) { err.textContent = e.message; }
          save.disabled = false;
        } }, ic('usb'), 'ذخیرهٔ فایل کلید روی این درایو');
        card.replaceChildren(h('h1', {}, ic('key'), 'کلیدها'),
          h('p', { class: 'warn', text: 'این دو را همین الان روی کاغذ بنویس؛ دوباره نشان داده نمی‌شوند. کد بازیابی را جدا از Secret Key و جدا از فلش نگه دار.' }),
          keybox('Secret Key این قفل', r.secretKey), keybox('کد بازیابی', r.recovery),
          h('label', { text: 'فایل کلید را روی فلش (یا هر درایو) ذخیره کن' }), pick.el, h('div', { class: 'row' }, save), saved, err,
          h('p', { class: 'hint', text: 'یک نسخه هم روی فلش دوم بگذار: درایو دیگر را انتخاب کن و دوباره بزن. فایل کلید به‌تنهایی چیزی باز نمی‌کند؛ رمز و Secret Key هم لازم است.' }),
          h('div', { class: 'row' }, next, h('button', { class: 'ghost', onclick: cancel }, 'انصراف')));
      }
      function step3(r) {
        const err = h('div', { class: 'err' });
        const code = h('input', { class: 'ltr', placeholder: 'کد بازیابی را از روی برگه دوباره بنویس', autocomplete: 'off', spellcheck: 'false' });
        const go = h('button', { onclick: async () => {
          err.textContent = ''; go.disabled = true;
          try {
            await api('POST', '/api/lock/commit', { pending, recovery: code.value });
            pending = null; m.remove();
            toast('تاپیک قفل شد؛ همین حالا باز است و با «قفل کن» بسته می‌شود');
            await loadTree();
            goFolder(f.id);
          } catch (e) { err.textContent = e.message; go.disabled = false; }
        } }, ic('lock'), 'قفل را فعال کن');
        card.replaceChildren(h('h1', {}, ic('check'), 'یک بار از روی برگه'),
          h('p', { text: 'برای اطمینان از اینکه کد بازیابی درست نوشته شده، آن را از روی برگه دوباره تایپ کن.' }), code, err,
          h('div', { class: 'row' }, go, h('button', { class: 'ghost', onclick: () => step2(r) }, 'برگشت')));
        code.addEventListener('keydown', (e) => { if (e.key === 'Enter') go.click(); });
        code.focus();
      }
      step1();
    }
    async function lockSettings() {
      const cfg = await guard(() => api('GET', '/api/lock/settings'));
      if (!cfg) return;
      const opts = [[0, 'هرگز'], [5, '۵ دقیقه'], [10, '۱۰ دقیقه'], [30, '۳۰ دقیقه'], [60, '۱ ساعت'], [120, '۲ ساعت'], [240, '۴ ساعت']];
      if (!opts.some((o) => o[0] === cfg.idleMin)) opts.push([cfg.idleMin, fa.format(cfg.idleMin) + ' دقیقه']);
      const idle = h('select', {}, opts.map(([v, t]) => h('option', { value: String(v), text: t })));
      idle.value = String(cfg.idleMin);
      const watch = h('input', { type: 'checkbox' });
      watch.checked = !!cfg.watch;
      const m = h('div', { class: 'modal', onclick: (e) => e.target === m && m.remove() }, h('div', { class: 'card' }, h('h1', {}, ic('key'), 'تنظیمات قفل تاپیک‌ها'),
        h('label', { text: 'بستن خودکار بعد از بی‌کاری' }), idle,
        h('label', { class: 'check' }, watch, h('span', { text: 'اگر فلش را کشیدم، تاپیک فوراً قفل شود' })),
        h('p', { class: 'hint', text: 'با قفل کردن درایو یا بستن برنامه هم همهٔ تاپیک‌ها بسته می‌شوند.' }),
        h('div', { class: 'row' }, h('button', { onclick: async () => { const r = await guard(() => api('POST', '/api/lock/settings', { idleMin: Number(idle.value), watch: watch.checked })); if (r) { m.remove(); toast('ذخیره شد'); } } }, 'ذخیره'), h('button', { class: 'ghost', onclick: () => m.remove() }, 'بستن'))));
      document.body.append(m);
    }

    // ------------------------------------------------------------ composer: blind entry (nothing old is shown)
    async function openComposer(o) {
      await loadTree();
      const edit = o.edit || null;
      enter('compose');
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
          ...C.pending.map((p, i) => h('span', { class: 'achip new' }, p.prev ? h('img', { class: 'apv', src: p.prev, alt: '' }) : ic('clip'), h('span', { class: 'nm', text: p.name }), h('button', { class: 'ib ghost sm', onclick: () => { if (p.prev) URL.revokeObjectURL(p.prev); C.pending.splice(i, 1); drawAtt(); } }, ic('x')))));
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
      C.dirty = () => (edit ? ta.value !== (edit.text || '') : !!ta.value.trim() || C.pending.length > 0);
      C.drop = (files) => { files.forEach((f) => { const p = ctx.host && ctx.host.pathsOf ? ctx.host.pathsOf(f) : null; C.pending.push(p ? { path: p, name: f.name } : { file: f, name: f.name }); }); drawAtt(); };
      // v69: Ctrl+V pastes a picture (Print Screen / Win+Shift+S / a copied image or file) as an attachment of the card; text paste is left alone
      let shotN = 0;
      const shotName = (type) => { const d = new Date(); const z = (n) => String(n).padStart(2, '0'); const ext = ((String(type || '').split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '')) || 'png'; return `Screenshot_${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}${shotN++ ? '_' + shotN : ''}.${ext}`; };
      const onPaste = (e) => {
        if (D.composer !== C || !alive()) { document.removeEventListener('paste', onPaste, true); return; }
        if (document.querySelector('.modal')) return;
        const cd = e.clipboardData;
        if (!cd) return;
        const got = [...(cd.files || [])];
        if (!got.length) for (const it of cd.items || []) if (it.kind === 'file') { const f = it.getAsFile(); if (f) got.push(f); }
        if (!got.length || (cd.getData('text/plain') || '').trim()) return; // nothing to attach, or it is text
        e.preventDefault();
        let n = 0;
        for (const f of got) {
          const real = ctx.host && ctx.host.pathsOf ? ctx.host.pathsOf(f) : '';
          if (real) { C.pending.push({ path: real, name: f.name }); n++; continue; }
          const isImg = /^image\//.test(f.type || '');
          const nm = !f.name || /^image\.\w+$/i.test(f.name) ? shotName(f.type) : f.name;
          const file = new File([f], nm, { type: f.type });
          C.pending.push({ file, name: nm, prev: isImg ? URL.createObjectURL(file) : '' });
          n++;
        }
        drawAtt();
        toast(n > 1 ? `${fa.format(n)} مورد به کارت اضافه شد` : 'عکس به کارت اضافه شد');
      };
      document.addEventListener('paste', onPaste, true);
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
        h('div', { class: 'crumbs dcr' }, h('button', { onclick: () => { if (ctx.compose && ctx.compose.fromFiles && !edit) { if (C.dirty()) { sure('رها کردن نوشته', 'چیزی که نوشته‌ای هنوز ذخیره نشده؛ اگر بیرون بروی از بین می‌رود.', 'بیرون برو').then((ok) => { if (ok) { ctx.compose = null; ctx.toFiles(); } }); } else { ctx.compose = null; ctx.toFiles(); } } else goFolder(D.folder); } }, ic('back'), 'برگشت'), h('b', { text: edit ? 'ویرایش کارت' : 'کارت جدید' }), edit ? null : h('span', { class: 'hint', text: 'اینجا چیزی از کارت‌های قبلی دیده نمی‌شود' })),
        h('div', { class: 'cbox' }, h('label', { text: 'تاپیک' }), folder, tb, ta, att, h('label', { text: 'برچسب' }), tags, h('div', { class: 'row' }, saveBtn, starBtn,
          h('span', { class: 'hint', text: 'Ctrl+Enter = ذخیره • Ctrl+V = چسباندن عکس (Print Screen)' })))));
      drawAtt();
      ta.focus();
    }
    function closeComposer() { D.composer = null; D.view = 'folder'; render(); loadFolder(); }

    // ------------------------------------------------------------ flip the pages
    async function flipOpen() { enter('flip'); D.flip = { hist: [], at: -1 }; await flipNext(); }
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
        h('div', { class: 'crumbs dcr' }, h('button', { onclick: () => goFolder(D.folder) }, ic('back'), 'برگشت به تاپیک'), h('span', { class: 'hint', text: 'فلش چپ یا فاصله = ورق بعدی، فلش راست = قبلی' })),
        c ? h('div', { class: 'fcard' }, cardEl(c, { where: true })) : h('div', { class: 'empty' }, h('b', { text: 'کارتی برای ورق زدن نیست' }), 'یا هنوز کارتی نداری، یا همهٔ تاپیک‌ها از ورق زدن بیرون گذاشته شده‌اند. تاپیک‌های قفل‌دار هیچ‌وقت در ورق زدن نمی‌آیند.'),
        h('div', { class: 'row fnav' }, h('button', { class: 'ghost', disabled: D.flip.at <= 0, onclick: flipBack }, 'قبلی'), h('button', { onclick: flipNext }, ic('flip'), 'ورق بعدی'),
          c ? h('button', { class: 'ghost', onclick: () => { goFolder(c.folder); } }, ic('folder'), 'برو به تاپیکش') : null)));
    }

    // ------------------------------------------------------------ search (one step back on purpose) and trash
    function searchOpen(q) {
      enter('search'); D.q = typeof q === 'string' ? q : '';
      const inp = h('input', { dir: 'auto', placeholder: 'جستجو در متن، برچسب و نام فایل…', value: D.q });
      D.sres = h('div', { class: 'sres' });
      let t;
      inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { D.q = inp.value.trim(); runSearch(); }, 300); });
      D.main.replaceChildren(h('div', { class: 'crumbs dcr' }, h('button', { onclick: () => goFolder(D.folder) }, ic('back'), 'برگشت')), h('div', { class: 'sbox' }, inp), D.sres);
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
    function trashOpen() { enter('trash'); showTrash(); }
    async function showTrash() {
      const d = await guard(() => api('GET', '/api/cards/trash'));
      if (!d) return;
      D.main.replaceChildren(h('div', { class: 'crumbs dcr' }, h('button', { onclick: () => goFolder(D.folder) }, ic('back'), 'برگشت'), h('b', { text: 'زباله‌دان' }), h('span', { class: 'sp' }),
        d.cards.length ? h('button', { class: 'danger', onclick: async () => { if (offBlock()) return; if (await sure('خالی کردن زباله‌دان', 'همهٔ کارت‌های زباله‌دان با فایل‌هایشان برای همیشه حذف می‌شوند.', 'حذف')) { await guard(() => api('POST', '/api/cards/purge-trash')); showTrash(); } } }, 'خالی کردن زباله‌دان') : null),
      d.cards.length ? h('div', { class: 'dlist' }, d.cards.map((c) => cardEl(c, { where: true, trash: true }))) : h('div', { class: 'empty' }, h('b', { text: 'زباله‌دان خالی است' })));
    }

    // ------------------------------------------------------------ main render + upload progress
    function render() {
      if (!alive()) return;
      banner();
      closeMenu();
      renderSide();
      D.split.className = 'dsplit pane-' + D.pane;
      if (D.view === 'folder') renderFolder();
      else if (D.view === 'flip') renderFlip();
    }
    async function pollUp() {
      clearInterval(D.timer);
      const tick = async () => {
        if (!alive()) { clearInterval(D.timer); return; }
        let jobs = [];
        let st = null;
        try { jobs = (await api('GET', '/api/jobs')).jobs || []; st = await api('GET', '/api/state'); ctx.setStatus(st); } catch { return; }
        lockEvents(st);
        const n = jobs.filter((j) => j.kind === 'upload' && (j.state === 'running' || j.state === 'queued')).length;
        D.upChip.hidden = !n;
        D.upChip.textContent = n ? fa.format(n) + ' آپلود در جریان…' : '';
        if (D.upBusy && !n && (D.view === 'folder')) loadFolder();
        D.upBusy = n;
        banner();
      };
      D.timer = setInterval(tick, 3000);
      tick();
    }
    // the engine closes a topic by itself (flash pulled out, idle): the page learns it here and shows the lock screen
    function lockEvents(st) {
      const lk = (st && st.locks) || { open: [], note: null };
      const sig = lk.open.slice().sort().join(',');
      let changed = D.lockSig !== undefined && D.lockSig !== sig;
      D.lockSig = sig;
      D.locks = lk;
      const note = lk.note;
      if (note && note.at > D.seenNote) {
        D.seenNote = note.at;
        const why = { flash: 'فلش برداشته شد؛ تاپیک قفل شد', idle: 'به‌خاطر بی‌کاری، تاپیک قفل شد' }[note.reason];
        if (why) toast(why);
        changed = true;
      }
      if (changed) refresh();
    }
    // while a topic is open the engine's idle clock is fed by what is done on this page
    const touch = () => {
      if (!alive() || !D.locks || !D.locks.open.length) return;
      const n = Date.now();
      if (n - D.lastTouch < 15000) return;
      D.lastTouch = n;
      api('POST', '/api/lock/touch', {}).catch(() => {});
    };
    for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'play', 'timeupdate']) document.addEventListener(ev, touch, { passive: true, capture: true }); // play / timeupdate: a film is being watched
    document.onkeydown = (e) => {
      if (D.view !== 'flip' || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '') || document.querySelector('.modal,#viewer')) return;
      if (e.key === ' ' || e.key === 'ArrowLeft') { e.preventDefault(); flipNext(); } else if (e.key === 'ArrowRight') { e.preventDefault(); flipBack(); } else if (e.key === 'Escape') goFolder(D.folder);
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
    loadTree().then(() => { D.lockSig = D.locks.open.slice().sort().join(','); if (ctx.compose) openComposer({ folder: ctx.compose.folder }); else loadFolder(); });
    pollUp();
    return { refresh };
  }

  window.HDDiary = { mount, lockPanel: (ctx, f, lk, onOpened) => lockTools({ ctx, h: ctx.h, ic: mkIc, api: ctx.api, askText: ctx.askText }).lockScreen(f, lk, onOpened) };
})();
