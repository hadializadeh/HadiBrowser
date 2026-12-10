'use strict';
// v75: "Network" check (the popup next to the work-bag button).
// It answers: which IP do I have (through the VPN and without it), where is the exit server, where is the open site,
// is there an IP / DNS / WebRTC leak, is the exit in the country that some sites need (default: US), and WHY Google may know that
// the connection comes from Iran. Everything that touches Electron / the network is injected (deps), so the logic can be tested.

const COUNTRY_FA = {
  US: 'آمریکا', IR: 'ایران', DE: 'آلمان', GB: 'بریتانیا', NL: 'هلند', FR: 'فرانسه', CA: 'کانادا', TR: 'ترکیه', AE: 'امارات', SE: 'سوئد',
  FI: 'فنلاند', CH: 'سوئیس', AT: 'اتریش', IT: 'ایتالیا', ES: 'اسپانیا', JP: 'ژاپن', SG: 'سنگاپور', HK: 'هنگ‌کنگ', AU: 'استرالیا',
  RU: 'روسیه', UA: 'اوکراین', PL: 'لهستان', CZ: 'چک', RO: 'رومانی', BG: 'بلغارستان', IN: 'هند', KR: 'کره جنوبی', BR: 'برزیل',
  AM: 'ارمنستان', AZ: 'آذربایجان', IQ: 'عراق', KZ: 'قزاقستان', IE: 'ایرلند', NO: 'نروژ', DK: 'دانمارک', BE: 'بلژیک', LU: 'لوکزامبورگ'
};
const countryFa = (cc, fallback) => COUNTRY_FA[String(cc || '').toUpperCase()] || fallback || String(cc || '') || '؟';

// the Google / YouTube hosts whose route (VPN or direct) is checked: if one of them is DIRECT, Google sees the real Iranian IP
const GOOGLE_PROBE_HOSTS = [
  'www.google.com', 'accounts.google.com', 'apis.google.com', 'play.google.com', 'gemini.google.com', 'clients1.google.com',
  'www.gstatic.com', 'ssl.gstatic.com', 'fonts.googleapis.com', 'lh3.googleusercontent.com', 'www.youtube.com', 'accounts.youtube.com',
  'i.ytimg.com', 'r1.googlevideo.com', 'www.googletagmanager.com', 'www.google-analytics.com', 'stats.g.doubleclick.net',
  'www.recaptcha.net', 'yt3.ggpht.com'
];

