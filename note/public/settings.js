(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const z = window.hnote;
  const fmt = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  if (!z) { $('.settings').insertAdjacentHTML('afterbegin', '<p class="note err">این صفحه فقط داخل برنامه‌ی Note کار می‌کند.</p>'); return; }

  function fill(d) {
    ['dataDir', 'filesDir', 'backupDir'].forEach(function (k) {
      const card = $('.set-card[data-key="' + k + '"]');
      $('[data-path]', card).textContent = d.settings[k];
      const def = d.settings[k] === d.defaults[k];
      $('[data-act="reset"]', card).disabled = def;
    });
    $('#app-ver').textContent = d.version;
    $('#about-data').textContent = d.userData;
    if (d.firstRun || /[?&]first=1/.test(location.search)) $('#first-run').hidden = false;
  }
  z.getSettings().then(fill).catch(e => toast(e.message, true));
  try {
    const t = sessionStorage.getItem('zd-toast'), m = sessionStorage.getItem('zd-msg');
    sessionStorage.removeItem('zd-toast'); sessionStorage.removeItem('zd-msg');
    if (t) toast(t);
    if (m) { $('#transfer-msg').textContent = m; toast('ورود اطلاعات انجام شد'); }
  } catch (_) {}

  document.querySelectorAll('.set-card[data-key] [data-act]').forEach(function (b) {
    b.addEventListener('click', async function () {
      const key = b.closest('.set-card').dataset.key, act = b.dataset.act;
      try {
        const r = await z[act === 'choose' ? 'choosePath' : act === 'reset' ? 'resetPath' : 'openPath'](key);
        if (r && r.changed) { try { sessionStorage.setItem('zd-toast', 'شاخه تغییر کرد'); } catch (_) {} location.reload(); }
      } catch (e) { toast(e.message, true); }
    });
  });

  // ---- export / import ----
  const msg = $('#transfer-msg');
  z.onProgress(function (p) { msg.textContent = p.bytes ? 'در حال ساخت ZIP… ' + fmt(p.bytes) : 'در حال ورود فایل‌ها… ' + p.done + ' از ' + p.total; });
  async function busy(btn, fn) {
    document.querySelectorAll('#btn-export,#btn-import').forEach(x => x.disabled = true);
    try { await fn(); } catch (e) { msg.textContent = 'خطا: ' + e.message; toast('خطا', true); }
    document.querySelectorAll('#btn-export,#btn-import').forEach(x => x.disabled = false);
  }
  $('#btn-export').addEventListener('click', () => busy(this, async function () {
    msg.textContent = '';
    const r = await z.exportZip({ includeFiles: $('#exp-files').checked });
    msg.textContent = r.canceled ? '' : 'ذخیره شد: ' + r.file + ' (' + r.files + ' فایل، ' + fmt(r.bytes) + ')';
  }));
  $('#btn-import').addEventListener('click', () => busy(this, async function () {
    msg.textContent = '';
    const r = await z.importZip();
    if (r.canceled) return;
    try { sessionStorage.setItem('zd-msg', 'ورود انجام شد' + (r.pages != null ? ' (' + r.pages + ' صفحه)' : '') + '؛ ' + r.added + ' فایل اضافه شد، ' + r.skipped + ' فایل هم‌نام ماند.'); } catch (_) {}
    location.reload();
  }));

  // Note is updated by Hadi Browser, not as a separate application.
  $('#btn-browser-update').addEventListener('click', () => z.openUpdates());
})();
