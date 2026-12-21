(function () {
  'use strict';
  const msg = document.getElementById('message');
  document.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      const key = b.closest('[data-key]').dataset.key;
      const result = await window.hnote[b.dataset.act === 'choose' ? 'choosePath' : 'resetPath'](key);
      if (result && result.changed) location.href = '/settings';
    } catch (e) { msg.textContent = e.message; }
    finally { b.disabled = false; }
  }));
  document.getElementById('retry').addEventListener('click', () => location.href = '/settings');
})();