// ---- IP helpers
const isIPv4 = (s) => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(String(s || '')) && String(s).split('.').every((x) => +x <= 255);
const isIPv6 = (s) => /^[0-9a-f:]+$/i.test(String(s || '')) && String(s).includes(':');
const isIp = (s) => isIPv4(s) || isIPv6(s);
function isPrivateIp(ip) {
  ip = String(ip || '');
  if (isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  return /^(::1?|fe80:|fc|fd)/i.test(ip);
}
// the address that the Iranian filtering returns for blocked sites (the DNS answer is a lie)
const isIranSinkhole = (ip) => /^10\.10\.3[4-6]\./.test(String(ip || ''));
const uniq = (a) => [...new Set(a)];
const lc = (s) => String(s || '').toLowerCase();

// ---- parsers of the public IP services (each returns the same shape or null)
function parseIpwhois(j) {
  if (!j || typeof j !== 'object' || j.success === false || !isIp(j.ip)) return null;
  const c = j.connection || {};
  const tz = j.timezone || {};
  return { ip: j.ip, countryCode: String(j.country_code || '').toUpperCase(), country: j.country || '', region: j.region || '', city: j.city || '', asn: c.asn ? 'AS' + c.asn : '', org: c.org || c.isp || '', timezone: tz.id || '', offset: typeof tz.offset === 'number' ? Math.round(tz.offset / 60) : null };
}
function parseIpinfo(j) {
  if (!j || typeof j !== 'object' || !isIp(j.ip)) return null;
  const m = String(j.org || '').match(/^(AS\d+)\s+(.*)$/);
  return { ip: j.ip, countryCode: String(j.country || '').toUpperCase(), country: '', region: j.region || '', city: j.city || '', asn: m ? m[1] : '', org: m ? m[2] : j.org || '', timezone: j.timezone || '', offset: null };
}
function parseIpOnly(text) {
  const t = String(text || '').trim();
  let ip = t;
  if (t.startsWith('{')) {
    try { ip = String(JSON.parse(t).ip || ''); } catch { ip = ''; }
  }
  return isIp(ip) ? { ip, countryCode: '', country: '', region: '', city: '', asn: '', org: '', timezone: '', offset: null } : null;
}
function parseIpapiIs(j) {
  if (!j || typeof j !== 'object' || j.error || !('is_datacenter' in j || 'is_vpn' in j || 'is_proxy' in j)) return null;
  return { datacenter: !!j.is_datacenter, vpn: !!j.is_vpn, proxy: !!j.is_proxy, tor: !!j.is_tor, abuser: !!j.is_abuser, company: (j.company && j.company.name) || '', type: (j.company && j.company.type) || '' };
}
// DoH answer (JSON): the A / AAAA addresses
function parseDoh(j) {
  if (!j || !Array.isArray(j.Answer)) return [];
  return uniq(j.Answer.filter((a) => (a.type === 1 || a.type === 28) && isIp(a.data)).map((a) => a.data));
}
// the answer of bash.ws: the DNS servers that asked for our test names
function parseDnsLeak(j) {
  if (!Array.isArray(j)) return [];
  return j.filter((x) => x && x.type === 'dns' && isIp(x.ip)).map((x) => ({ ip: x.ip, countryCode: String(x.country || '').toUpperCase().slice(0, 2), country: x.country_name || '', asn: x.asn || '' }));
}
// WebRTC ICE candidates -> [{ ip, type }]
function parseCandidates(list) {
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    const m = String(c).match(/candidate:\S+ \d+ (?:udp|tcp) \d+ (\S+) (\d+) typ (\w+)/i);
    if (m && isIp(m[1])) out.push({ ip: m[1], type: m[3].toLowerCase() });
    else if (m) out.push({ ip: m[1], type: m[3].toLowerCase(), mdns: true }); // an obfuscated local name (xxxx.local): not an address
  }
  return out;
}

