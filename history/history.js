const $ = (s) => document.querySelector(s);
let offset = 0;
let selected = null; // 'YYYY-MM-DD' of the day chosen in the calendar
let total = 0;
let timer = null;
const fmtTime = (t) => new Date(t).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', hour12: false });
const fmtDay = (t) => {
  const d = new Date(t), n = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(d, n)) return 'امروز';
  const y = new Date(n); y.setDate(n.getDate() - 1);
  if (same(d, y)) return 'دیروز';
  return d.toLocaleDateString('fa-IR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
};
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return u; } };

async function load(append) {
  if (!append) { offset = 0; $('#list').textContent = ''; }
  const prof = $('#prof').value;
  const range = selected ? dayRange(selected) : {};
  const r = await bapi.hsList({ q: $('#q').value, profile: prof === '*' ? undefined : prof === '' ? null : prof, offset, ...range });
  if (!r) return;
  total = r.total;
  fillProfiles(r.profiles);
  let lastDay = $('#list').dataset.lastDay || '';
  if (!append) lastDay = '';
  for (const it of r.items) {
    const day = new Date(it.time).toDateString();
    if (day !== lastDay) {
      lastDay = day;
      const h = document.createElement('div');
      h.className = 'day';
      h.textContent = fmtDay(it.time);
      $('#list').appendChild(h);
    }
    $('#list').appendChild(row(it));
  }
  $('#list').dataset.lastDay = lastDay;
  offset += r.items.length;
  $('#more').hidden = offset >= total;
  $('#empty').hidden = total > 0;
}

function row(it) {
  const el = document.createElement('div');
  el.className = 'item';
  const time = document.createElement('span'); time.className = 'time'; time.textContent = fmtTime(it.time);
  el.appendChild(time);
  if (it.profileInfo) {
    const pf = document.createElement('img'); pf.className = 'pf'; pf.src = it.profileInfo.avatar.startsWith('data:') ? it.profileInfo.avatar : '../avatars/' + it.profileInfo.avatar + '.svg'; pf.title = it.profileInfo.name; pf.alt = '';
    el.appendChild(pf);
  } else {
    const sp = document.createElement('span'); sp.className = 'pfspace'; el.appendChild(sp);
  }
  const txt = document.createElement('div'); txt.className = 'txt';
  const t = document.createElement('div'); t.className = 'title'; t.dir = 'auto'; t.textContent = it.title || hostOf(it.url);
  const u = document.createElement('div'); u.className = 'url'; u.textContent = it.url;
  txt.append(t, u);
  // v88: which computer made this row (rows from before this version do not know it)
  const dv = document.createElement('span');
  dv.className = 'dev' + (it.devInfo && it.devInfo.me ? ' me' : '') + (it.devInfo ? '' : ' unk');
  dv.textContent = it.devInfo ? (it.devInfo.me ? it.devInfo.name + ' (این کامپیوتر)' : it.devInfo.name) : 'کامپیوتر نامشخص';
  dv.title = it.devInfo ? 'این ردیف را این کامپیوتر ساخته است' : 'این ردیف قبل از ثبت نام کامپیوتر ساخته شده است';
  const del = document.createElement('button'); del.className = 'del'; del.type = 'button'; del.textContent = '✕'; del.title = 'حذف از تاریخچه';
  del.addEventListener('click', async (e) => { e.stopPropagation(); await bapi.hsDelete(it.id); el.remove(); renderCal(); });
  el.append(txt, dv, del);
  el.addEventListener('click', () => bapi.hsOpen(it.url, it.profile));
  return el;
}

let profilesFilled = false;
function fillProfiles(list) {
  if (profilesFilled) return;
  profilesFilled = true;
  const sel = $('#prof');
  const add = (v, text) => { const o = document.createElement('option'); o.value = v; o.textContent = text; sel.appendChild(o); };
  add('*', 'همهٔ پروفایل‌ها');
  add('', 'پیش‌فرض (بدون پروفایل)');
  for (const p of list) add(p.id, p.name);
}

