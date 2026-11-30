// "This site did not open" page: explains the error and, when the failed address goes through the VPN (or directly),
// offers the other way ("open this site directly" / "open with VPN").
const q = new URLSearchParams(location.search);
const url = q.get('u') || '';
const code = parseInt(q.get('c'), 10) || 0;
const desc = q.get('d') || '';
const route = q.get('r') || 'local'; // proxy | direct | local
const mode = q.get('m') || 'rules'; // rules | all-proxy | all-direct
const sys = q.get('s') === '1'; // the Windows system proxy is in use
const host = q.get('h') || '';
const $ = (id) => document.getElementById(id);

const WHY = {
  '-105': 'آدرس این سایت پیدا نشد (DNS).',
  '-106': 'اینترنت وصل نیست.',
  '-102': 'سایت اتصال را قبول نکرد.',
  '-118': 'سایت دیر جواب داد (زمان اتصال تمام شد).',
  '-7': 'سایت دیر جواب داد (زمان اتصال تمام شد).',
  '-109': 'به آدرس این سایت نمی‌شود رسید.',
  '-101': 'اتصال با سایت قطع شد.',
  '-100': 'اتصال با سایت بسته شد.',
  '-324': 'سایت جوابی نفرستاد.',
  '-130': 'به پروکسی / VPN وصل نشد.',
  '-111': 'اتصال از راه پروکسی / VPN برقرار نشد.',
  '-120': 'به پروکسی SOCKS (VPN) وصل نشد.',
  '-115': 'اتصال به پروکسی لازم است ولی انجام نشد.'
};
const PROXY_CODES = [-130, -111, -120, -115];
$('why').textContent = WHY[String(code)] || 'سایت باز نشد' + (desc ? ' (' + desc + ')' : '') + '.';
$('url').textContent = url;
$('code').textContent = desc ? desc + ' (' + code + ')' : code ? String(code) : '';

const how = $('how');
if (sys) {
  // the Windows proxy decides: nothing to choose here
} else if (mode !== 'rules') {
  how.hidden = false;
  $('howTitle').textContent = 'حالت پروکسی';
  $('howText').textContent = mode === 'all-proxy'
    ? 'حالت پروکسی روی «همه با VPN» است. اگر VPN روشن نیست سایت‌ها باز نمی‌شوند؛ VPN را روشن کن یا حالت را عوض کن.'
    : 'حالت پروکسی روی «همه مستقیم» است. اگر این سایت فیلتر است، حالت را عوض کن.';
  $('vpnSet').hidden = false;
} else if (route === 'proxy') {
  how.hidden = false;
  $('howTitle').textContent = 'این سایت از راه VPN باز می‌شود';
  $('howText').textContent = PROXY_CODES.includes(code)
    ? 'به نظر می‌رسد VPN / پروکسی در دسترس نیست. اگر این سایت فیلتر نیست، می‌توانی آن را مستقیم باز کنی (از این به بعد هم مستقیم باز می‌شود).'
    : 'اگر VPN روشن نیست یا این سایت به VPN نیاز ندارد، می‌توانی آن را مستقیم باز کنی (از این به بعد هم مستقیم باز می‌شود).';
  $('toDirect').hidden = false;
  $('vpnSet').hidden = false;
} else if (route === 'direct') {
  how.hidden = false;
  $('howTitle').textContent = 'این سایت مستقیم باز می‌شود';
  $('howText').textContent = 'اگر این سایت فیلتر است یا بدون VPN جواب نمی‌دهد، با VPN امتحانش کن (از این به بعد هم با VPN باز می‌شود).';
  $('toVpn').hidden = false;
}

$('retry').addEventListener('click', () => bapi.neRetry(url));
$('home').addEventListener('click', () => bapi.neHome());
$('toDirect').addEventListener('click', () => bapi.neRoute(url, 'direct'));
$('toVpn').addEventListener('click', () => bapi.neRoute(url, 'proxy'));
$('vpnSet').addEventListener('click', () => bapi.neVpnSettings());