// ---- the Google reasons
// in: everything that was measured. out: findings [{ level: 'bad' | 'warn' | 'info', title, why, fix }]
function googleFindings(s) {
  const f = [];
  const exit = s.exit || {};
  const direct = s.direct || {};
  const vpnOn = s.vpnOn !== false;
  const exitCc = String(exit.countryCode || '').toUpperCase();
  const directIr = String(direct.countryCode || '').toUpperCase() === 'IR' || (!!direct.ip && !!s.directIsIran);
  const gRoutes = Array.isArray(s.googleRoutes) ? s.googleRoutes : [];
  const gDirect = gRoutes.filter((r) => r.route === 'direct').map((r) => r.host);

  if (!vpnOn) {
    f.push({ level: 'bad', title: 'VPN خاموش است (همه مستقیم)', why: 'همهٔ سایت‌ها با IP واقعی تو باز می‌شوند؛ گوگل مستقیم IP ایران را می‌بیند.', fix: 'تنظیمات ← شبکه: حالت را روی «بر اساس لیست» یا «همه با VPN» بگذار.' });
  } else if (exit.ok === false) {
    f.push({ level: 'warn', title: 'IP خروجی VPN پیدا نشد', why: 'از مسیر VPN به سرویس‌های IP نرسیدم؛ یا VPN وصل نیست یا پروکسی درست تنظیم نشده.', fix: 'V2rayN را بررسی کن و در تنظیمات ← شبکه «تست اتصال» بزن.' });
  }
  if (exit.ok && exitCc === 'IR') {
    f.push({ level: 'bad', title: 'IP خروجی خودش ایران است', why: 'سرور VPN در ایران است (یا مسیر VPN عملاً کار نمی‌کند)؛ گوگل کشور را از IP می‌فهمد.', fix: 'یک سرور خارج از ایران (ترجیحاً آمریکا) انتخاب کن.' });
  }
  if (vpnOn && exit.ok && direct.ok && exit.ip === direct.ip) {
    f.push({ level: 'bad', title: 'IP با VPN و بدون VPN یکی است', why: 'یعنی ترافیک مرورگر واقعاً از VPN نمی‌گذرد و گوگل IP واقعی تو را می‌بیند.', fix: 'مسیر «با VPN» (پروکسی فعال) را بررسی کن؛ شاید V2rayN بسته است یا پورت عوض شده.' });
  }
  if (gDirect.length) {
    const some = gDirect.slice(0, 5).join('، ');
    f.push({ level: directIr || !direct.ok ? 'bad' : 'warn', title: 'بعضی دامنه‌های گوگل مستقیم (بدون VPN) باز می‌شوند', why: 'گوگل از چند دامنه می‌خواند؛ اگر حتی یکی‌شان با IP ایران برود (مثل gstatic یا googleusercontent) همان IP به حساب و نشست تو وصل می‌شود: ' + some + (gDirect.length > 5 ? ' و ' + (gDirect.length - 5) + ' مورد دیگر' : ''), fix: 'تنظیمات ← شبکه ← «سایت‌هایی که با VPN باز شوند»: google.com، gstatic.com، googleapis.com، googleusercontent.com، youtube.com، ytimg.com، googlevideo.com، ggpht.com را اضافه کن (و از لیست مستقیم‌ها بردار).' });
  }
  const w = s.leaks && s.leaks.webrtc;
  if (w && w.status === 'leak') {
    f.push({ level: 'bad', title: 'لیک WebRTC: IP واقعی از راه UDP دیده می‌شود', why: 'WebRTC از VPN/پروکسی رد می‌شود و IP واقعی را به هر سایتی (گوگل هم) می‌دهد: ' + (w.ips || []).join('، '), fix: 'سایت‌هایی که WebRTC لازم ندارند را با VPN سطح سیستم باز کن، یا در نسخهٔ بعد قفل WebRTC فعال شود.' });
  }
  const d = s.leaks && s.leaks.dns;
  if (d && d.status === 'leak') {
    f.push({ level: 'warn', title: 'لیک DNS: سؤال DNS به سرور ایرانی می‌رود', why: 'سرور DNS ایرانی دیده شد: ' + (d.servers || []).join('، ') + '. گوگل (و هر سایت) از روی DNS هم حدس می‌زند.', fix: 'DNS را روی خود VPN بگذار (پروکسی SOCKS5 با DNS از راه دور)، یا DNS ویندوز را به یک DNS غیر ایرانی عوض کن.' });
  } else if (d && d.systemIran && gDirect.length) {
    f.push({ level: 'warn', title: 'DNS ویندوز ایرانی است و دامنه‌های گوگل مستقیم می‌روند', why: 'DNS سیستم از مسیر ایران می‌پرسد (' + (d.systemResolver || '') + ')؛ سرورهای گوگل همین را می‌بینند.', fix: 'دامنه‌های گوگل را با VPN باز کن تا DNS هم از VPN برود.' });
  }
  const flags = s.flags;
  if (flags && (flags.datacenter || flags.vpn || flags.proxy || flags.tor || flags.abuser)) {
    const what = [flags.vpn && 'VPN', flags.proxy && 'پروکسی', flags.datacenter && 'دیتاسنتر', flags.tor && 'Tor', flags.abuser && 'سابقهٔ سوءاستفاده'].filter(Boolean).join(' / ');
    f.push({ level: 'warn', title: 'IP خروجی در فهرست «' + what + '» است', why: 'IPهای سرویس‌های VPN شناخته‌شده‌اند و گوگل با آنها سخت‌گیرتر است (کپچا، تأیید هویت، «ورود مشکوک»)؛ این الزاماً به معنی ایران بودن نیست.', fix: 'یک سرور دیگر یا IP اختصاصی/مسکونی امتحان کن.' });
  }
  const loc = s.locale || {};
  const tehran = /Tehran/i.test(loc.timezone || '') || loc.offset === 210 || loc.offset === 270;
  if (loc.timezone && exit.ok && exitCc !== 'IR') {
    const diff = typeof exit.offset === 'number' && typeof loc.offset === 'number' && Math.abs(exit.offset - loc.offset) >= 60;
    if (tehran || diff) {
      f.push({ level: 'warn', title: 'منطقهٔ زمانی با IP خروجی نمی‌خواند', why: 'ساعت ویندوز «' + loc.timezone + '» است ولی IP خروجی در ' + (exit.timezone || countryFa(exitCc, exit.country)) + ' است. سایت‌ها منطقهٔ زمانی را با جاوااسکریپت می‌خوانند و گوگل هم از همین‌ها استفاده می‌کند.', fix: 'منطقهٔ زمانی ویندوز را موقتاً با کشور خروجی یکی کن (برنامه نمی‌تواند خودش عوضش کند).' });
    }
  }
  const langs = Array.isArray(loc.languages) ? loc.languages : [];
  if (langs.length && /^fa/i.test(langs[0])) {
    f.push({ level: 'info', title: 'زبان اول مرورگر فارسی است', why: 'مرورگر در هر درخواست Accept-Language: ' + langs.slice(0, 3).join(', ') + ' می‌فرستد؛ برای گوگل یک نشانهٔ ضعیف است.', fix: 'اگر لازم نیست، زبان انگلیسی را اول بگذار.' });
  }
  if (!f.some((x) => x.level === 'bad' || x.level === 'warn')) {
    f.push({ level: 'info', title: 'نشانهٔ فنی از ایران پیدا نشد', why: 'IP، DNS و WebRTC نشانه‌ای نداشتند. اگر گوگل باز هم می‌فهمد، معمولاً از روی حساب است (شمارهٔ موبایل یا کشور حساب ایران)، سابقهٔ ورود با IP ایران، یا کوکی‌های قدیمی که با IP ایران گرفته شده.', fix: 'در یک فضای (Space) تازه و بدون کوکی قدیمی امتحان کن.' });
  } else {
    f.push({ level: 'info', title: 'گوگل از حساب هم می‌فهمد', why: 'حتی با IP کاملاً درست، شمارهٔ ایران، سابقهٔ ورود از ایران و کوکی‌های قدیمی (NID / SOCS) همچنان نشان می‌دهند. این‌ها را تنظیم مرورگر عوض نمی‌کند.', fix: '' });
  }
  const order = { bad: 0, warn: 1, info: 2 };
  return f.sort((a, b) => order[a.level] - order[b.level]);
}

