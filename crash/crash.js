const params = new URLSearchParams(location.search);
const url = params.get('u') || '';
const reason = params.get('r') || '';
const REASONS = {
  crashed: 'پردازش این تب از کار افتاد.',
  oom: 'حافظه برای این صفحه کافی نبود.',
  killed: 'پردازش این تب بسته شد.',
  'launch-failed': 'پردازش تب بالا نیامد.',
  'integrity-failure': 'پردازش تب به‌خاطر خطای یکپارچگی بسته شد.',
  'abnormal-exit': 'پردازش تب غیرعادی بسته شد.'
};
document.getElementById('why').textContent = REASONS[reason] || 'پردازش این تب غیرمنتظره بسته شد' + (reason ? ' (' + reason + ')' : '') + '.';
document.getElementById('url').textContent = url;
document.getElementById('reload').addEventListener('click', () => bapi.crReload(url));
document.getElementById('home').addEventListener('click', () => bapi.go(''));
