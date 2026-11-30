// Bookmark manager UI, used by the bookmarks page and by the settings tab.
(function () {
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  const btn = (text, fn, cls) => {
    const b = el('button', cls || '', text);
    b.type = 'button';
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn(e);
    });
    return b;
  };

  window.initBookmarkManager = function (root) {
    let items = [];
    let folders = [];
    let profiles = [];
    let selected = 'bar';
    let query = '';
    let mode = 'perProfile';
    let shared = 'general';
    let space = null; // the list being shown (general or a profile id)
    let lists = [];

    root.classList.add('bm-root');
    root.textContent = '';
    const tools = el('div', 'bm-tools');
    const search = el('input', 'bm-search');
    search.type = 'text';
    search.placeholder = 'جستجو در بوکمارک‌ها…';
    search.spellcheck = false;
    tools.append(search, btn('+ بوکمارک', () => editor({ type: 'bookmark', parent: selected, space }), 'primary'), btn('+ پوشه', () => editor({ type: 'folder', parent: selected, space })));
    const body = el('div', 'bm-body');
    const tree = el('div', 'bm-tree');
    const main = el('div', 'bm-main');
    body.append(tree, main);
    const modeBox = el('div', 'bm-mode');
    // v17: take the bookmarks to another computer / bring some in
    const moveBox = el('div', 'bm-move');
    const moveMsg = el('span', 'bm-mode-n');
    const mvBtn = (label, fn) => {
      const b = el('button', '', label);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    };
    moveBox.append(
      mvBtn('خروجی گرفتن (همهٔ لیست‌ها، JSON)', async () => {
        const r = await bapi.bmExport('json', space);
        if (r && !r.canceled) moveMsg.textContent = r.ok ? 'ذخیره شد: ' + r.path : (r && r.error) || 'ذخیره نشد';
      }),
      mvBtn('خروجی HTML (برای Chrome / Edge)', async () => {
        const r = await bapi.bmExport('html', space);
        if (r && !r.canceled) moveMsg.textContent = r.ok ? 'ذخیره شد: ' + r.path : (r && r.error) || 'ذخیره نشد';
      }),
      mvBtn('وارد کردن فایل بوکمارک…', async () => {
        const r = await bapi.bmImport(space);
        if (r && r.canceled) return;
        moveMsg.textContent = r && r.ok ? `وارد شد: ${r.added} بوکمارک تازه، ${r.folders} پوشه${r.skipped ? '، ' + r.skipped + ' تکراری رد شد' : ''}` : (r && r.error) || 'وارد نشد';
        if (r && r.ok) load();
      }),
      moveMsg
    );
    root.append(modeBox, moveBox, tools, body);

    const byId = (id) => items.find((i) => i.id === id);
    const kids = (p) => items.filter((i) => i.parent === p);
    const rootName = (id) => (id === 'bar' ? 'نوار بوکمارک' : id === 'other' ? 'سایر بوکمارک‌ها' : (byId(id) || {}).title || '');
    const pathOf = (it) => {
      const out = [];
      let p = it.parent;
      for (let g = 0; p && g < 20; g++) {
        out.unshift(rootName(p));
        p = ['bar', 'other'].includes(p) ? null : (byId(p) || {}).parent;
      }
      return out.join(' › ');
    };
    const descendants = (id) => {
      const out = new Set([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const i of items) if (!out.has(i.id) && out.has(i.parent)) { out.add(i.id); grew = true; }
      }
      return out;
    };
    const profileOf = (id) => profiles.find((p) => p.id === id);

    async function load() {
      const r = await bapi.bmList(space || undefined);
      if (!r) return;
      mode = r.mode;
      shared = r.shared;
      space = r.space;
      lists = r.lists;
      items = r.items;
      folders = r.folders;
      profiles = r.profiles;
      if (!folders.some((f) => f.id === selected)) selected = 'bar';
      render();
    }

    function renderTree() {
      tree.textContent = '';
      for (const f of folders) {
        const n = kids(f.id).length;
        const row = el('div', 'bm-folder' + (f.id === selected && !query ? ' sel' : ''));
        row.style.paddingInlineStart = 10 + f.depth * 16 + 'px';
        row.append(el('span', 'ico', '📁'), el('span', 't', f.title), el('span', 'n', String(n)));
        row.addEventListener('click', () => {
          selected = f.id;
          search.value = '';
          query = '';
          render();
        });
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          const f2 = byId(f.id);
          if (!f2) return; // the two main folders can not be edited
          ctxMenu(e.clientX, e.clientY, [['ویرایش پوشه…', () => editor(f2)], ['حذف پوشه', async () => {
            if (!confirm(`پوشهٔ «${f2.title}» با همهٔ محتوایش حذف شود؟`)) return;
            await bapi.bmDelete(f2.id);
            selected = f2.parent;
            load();
          }, true]]);
        });
        tree.appendChild(row);
      }
    }

    // small right-click menu
    function ctxMenu(x, y, entries) {
      document.querySelectorAll('.bm-ctx').forEach((n) => n.remove());
      const m = el('div', 'bm-ctx');
      for (const [label, fn, danger] of entries) {
        const b = el('button', danger ? 'danger' : '', label);
        b.type = 'button';
        b.addEventListener('click', (e) => { e.stopPropagation(); m.remove(); fn(); });
        m.appendChild(b);
      }
      root.appendChild(m);
      const r = root.getBoundingClientRect();
      m.style.left = Math.max(4, Math.min(x - r.left, root.clientWidth - 170)) + 'px';
      m.style.top = Math.max(4, y - r.top) + 'px';
      const off = () => { m.remove(); document.removeEventListener('mousedown', off, true); };
      setTimeout(() => document.addEventListener('mousedown', (ev) => { if (!m.contains(ev.target)) off(); }, true), 0);
    }

    function rowFor(it, showPath) {
      const row = el('div', 'bm-row' + (it.type === 'folder' ? ' isfolder' : ''));
      const ic = el('span', 'ico', it.type === 'folder' ? '📁' : '🔖');
      const txt = el('div', 'txt');
      const t = el('div', 'tt', it.title);
      t.dir = 'auto';
      txt.appendChild(t);
      if (it.type === 'bookmark') {
        const u = el('div', 'uu', it.url);
        txt.appendChild(u);
      } else if (showPath) {
        txt.appendChild(el('div', 'uu', pathOf(it)));
      }
      if (showPath && it.type === 'bookmark') txt.appendChild(el('div', 'pp', pathOf(it)));
      row.append(ic, txt);
      const pf = it.profile && profileOf(it.profile);
      if (pf) {
        const img = el('img', 'pf');
        img.src = pf.avatar.startsWith('data:') ? pf.avatar : '../avatars/' + pf.avatar + '.svg';
        img.title = 'پروفایل: ' + pf.name;
        img.alt = '';
        row.appendChild(img);
      }
      const acts = el('div', 'acts');
      if (it.type === 'bookmark') acts.appendChild(btn('باز کردن', () => bapi.bmOpen(it.id)));
      else acts.appendChild(btn('باز کردن پوشه', () => { selected = it.id; query = ''; search.value = ''; render(); }));
      acts.append(btn('ویرایش', () => editor(it)), btn('حذف', async () => {
        if (!confirm(it.type === 'folder' ? `پوشهٔ «${it.title}» با همهٔ محتوایش حذف شود؟` : `بوکمارک «${it.title}» حذف شود؟`)) return;
        await bapi.bmDelete(it.id);
        load();
      }, 'danger'));
      if (!showPath) {
        acts.append(btn('↑', async () => { await bapi.bmMove(it.id, -1); load(); }), btn('↓', async () => { await bapi.bmMove(it.id, 1); load(); }));
      }
      row.appendChild(acts);
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        ctxMenu(e.clientX, e.clientY, [
          [it.type === 'bookmark' ? 'باز کردن' : 'باز کردن پوشه', () => (it.type === 'bookmark' ? bapi.bmOpen(it.id) : (selected = it.id, query = '', search.value = '', render()))],
          ['ویرایش…', () => editor(it)],
          ['حذف', async () => {
            if (!confirm(it.type === 'folder' ? `پوشهٔ «${it.title}» با همهٔ محتوایش حذف شود؟` : `بوکمارک «${it.title}» حذف شود؟`)) return;
            await bapi.bmDelete(it.id);
            load();
          }, true]
        ]);
      });
      row.addEventListener('dblclick', () => (it.type === 'bookmark' ? bapi.bmOpen(it.id) : (selected = it.id, query = '', search.value = '', render())));
      return row;
    }

    function renderMain() {
      main.textContent = '';
      if (query) {
        const q = query.toLowerCase();
        const hits = items.filter((i) => (i.title + ' ' + (i.url || '')).toLowerCase().includes(q));
        main.appendChild(el('div', 'bm-head', `نتیجهٔ جستجو: ${hits.length} مورد`));
        hits.forEach((i) => main.appendChild(rowFor(i, true)));
        if (!hits.length) main.appendChild(el('p', 'bm-empty', 'چیزی پیدا نشد.'));
        return;
      }
      const head = el('div', 'bm-head');
      head.appendChild(el('span', 'ht', rootName(selected)));
      if (!['bar', 'other'].includes(selected)) {
        const f = byId(selected);
        head.append(btn('ویرایش پوشه', () => editor(f)), btn('حذف پوشه', async () => {
          if (!confirm(`پوشهٔ «${f.title}» با همهٔ محتوایش حذف شود؟`)) return;
          await bapi.bmDelete(f.id);
          selected = f.parent;
          load();
        }, 'danger'));
      }
      main.appendChild(head);
      const list = kids(selected);
      list.forEach((i) => main.appendChild(rowFor(i, false)));
      if (!list.length) main.appendChild(el('p', 'bm-empty', 'این پوشه خالی است. با ستارهٔ نوار آدرس یا دکمهٔ «+ بوکمارک» چیزی اضافه کن.'));
    }

    function renderMode() {
      modeBox.textContent = '';
      const title = el('div', 'bm-mode-t', 'بوکمارک‌ها برای پروفایل‌ها');
      const row = el('div', 'bm-mode-r');
      const mkRadio = (value, text) => {
        const l = el('label', 'bm-radio');
        const r = Object.assign(el('input'), { type: 'radio', name: 'bmmode', value, checked: mode === value });
        r.addEventListener('change', async () => {
          if (value === 'shared') {
            // one list for everybody: a category (profile list) must be chosen
            const pick = sel.value || (lists[0] && lists[0].id);
            const res = await bapi.bmSetMode('shared', pick);
            if (res && res.error) { note.textContent = res.error; return; }
          } else {
            await bapi.bmSetMode('perProfile');
          }
          space = null;
          load();
        });
        l.append(r, el('span', '', text));
        return l;
      };
      const sel = el('select', 'bm-sel');
      for (const l of lists) {
        const o = el('option', '', `${l.name} (${l.count})`);
        o.value = l.id;
        sel.appendChild(o);
      }
      sel.value = shared;
      sel.disabled = mode !== 'shared';
      sel.addEventListener('change', async () => {
        const res = await bapi.bmSetMode('shared', sel.value);
        if (res && res.error) { note.textContent = res.error; return; }
        space = null;
        load();
      });
      const note = el('div', 'bm-mode-n');
      row.append(mkRadio('perProfile', 'جدا برای هر پروفایل'), mkRadio('shared', 'یکی برای همهٔ پروفایل‌ها'), el('span', 'bm-mode-l', 'لیست مشترک از:'), sel);
      modeBox.append(title, row, note);
      note.textContent = mode === 'shared'
        ? 'همهٔ پروفایل‌ها همین یک لیست را می‌بینند. لیست پروفایل‌های دیگر پاک نمی‌شود؛ اگر به «جدا برای هر پروفایل» برگردی دوباره پیدایشان می‌کنی.'
        : 'هر پروفایل لیست بوکمارک خودش را دارد؛ با تغییر پروفایل در ستون سمت چپ، نوار بوکمارک هم عوض می‌شود.';
      if (mode !== 'shared') {
        const tabsRow = el('div', 'bm-lists');
        for (const l of lists) {
          const b = el('button', 'bm-listbtn' + (l.id === space ? ' sel' : ''));
          if (l.avatar) {
            const im = el('img');
            im.src = l.avatar.startsWith('data:') ? l.avatar : '../avatars/' + l.avatar + '.svg';
            im.alt = '';
            b.appendChild(im);
          }
          b.append(el('span', '', l.name), el('span', 'n', String(l.count)));
          b.type = 'button';
          b.addEventListener('click', () => { space = l.id; selected = 'bar'; load(); });
          tabsRow.appendChild(b);
        }
        modeBox.appendChild(tabsRow);
      }
    }

    function render() {
      renderMode();
      renderTree();
      renderMain();
    }

    // ---- add / edit dialog
    function editor(it) {
      const isNew = !it.id;
      const isFolder = it.type === 'folder';
      const ov = el('div', 'bm-modal');
      const box = el('div', 'bm-box');
      box.appendChild(el('h3', '', (isNew ? 'افزودن ' : 'ویرایش ') + (isFolder ? 'پوشه' : 'بوکمارک')));
      const field = (label, input) => {
        const l = el('label');
        l.append(label, input);
        box.appendChild(l);
        return input;
      };
      const title = Object.assign(el('input'), { type: 'text', value: it.title || '', maxLength: 200 });
      field('نام', title);
      let url = null;
      if (!isFolder) {
        url = Object.assign(el('input'), { type: 'text', value: it.url || '', dir: 'ltr', placeholder: 'https://example.com/' });
        field('آدرس', url);
      }
      const block = isFolder && it.id ? descendants(it.id) : new Set();
      const parent = el('select');
      for (const f of folders) {
        if (block.has(f.id)) continue;
        const o = el('option', '', '\u00A0'.repeat(f.depth * 3) + f.title);
        o.value = f.id;
        parent.appendChild(o);
      }
      parent.value = it.parent || 'bar';
      field('پوشه', parent);
      let prof = null;
      if (!isFolder) {
        prof = el('select');
        const o0 = el('option', '', 'پیش‌فرض (بدون پروفایل)');
        o0.value = '';
        prof.appendChild(o0);
        profiles.forEach((p) => { const o = el('option', '', p.name); o.value = p.id; prof.appendChild(o); });
        prof.value = it.profile || '';
        field('باز شدن با پروفایل', prof);
      }
      const err = el('div', 'bm-err');
      box.appendChild(err);
      const foot = el('div', 'bm-foot');
      foot.append(
        btn('ذخیره', async () => {
          const r = await bapi.bmSave({
            id: it.id, type: it.type, space: it.space, title: title.value, url: url ? url.value : undefined,
            parent: parent.value, profile: prof ? prof.value || null : undefined
          });
          if (r && r.error) { err.textContent = r.error; return; }
          ov.remove();
          load();
        }, 'primary'),
        btn('انصراف', () => ov.remove())
      );
      box.appendChild(foot);
      ov.appendChild(box);
      ov.addEventListener('mousedown', (e) => { if (e.target === ov) ov.remove(); });
      root.appendChild(ov);
      title.focus();
      title.select();
    }

    search.addEventListener('input', () => {
      query = search.value.trim();
      render();
    });
    load();
    return {
      reload: load,
      addBookmark: () => editor({ type: 'bookmark', parent: selected, space }),
      addFolder: () => editor({ type: 'folder', parent: selected, space })
    };
  };
})();