const worst = (levels) => (levels.includes('bad') ? 'bad' : levels.includes('warn') ? 'warn' : 'ok');

function createChecker(deps) {
  const log = deps.log || (() => {});
  const now = deps.now || Date.now;
  let running = null;
  let state = null;

  const emit = () => { try { deps.onUpdate && deps.onUpdate(state); } catch { /* the popup is gone */ } };
  async function get(route, url, opt) {
    try {
      const r = await deps.fetchVia(route, url, opt || {});
      return r && r.ok ? r.text : null;
    } catch {
      return null;
    }
  }
  const getJson = async (route, url, opt) => {
    const t = await get(route, url, opt);
    if (t === null) return null;
    try { return JSON.parse(t); } catch { return null; }
  };
  // the first service that answers
  async function firstOf(route, tries) {
    for (const [url, parse, json] of tries) {
      const v = json ? await getJson(route, url) : await get(route, url);
      const p = v === null ? null : parse(v);
      if (p) return p;
    }
    return null;
  }
  const geoByIp = (route, ip) => firstOf(route, [
    ['https://ipwho.is/' + encodeURIComponent(ip), parseIpwhois, true],
    ['https://ipinfo.io/' + encodeURIComponent(ip) + '/json', parseIpinfo, true]
  ]);

  async function run() {
    if (running) return running;
    running = (async () => {
      const ctx = deps.getContext();
      const vpnOn = ctx.vpnOn !== false;
      state = {
        running: true, startedAt: now(), host: ctx.host || '', siteRoute: ctx.siteRoute || '', vpnOn, upstream: ctx.upstream || '',
        exit: null, direct: null, site: null, us: null, leaks: { ip: null, dns: null, webrtc: null }, flags: null, google: null, locale: null, level: 'ok', summary: ''
      };
      emit();
      const viaRoute = vpnOn ? 'proxy' : 'direct';

      // stage A: everything that does not depend on another answer, at the same time
      const exitP = (async () => {
        const e = await firstOf(viaRoute, [
          ['https://ipwho.is/', parseIpwhois, true],
          ['https://ipinfo.io/json', parseIpinfo, true],
          ['https://api.ipify.org?format=json', (t) => parseIpOnly(t), false]
        ]);
        state.exit = e ? { ok: true, via: viaRoute, ...e } : { ok: false, via: viaRoute, error: 'سرویس‌های IP از این مسیر جواب ندادند' };
        emit();
      })();
      const directP = (async () => {
        if (!vpnOn) { state.direct = null; return; }
        const d = await firstOf('direct', [
          ['https://api.ipify.org?format=json', parseIpOnly, false],
          ['https://checkip.amazonaws.com/', parseIpOnly, false],
          ['https://icanhazip.com/', parseIpOnly, false],
          ['https://ipwho.is/', parseIpwhois, true]
        ]);
        state.direct = d ? { ok: true, ...d } : { ok: false, error: 'بدون VPN به سرویس‌های IP نرسیدم (فیلتر یا قطع اینترنت)' };
        emit();
      })();
      const probeP = (async () => {
        let r = null;
        try { r = await deps.pageProbe(); } catch { r = null; }
        state.locale = r ? { languages: r.langs || [], timezone: r.tz || '', offset: typeof r.off === 'number' ? r.off : null } : null;
        state.webrtcRaw = r ? parseCandidates(r.cands) : null;
        state.webrtcErr = r && r.err ? r.err : '';
        emit();
      })();
      const resolverP = (async () => {
        let r = null;
        try { r = await deps.resolverInfo(); } catch { r = null; }
        state.resolver = r || { servers: [], ip: '', ecs: '' };
      })();
      const siteDnsP = (async () => {
        if (!ctx.host) return;
        let sys = { addrs: [], error: '' };
        try { sys = await deps.resolveSystem(ctx.host); } catch (e) { sys = { addrs: [], error: String((e && e.message) || e) }; }
        const doh = await firstOf(viaRoute, [
          ['https://cloudflare-dns.com/dns-query?name=' + encodeURIComponent(ctx.host) + '&type=A', (t) => { const a = parseDoh(t); return a.length ? a : null; }, true],
          ['https://dns.google/resolve?name=' + encodeURIComponent(ctx.host) + '&type=A', (t) => { const a = parseDoh(t); return a.length ? a : null; }, true]
        ]);
        state.site = { host: ctx.host, route: ctx.siteRoute || '', local: uniq(sys.addrs || []), remote: doh || [], error: sys.error || '' };
      })();
      await Promise.all([exitP, directP, probeP, resolverP, siteDnsP]);

      // stage B: what needs the IPs of stage A
      const geoRoute = vpnOn && state.exit && state.exit.ok ? 'proxy' : 'direct';
      const flagsP = (async () => {
        if (!state.exit || !state.exit.ok) return;
        const j = await getJson(geoRoute, 'https://api.ipapi.is/?q=' + encodeURIComponent(state.exit.ip));
        state.flags = j ? parseIpapiIs(j) : null;
      })();
      const directGeoP = (async () => {
        if (!state.direct || !state.direct.ok || state.direct.countryCode) return;
        const g = await geoByIp(geoRoute, state.direct.ip);
        if (g) state.direct = { ...state.direct, ...g, ok: true };
      })();
      const siteGeoP = (async () => {
        const s = state.site;
        if (!s) return;
        const pub = (s.remote.length ? s.remote : s.local).find((ip) => !isPrivateIp(ip) && !isIranSinkhole(ip));
        s.ip = pub || '';
        s.hijack = s.local.some((ip) => isIranSinkhole(ip) || isPrivateIp(ip)) && s.remote.length > 0;
        s.differs = !!(s.local.length && s.remote.length && !s.local.some((ip) => s.remote.includes(ip)));
        if (pub) {
          const g = await geoByIp(geoRoute, pub);
          if (g) { s.countryCode = g.countryCode; s.country = g.country; s.org = g.org; s.asn = g.asn; }
        }
      })();
      const dnsLeakP = (async () => {
        const res = { status: 'unknown', servers: [], systemResolver: '', systemIran: false, note: '' };
        // (1) the DNS servers seen through the VPN route (bash.ws makes a few unique names and tells who asked for them)
        const route = vpnOn ? 'proxy' : 'direct';
        const id = ((await get(route, 'https://bash.ws/id')) || '').trim();
        if (/^[a-z0-9]{6,60}$/i.test(id)) {
          await Promise.all([1, 2, 3, 4, 5, 6].map((i) => get(route, 'http://' + i + '.' + id + '.bash.ws/', { timeout: 4000 })));
          const list = parseDnsLeak(await getJson(route, 'https://bash.ws/dnsleak/test/' + id + '?json'));
          if (list.length) {
            res.servers = list.map((x) => x.ip + (x.countryCode ? ' (' + x.countryCode + ')' : ''));
            res.status = list.some((x) => x.countryCode === 'IR') ? 'leak' : 'ok';
          }
        }
        // (2) the DNS of Windows, as Google's own servers see it
        const rs = state.resolver || {};
        if (rs.ip) {
          res.systemResolver = rs.ip + (rs.ecs ? ' · ' + rs.ecs : '');
          const g = isPrivateIp(rs.ip) ? null : await geoByIp(geoRoute, rs.ip);
          if (g) { res.systemResolver = rs.ip + ' (' + (g.countryCode || '?') + (g.org ? ' · ' + g.org : '') + ')'; res.systemIran = g.countryCode === 'IR'; }
        }
        res.note = res.status === 'unknown' ? 'سرویس تست DNS جواب نداد؛ فقط DNS ویندوز بررسی شد' : '';
        state.leaks.dns = res;
      })();
      await Promise.all([flagsP, directGeoP, siteGeoP, dnsLeakP]);

      // IP leak: the VPN is on but the internet sees the real IP
      if (!vpnOn) state.leaks.ip = { status: 'info', note: 'VPN خاموش است (همه مستقیم)؛ لیک معنی ندارد' };
      else if (state.exit && state.exit.ok && state.direct && state.direct.ok) {
        state.leaks.ip = state.exit.ip === state.direct.ip
          ? { status: 'leak', note: 'IP با VPN و بدون VPN یکی است' }
          : { status: 'ok', note: 'IP با VPN (' + state.exit.ip + ') با IP واقعی (' + state.direct.ip + ') فرق دارد' };
      } else state.leaks.ip = { status: 'unknown', note: 'یکی از دو IP پیدا نشد' };

      // WebRTC leak: a public address found over UDP that is not the VPN's
      if (state.webrtcRaw) {
        const pub = state.webrtcRaw.filter((c) => !c.mdns && c.type === 'srflx' && !isPrivateIp(c.ip)).map((c) => c.ip);
        const known = new Set([state.exit && state.exit.ip].filter(Boolean));
        const foreign = uniq(pub.filter((ip) => !known.has(ip)));
        if (!vpnOn) state.leaks.webrtc = { status: 'info', ips: uniq(pub), note: 'VPN خاموش است' };
        else if (foreign.length) state.leaks.webrtc = { status: 'leak', ips: foreign, note: 'IP دیده‌شده از راه UDP: ' + foreign.join('، ') };
        else if (pub.length) state.leaks.webrtc = { status: 'ok', ips: [], note: 'فقط IP خروجی VPN دیده شد' };
        else state.leaks.webrtc = { status: state.webrtcErr ? 'unknown' : 'ok', ips: [], note: state.webrtcErr ? 'تست WebRTC انجام نشد: ' + state.webrtcErr : 'IP عمومی دیده نشد (STUN بسته است یا محافظت فعال است)' };
      } else state.leaks.webrtc = { status: 'unknown', ips: [], note: 'تست WebRTC انجام نشد' };

      // the country that some sites need
      const need = String(ctx.requiredCountry || 'US').toUpperCase();
      const actual = state.exit && state.exit.ok ? String(state.exit.countryCode || '').toUpperCase() : '';
      state.us = { required: need, actual, ok: actual ? actual === need : null, needed: !!ctx.needsRequired, host: ctx.host || '' };

      state.googleRoutes = Array.isArray(ctx.googleRoutes) ? ctx.googleRoutes : [];
      state.google = googleFindings({
        exit: state.exit, direct: state.direct, vpnOn, flags: state.flags, leaks: state.leaks, locale: state.locale || {}, googleRoutes: state.googleRoutes,
        directIsIran: state.direct && state.direct.countryCode === 'IR'
      });

      const levels = [];
      if (!state.exit || !state.exit.ok) levels.push('warn');
      for (const k of ['ip', 'dns', 'webrtc']) { const l = state.leaks[k]; if (l && l.status === 'leak') levels.push(k === 'dns' ? 'warn' : 'bad'); }
      if (state.us.ok === false) levels.push(state.us.needed ? 'bad' : 'warn');
      if (state.site && state.site.hijack) levels.push('warn');
      levels.push(...state.google.map((g) => g.level).filter((l) => l !== 'info'));
      state.level = worst(levels);
      state.summary = summarize(state);
      state.running = false;
      state.finishedAt = now();
      emit();
      try { deps.onDone && deps.onDone(state); } catch { /* ignore */ }
      log(state.level === 'bad' ? 'warn' : 'info', 'netcheck: ' + state.summary, { findings: state.google.filter((g) => g.level !== 'info').map((g) => g.title) });
      return state;
    })().finally(() => { running = null; });
    return running;
  }

  return { run, getState: () => state, isRunning: () => !!running };
}

function summarize(s) {
  const e = s.exit && s.exit.ok ? s.exit.ip + ' ' + (s.exit.countryCode || '?') : 'بدون IP';
  const d = s.direct && s.direct.ok ? ' | مستقیم ' + s.direct.ip + ' ' + (s.direct.countryCode || '?') : '';
  const l = ['ip', 'dns', 'webrtc'].map((k) => k + '=' + ((s.leaks[k] && s.leaks[k].status) || '-')).join(' ');
  const u = s.us ? ' | آمریکا=' + (s.us.ok === null ? '؟' : s.us.ok ? 'بله' : 'نه (' + s.us.actual + ')') : '';
  return 'خروجی ' + e + d + ' | ' + l + u + (s.host ? ' | سایت ' + s.host : '') + ' | ' + s.level;
}

module.exports = {
  createChecker, googleFindings, summarize, countryFa, isPrivateIp, isIranSinkhole, isIp,
  parseIpwhois, parseIpinfo, parseIpOnly, parseIpapiIs, parseDoh, parseDnsLeak, parseCandidates, GOOGLE_PROBE_HOSTS, COUNTRY_FA
};