$('#q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => load(false), 250); });
$('#prof').addEventListener('change', () => load(false));
$('#more').addEventListener('click', () => load(true));
$('#clear').addEventListener('click', () => { $('#clearOpts').hidden = !$('#clearOpts').hidden; });
document.querySelectorAll('#clearOpts button').forEach((b) =>
  b.addEventListener('click', async () => {
    const range = b.dataset.range;
    if (!confirm(range === 'all' ? 'کل تاریخچه پاک شود؟' : 'این بخش از تاریخچه پاک شود؟')) return;
    await bapi.hsClear(range);
    $('#clearOpts').hidden = true;
    load(false);
    renderCal();
  })
);

// ------------------------------------------------------------ calendar (Shamsi by default, Gregorian optional)
let cal = localStorage.getItem('hadi:histcal') === 'gregory' ? 'gregory' : 'persian';
const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dtf = (c) => new Intl.DateTimeFormat('en-u-ca-' + c + '-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric' });
function parts(date) {
  const o = {};
  for (const p of dtf(cal).formatToParts(date)) if (p.type !== 'literal') o[p.type] = p.value;
  return { y: +(o.year || o.relatedYear), m: +o.month, d: +o.day };
}
// first day (as a normal Date) of month m of year y in the chosen calendar
function monthStart(y, m) {
  if (cal === 'gregory') return new Date(y, m - 1, 1);
  let d = new Date(y + 621, 2, 21 + Math.round((m - 1) * 30.4));
  for (let i = 0; i < 60; i++) {
    const p = parts(d);
    const cur = p.y * 12 + p.m;
    const want = y * 12 + m;
    if (cur > want) d = addDays(d, -p.d);
    else if (cur < want) d = addDays(d, 32 - p.d);
    else return p.d === 1 ? d : addDays(d, 1 - p.d);
  }
  return d;
}
let view = parts(new Date());
const WEEK = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج']; // the week starts on Saturday
const faNum = (n) => Number(n).toLocaleString('fa-IR', { useGrouping: false });
const dayRange = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  const a = new Date(y, m - 1, d);
  return { from: a.getTime(), to: addDays(a, 1).getTime() - 1 };
};

async function renderCal() {
  const first = monthStart(view.y, view.m);
  const days = [];
  for (let d = first; parts(d).m === view.m && days.length < 32; d = addDays(d, 1)) days.push(d);
  const monthName = new Intl.DateTimeFormat('fa-IR-u-ca-' + cal, { month: 'long' }).format(first);
  $('#calTitle').textContent = monthName + ' ' + faNum(view.y); // month first, then the year
  $('#calType').textContent = cal === 'persian' ? 'شمسی ⇄ میلادی' : 'میلادی ⇄ شمسی';
  const week = $('#calWeek');
  week.textContent = '';
  WEEK.forEach((w) => { const e = document.createElement('div'); e.textContent = w; week.appendChild(e); });

  const counts = (await bapi.hsDays(first.getTime(), addDays(days[days.length - 1], 1).getTime() - 1)) || {};
  const grid = $('#calDays');
  grid.textContent = '';
  const todayKey = keyOf(new Date());
  for (let i = 0; i < (first.getDay() + 1) % 7; i++) { const e = document.createElement('div'); e.className = 'day-cell blank'; grid.appendChild(e); }
  for (const d of days) {
    const key = keyOf(d);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'day-cell' + (counts[key] ? ' has' : '') + (key === todayKey ? ' today' : '') + (key === selected ? ' sel' : '') + (d > new Date() ? ' future' : '');
    b.textContent = faNum(parts(d).d);
    if (counts[key]) b.title = faNum(counts[key]) + ' صفحه';
    b.addEventListener('click', () => selectDay(selected === key ? null : key));
    grid.appendChild(b);
  }
}

function selectDay(key) {
  selected = key;
  $('#dayBar').hidden = !key;
  if (key) {
    const r = dayRange(key);
    $('#dayLabel').textContent = 'تاریخچهٔ ' + new Intl.DateTimeFormat('fa-IR-u-ca-' + cal, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(r.from));
  }
  renderCal();
  load(false);
}

function moveMonth(delta) {
  let { y, m } = view;
  m += delta;
  while (m > 12) { m -= 12; y++; }
  while (m < 1) { m += 12; y--; }
  view = { y, m, d: 1 };
  renderCal();
}
$('#calPrev').addEventListener('click', () => moveMonth(-1));
$('#calNext').addEventListener('click', () => moveMonth(1));
$('#calToday').addEventListener('click', () => { view = parts(new Date()); selectDay(keyOf(new Date())); });
$('#calAll').addEventListener('click', () => selectDay(null));
$('#dayClear').addEventListener('click', () => selectDay(null));
$('#calType').addEventListener('click', () => {
  cal = cal === 'persian' ? 'gregory' : 'persian';
  localStorage.setItem('hadi:histcal', cal);
  const anchor = selected ? new Date(...selected.split('-').map((v, i) => (i === 1 ? v - 1 : +v))) : new Date();
  view = parts(anchor);
  if (selected) selectDay(selected);
  else renderCal();
});

renderCal();
load(false);

// v50: history / cookie / session / storage settings are a tab of Settings
$('#goSettings').addEventListener('click', () => bapi.pgOpen('settings-data'));
