// v75: the network check engine, with fake network answers
const assert = require('assert');
const nc = require('../netcheck.js');

const ipwho = (ip, cc, country, tz, offMin, org) => JSON.stringify({ success: true, ip, country_code: cc, country, region: 'R', city: 'C', connection: { asn: 64500, org, isp: org }, timezone: { id: tz, offset: offMin * 60 } });
function world(o) {
  const w = {
    exitIp: '34.1.1.1', exitCc: 'US', exitTz: 'America/New_York', exitOff: -300, directIp: '5.200.1.2', flagsVpn: false,
    webrtc: ['candidate:1 1 udp 2113937151 abcd-1234.local 5555 typ host', 'candidate:2 1 udp 1677729535 34.1.1.1 5555 typ srflx raddr 0.0.0.0 rport 0'],
    dnsServers: [{ ip: '9.9.9.9', country: 'US' }], dnsOk: true, systemResolverIp: '178.22.122.100', systemResolverCc: 'IR',
    siteLocal: ['142.250.1.1'], siteRemote: ['142.250.1.1'], vpnOn: true, host: 'www.google.com', needs: false, required: 'US',
    routes: nc.GOOGLE_PROBE_HOSTS.map((h) => ({ host: h, route: 'proxy' })), langs: ['en-US'], tz: 'America/New_York', off: -300, ...o
  };
  const calls = [];
  const geo = (ip) => {
    if (ip === w.exitIp) return ipwho(ip, w.exitCc, w.exitCc, w.exitTz, w.exitOff, 'HostCo');
    if (ip === w.directIp) return ipwho(ip, 'IR', 'Iran', 'Asia/Tehran', 210, 'Shatel');
    if (ip === w.systemResolverIp) return ipwho(ip, w.systemResolverCc, 'x', 'Asia/Tehran', 210, 'ResolverNet');
    return ipwho(ip, 'US', 'United States', 'America/Chicago', -360, 'Google LLC');
  };
  const fetchVia = async (route, url) => {
    calls.push(route + ' ' + url);
    const ok = (t) => ({ ok: true, status: 200, text: typeof t === 'string' ? t : JSON.stringify(t) });
    if (url === 'https://ipwho.is/') return route === 'proxy' ? ok(ipwho(w.exitIp, w.exitCc, w.exitCc, w.exitTz, w.exitOff, 'HostCo')) : ok(geo(w.directIp));
    if (url.startsWith('https://ipwho.is/')) return ok(geo(decodeURIComponent(url.split('/').pop())));
    if (url.startsWith('https://api.ipify.org')) return route === 'direct' ? ok({ ip: w.directIp }) : ok({ ip: w.exitIp });
    if (url.startsWith('https://api.ipapi.is')) return ok({ is_datacenter: w.flagsVpn, is_vpn: w.flagsVpn, is_proxy: false, is_tor: false, is_abuser: false, company: { name: 'HostCo', type: 'hosting' } });
    if (url.includes('cloudflare-dns.com')) return ok({ Answer: w.siteRemote.map((d) => ({ type: 1, data: d })) });
    if (url === 'https://bash.ws/id') return ok('abc123def456');
    if (url.startsWith('http://') && url.includes('.bash.ws/')) return { ok: false };
    if (url.startsWith('https://bash.ws/dnsleak/test/')) return ok(w.dnsOk ? w.dnsServers.map((s) => ({ type: 'dns', ip: s.ip, country: s.country, country_name: s.country, asn: 'AS1' })) : 'not json');
    return { ok: false, status: 0, text: '' };
  };
  const deps = {
    fetchVia,
    getContext: () => ({ host: w.host, siteRoute: 'proxy', vpnOn: w.vpnOn, requiredCountry: w.required, needsRequired: w.needs, googleRoutes: w.routes }),
    pageProbe: async () => ({ cands: w.webrtc, langs: w.langs, tz: w.tz, off: w.off, err: '' }),
    resolverInfo: async () => ({ servers: ['178.22.122.100'], ip: w.systemResolverIp, ecs: 'edns0-client-subnet 178.22.122.0/24' }),
    resolveSystem: async () => ({ addrs: w.siteLocal })
  };
  return { deps, calls };
}
const run = (o) => { const { deps, calls } = world(o); const c = nc.createChecker(deps); return c.run().then((s) => ({ s, calls })); };

