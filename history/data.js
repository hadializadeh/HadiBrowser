// v49: settings and data on the history page: history, session / cookies / storage, data folder, settings backup.
// (These were two tabs of the Settings page; the download settings now live inside the Downloader app.)
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const mk = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  let toastTimer = null;
  function toast(ok, text) {
    const t = $('#toast');
    t.className = 'toast ' + (ok ? 'tok' : 'tbad');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3400);
  }
  const fmtSize = (n) => {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  };

  // ---- the two views
  let loaded = false;
  function show(name) {
    const data = name === 'data';
    $('#dataView').hidden = !data;
    $('#histView').hidden = data;
    $('#histTools').hidden = data;
    $('#vHist').classList.toggle('on', !data);
    $('#vData').classList.toggle('on', data);
    $('#pageTitle').textContent = data ? 'تنظیمات و داده‌ها' : 'تاریخچه';
    try { history.replaceState(null, '', data ? '#data' : location.pathname + location.search); } catch { /* ignore */ }
    if (data && !loaded) { loaded = true; init(); }
  }
  $('#vHist').addEventListener('click', () => show('hist'));
  $('#vData').addEventListener('click', () => show('data'));

  // ---- history
  async function loadHistoryBox() {
    const s = await bapi.getSettings();
    if (!s) return;
    $('#hsOn').checked = !!s.history.enabled;
    $('#hsCount').textContent = `${s.history.count} صفحه در تاریخچه ثبت شده است.`;
  }
  $('#hsOn').addEventListener('change', async () => {
    const ok = await bapi.saveSettings({ history: { enabled: $('#hsOn').checked } });
    toast(!!ok, ok ? 'ذخیره شد' : 'ذخیره نشد');
    loadHistoryBox();
  });
  document.querySelectorAll('[data-clear]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('تاریخچه پاک شود؟')) return;
      await bapi.hsClear(b.dataset.clear);
      loadHistoryBox();
    })
  );

  // ---- session / cookies / storage
  let overview = null;
  const curProfile = () => $('#dataProfile').value || null;
  async function loadProfiles() {
    const l = await bapi.pfList();
    const sel = $('#dataProfile');
    const keep = sel.value;
    sel.textContent = '';
    const def = mk('option', '', 'پیش‌فرض (بدون پروفایل)');
    def.value = '';
    sel.appendChild(def);
    for (const p of l.profiles) {
      const o = mk('option', '', p.name);
      o.value = p.id;
      sel.appendChild(o);
    }
    sel.value = [...sel.options].some((o) => o.value === keep) ? keep : '';
  }
  function card(k, v) {
    const d = mk('div', 'card');
    const b = mk('div', 'v', String(v));
    b.dir = 'ltr';
    d.append(mk('div', 'k', k), b);
    return d;
  }
  async function loadData() {
    overview = await bapi.dataOverview(curProfile());
    if (!overview) return;
    const c = $('#cards');
    c.textContent = '';
    c.append(
      card('کل کوکی‌ها', overview.total),
      card('سایت‌ها', overview.domains.length),
      card('کوکی‌های دائمی', overview.persistent),
      card('کوکی‌های نشست', overview.session),
      card('Local Storage', fmtSize(overview.sizes.localStorage)),
      card('Session Storage', fmtSize(overview.sizes.sessionStorage)),
      card('IndexedDB', fmtSize(overview.sizes.indexedDB)),
      card('Service Worker', fmtSize(overview.sizes.serviceWorkers)),
      card('کش', fmtSize(overview.sizes.cache))
    );
    $('#profileDir').textContent = 'پوشهٔ داده: ' + overview.profileDir;
  }
  async function clearKind(kind, question) {
    if (!confirm(question)) return;
    const ok = await bapi.clearData(kind, curProfile());
    toast(!!ok, ok ? 'انجام شد' : 'انجام نشد');
    loadData();
  }
  $('#dataProfile').addEventListener('change', loadData);
  $('#refresh').addEventListener('click', loadData);
  $('#clearCache').addEventListener('click', () => clearKind('cache', 'کش پاک شود؟'));
  $('#clearStorage').addEventListener('click', () => clearKind('storage', 'Storage سایت‌ها (Local Storage، IndexedDB و …) پاک شود؟ ممکن است بعضی سایت‌ها اطلاعاتشان را از دست بدهند.'));
  $('#clearCookies').addEventListener('click', () => clearKind('cookies', 'همهٔ کوکی‌های این پروفایل پاک شوند؟ از همهٔ سایت‌ها خارج می‌شوی.'));

  // ---- data folder
  $('#dataDirOpen').addEventListener('click', async () => {
    const ok = await bapi.bkOpenFolder();
    toast(!!ok, ok ? 'پوشه باز شد' : 'باز نشد');
  });
  $('#dataDirCopy').addEventListener('click', async () => {
    const v = $('#dataDirPath').value;
    try {
      await navigator.clipboard.writeText(v);
      toast(true, 'مسیر کپی شد');
    } catch {
      $('#dataDirPath').select();
      toast(false, 'کپی نشد؛ مسیر انتخاب شد، Ctrl+C بزن');
    }
  });

  // ---- settings backup
  $('#sbExport').addEventListener('click', async () => {
    const r = await bapi.sbExport();
    if (r && r.ok) toast(true, 'پشتیبان ذخیره شد');
    else if (r && r.error) toast(false, r.error);
  });
  $('#sbImport').addEventListener('click', async () => {
    const r = await bapi.sbImport();
    if (r && r.ok) toast(true, 'تنظیمات بازگردانی شد');
    else if (r && r.error) toast(false, r.error);
  });

  async function init() {
    loadHistoryBox();
    $('#dataDirPath').value = (await bapi.dataDir()) || '';
    await loadProfiles();
    loadData();
  }
  if (location.hash === '#data' || location.hash === '#settings') show('data');
})();
