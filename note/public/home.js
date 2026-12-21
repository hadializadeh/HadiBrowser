(function () {
  'use strict';
  document.addEventListener('click', async function (e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const row = b.closest('[data-id]');
    const id = row && row.dataset.id;
    try {
      switch (b.dataset.act) {
        case 'new': {
          const t = await askText('عنوان صفحه‌ی جدید:');
          if (!t || !t.trim()) return;
          const r = await api('POST', '/api/pages', { title: t.trim() });
          location.href = '/page/' + r.id + '?edit=1';
          break;
        }
        case 'up':
        case 'down':
          await api('POST', '/api/pages/' + id + '/move', { dir: b.dataset.act });
          location.reload();
          break;
        case 'rename': {
          const t = await askText('نام این صفحه در منوی اصلی (خالی = همان عنوان صفحه):', row.dataset.label || row.dataset.title);
          if (t === null) return;
          await api('PUT', '/api/pages/' + id, { label: t.trim() === row.dataset.title ? '' : t.trim() });
          location.reload();
          break;
        }
        case 'del':
          if (!(await askConfirm('صفحه‌ی «' + row.dataset.title + '» حذف شود؟\n(پیش از حذف از کل اطلاعات نسخه‌ی پشتیبان گرفته می‌شود.)'))) return;
          await api('DELETE', '/api/pages/' + id);
          location.reload();
          break;
      }
    } catch (err) { toast(err.message, true); }
  });
})();