(async () => {
  // 1) everything fine
  let { s } = await run({});
  assert.strictEqual(s.exit.ip, '34.1.1.1'); assert.strictEqual(s.exit.countryCode, 'US');
  assert.strictEqual(s.direct.ip, '5.200.1.2'); assert.strictEqual(s.direct.countryCode, 'IR', 'country of the real IP is found through the VPN');
  assert.strictEqual(s.us.ok, true);
  assert.strictEqual(s.leaks.ip.status, 'ok'); assert.strictEqual(s.leaks.webrtc.status, 'ok'); assert.strictEqual(s.leaks.dns.status, 'ok');
  assert.strictEqual(s.level, 'ok', JSON.stringify(s.google.map((g) => g.title)));
  assert.ok(s.google.some((g) => /نشانهٔ فنی از ایران پیدا نشد/.test(g.title)));
  assert.strictEqual(s.site.ip, '142.250.1.1'); assert.strictEqual(s.site.countryCode, 'US');
  console.log('ok  healthy VPN: US exit, no leaks, nothing that gives Iran away');

  // 2) the problems the user asked about
  ({ s } = await run({
    exitIp: '185.1.1.1', exitCc: 'DE', needs: true, flagsVpn: true,
    webrtc: ['candidate:2 1 udp 1677729535 5.200.1.2 5555 typ srflx raddr 0.0.0.0 rport 0'],
    dnsServers: [{ ip: '10.202.10.10', country: 'IR' }], tz: 'Asia/Tehran', off: 210, langs: ['fa-IR', 'en'],
    routes: nc.GOOGLE_PROBE_HOSTS.map((h) => ({ host: h, route: /gstatic|googleusercontent|ytimg/.test(h) ? 'direct' : 'proxy' }))
  }));
  assert.strictEqual(s.us.ok, false); assert.strictEqual(s.us.needed, true); assert.strictEqual(s.us.actual, 'DE');
  assert.strictEqual(s.leaks.webrtc.status, 'leak'); assert.deepStrictEqual(s.leaks.webrtc.ips, ['5.200.1.2']);
  assert.strictEqual(s.leaks.dns.status, 'leak');
  assert.strictEqual(s.level, 'bad');
  const titles = s.google.map((g) => g.title).join(' | ');
  for (const re of [/مستقیم/, /WebRTC/, /DNS/, /فهرست/, /منطقهٔ زمانی/, /زبان اول/]) assert.ok(re.test(titles), String(re) + ' in ' + titles);
  assert.strictEqual(s.google[0].level, 'bad', 'the worst reasons come first');
  const direct = s.google.find((g) => /مستقیم/.test(g.title)); assert.ok(/gstatic/.test(direct.why) && direct.fix);
  console.log('ok  problems found: not the US, WebRTC / DNS leak, Google hosts direct, VPN-flagged IP, Tehran time zone, Persian language');

  // 3) same IP with and without the VPN
  ({ s } = await run({ directIp: '34.1.1.1' }));
  assert.strictEqual(s.leaks.ip.status, 'leak'); assert.strictEqual(s.level, 'bad');
  assert.ok(s.google.some((g) => /یکی است/.test(g.title)));
  console.log('ok  VPN that does not change the IP is reported as a leak');

  // 4) VPN off
  ({ s } = await run({ vpnOn: false, routes: nc.GOOGLE_PROBE_HOSTS.map((h) => ({ host: h, route: 'direct' })) }));
  assert.strictEqual(s.direct, null); assert.strictEqual(s.leaks.ip.status, 'info'); assert.ok(s.google.some((g) => /VPN خاموش/.test(g.title)));
  console.log('ok  VPN off: everything is direct and says so');

  // 5) the DNS of the filtering gives a fake address
  ({ s } = await run({ siteLocal: ['10.10.34.35'], siteRemote: ['142.250.1.1'] }));
  assert.strictEqual(s.site.hijack, true); assert.strictEqual(s.site.ip, '142.250.1.1'); assert.strictEqual(s.level, 'warn');
  console.log('ok  fake DNS answer (10.10.34.x) of the filtering is detected');

  // 6) the DNS test service is down: only the Windows DNS is looked at, and nothing crashes
  ({ s } = await run({ dnsOk: false }));
  assert.strictEqual(s.leaks.dns.status, 'unknown'); assert.ok(/178\.22\.122\.100/.test(s.leaks.dns.systemResolver) && s.leaks.dns.systemIran);
  console.log('ok  DNS test service not answering: reported as unknown, Windows DNS still shown');

  // 7) the exit can not be found at all
  const { deps } = world({}); deps.fetchVia = async () => ({ ok: false });
  const s7 = await nc.createChecker(deps).run();
  assert.strictEqual(s7.exit.ok, false); assert.strictEqual(s7.us.ok, null); assert.ok(['warn', 'bad'].includes(s7.level));
  console.log('ok  no answer from any service: no crash, level', s7.level);

  // parsers
  assert.deepStrictEqual(nc.parseCandidates(['candidate:1 1 udp 1 abcd.local 1 typ host', 'candidate:2 1 udp 1 1.2.3.4 9 typ srflx raddr x rport 1']).map((c) => [c.ip, c.type, !!c.mdns]), [['abcd.local', 'host', true], ['1.2.3.4', 'srflx', false]]);
  assert.ok(nc.isPrivateIp('192.168.1.5') && nc.isPrivateIp('100.64.0.1') && !nc.isPrivateIp('8.8.8.8') && nc.isIranSinkhole('10.10.34.34'));
  assert.strictEqual(nc.parseIpOnly('1.2.3.4\n').ip, '1.2.3.4'); assert.strictEqual(nc.parseIpOnly('<html>'), null);
  console.log('ok  parsers');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
