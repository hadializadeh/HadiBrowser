const $ = (s) => document.querySelector(s);
const CC = {
  US: 'آمریکا', IR: 'ایران', DE: 'آلمان', GB: 'بریتانیا', NL: 'هلند', FR: 'فرانسه', CA: 'کانادا', TR: 'ترکیه', AE: 'امارات', SE: 'سوئد', FI: 'فنلاند',
  CH: 'سوئیس', AT: 'اتریش', IT: 'ایتالیا', ES: 'اسپانیا', JP: 'ژاپن', SG: 'سنگاپور', HK: 'هنگ‌کنگ', AU: 'استرالیا', RU: 'روسیه', UA: 'اوکراین',
  PL: 'لهستان', IN: 'هند', KR: 'کره جنوبی', BR: 'برزیل', AM: 'ارمنستان', IQ: 'عراق', IE: 'ایرلند', NO: 'نروژ', DK: 'دانمارک', BE: 'بلژیک'
};
const cname = (cc, fb) => (cc ? (CC[cc] ? CC[cc] + ' (' + cc + ')' : (fb ? fb + ' (' + cc + ')' : cc)) : '؟');
let last = null;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function kv(k, ...vals) {
  const d = el('div', 'kv');
  d.append(el('div', 'k', k));
  const v = el('div', 'v');
  v.append(...vals);
  d.append(v);
  return d;
}
const bold = (t) => el('b', '', t);
const tag = (t, cls) => el('span', 'tag' + (cls ? ' ' + cls : ''), t);
function sec(title, ...kids) {
  const s = el('section', 'sec');
  s.append(el('h4', '', title), ...kids);
  return s;
}
function line(dot, title, small, fix) {
  const l = el('div', 'line');
  l.append(el('span', 'dot ' + dot));
  const t = el('div', 't');
  t.append(el('b', '', title));
  if (small) t.append(el('small', '', small));
  if (fix) t.append(el('small', 'fix', '← ' + fix));
  l.append(t);
  return l;
}
const waiting = (what) => el('div', 'spin', what + ' …');

function ipRow(label, x, running, extra) {
  if (!x) return kv(label, running ? el('span', 'spin', 'در حال بررسی …') : el('span', 'muted', '—'));
  if (!x.ok) return kv(label, el('span', 'muted', x.error || 'پیدا نشد'));
  const parts = [bold(x.ip), el('span', '', cname(x.countryCode, x.country))];
  if (x.org) parts.push(tag(x.org.length > 28 ? x.org.slice(0, 28) + '…' : x.org));
  if (extra) parts.push(...extra);
  return kv(label, ...parts);
}

