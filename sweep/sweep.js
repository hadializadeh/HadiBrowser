// The broom popup (next to the star): what the open site keeps in this browser, and one button that removes all of it.
const $ = (s) => document.querySelector(s);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const fmtSize = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB');
const fmtDate = (t) => (t ? new Date(t).toLocaleString('fa-IR-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
function sec(title, count, ...kids) {
  const s = el('section', 'sec');
  const h = el('h4');
  h.append(el('span', '', title), el('b', '', count === undefined ? '' : String(count)));
  s.append(h, ...kids);
  return s;
}
const line = (text, small) => {
  const r = el('div', 'row');
  r.append(el('span', 't', text));
  if (small) r.append(el('small', '', small));
  return r;
};
const names = (list, cls) => {
  const d = el('div', 'names');
  for (const n of list) d.append(el('span', 'tag' + (cls ? ' ' + cls : ''), n));
  return d;
};
function fit() { requestAnimationFrame(() => sweepapi.resize($('#card').offsetHeight + 2)); }

let busy = false;
function render(d) {
  const body = $('#body');
  body.textContent = '';
  $('#foot').hidden = true;
  if (!d || !d.ok) {
    $('#site').textContent = '';
    body.append(el('div', 'empty', d && d.reason === 'error' ? 'خواندن اطلاعات ممکن نشد: ' + (d.error || '') : 'ابتدا یک سایت (http / https) را در تب فعال باز کن.'));
    return fit();
  }
  $('#site').textContent = d.host;
  // history
  const hs = d.history;
  const hist = sec('تاریخچه (فضا: ' + d.space + ')', hs.count);
  if (!hs.count) hist.append(el('div', 'muted', 'برای این سایت صفحه‌ای در تاریخچه نیست.'));
  for (const r of hs.last) {
    const row = line(r.title || r.url, fmtDate(r.time));
    row.title = r.url;
    hist.append(row);
  }
  if (hs.count > hs.last.length) hist.append(el('div', 'muted', '… و ' + (hs.count - hs.last.length) + ' صفحهٔ دیگر'));
  // cookies (names only)
  const ck = d.cookies;
  const cook = sec('کوکی‌ها (فقط نام، بدون مقدار)', ck.count);
  if (!ck.count) cook.append(el('div', 'muted', 'کوکی‌ای نیست.'));
  else {
    cook.append(line((ck.count - ck.session) + ' دائمی، ' + ck.session + ' نشست'));
    const det = el('details');
    det.append(el('summary', '', 'فهرست نام کوکی‌ها'));
    const box = el('div', 'names');
    for (const c of ck.list) {
      const t = el('span', 'tag' + (c.session ? ' s' : ''), c.name + (c.httpOnly ? ' · HttpOnly' : '') + (c.secure ? ' · Secure' : ''));
      t.title = (c.domain || '') + (c.session ? ' — نشست' : c.expires ? ' — انقضا: ' + fmtDate(c.expires) : '');
      box.append(t);
    }
    det.append(box);
    if (ck.count > ck.list.length) det.append(el('div', 'muted', '… و ' + (ck.count - ck.list.length) + ' کوکی دیگر'));
    cook.append(det);
  }
  // session
  const st = d.storage;
  const sess = sec('نشست (Session)', ck.session + (st && st.ssCount ? st.ssCount : 0));
  sess.append(line('کوکی‌های نشست: ' + ck.session));
  sess.append(line('Session Storage: ' + (st && st.ssCount !== undefined ? st.ssCount + ' کلید' : '—')));
  if (st && st.ssKeys && st.ssKeys.length) sess.append(names(st.ssKeys));
  // storage
  const stor = sec('Storage سایت', st && st.usage ? fmtSize(st.usage) : undefined);
  if (!st) stor.append(el('div', 'muted', 'اطلاعات Storage این صفحه خوانده نشد (صفحه هنوز بارگذاری می‌شود یا Storage بسته است).'));
  else {
    stor.append(line('Local Storage: ' + (st.lsCount !== undefined ? st.lsCount + ' کلید' : '—')));
    if (st.lsKeys && st.lsKeys.length) stor.append(names(st.lsKeys));
    stor.append(line('IndexedDB: ' + ((st.idb || []).length ? st.idb.length + ' پایگاه' : 'ندارد')));
    if (st.idb && st.idb.length) stor.append(names(st.idb));
    stor.append(line('Cache Storage: ' + ((st.caches || []).length ? st.caches.length + ' مورد' : 'ندارد')));
    if (st.caches && st.caches.length) stor.append(names(st.caches));
    stor.append(line('Service Worker: ' + (st.sw || 0)));
  }
  body.append(hist, cook, sess, stor);
  $('#foot').hidden = false;
  resetBtn();
  fit();
}

// the clear button needs a second click (a confirm() box would take the focus from the popup and close it)
let sure = false;
let sureTimer = null;
function resetBtn() {
  sure = false;
  clearTimeout(sureTimer);
  const b = $('#clear');
  b.classList.remove('sure');
  b.textContent = 'پاک کردن کامل اطلاعات این سایت';
  b.disabled = busy;
}
$('#clear').addEventListener('click', async () => {
  if (busy) return;
  if (!sure) {
    sure = true;
    $('#clear').classList.add('sure');
    $('#clear').textContent = 'مطمئنی؟ برای پاک شدن دوباره کلیک کن';
    sureTimer = setTimeout(resetBtn, 5000);
    return;
  }
  busy = true;
  resetBtn();
  const m = $('#msg');
  m.className = 'msg';
  m.textContent = 'در حال پاک کردن…';
  const r = await sweepapi.clear();
  busy = false;
  if (!r || !r.ok) {
    m.className = 'msg bad';
    m.textContent = (r && r.error) || 'پاک نشد';
    return resetBtn();
  }
  m.textContent = 'پاک شد: ' + r.cookies + ' کوکی، ' + r.history + ' صفحه از تاریخچه، و Storage سایت.';
  setTimeout(async () => render(await sweepapi.refresh()), 700);
});
$('#reload').addEventListener('click', async () => { $('#msg').textContent = ''; render(await sweepapi.refresh()); });
$('#close').addEventListener('click', () => sweepapi.close());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') sweepapi.close(); });
sweepapi.onInfo(render);
