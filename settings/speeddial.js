// v54: manager of the speed dials (Settings > Bookmarks): the list of EACH COMPUTER and the pictures (one per site, shared by all computers).
// Loaded after settings.js (uses its helpers: $, mk, ibtn, toast, bapi).
(function () {
  'use strict';
  let data = null;
  let cur = null; // the computer shown (id)

  const dev = () => (data && data.devices.find((d) => d.id === cur)) || (data && data.devices[0]) || null;

  function thumb(a, onPick, onClear) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sdthumb';
    b.title = 'عکس این سایت (برای همهٔ کامپیوترها)؛ کلیک: انتخاب عکس';
    const src = a.pic || (a.icon ? '../' + a.icon : '');
    if (src) {
      const i = document.createElement('img');
      i.alt = '';
      i.src = src;
      b.append(i);
    } else {
      b.textContent = Array.from(a.name || '?')[0] || '?';
    }
    b.addEventListener('click', onPick);
    const wrap = mk('div', 'sdpic');
    wrap.append(b);
    if (a.pic) {
      const x = mk('button', 'sdx', '×');
      x.type = 'button';
      x.title = 'حذف عکس';
      x.addEventListener('click', onClear);
      wrap.append(x);
    }
    return wrap;
  }

  async function save(list) {
    const d = dev();
    if (!d) return;
    const clean = list.filter((a) => a.name.trim() && a.url.trim()).map((a) => ({ name: a.name.trim(), url: a.url.trim(), icon: a.icon || '' }));
    const ok = await bapi.sdSave(d.id, clean);
    toast(!!ok, ok ? 'ذخیره شد' : 'ذخیره نشد');
    await load(true);
  }

  function readList() {
    const d = dev();
    return [...$('#sdList').querySelectorAll('.sdrow')].map((row) => ({
      name: row.querySelector('.sdname').value,
      url: row.querySelector('.sdurl').value,
      icon: row.dataset.icon || ''
    }));
  }

  function row(a, i, n, d) {
    const r = mk('div', 'sdrow');
    r.dataset.icon = a.icon || '';
    const name = mk('input', 'sdname');
    name.type = 'text'; name.value = a.name; name.placeholder = 'نام'; name.maxLength = 40;
    const url = mk('input', 'sdurl');
    url.type = 'text'; url.dir = 'ltr'; url.value = a.url; url.placeholder = 'https://...'; url.spellcheck = false;
    for (const el of [name, url]) el.addEventListener('change', () => save(readList()));
    const pickPic = async () => {
      if (!a.url.trim()) { toast(false, 'اول آدرس سایت را بنویس'); return; }
      const out = await bapi.sdPickPic(url.value.trim() || a.url);
      if (out) { toast(true, 'عکس ذخیره شد (برای همهٔ کامپیوترها)'); await load(true); }
    };
    const clearPic = async () => { await bapi.sdClearPic(a.url); await load(true); };
    r.append(thumb(a, pickPic, clearPic), name, url);
    const up = ibtn('up', 'بالا');
    const dn = ibtn('down', 'پایین');
    up.disabled = i === 0;
    dn.disabled = i === n - 1;
    const move = (k) => { const l = readList(); [l[i], l[i + k]] = [l[i + k], l[i]]; save(l); };
    up.addEventListener('click', () => move(-1));
    dn.addEventListener('click', () => move(1));
    r.append(up, dn);
    if (!d.me) {
      const cp = ibtn('copy', 'افزودن این سایت به همین کامپیوتر');
      cp.addEventListener('click', async () => {
        const k = await bapi.sdCopy(d.id, [a.url]);
        toast(k >= 0, k > 0 ? 'به این کامپیوتر اضافه شد' : k === 0 ? 'از قبل در این کامپیوتر هست' : 'انجام نشد');
      });
      r.append(cp);
    }
    const del = ibtn('trash', 'حذف', 'danger');
    del.addEventListener('click', () => { const l = readList(); l.splice(i, 1); save(l); });
    r.append(del);
    return r;
  }

  function render() {
    const d = dev();
    const sel = $('#sdDev');
    sel.textContent = '';
    for (const x of data.devices) {
      const o = mk('option', '', (x.me ? 'این کامپیوتر — ' : '') + x.name + ' (' + x.apps.length + ')');
      o.value = x.id;
      sel.append(o);
    }
    sel.value = d ? d.id : '';
    cur = d ? d.id : null;
    const list = $('#sdList');
    list.textContent = '';
    if (!d) return;
    d.apps.forEach((a, i) => list.append(row(a, i, d.apps.length, d)));
    if (!d.apps.length) list.append(mk('p', 'hint', 'اسپید دیالی نیست. با «+ افزودن سایت» اضافه کن، یا در صفحهٔ تب جدید با ستارهٔ کنار آدرس.'));
    $('#sdCopyAll').hidden = d.me;
    $('#sdNote').textContent = d.me
      ? data.devices.length === 1 && !data.syncOn
        ? 'برای دیدن (و کپی کردن) اسپید دیال کامپیوترهای دیگر، همگام‌سازی را روشن کن.'
        : ''
      : 'این لیست مال کامپیوتر «' + d.name + '» است. تغییری که اینجا بدهی، وقتی آن کامپیوتر همگام شود، در آنجا هم اعمال می‌شود.';
  }

  async function load(keep) {
    data = await bapi.sdGet();
    if (!data) return;
    if (!keep || !data.devices.some((x) => x.id === cur)) cur = data.me;
    render();
  }

  $('#sdDev').addEventListener('change', () => { cur = $('#sdDev').value; render(); });
  $('#sdAdd').addEventListener('click', () => {
    const d = dev();
    if (!d) return;
    const list = $('#sdList');
    list.querySelectorAll('p.hint').forEach((p) => p.remove());
    const r = row({ name: '', url: '', icon: '', pic: '' }, d.apps.length, d.apps.length + 1, d);
    list.append(r);
    r.querySelector('.sdname').focus();
  });
  $('#sdCopyAll').addEventListener('click', async () => {
    const d = dev();
    if (!d || d.me) return;
    const k = await bapi.sdCopy(d.id, null);
    toast(k >= 0, k > 0 ? k + ' سایت به این کامپیوتر اضافه شد' : k === 0 ? 'همه از قبل در این کامپیوتر هستند' : 'انجام نشد');
  });

  window.loadSpeedDials = () => load(true);
})();