function render(s) {
  last = s;
  const running = !!s.running;
  const v = $('#verdict');
  v.className = 'verdict ' + (running ? 'run' : s.level || 'ok');
  v.textContent = running ? 'در حال بررسی …' : s.level === 'bad' ? 'مشکل پیدا شد' : s.level === 'warn' ? 'چند نکته هست' : 'همه‌چیز درست است';
  const body = $('#body');
  body.textContent = '';
  body.style.display = 'flex';
  body.style.flexDirection = 'column';
  body.style.gap = '10px';

  // 1) my IP
  const flagTags = [];
  if (s.flags) {
    if (s.flags.vpn) flagTags.push(tag('VPN', 'warn'));
    if (s.flags.proxy) flagTags.push(tag('پروکسی', 'warn'));
    if (s.flags.datacenter) flagTags.push(tag('دیتاسنتر', 'warn'));
    if (s.flags.tor) flagTags.push(tag('Tor', 'warn'));
  }
  body.append(sec('IP من',
    ipRow(s.vpnOn ? 'با VPN — آنچه سایت‌ها می‌بینند' : 'مستقیم (VPN خاموش است)', s.exit, running, flagTags),
    s.vpnOn ? ipRow('بدون VPN — IP واقعی', s.direct, running) : el('span', 'muted', '')));

  // 2) the open site
  if (s.host) {
    const st = s.site;
    const route = s.siteRoute === 'proxy' ? 'با VPN' : s.siteRoute === 'direct' ? 'مستقیم (بدون VPN)' : '';
    const kids = [kv('مسیر این سایت', tag(route || '—', s.siteRoute === 'direct' && s.vpnOn ? 'warn' : ''))];
    if (st) {
      if (st.ip) kids.push(kv('IP سرور سایت', bold(st.ip), el('span', '', cname(st.countryCode, st.country)), ...(st.org ? [tag(st.org.length > 26 ? st.org.slice(0, 26) + '…' : st.org)] : [])));
      else kids.push(kv('IP سرور سایت', el('span', 'muted', 'پیدا نشد')));
      if (st.local && st.local.length) kids.push(kv('جواب DNS ویندوز', bold(st.local.join('، ')), ...(st.hijack ? [tag('جواب دروغ فیلترینگ', 'bad')] : st.differs ? [tag('با VPN فرق دارد', 'warn')] : [])));
    } else if (running) kids.push(waiting('گرفتن IP سایت'));
    body.append(sec('سایت باز: ' + s.host, ...kids));
  } else {
    body.append(sec('سایت باز', el('span', 'muted', 'تب فعلی صفحهٔ یک سایت نیست.')));
  }

  // 3) the country that is needed
  if (s.us) {
    const u = s.us;
    const t = u.ok === null ? ['unknown', 'کشور خروجی معلوم نشد'] : u.ok ? ['ok', 'خروجی در ' + cname(u.required) + ' است'] : [u.needed ? 'leak' : 'warn', 'خروجی در ' + cname(u.actual) + ' است، نه ' + cname(u.required)];
    body.append(sec('سرور ' + cname(u.required) + ' لازم است؟',
      line(t[0], t[1], u.needed ? 'این سایت (' + u.host + ') در فهرست سایت‌هایی است که حتماً به خروجی ' + cname(u.required) + ' نیاز دارند.' : u.ok === false ? 'برای این سایت لازم نیست، ولی سایت‌های فهرست «حتماً ' + u.required + '» (مثل چت‌بات‌ها) با این خروجی باز نمی‌شوند.' : '')));
  } else if (running) body.append(sec('سرور آمریکا لازم است؟', waiting('بررسی')));

  // 4) leaks
  const lk = s.leaks || {};
  const lkLine = (name, x, wait) => (x ? line(x.status === 'ok' ? 'ok' : x.status === 'leak' ? 'leak' : x.status === 'info' ? 'info' : 'unknown', name + ': ' + (x.status === 'ok' ? 'سالم' : x.status === 'leak' ? 'لیک دارد' : x.status === 'info' ? 'نامربوط' : 'نامعلوم'), (x.note || '') + (x.servers && x.servers.length ? ' — ' + x.servers.join('، ') : ''), '') : el('div', 'spin', running ? name + ' …' : ''));
  const dnsX = lk.dns && lk.dns.systemResolver ? { ...lk.dns, note: [lk.dns.note, 'DNS ویندوز: ' + lk.dns.systemResolver].filter(Boolean).join(' — ') } : lk.dns;
  body.append(sec('لیک', lkLine('لیک IP', lk.ip), lkLine('لیک DNS', dnsX), lkLine('لیک WebRTC', lk.webrtc)));

  // 5) why Google knows
  if (s.google) {
    const items = s.google.map((g) => line(g.level === 'bad' ? 'bad' : g.level === 'warn' ? 'warn' : 'info', g.title, g.why, g.fix));
    body.append(sec('گوگل از کجا می‌فهمد؟', ...items));
  } else if (running) body.append(sec('گوگل از کجا می‌فهمد؟', waiting('بررسی')));

  $('#logged').textContent = running ? '' : 'نتیجه در لاگ ثبت شد';
  fit();
}

function report() {
  const s = last;
  if (!s) return '';
  const o = ['بررسی شبکه HadiBrowser — ' + new Date().toLocaleString('fa-IR'), s.summary || ''];
  if (s.exit && s.exit.ok) o.push('IP با VPN: ' + s.exit.ip + ' ' + cname(s.exit.countryCode, s.exit.country) + ' ' + (s.exit.org || ''));
  if (s.direct && s.direct.ok) o.push('IP بدون VPN: ' + s.direct.ip + ' ' + cname(s.direct.countryCode, s.direct.country));
  if (s.site) o.push('سایت ' + s.host + ': ' + (s.site.ip || '?') + ' ' + cname(s.site.countryCode, s.site.country));
  for (const k of ['ip', 'dns', 'webrtc']) if (s.leaks && s.leaks[k]) o.push('لیک ' + k + ': ' + s.leaks[k].status + ' ' + (s.leaks[k].note || ''));
  for (const g of s.google || []) o.push('- [' + g.level + '] ' + g.title + ' — ' + g.why + (g.fix ? ' ← ' + g.fix : ''));
  return o.join('\n');
}

function fit() {
  requestAnimationFrame(() => netapi.resize($('#card').offsetHeight + 2));
}

netapi.onUpdate(render);
$('#close').addEventListener('click', () => netapi.act('close'));
$('#rerun').addEventListener('click', () => netapi.act('rerun'));
$('#cfg').addEventListener('click', () => netapi.act('settings'));
$('#copy').addEventListener('click', () => {
  const t = el('textarea');
  t.value = report();
  document.body.append(t);
  t.select();
  try { document.execCommand('copy'); $('#logged').textContent = 'گزارش کپی شد'; } catch { /* no clipboard */ }
  t.remove();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') netapi.act('close'); });
render({ running: true, vpnOn: true });
