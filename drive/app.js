'use strict';
// Hadi Drive page. It lives at hadidrive://app/ inside HadiBrowser and talks to the engine (HadiDrive.exe) on 127.0.0.1.
(() => {
  const host = window.hdrive || null; // set by the browser (tab-preload.js); null = opened in a normal browser for testing
  const qs = new URLSearchParams(location.search);
  // replaceChildren() writes the word "null" for a null child: skip empty children everywhere
  const _rc = Element.prototype.replaceChildren;
  Element.prototype.replaceChildren = function (...k) { return _rc.apply(this, k.flat().filter((c) => c != null && c !== false)); };
  const fa = new Intl.NumberFormat('fa');
  const ICONS = {
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/>',
    video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/>',
    audio: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
    pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 14h6M9 17h4"/>',
    zip: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M11 11h2M11 14h2M11 17h2"/>',
    up: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
    upfolder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 16v-5M9.5 13.5L12 11l2.5 2.5"/>',
    newfolder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
    sort: '<path d="M7 5v14M3 15l4 4 4-4M17 19V5M13 9l4-4 4 4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    down: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    move: '<path d="M4 12h14M13 6l6 6-6 6"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4-4"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
    swap: '<path d="M7 4v14M3 14l4 4 4-4M17 20V6M13 10l4-4 4 4"/>',
    cloud: '<path d="M7 18a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 8.5 4.5 4.5 0 0 1 17.5 18z"/>',
    cloudoff: '<path d="M7 18a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 8.5 4.5 4.5 0 0 1 17.5 18z"/><path d="M4 4l16 16"/>',
    play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
    pin: '<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/>',
    unpin: '<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/><path d="M4 4l16 16"/>',
    prev: '<path d="M15 6l-6 6 6 6"/>',
    next: '<path d="M9 6l6 6-6 6"/>'
  };
  const icon = (n) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = ICONS[n] || ICONS.file; return s; };
  const h = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'text') e.textContent = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };
  const btn = (label, ic, cls, on, title) => h('button', { class: cls || '', onclick: on, title }, ic ? icon(ic) : null, label ? h('span', { text: label }) : null);
  const sizeText = (n) => {
    if (n < 1024) return fa.format(n) + ' بایت';
    const u = ['کیلوبایت', 'مگابایت', 'گیگابایت', 'ترابایت'];
    let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < 3);
    return fa.format(Math.round(n * 10) / 10) + ' ' + u[i];
  };
  const dateText = (t) => (t ? new Date(t).toLocaleDateString('fa-IR') : '');
  const kindOf = (f) => {
    const m = (f.mime || '').toLowerCase();
    const x = (f.name.split('.').pop() || '').toLowerCase();
    if (m.startsWith('image/')) return 'image';
    if (m.startsWith('video/')) return 'video';
    if (m.startsWith('audio/')) return 'audio';
    if (m === 'application/pdf') return 'pdf';
    if (m.startsWith('text/') || ['md', 'txt', 'log', 'json', 'csv', 'js', 'css', 'html', 'xml', 'srt', 'vtt', 'ini', 'yml', 'yaml'].includes(x)) return 'text';
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(x)) return 'zip';
    return 'other';
  };

  // ---------------------------------------------------------------- engine connection
  let API = null; // { port, token }
  const root = document.getElementById('app');
  const api = async (method, path, body) => {
    let r;
    try {
      r = await fetch(`http://127.0.0.1:${API.port}${path}`, { method, headers: { 'x-hd-token': API.token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch {
      throw Object.assign(new Error('ارتباط با موتور Hadi Drive قطع شد'), { code: 'down' });
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.message || j.error || 'خطا'), { code: j.error });
    return j;
  };
  const fileUrl = (id, dl) => `http://127.0.0.1:${API.port}/api/file/${encodeURIComponent(id)}?t=${API.token}${dl ? '&dl=1' : ''}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let toastT;
  const toast = (msg) => { document.querySelectorAll('.toast').forEach((x) => x.remove()); const t = h('div', { class: 'toast', text: msg }); document.body.append(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 3500); };

  let connecting = false;
  async function connect() {
    if (connecting) return;
    connecting = true;
    try { await connectInner(); } finally { connecting = false; }
  }
  async function connectInner() {
    screen(h('div', { class: 'center' }, h('div', { class: 'card', style: 'text-align:center' }, h('h1', {}, icon('cloud'), 'Hadi Drive'), h('div', { class: 'spin' }), h('p', { id: 'bootmsg', text: 'در حال اجرای موتور…' }))));
    if (host) {
      for (let i = 0; i < 3; i++) {
        const r = await host.info();
        if (r && r.ok) { API = { port: r.port, token: r.token }; break; }
        if (r && r.error && !r.retry) return bootError(r.error, r);
        await sleep(1500);
      }
      if (!API) return bootError('موتور Hadi Drive اجرا نشد', {});
    } else {
      API = { port: qs.get('port'), token: qs.get('token') };
      if (!API.port) return bootError('این صفحه باید داخل HadiBrowser باز شود (یا با ?port=&token= برای آزمایش).', {});
    }
    try {
      route(await api('GET', '/api/state'));
    } catch (e) {
      bootError(e.message, {});
    }
  }
  function bootError(msg, r) {
    screen(h('div', { class: 'center' }, h('div', { class: 'card' },
      h('h1', {}, icon('cloud'), 'Hadi Drive'),
      h('p', { class: 'err', text: msg }),
      r.hint ? h('p', { text: r.hint }) : null,
      h('div', { class: 'row' },
        btn('تلاش دوباره', 'refresh', '', () => connect()),
        host && host.pickExe ? btn('انتخاب HadiDrive.exe', 'file', 'ghost', async () => { const p = await host.pickExe(); if (p) connect(); }) : null))));
  }
  function route(st) {
    if (st.state === 'ready') return mainScreen(st);
    if (st.state === 'locked') return lockedRoute(st);
    setupScreen(st);
  }
  // v58: the password + Secret Key of this computer open the drive by themselves; the lock screen only shows up when they do not fit
  async function lockedRoute(st) {
    const base = { totp: !!st.totp, secretKey: !!(st.secretKey && !st.secretKeyHere), master: false, convert: false, needNew: false };
    let saved = false;
    try { saved = !!(host && host.hasSaved && (await host.hasSaved())); } catch { saved = false; }
    base.hasMaster = saved;
    if (!saved || lockInfo.autoFailed) return unlockScreen('', { ...base });
    screen(h('div', { class: 'center' }, h('div', { class: 'card' }, h('h1', {}, icon('lock'), 'Hadi Drive'), h('div', { class: 'spin' }), h('p', { text: 'در حال باز کردن با رمز این کامپیوتر…', style: 'text-align:center' }))));
    let r = null;
    try { r = await host.unlockSaved(''); } catch (e) { r = { error: 'down', message: (e && e.message) || '' }; }
    if (r && !r.error) { lockInfo.autoFailed = false; return route(r); }
    const code = r && r.error;
    if (code === 'totp-required' || code === 'totp-wrong') return unlockScreen(code === 'totp-wrong' ? r.message : '', { ...base, totp: true, master: true });
    lockInfo.autoFailed = true; // do not try the same words again by themselves
    if (code === 'wrong-password' || code === 'need-secret-key') return unlockScreen('رمز و Secret Key این کامپیوتر با رمز این درایو یکی نیستند. رمز قبلی درایو را یک بار وارد کن؛ بعد درایو هم با رمز اصلی این کامپیوتر یکی می‌شود و دیگر چیزی نمی‌پرسد.', { ...base, convert: true, secretKey: base.secretKey });
    if (code === 'password-changed') return unlockScreen(r.message, { ...base, needNew: true });
    return unlockScreen((r && (r.message || r.error)) || 'باز نشد', { ...base, retry: true });
  }
  const screen = (node) => { root.replaceChildren(node); };

  // ---------------------------------------------------------------- unlock
  const lockInfo = { totp: false, secretKey: false, master: false, convert: false, needNew: false, retry: false, autoFailed: false, hasMaster: false };
  async function showLock() {
    try { const st = await api('GET', '/api/state'); lockedRoute(st); } catch { unlockScreen(''); }
  }
  function unlockScreen(note, opts) {
    Object.assign(lockInfo, { master: false, convert: false, needNew: false, retry: false, hasMaster: false }, opts || {});
    const L = lockInfo;
    const pw = L.master ? null : h('input', { type: 'password', placeholder: L.convert ? 'رمز قبلی درایو' : 'پسورد', autofocus: true });
    const pw2 = L.needNew ? h('input', { type: 'password', placeholder: 'پسورد جدید درایو' }) : null;
    const code = L.totp ? h('input', { class: 'ltr', inputmode: 'numeric', maxlength: 7, placeholder: 'کد ۶ رقمی برنامهٔ Authenticator' }) : null;
    const sk = !L.master && L.secretKey ? h('input', { class: 'ltr', placeholder: 'Secret Key (روی این کامپیوتر فقط یک بار)' }) : null;
    const err = h('div', { class: 'err', text: note || '' });
    const go = async () => {
      err.textContent = '';
      try {
        if (L.master || L.retry) {
          const r = await host.unlockSaved(code ? code.value : '');
          if (r && r.error) { if (r.error === 'totp-required' || r.error === 'totp-wrong') return unlockScreen(r.error === 'totp-wrong' ? r.message : '', { totp: true, master: true }); throw new Error(r.message || r.error); }
          L.autoFailed = false;
          return route(r);
        }
        const typed = pw2 && pw2.value ? pw2.value : pw.value;
        const st = await api('POST', '/api/unlock', { password: pw.value, newPassword: pw2 ? pw2.value : undefined, totp: code ? code.value : undefined, secretKey: sk ? sk.value : undefined });
        if (L.convert) await toMaster(typed, code ? code.value : undefined);
        L.needNew = false;
        L.autoFailed = false;
        route(st);
      } catch (e) {
        if (e.code === 'password-changed') return unlockScreen(e.message, { needNew: true, totp: L.totp, secretKey: L.secretKey, convert: L.convert });
        if (e.code === 'totp-required' || e.code === 'totp-wrong') return unlockScreen(e.message, { totp: true, secretKey: L.secretKey, convert: L.convert });
        if (e.code === 'need-secret-key') return unlockScreen(e.message, { secretKey: true, totp: L.totp, convert: L.convert });
        err.textContent = e.message;
      }
    };
    [pw, code, sk, pw2].forEach((i) => i && i.addEventListener('keydown', (e) => e.key === 'Enter' && go()));
    const title = L.master ? 'کد دومرحله‌ای' : L.convert ? 'Hadi Drive: یکی کردن رمز' : 'Hadi Drive قفل است';
    const intro = L.master ? 'رمز این کامپیوتر درست است؛ فقط کد برنامهٔ Authenticator را وارد کن.' : L.convert ? null : 'فایل‌ها با پسورد تو (و Secret Key) رمز شده‌اند. بدون آن‌ها هیچ‌کس، حتی تلگرام، نمی‌تواند آن‌ها را بخواند.';
    screen(h('div', { class: 'center' }, h('div', { class: 'card' },
      h('h1', {}, icon('lock'), title),
      intro ? h('p', { text: intro }) : null,
      pw, pw2, code, sk,
      err,
      h('div', { class: 'row' }, btn(L.master || L.retry ? 'باز کردن' : 'باز کردن قفل', 'lock', '', go),
        L.hasMaster && !L.master && !L.convert && !L.retry ? btn('با رمز این کامپیوتر', 'lock', 'ghost', () => { L.autoFailed = false; lockedRoute({ state: 'locked', totp: L.totp, secretKey: L.secretKey }); }) : null))));
    setTimeout(() => (pw || code || { focus() {} }).focus(), 50);
  }
  // an old drive that has its own password: after one successful unlock it follows the password + Secret Key of this computer
  async function toMaster(typed, totpCode) {
    try {
      const m = host && host.master ? await host.master() : null;
      if (!m || !m.pw) return;
      for (let i = 0; i < 2; i++) {
        try {
          await api('POST', '/api/password', { old: typed, new: m.pw, totp: totpCode || undefined, secretKey: m.sk || undefined });
          toast('درایو هم با رمز اصلی این کامپیوتر یکی شد');
          return;
        } catch (e) {
          if (e.code === 'too-fast' && i === 0) { await sleep(1800); continue; }
          throw e;
        }
      }
    } catch (e) { toast('یکی کردن رمز درایو انجام نشد: ' + ((e && e.message) || e)); }
  }

  // the Secret Key is shown once: it must be kept somewhere safe (a password manager, a paper)
  function secretKeyScreen(key, next) {
    const done = h('input', { type: 'checkbox' });
    const go = btn('ادامه', 'next', '', () => next());
    go.disabled = true;
    done.addEventListener('change', () => { go.disabled = !done.checked; });
    screen(h('div', { class: 'center' }, h('div', { class: 'card' },
      h('h1', {}, icon('lock'), 'Secret Key شما'),
      h('p', { text: 'این کلید با پسورد ترکیب می‌شود و رمزنگاری را خیلی قوی‌تر می‌کند: حتی اگر کسی نسخهٔ ابری فایل‌ها را بدزدد و پسورد را حدس بزند، بدون این کلید هیچ کاری نمی‌تواند بکند. کامپیوتر دوم برای اتصال به درایو، پسورد و این کلید را با هم می‌خواهد.' }),
      h('div', { class: 'skbox', dir: 'ltr', text: key }),
      h('div', { class: 'row' }, btn('کپی', 'file', 'ghost', async () => { try { await navigator.clipboard.writeText(key); toast('کپی شد'); } catch { toast('کپی نشد؛ دستی بنویس'); } })),
      h('p', { class: 'warn', text: 'همین حالا آن را جای امن بنویس (مدیر رمز یا کاغذ). فقط همین یک بار نشان داده می‌شود؛ بعداً فقط با وارد کردن پسورد (و کد Authenticator) در تنظیمات دوباره دیده می‌شود. اگر پسورد و Secret Key هر دو گم شوند، فایل‌ها برای همیشه از دست می‌روند.' }),
      h('label', { class: 'check' }, done, 'Secret Key را جای امن ذخیره کردم'),
      h('div', { class: 'row' }, go))));
  }

  // ---------------------------------------------------------------- first run (Telegram login -> channel -> password)
  function setupScreen(st) {
    const box = h('div', { class: 'card' });
    screen(h('div', { class: 'center' }, box));
    const err = h('div', { class: 'err' });
    const wait = (msg) => box.replaceChildren(h('h1', {}, icon('cloud'), 'Hadi Drive'), h('div', { class: 'spin' }), h('p', { text: msg, style: 'text-align:center' }));
    const poll = async () => {
      for (let i = 0; i < 120; i++) {
        await sleep(700);
        const s = await api('GET', '/api/state');
        const l = s.login;
        if (!l) continue;
        if (l.step === 'starting') continue;
        return l;
      }
      return { step: 'error', error: 'پاسخی از تلگرام نیامد' };
    };
    const after = (l) => {
      if (l.step === 'code') return stepCode(l.error);
      if (l.step === 'password') return stepTwoStep(l.error);
      if (l.step === 'done') return stepChannel();
      stepKeys(l.error || 'ورود انجام نشد');
    };
    function stepKeys(e0) {
      const apiId = h('input', { class: 'ltr', placeholder: 'api_id (عدد)', inputmode: 'numeric' });
      const apiHash = h('input', { class: 'ltr', placeholder: 'api_hash' });
      const phone = h('input', { class: 'ltr', placeholder: '+98912…' });
      err.textContent = e0 || '';
      box.replaceChildren(
        h('h1', {}, icon('cloud'), 'راه‌اندازی Hadi Drive'),
        h('p', { text: 'فایل‌ها (رمزشده) در یک کانال خصوصی تلگرام خودت ذخیره می‌شوند. برای ورود، api_id و api_hash لازم است: در my.telegram.org با شمارهٔ خودت وارد شو، «API development tools» را باز کن و یک برنامه بساز.' }),
        h('label', { text: 'api_id' }), apiId, h('label', { text: 'api_hash' }), apiHash, h('label', { text: 'شمارهٔ تلفن تلگرام (با کد کشور)' }), phone,
        err,
        h('div', { class: 'row' }, btn('ارسال کد', 'next', '', async () => {
          try {
            wait('در حال اتصال به تلگرام…');
            await api('POST', '/api/setup/telegram', { apiId: apiId.value, apiHash: apiHash.value, phone: phone.value });
            after(await poll());
          } catch (e) { stepKeys(e.message); }
        })),
        st.allowLocal ? h('div', { class: 'row' }, btn('حالت آزمایشی (پوشهٔ محلی)', 'folder', 'ghost', () => stepLocal())) : null);
    }
    function stepCode(e0) {
      const code = h('input', { class: 'ltr', placeholder: 'کد تأیید', inputmode: 'numeric' });
      err.textContent = e0 || '';
      const go = async () => { wait('در حال بررسی کد…'); await api('POST', '/api/setup/submit', { kind: 'code', value: code.value.trim() }); after(await poll()); };
      code.addEventListener('keydown', (e) => e.key === 'Enter' && go());
      box.replaceChildren(h('h1', {}, icon('cloud'), 'کد تأیید'), h('p', { text: 'کدی که تلگرام در برنامهٔ خودت (یا پیامک) فرستاد را وارد کن.' }), code, err, h('div', { class: 'row' }, btn('ادامه', 'next', '', go)));
      setTimeout(() => code.focus(), 50);
    }
    function stepTwoStep(e0) {
      const p = h('input', { type: 'password', placeholder: 'رمز تأیید دومرحله‌ای تلگرام' });
      err.textContent = e0 || '';
      const go = async () => { wait('در حال ورود…'); await api('POST', '/api/setup/submit', { kind: 'password', value: p.value }); after(await poll()); };
      p.addEventListener('keydown', (e) => e.key === 'Enter' && go());
      box.replaceChildren(h('h1', {}, icon('cloud'), 'رمز تلگرام'), h('p', { text: 'حساب تلگرامت رمز تأیید دومرحله‌ای دارد. (این رمز فقط برای ورود به تلگرام است، نه رمز درایو.)' }), p, err, h('div', { class: 'row' }, btn('ادامه', 'next', '', go)));
      setTimeout(() => p.focus(), 50);
    }
    async function stepChannel() {
      wait('در حال گرفتن فهرست کانال‌ها…');
      let chans = [];
      try { chans = (await api('GET', '/api/setup/channels')).channels; } catch (e) { return stepKeys(e.message); }
      const radios = [];
      const list = h('div', { class: 'chlist' });
      const addOpt = (val, label, checked) => { const r = h('input', { type: 'radio', name: 'ch', value: val, checked }); radios.push(r); list.append(h('label', {}, r, h('span', { text: label }))); };
      addOpt('new', 'ساخت کانال خصوصی جدید «Hadi Drive»', true);
      chans.forEach((c, i) => addOpt(String(i), 'استفاده از کانال: ' + c.title, false));
      let mc = null; // v58: the password + Secret Key of this computer (typed once in Settings -> Sync) are used: nothing to type here
      try { mc = host && host.master ? await host.master() : null; } catch { mc = null; }
      const pw = h('input', { type: 'password', placeholder: 'پسورد درایو (حداقل ۱۲ حرف؛ یک جملهٔ بلند بهتر است)' });
      const pw2 = h('input', { type: 'password', placeholder: 'تکرار پسورد (فقط برای درایو جدید)' });
      const useSk = h('input', { type: 'checkbox', checked: true });
      const skIn = h('input', { class: 'ltr', placeholder: 'Secret Key (فقط اگر این کانال از قبل درایو بوده)' });
      err.textContent = '';
      box.replaceChildren(
        h('h1', {}, icon('cloud'), 'کانال و پسورد'),
        h('p', { text: 'فایل‌ها در این کانال ذخیره می‌شوند. کانال را خصوصی نگه دار و کسی را به آن اضافه نکن.' }),
        list,
        ...(mc
          ? [h('p', { text: 'رمز و Secret Key همین کامپیوتر برای درایو هم استفاده می‌شود (همان‌ها که در تنظیمات ← همگام‌سازی زدی)؛ اینجا چیزی لازم نیست بنویسی.' })]
          : [h('label', { text: 'پسورد رمزنگاری' }), pw, pw2,
            h('label', { class: 'check' }, useSk, 'یک Secret Key بساز (قوی‌تر؛ پیشنهاد می‌شود)'),
            skIn,
            h('p', { class: 'warn', text: 'بهتر است اول در تنظیمات ← همگام‌سازی «رمز و Secret Key» را بزنی تا برای همه‌چیز یکی باشد. اگر پسورد (یا Secret Key) را فراموش کنی، فایل‌ها برای همیشه از دست می‌روند. اگر کانال از قبل درایو بوده، همان پسورد قبلی و Secret Key را وارد کن.' })]),
        err,
        h('div', { class: 'row' }, btn('ساخت / اتصال درایو', 'lock', '', async () => {
          const sel = radios.find((r) => r.checked).value;
          if (sel === 'new' && !mc) {
            if (pw.value.length < 12) { err.textContent = 'پسورد باید حداقل ۱۲ حرف باشد'; return; }
            if (pw.value !== pw2.value) { err.textContent = 'تکرار پسورد با پسورد یکی نیست'; return; }
          }
          try {
            wait('در حال آماده‌سازی درایو (چند ثانیه)…');
            const st2 = await api('POST', '/api/setup/finish', { channel: sel === 'new' ? { create: 'Hadi Drive' } : chans[Number(sel)], password: mc ? mc.pw : pw.value, useSecretKey: mc ? true : useSk.checked, secretKey: mc ? mc.sk : skIn.value });
            if (st2.newSecretKey && !mc) return secretKeyScreen(st2.newSecretKey, () => route(st2));
            route(st2);
          } catch (e) { await stepChannel(); err.textContent = e.message; }
        })));
    }
    function stepLocal() {
      const dir = h('input', { class: 'ltr', placeholder: 'C:\\HadiDriveTest' });
      const pw = h('input', { type: 'password', placeholder: 'پسورد (حداقل ۱۲ حرف)' });
      box.replaceChildren(h('h1', {}, icon('folder'), 'حالت آزمایشی'), dir, pw, err, h('div', { class: 'row' }, btn('ساخت', 'next', '', async () => {
        try { const st3 = await api('POST', '/api/setup/local', { dir: dir.value, password: pw.value }); if (st3.newSecretKey) secretKeyScreen(st3.newSecretKey, () => route(st3)); else route(st3); } catch (e) { err.textContent = e.message; }
      })));
    }
    const l0 = st.login;
    if (l0 && l0.step !== 'error') after(l0); else stepKeys(l0 && l0.error);
  }

  // ---------------------------------------------------------------- main window
  const S = { folder: 'root', path: [], folders: [], files: [], tree: [], sel: new Set(), last: null, view: localStorage.getItem('hd.view') || 'grid', sort: (() => { try { const x = JSON.parse(localStorage.getItem('hd.sort') || ''); if (x && ['name', 'date', 'added', 'size', 'type'].includes(x.key) && (x.dir === 1 || x.dir === -1)) return x; } catch { /* default */ } return { key: 'name', dir: 1 }; })(), lock: null, compose: null, q: '', searching: false, jobs: [], showTr: false, status: null };
  let ui = {};
  // v63 offline mode: the engine says `offline` in its state; a file with cached 0 (and some size) is not on this computer at all
  const OFFMSG = 'آفلاین است؛ این فایل روی کامپیوتر نیست';
  const isOff = () => !!(S.status && S.status.offline);
  const unavailable = (f) => isOff() && !!f && f.size > 0 && !(f.cached > 0);
  const offBlock = () => { if (!isOff()) return false; toast('آفلاین است؛ این کار فقط وقتی اینترنت وصل باشد ممکن است'); return true; };
  // v63: the small mark next to a file name: green tick = completely on this computer, a ring = a part of it (the tooltip says how much)
  // v64: a pinned file (kept by hand) also has a pin; a green tick + pin = complete and kept, a ring + pin = still coming
  function cacheBadge(f) {
    const c = Number(f.cached) || 0;
    const pinned = !!f.pinned;
    if (!(c > 0) && !pinned) return null;
    const full = c >= 1 || (pinned && !(f.size > 0)); // an empty file has nothing to fetch
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    let tip;
    if (full) {
      s.innerHTML = '<circle class="cbfill" cx="12" cy="12" r="10"/><path class="cbtick" d="M7.5 12.5l3 3 6-6.5"/>';
      tip = pinned ? 'نگه داشته‌شده و کامل روی این کامپیوتر است (Pin)' : 'کامل روی این کامپیوتر است';
    } else {
      const L = 2 * Math.PI * 8;
      s.innerHTML = `<circle class="cbring" cx="12" cy="12" r="8"/><circle class="cbarc" cx="12" cy="12" r="8" stroke-dasharray="${(L * c).toFixed(2)} ${L.toFixed(2)}" transform="rotate(-90 12 12)"/>`;
      const pct = fa.format(Math.min(99, Math.max(0, Math.floor(c * 100))));
      tip = pinned ? `Pin: در حال گرفتن، ${pct}٪ روی این کامپیوتر` : `${pct}٪ روی این کامپیوتر`;
    }
    return h('span', { class: 'cb ' + (full ? 'full' : 'part') + (pinned ? ' pinned' : ''), title: tip, role: 'img', 'aria-label': tip }, s, pinned ? h('span', { class: 'pinic' }, icon('pin')) : null);
  }
  // v64: a folder whose files are all pinned shows a pin (a part of them: a pale one)
  function folderPinBadge(f) {
    if (!f.pinned && !f.pinSome) return null;
    const tip = f.pinned ? 'همهٔ فایل‌های این پوشه روی این کامپیوتر نگه داشته شده‌اند (Pin)' : 'بعضی از فایل‌های این پوشه روی این کامپیوتر نگه داشته شده‌اند (Pin)';
    return h('span', { class: 'cb pinned' + (f.pinned ? '' : ' some'), title: tip, role: 'img', 'aria-label': tip }, h('span', { class: 'pinic' }, icon('pin')));
  }
  const items = () => [...S.folders.map((f) => ({ kind: 'folder', id: f.id, o: f })), ...S.files.map((f) => ({ kind: 'file', id: f.id, o: f }))];
  const keyOf = (it) => it.kind[0] + ':' + it.id;
  const cmp = (a, b) => {
    const { key, dir } = S.sort;
    let r;
    if (key === 'size') r = (a.size || 0) - (b.size || 0);
    else if (key === 'date') r = (a.mtime || a.created || 0) - (b.mtime || b.created || 0);
    else if (key === 'added') r = (a.created || a.mtime || 0) - (b.created || b.mtime || 0);
    else if (key === 'type') { const ex = (o) => ((o.name || '').includes('.') ? (o.name.split('.').pop() || '') : '').toLowerCase(); r = ex(a).localeCompare(ex(b)) || a.name.localeCompare(b.name, 'fa', { numeric: true, sensitivity: 'base' }); }
    else r = a.name.localeCompare(b.name, 'fa', { numeric: true, sensitivity: 'base' });
    return r * dir;
  };

  // v69: sorting in the files view (name / date modified / date added / size / type), remembered; the first click on a key picks a natural direction, the next one flips it
  const SORTS = [['name', 'نام (عنوان)'], ['date', 'تاریخ تغییر'], ['added', 'تاریخ افزودن'], ['size', 'اندازه'], ['type', 'نوع فایل']];
  function setSort(key) {
    S.sort = { key, dir: S.sort.key === key ? -S.sort.dir : (key === 'name' || key === 'type' ? 1 : -1) };
    try { localStorage.setItem('hd.sort', JSON.stringify(S.sort)); } catch { /* not remembered */ }
    if (ui.sortBtn) ui.sortBtn.title = sortTitle();
    renderMain();
  }
  const sortTitle = () => { const t = (SORTS.find((x) => x[0] === S.sort.key) || SORTS[0])[1]; return 'مرتب‌سازی: ' + t + (S.sort.dir > 0 ? ' (صعودی)' : ' (نزولی)'); };
  function sortMenu(e) {
    e.stopPropagation();
    closeMenu();
    const m = h('div', { id: 'menu' });
    for (const [k, label] of SORTS) {
      const on = S.sort.key === k;
      const dirTxt = k === 'name' || k === 'type' ? (S.sort.dir > 0 ? 'الف ← ی' : 'ی ← الف') : k === 'size' ? (S.sort.dir > 0 ? 'کوچک ← بزرگ' : 'بزرگ ← کوچک') : (S.sort.dir > 0 ? 'قدیمی ← جدید' : 'جدید ← قدیمی');
      m.append(h('button', { onclick: (ev) => { ev.stopPropagation(); closeMenu(); setSort(k); } }, h('span', { text: on ? '✓' : '', style: 'width:14px;display:inline-block' }), h('span', { class: 'sp', text: label }), on ? h('span', { class: 'meta', text: dirTxt }) : null));
    }
    m.append(h('hr'), h('div', { class: 'meta', style: 'padding:4px 10px', text: 'دوباره روی همان مورد بزنی جهت برعکس می‌شود. پوشه‌ها همیشه بالا هستند.' }));
    document.body.append(m);
    const r = e.currentTarget.getBoundingClientRect();
    m.style.left = Math.max(6, Math.min(r.left, innerWidth - m.offsetWidth - 6)) + 'px';
    m.style.top = Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 6) + 'px';
  }
  // v69: «کارت جدید» in the files view: the card is written in the diary's blind composer (with the folder of this view) and «برگشت» comes back here
  function newCard() {
    const f = S.lock || S.searching ? localStorage.getItem('hd.lastFolder') || 'root' : S.folder;
    S.compose = { folder: f, fromFiles: true };
    localStorage.setItem('hd.mode', 'diary');
    mainScreen(S.status);
  }

  // v67: the diary (folders + cards) is the start page; the old explorer (files and folders) is one button away and the choice is remembered
  function diaryScreen(st) {
    S.status = st;
    ui = {};
    clearInterval(watchT);
    window.ondragenter = window.ondragleave = window.ondragover = window.ondrop = null;
    const dctx = {
      root, h, api, fileUrl, toast, sure, host, sizeText,
      status: () => S.status, setStatus: (x) => { S.status = x; },
      port: () => API.port, token: () => API.token,
      lock: showLock, lockNow, settings,
      reconnect: async () => { try { const r = await api('POST', '/api/reconnect', {}); S.status = r; toast(r.offline ? 'هنوز وصل نشد' : 'دوباره آنلاین شدی'); } catch (e) { toast(e.message); } },
      toFiles: () => { localStorage.setItem('hd.mode', 'files'); mainScreen(S.status); }
    };
    if (S.compose) { dctx.compose = S.compose; S.compose = null; }
    window.HDDiary.mount(dctx);
  }
  function mainScreen(st) {
    if (window.HDDiary && localStorage.getItem('hd.mode') !== 'files') return diaryScreen(st);
    S.status = st;
    ui = {};
    const search = h('input', { placeholder: 'جستجو در همهٔ درایو', oninput: () => { S.q = search.value.trim(); clearTimeout(search._t); search._t = setTimeout(load, 300); } });
    ui.badge = h('span', { class: 'badge', hidden: true });
    ui.trBtn = h('button', { class: 'ghost ib tbtn', title: 'انتقال‌ها', onclick: () => { S.showTr = !S.showTr; renderJobs(); } }, icon('swap'), ui.badge);
    ui.viewBtn = h('button', { class: 'ghost ib', title: 'نمایش لیستی / شبکه‌ای', onclick: () => { S.view = S.view === 'grid' ? 'list' : 'grid'; localStorage.setItem('hd.view', S.view); render(); } });
    ui.crumbs = h('div', { class: 'crumbs' });
    ui.banner = h('div', { class: 'offbar', hidden: true });
    ui.up = btn('آپلود فایل', 'up', '', () => pickUpload(false));
    ui.upf = btn('آپلود پوشه', 'upfolder', 'ghost', () => pickUpload(true));
    ui.nf = btn('پوشهٔ جدید', 'newfolder', 'ghost', newFolder);
    ui.nc = window.HDDiary ? btn('کارت جدید', 'plus', 'ghost', newCard, 'یک کارت (یادداشت، عکس…) جدید در دفترچه') : null;
    ui.sortBtn = h('button', { class: 'ghost ib', title: sortTitle(), onclick: sortMenu }, icon('sort'));
    ui.tree = h('aside');
    ui.main = h('main');
    ui.foot = h('footer');
    ui.tr = h('div', { id: 'tr', hidden: true });
    root.replaceChildren(
      h('header', {},
        h('div', { class: 'title' }, icon('cloud'), 'Hadi Drive'),
        window.HDDiary ? btn('دفترچه', 'file', '', () => { localStorage.setItem('hd.mode', 'diary'); mainScreen(S.status); }, 'برگشت به دفترچه (فولدر و کارت)') : null,
        ui.up, ui.upf, ui.nf, ui.nc,
        h('span', { class: 'sp' }),
        h('div', { class: 'search' }, icon('search'), search),
        h('button', { class: 'ghost ib', title: 'بارگذاری دوباره', onclick: async () => { try { await api('POST', '/api/reload'); } catch (e) { toast(e.message); } load(); } }, icon('refresh')),
        ui.sortBtn, ui.viewBtn, ui.trBtn,
        h('button', { class: 'ghost ib', title: 'تنظیمات', onclick: settings }, icon('gear')),
        h('button', { class: 'ghost ib', title: 'قفل کردن', onclick: lockNow }, icon('lock'))),
      ui.banner,
      ui.crumbs,
      h('div', { class: 'body' }, ui.tree, ui.main),
      ui.foot, ui.tr);
    setupDnD();
    document.onkeydown = onKey;
    document.onclick = () => closeMenu();
    load();
    loadTree();
    pollJobs();
    watchOnline();
  }

  // ---- offline banner: «دوباره وصل شو» + a light check that removes the banner when the engine is online again
  let reconnecting = false;
  function renderBanner() {
    if (!ui.banner) return;
    const off = isOff();
    ui.banner.hidden = !off;
    ui.banner.replaceChildren();
    if (!off) return;
    ui.banner.title = (S.status && S.status.offlineReason) || '';
    ui.reBtn = btn('دوباره وصل شو', 'refresh', '', reconnect);
    ui.reBtn.disabled = reconnecting;
    ui.banner.append(icon('cloudoff'), h('span', { class: 'sp', text: 'آفلاین هستی — فقط فایل‌های روی این کامپیوتر (✓) باز می‌شوند' }), ui.reBtn);
  }
  function applyOffline() {
    const off = isOff();
    for (const b of [ui.up, ui.upf, ui.nf]) if (b) b.disabled = off || !!S.lock;
    if (ui.nc) ui.nc.disabled = off;
  }
  async function reconnect() {
    if (reconnecting) return;
    reconnecting = true;
    renderBanner();
    try {
      const st = await api('POST', '/api/reconnect', {});
      S.status = st;
      if (!st.offline) { toast('دوباره آنلاین شدی'); reconnecting = false; await load(); loadTree(); return; }
      toast(st.reconnectError ? 'هنوز وصل نشد: ' + st.reconnectError : 'هنوز وصل نشد');
    } catch (e) { toast(e.message); }
    reconnecting = false;
    renderBanner();
  }
  let watchT = null;
  function watchOnline() {
    clearInterval(watchT);
    watchT = setInterval(async () => {
      if (!ui.main || !document.body.contains(ui.main) || !isOff() || reconnecting) return;
      try {
        const st = await api('GET', '/api/state');
        if (!st.offline) { S.status = st; toast('دوباره آنلاین شدی'); load(); loadTree(); }
      } catch { /* load() shows connection problems */ }
    }, 8000);
  }

  async function load() {
    try {
      if (S.q) {
        const r = await api('GET', '/api/search?q=' + encodeURIComponent(S.q));
        S.searching = true; S.lock = null; S.lockOpen = null; S.folders = r.folders; S.files = r.files; S.path = [{ id: 'root', name: '' }];
      } else {
        const r = await api('GET', '/api/list?folder=' + encodeURIComponent(S.folder));
        S.searching = false; S.folders = r.folders; S.files = r.files; S.path = r.path; S.folder = r.folder;
        S.lock = r.lock && !r.lock.open ? { ...r.lock, id: r.lock.id || r.folder } : null;
        S.lockOpen = r.lock && r.lock.open ? { ...r.lock, id: r.lock.id || r.folder } : null;
      }
      S.status = await api('GET', '/api/state');
    } catch (e) {
      if (e.code === 'locked') return showLock();
      if (e.code === 'not-found') { S.folder = 'root'; return load(); }
      if (e.code === 'down') return engineDown();
      toast(e.message);
    }
    S.sel.clear();
    render();
  }
  async function loadTree() { try { S.tree = (await api('GET', '/api/tree')).folders; renderTree(); } catch { /* shown by load */ } }
  function engineDown() {
    screen(h('div', { class: 'center' }, h('div', { class: 'card' }, h('h1', {}, icon('cloud'), 'Hadi Drive'), h('p', { class: 'err', text: 'موتور Hadi Drive بسته شد.' }), h('div', { class: 'row' }, btn('اجرای دوباره', 'refresh', '', () => { API = null; connect(); })))));
  }

  function render() { renderBanner(); applyOffline(); renderCrumbs(); renderTree(); renderMain(); renderFoot(); }
  function renderCrumbs() {
    ui.crumbs.replaceChildren();
    if (S.searching) { ui.crumbs.append(h('span', { text: `نتایج جستجو برای «${S.q}»` })); return; }
    const lockedNow = S.lockOpen;
    S.path.forEach((p, i) => {
      if (i) ui.crumbs.append(h('span', { class: 'sep' }, icon('chev')));
      ui.crumbs.append(h('button', { onclick: () => go(p.id), ondragover: dragOverFolder, ondragleave: dragLeave, ondrop: (e) => dropOn(e, p.id) }, p.id === 'root' ? 'درایو من' : p.name));
    });
    if (lockedNow) {
      const lk = lockedNow;
      ui.crumbs.append(h('span', { class: 'sp' }), h('button', { class: 'ghost', title: 'این تاپیک قفل‌دار باز است؛ دوباره قفلش کن', onclick: async () => { try { await api('POST', '/api/lock/close', { folder: lk.id }); toast('تاپیک قفل شد'); } catch (e) { if (e.code === 'locked') return showLock(); toast(e.message); } await loadTree(); await load(); } }, icon('lock'), 'قفل کن'));
    }
  }
  function go(id) { S.folder = id; S.q = ''; const s = document.querySelector('.search input'); if (s) s.value = ''; load(); }
  function renderTree() {
    ui.tree.replaceChildren();
    const kids = (pid) => S.tree.filter((f) => f.parent === pid).sort((a, b) => a.name.localeCompare(b.name, 'fa', { numeric: true }));
    const onPath = new Set(S.path.map((p) => p.id));
    const node = (f, depth) => {
      const open = onPath.has(f.id);
      const has = kids(f.id).length > 0;
      const n = h('div', { class: 'node' + (f.id === S.folder && !S.searching ? ' cur' : ''), style: `padding-inline-start:${6 + depth * 14}px`, onclick: () => go(f.id), ondragover: dragOverFolder, ondragleave: dragLeave, ondrop: (e) => dropOn(e, f.id) },
        has ? h('span', { class: 'tg', style: open ? 'transform:rotate(90deg)' : '' }, icon('chev')) : h('span', { class: 'tg' }), icon(f.locked && !f.open ? 'lock' : 'folder'), h('span', { class: 'nm', text: f.name }));
      ui.tree.append(n);
      if (open) kids(f.id).forEach((k) => node(k, depth + 1));
    };
    ui.tree.append(h('div', { class: 'node' + (S.folder === 'root' && !S.searching ? ' cur' : ''), onclick: () => go('root'), ondragover: dragOverFolder, ondragleave: dragLeave, ondrop: (e) => dropOn(e, 'root') }, h('span', { class: 'tg' }), icon('cloud'), h('span', { class: 'nm', text: 'درایو من' })));
    kids('root').forEach((k) => node(k, 1));
  }
  function renderFoot() {
    const st = S.status || {};
    const s = st.stats || { files: 0, folders: 0, bytes: 0 };
    ui.foot.replaceChildren(
      h('span', { text: `${fa.format(S.folders.length)} پوشه، ${fa.format(S.files.length)} فایل` }),
      S.sel.size ? h('span', { text: `${fa.format(S.sel.size)} انتخاب‌شده` }) : null,
      h('span', { class: 'sp' }),
      st.saveError ? h('span', { class: 'bad', text: 'ذخیرهٔ فهرست ناموفق: ' + st.saveError }) : null,
      h('span', { text: `کل درایو: ${fa.format(s.files)} فایل، ${sizeText(s.bytes)}` }),
      st.channel ? h('span', { text: '• ' + st.channel }) : null);
    ui.viewBtn.replaceChildren(icon(S.view === 'grid' ? 'list' : 'grid'));
  }

  // thumbnails: made in the page, kept in IndexedDB so a photo is downloaded only once
  const thumbDB = new Promise((res) => { try { const r = indexedDB.open('hadidrive-thumbs', 1); r.onupgradeneeded = () => r.result.createObjectStore('t'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch { res(null); } });
  const idb = async (mode, fn) => { const db = await thumbDB; if (!db) return null; return new Promise((res) => { try { const rq = fn(db.transaction('t', mode).objectStore('t')); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); } catch { res(null); } }); };
  let thumbBusy = 0;
  const thumbQ = [];
  const pumpThumbs = () => { while (thumbBusy < 3 && thumbQ.length) { const j = thumbQ.shift(); thumbBusy++; j().finally(() => { thumbBusy--; pumpThumbs(); }); } };
  function makeThumb(f, kind) {
    return new Promise((resolve) => {
      const done = (b) => { clearTimeout(tm); resolve(b); };
      const tm = setTimeout(() => resolve(null), 40000);
      const draw = (el, w, hh) => { const c = document.createElement('canvas'); const k = Math.min(1, 240 / Math.max(w, hh)); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(hh * k)); try { c.getContext('2d').drawImage(el, 0, 0, c.width, c.height); c.toBlob((b) => done(b), 'image/jpeg', 0.78); } catch { done(null); } };
      if (kind === 'image') { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => draw(im, im.naturalWidth, im.naturalHeight); im.onerror = () => done(null); im.src = fileUrl(f.id); }
      else { const v = document.createElement('video'); v.crossOrigin = 'anonymous'; v.muted = true; v.preload = 'metadata'; v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); }; v.onseeked = () => draw(v, v.videoWidth, v.videoHeight); v.onerror = () => done(null); v.src = fileUrl(f.id); }
    });
  }
  const io = new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const el = e.target; const f = el._f; const kind = el._k;
      thumbQ.push(async () => {
        let b = await idb('readonly', (s) => s.get('t:' + f.id));
        if (!b && !unavailable(f)) { b = await makeThumb(f, kind); if (b) idb('readwrite', (s) => s.put(b, 't:' + f.id)); }
        if (b && el.isConnected) { const u = URL.createObjectURL(b); const im = h('img', { src: u, alt: '' }); el.replaceChildren(im, ...(kind === 'video' ? [h('span', { class: 'play' }, icon('play'))] : [])); }
      });
      pumpThumbs();
    }
  }, { rootMargin: '200px' });

  function renderMain() {
    if (S.lock && !S.searching) {
      // v69: a closed locked topic can be opened right here (same flash + password + Secret Key as in the diary)
      ui.main.className = '';
      ui.main.onclick = null;
      ui.main.oncontextmenu = (e) => e.preventDefault();
      const lk = S.lock;
      const node = S.tree.find((x) => x.id === lk.id) || S.path.find((x) => x.id === lk.id) || {};
      const lctx = { h, api, host, lock: showLock, toast, askText: (t, v) => ask(t, '', v) };
      ui.main.replaceChildren(window.HDDiary && window.HDDiary.lockPanel ? window.HDDiary.lockPanel(lctx, { id: lk.id, name: node.name || '' }, lk, async () => { await loadTree(); await load(); }) : h('div', { class: 'empty' }, h('b', { text: 'این پوشه یک تاپیک قفل‌دار است' }), 'برای باز کردن به «دفترچه» برو.'));
      return;
    }
    const list = items().sort((a, b) => (a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1) : cmp(a.o, b.o)));
    ui.main.className = S.view === 'list' ? 'list' : '';
    ui.main.replaceChildren();
    if (!list.length) {
      ui.main.append(h('div', { class: 'empty' }, h('b', { text: S.searching ? 'چیزی پیدا نشد' : 'این پوشه خالی است' }), S.searching ? '' : 'فایل‌ها را بکش و اینجا رها کن، یا «آپلود فایل» را بزن.'));
      return;
    }
    if (S.view === 'list') {
      const head = h('div', { class: 'head' }, h('span'), ...[['name', 'نام'], ['size', 'اندازه'], ['date', 'تاریخ']].map(([k, t]) => h('span', { text: t + (S.sort.key === k || (k === 'date' && S.sort.key === 'added') ? (S.sort.dir > 0 ? ' ▲' : ' ▼') : ''), onclick: () => setSort(k) })));
      ui.main.append(head);
    } else {
      ui.main.append(h('div', { class: 'grid' }));
    }
    const host2 = S.view === 'grid' ? ui.main.firstChild : ui.main;
    for (const it of list) {
      const f = it.o;
      const k = it.kind === 'folder' ? (f.locked && !f.open ? 'lock' : 'folder') : kindOf(f);
      const sub = S.sort.key === 'date' ? dateText(f.mtime || f.created) : S.sort.key === 'added' ? dateText(f.created || f.mtime) : it.kind === 'folder' ? dateText(f.created) : sizeText(f.size);
      const badge = it.kind === 'file' ? cacheBadge(f) : folderPinBadge(f);
      const el = S.view === 'grid'
        ? h('div', { class: 'item', draggable: true }, h('div', { class: 'th' }, icon(k === 'other' ? 'file' : k)), h('div', { class: 'nmw' }, h('span', { class: 'nm', text: f.name, title: f.name + (f.path ? '\n' + f.path : '') }), badge), h('div', { class: 'meta', text: sub }))
        : h('div', { class: 'item', draggable: true }, h('span', { class: 'ico' }, icon(k === 'other' ? 'file' : k)), h('span', { class: 'nmw' }, h('span', { class: 'nm', text: f.name, title: f.path || f.name }), badge), h('span', { class: 'meta', text: it.kind === 'folder' ? '' : sizeText(f.size) }), h('span', { class: 'meta', text: dateText(f.mtime || f.created) }));
      el.dataset.k = keyOf(it);
      if (it.kind === 'file' && unavailable(f)) el.classList.add('off');
      if (S.sel.has(keyOf(it))) el.classList.add('sel');
      el.onclick = (e) => { e.stopPropagation(); select(it, e); if (it.kind === 'file' && unavailable(f)) toast(OFFMSG); };
      el.ondblclick = () => open(it);
      el.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); if (!S.sel.has(keyOf(it))) { S.sel = new Set([keyOf(it)]); S.last = keyOf(it); refreshSel(); } menu(e.clientX, e.clientY); };
      el.ondragstart = (e) => { if (!S.sel.has(keyOf(it))) { S.sel = new Set([keyOf(it)]); refreshSel(); } e.dataTransfer.setData('application/x-hd-items', JSON.stringify(selected().map((x) => ({ kind: x.kind, id: x.id })))); e.dataTransfer.effectAllowed = 'move'; };
      if (it.kind === 'folder') { el.ondragover = dragOverFolder; el.ondragleave = dragLeave; el.ondrop = (e) => dropOn(e, it.id); }
      host2.append(el);
      if (S.view === 'grid' && (k === 'image' || k === 'video') && f.size > 0) { const th = el.firstChild; th._f = f; th._k = k; io.observe(th); }
    }
    ui.main.onclick = () => { S.sel.clear(); refreshSel(); };
    ui.main.oncontextmenu = (e) => { e.preventDefault(); S.sel.clear(); refreshSel(); menu(e.clientX, e.clientY, true); };
  }
  const selected = () => items().filter((it) => S.sel.has(keyOf(it)));
  function refreshSel() { ui.main.querySelectorAll('.item').forEach((el) => el.classList.toggle('sel', S.sel.has(el.dataset.k))); renderFoot(); }
  function select(it, e) {
    const k = keyOf(it);
    const order = [...ui.main.querySelectorAll('.item')].map((x) => x.dataset.k);
    if (e.shiftKey && S.last) {
      const a = order.indexOf(S.last); const b = order.indexOf(k);
      S.sel = new Set(order.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else if (e.ctrlKey || e.metaKey) { S.sel.has(k) ? S.sel.delete(k) : S.sel.add(k); S.last = k; }
    else { S.sel = new Set([k]); S.last = k; }
    refreshSel();
  }
  function onKey(e) {
    if (document.querySelector('.modal, #viewer') || /INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return;
    if (e.key === 'Delete') delSel();
    else if (e.key === 'F2') renameSel();
    else if (e.key === 'Enter') { const s = selected(); if (s.length === 1) open(s[0]); }
    else if (e.key === 'Backspace' && S.path.length > 1) go(S.path[S.path.length - 2].id);
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); S.sel = new Set(items().map(keyOf)); refreshSel(); }
  }

  // ---------------------------------------------------------------- menu & actions
  function closeMenu() { const m = document.getElementById('menu'); if (m) m.remove(); }
  function menu(x, y, blank) {
    closeMenu();
    const s = selected();
    const m = h('div', { id: 'menu' });
    // block: the entry is disabled while offline (v63)
    const add = (label, ic, fn, cls, block) => { const b = h('button', { class: cls || '', onclick: (e) => { e.stopPropagation(); closeMenu(); fn(); } }, icon(ic), label); if (block && isOff()) b.disabled = true; m.append(b); };
    if (!blank && s.length) {
      const notHere = s.some((x) => x.kind === 'file' && x.o.size > 0 && !(x.o.cached >= 1)); // saving needs the whole file on this computer
      if (s.length === 1) add('باز کردن', 'play', () => open(s[0]), '', s[0].kind === 'file' && unavailable(s[0].o));
      // v71: open the file with the program Windows uses for it (the film player, the photo viewer...), like a normal file
      if (s.length === 1 && s[0].kind === 'file' && host && host.tempDir && host.openFile) add('باز کردن با برنامهٔ ویندوز', 'play', () => openWithWindows(s[0]), '', unavailable(s[0].o));
      add('ذخیره روی کامپیوتر…', 'down', saveToPc, '', notHere);
      // v64: keep by hand on this computer (a background job) / take it off again (local, works offline too)
      const needPin = s.some((x) => (x.kind === 'file' ? !x.o.pinned || (x.o.size > 0 && !(x.o.cached >= 1)) : !x.o.pinned));
      const hasPin = s.some((x) => x.o.pinned || x.o.pinSome);
      if (needPin) add('نگه داشتن روی این کامپیوتر', 'pin', pinSel, '', true);
      if (hasPin) add('برداشتن از این کامپیوتر', 'unpin', unpinSel);
      if (s.length === 1) add('تغییر نام', 'edit', renameSel, '', true);
      add('انتقال به…', 'move', moveSel, '', true);
      m.append(h('hr'));
      add('حذف', 'trash', delSel, 'bad', true);
    } else {
      add('آپلود فایل', 'up', () => pickUpload(false), '', true);
      add('آپلود پوشه', 'upfolder', () => pickUpload(true), '', true);
      add('پوشهٔ جدید', 'newfolder', newFolder, '', true);
    }
    document.body.append(m);
    m.style.left = Math.min(x, innerWidth - m.offsetWidth - 6) + 'px';
    m.style.top = Math.min(y, innerHeight - m.offsetHeight - 6) + 'px';
  }
  function ask(title, label, value) {
    return new Promise((resolve) => {
      const inp = h('input', { value: value || '' });
      const done = (v) => { m.remove(); resolve(v); };
      const m = h('div', { class: 'modal', onclick: (e) => e.target === m && done(null) }, h('div', { class: 'card' }, h('h1', { text: title }), label ? h('p', { text: label }) : null, inp,
        h('div', { class: 'row' }, btn('تأیید', '', '', () => done(inp.value.trim())), btn('انصراف', '', 'ghost', () => done(null)))));
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(inp.value.trim()); if (e.key === 'Escape') done(null); });
      document.body.append(m); inp.focus(); inp.select();
    });
  }
  const sure = (title, text, label) => new Promise((resolve) => {
    const done = (v) => { m.remove(); resolve(v); };
    const m = h('div', { class: 'modal' }, h('div', { class: 'card' }, h('h1', { text: title }), h('p', { text }), h('div', { class: 'row' }, btn(label || 'تأیید', '', 'danger', () => done(true)), btn('انصراف', '', 'ghost', () => done(false)))));
    document.body.append(m);
  });
  const run = async (fn) => { try { await fn(); } catch (e) { if (e.code === 'locked') return showLock(); toast(e.message); } await load(); loadTree(); };
  async function newFolder() { if (offBlock()) return; const n = await ask('پوشهٔ جدید', '', 'پوشهٔ جدید'); if (n) run(() => api('POST', '/api/folder', { parent: S.folder, name: n })); }
  async function renameSel() { if (offBlock()) return; const s = selected(); if (s.length !== 1) return; const n = await ask('تغییر نام', '', s[0].o.name); if (n) run(() => api('POST', '/api/rename', { kind: s[0].kind, id: s[0].id, name: n })); }
  // v76: the file is gone from the drive, but Telegram did not delete its posts yet (no internet / an error): it is tried again by itself
  function warnPending(r) {
    if (r && r.pending) toast(`${fa.format(r.pending)} پست هنوز از تلگرام پاک نشده${r.error ? ' (' + r.error + ')' : ''}؛ خودکار دوباره تلاش می‌شود`);
  }
  async function delSel() {
    if (offBlock()) return;
    const s = selected(); if (!s.length) return;
    const ok = await sure('حذف', `${fa.format(s.length)} مورد برای همیشه از درایو حذف می‌شود (پوشه‌ها با همهٔ محتوایشان). ادامه می‌دهی؟`, 'حذف');
    if (ok) run(async () => { warnPending(await api('POST', '/api/delete', { items: s.map((x) => ({ kind: x.kind, id: x.id })) })); });
  }
  function moveSel() {
    if (offBlock()) return;
    const s = selected(); if (!s.length) return;
    const sel = h('select');
    sel.append(h('option', { value: 'root', text: 'درایو من' }));
    const walk = (pid, depth) => S.tree.filter((f) => f.parent === pid).sort((a, b) => a.name.localeCompare(b.name, 'fa')).forEach((f) => { sel.append(h('option', { value: f.id, text: '— '.repeat(depth) + f.name })); walk(f.id, depth + 1); });
    walk('root', 1);
    const m = h('div', { class: 'modal' }, h('div', { class: 'card' }, h('h1', { text: 'انتقال به پوشهٔ…' }), sel, h('div', { class: 'row' },
      btn('انتقال', '', '', () => { m.remove(); run(() => api('POST', '/api/move', { items: s.map((x) => ({ kind: x.kind, id: x.id })), to: sel.value })); }), btn('انصراف', '', 'ghost', () => m.remove()))));
    document.body.append(m);
  }
  // v71: the file is copied (decrypted) to a private temporary folder, opened with the default program of Windows, and that folder is wiped
  // when the browser starts / quits. A big film is copied first: the transfer panel shows the progress and the player starts when it is complete.
  async function openWithWindows(it) {
    if (!(host && host.tempDir && host.openFile)) return;
    if (unavailable(it.o)) return toast(OFFMSG);
    let dir = null;
    try {
      dir = await host.tempDir();
      if (!dir) return;
      const r = await api('POST', '/api/export', { items: [{ kind: 'file', id: it.id }], dir });
      const id = r.job && typeof r.job === 'object' ? r.job.id : r.job; // v85: the engine answers with the job id itself (before, id was always undefined = «انتقال پیدا نشد»)
      toast('فایل برای پلیر آماده می‌شود…'); S.showTr = true; pollJobs();
      for (let n = 0; n < 60 * 60 * 6; n++) { // up to ~6 hours for a huge file
        await sleep(700);
        const j = ((await api('GET', '/api/jobs')).jobs || []).find((x) => x.id === id);
        if (!j) throw new Error('انتقال پیدا نشد');
        if (j.state === 'done') { const e = await host.openFile(dir, it.o.name); if (e) throw new Error(e); return; }
        if (j.state === 'error' || j.state === 'cancelled') throw new Error(j.error || 'لغو شد');
      }
    } catch (e) {
      if (dir && host.tempDiscard) host.tempDiscard(dir);
      toast(e.message || String(e));
      if (e.code === 'lock-closed') { await load(); loadTree(); }
    }
  }
  async function saveToPc() {
    const s = selected(); if (!s.length) return;
    if (isOff() && s.some((x) => x.kind === 'file' && x.o.size > 0 && !(x.o.cached >= 1))) { toast('آفلاین است؛ فقط فایل‌هایی که کامل روی این کامپیوتر هستند (✓) ذخیره می‌شوند'); return; }
    if (host && host.pickSaveDir) {
      const dir = await host.pickSaveDir();
      if (!dir) return;
      try { await api('POST', '/api/export', { items: s.map((x) => ({ kind: x.kind, id: x.id })), dir }); toast('ذخیره شروع شد'); S.showTr = true; pollJobs(); } catch (e) { toast(e.message); }
    } else {
      const f = s.find((x) => x.kind === 'file'); if (f) { const a = h('a', { href: fileUrl(f.id, true), download: f.o.name }); document.body.append(a); a.click(); a.remove(); }
    }
  }

  // v64: Pin = keep the whole file (or every file of the folder) on this computer, in the encrypted cache
  async function pinSel() {
    if (offBlock()) return;
    const s = selected(); if (!s.length) return;
    try {
      const r = await api('POST', '/api/pin', { items: s.map((x) => ({ kind: x.kind, id: x.id })) });
      if (!r.files) toast('فایلی برای نگه داشتن نبود');
      else if (!r.job) toast('همه از قبل کامل روی این کامپیوتر است');
      else { toast('گرفتن فایل‌ها برای این کامپیوتر شروع شد'); S.showTr = true; pollJobs(); }
      await refreshKeepSel();
    } catch (e) { if (e.code === 'locked') return showLock(); toast(e.message); }
  }
  async function unpinSel() {
    const s = selected(); if (!s.length) return;
    const ok = await sure('برداشتن از این کامپیوتر', 'نسخهٔ رمزشدهٔ این فایل‌ها از این کامپیوتر پاک می‌شود. در درایو (تلگرام) می‌مانند و بعداً هم می‌توانی دوباره نگهشان داری. بدون اینترنت دیگر باز نمی‌شوند.', 'برداشتن');
    if (!ok) return;
    try {
      const r = await api('POST', '/api/unpin', { items: s.map((x) => ({ kind: x.kind, id: x.id })) });
      toast(r.unpinned ? `${fa.format(r.unpinned)} فایل از این کامپیوتر برداشته شد` : 'چیزی Pin نشده بود');
      await refreshKeepSel();
    } catch (e) { if (e.code === 'locked') return showLock(); toast(e.message); }
  }
  // reload the list without losing what is selected (used while a pin job fills in the marks)
  async function refreshKeepSel() { const keep = new Set(S.sel); await load(); S.sel = keep; refreshSel(); }

  // ---------------------------------------------------------------- upload
  async function pickUpload(folder) {
    if (offBlock()) return;
    if (host && host.pickFiles) {
      const paths = await (folder ? host.pickFolder() : host.pickFiles());
      if (paths && paths.length) startUpload(paths);
    } else {
      const inp = h('input', { type: 'file', multiple: true });
      inp.onchange = () => uploadRaw([...inp.files]);
      inp.click();
    }
  }
  async function startUpload(paths) {
    try { await api('POST', '/api/upload-path', { paths, folder: S.folder }); S.showTr = true; toast('آپلود شروع شد'); pollJobs(); setTimeout(() => { load(); loadTree(); }, 1500); } catch (e) { toast(e.message); }
  }
  async function uploadRaw(files) { // only for testing in a normal browser: the file goes through HTTP
    for (const f of files) {
      try { await fetch(`http://127.0.0.1:${API.port}/api/upload`, { method: 'PUT', headers: { 'x-hd-token': API.token, 'x-hd-name': encodeURIComponent(f.name), 'x-hd-folder': S.folder }, body: f }); } catch (e) { toast(e.message); }
    }
    S.showTr = true; pollJobs();
  }
  function setupDnD() {
    const m = ui.main;
    let depth = 0;
    const ext = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    window.ondragenter = (e) => { if (ext(e)) { depth++; m.classList.add('dropping'); } };
    window.ondragleave = (e) => { if (ext(e) && --depth <= 0) { depth = 0; m.classList.remove('dropping'); } };
    window.ondragover = (e) => { if (ext(e)) e.preventDefault(); };
    window.ondrop = (e) => {
      depth = 0; m.classList.remove('dropping');
      if (!ext(e)) return;
      e.preventDefault();
      if (offBlock()) return;
      const files = [...e.dataTransfer.files];
      if (host && host.pathsOf) { const paths = files.map((f) => host.pathsOf(f)).filter(Boolean); if (paths.length) startUpload(paths); }
      else uploadRaw(files);
    };
  }
  function dragOverFolder(e) { if ([...e.dataTransfer.types].includes('application/x-hd-items')) { e.preventDefault(); e.currentTarget.classList.add('drop'); } }
  function dragLeave(e) { e.currentTarget.classList.remove('drop'); }
  function dropOn(e, to) {
    e.currentTarget.classList.remove('drop');
    const raw = e.dataTransfer.getData('application/x-hd-items');
    if (!raw) return;
    e.preventDefault(); e.stopPropagation();
    if (offBlock()) return;
    const its = JSON.parse(raw).filter((x) => x.id !== to);
    if (its.length) run(() => api('POST', '/api/move', { items: its, to }));
  }

  // ---------------------------------------------------------------- transfers
  let polling = false;
  let idleCount = 0;
  const seenDone = new Set();
  let reloadT;
  let lastPinLoad = 0;
  async function pollJobs() {
    idleCount = 0; // a new transfer keeps the loop alive
    if (polling) return;
    polling = true;
    while (ui.tr && document.body.contains(ui.tr)) {
      try { S.jobs = (await api('GET', '/api/jobs')).jobs; } catch (e) { if (e.code === 'down') { polling = false; return engineDown(); } }
      const active = S.jobs.filter((j) => j.state === 'running' || j.state === 'queued').length;
      // a finished upload changes the folder: refresh the list once
      const fresh = S.jobs.filter((j) => j.kind === 'upload' && j.state === 'done' && !seenDone.has(j.id));
      if (fresh.length) { fresh.forEach((j) => seenDone.add(j.id)); clearTimeout(reloadT); reloadT = setTimeout(() => { load(); loadTree(); }, active ? 2500 : 200); }
      // v64: a pin job fills in the ring / tick of its files: refresh the marks every few seconds, and once more when it ends
      const pinning = S.jobs.some((j) => j.kind === 'pin' && (j.state === 'running' || j.state === 'queued'));
      const pinEnded = S.jobs.filter((j) => j.kind === 'pin' && ['done', 'error', 'cancelled'].includes(j.state) && !seenDone.has(j.id));
      if (pinEnded.length) { pinEnded.forEach((j) => seenDone.add(j.id)); lastPinLoad = Date.now(); refreshKeepSel(); }
      else if (pinning && Date.now() - lastPinLoad > 4000) { lastPinLoad = Date.now(); refreshKeepSel(); }
      renderJobs();
      if (active) idleCount = 0; else if (++idleCount > 3) break;
      await sleep(active ? 900 : 1500);
    }
    polling = false;
  }
  function renderJobs() {
    if (!ui.tr) return;
    const active = S.jobs.filter((j) => j.state === 'running' || j.state === 'queued').length;
    ui.badge.hidden = !active; ui.badge.textContent = fa.format(active);
    ui.tr.hidden = !S.showTr;
    if (!S.showTr) return;
    const names = { queued: 'در صف', running: 'در حال انجام', done: 'تمام شد', error: 'خطا', cancelled: 'لغو شد' };
    ui.tr.replaceChildren(h('h3', {}, h('span', { text: 'انتقال‌ها' }), btn('پاک کردن تمام‌شده‌ها', '', 'ghost', async () => { await api('POST', '/api/jobs/clear'); S.jobs = S.jobs.filter((j) => j.state === 'running' || j.state === 'queued'); renderJobs(); }), h('button', { class: 'ghost ib', onclick: () => { S.showTr = false; renderJobs(); } }, icon('x'))),
      S.jobs.length ? null : h('p', { class: 'meta', text: 'انتقالی نیست.' }),
      ...[...S.jobs].reverse().map((j) => h('div', { class: 'job' },
        h('div', { class: 'top' }, icon(j.kind === 'upload' ? 'up' : j.kind === 'pin' ? 'pin' : 'down'), h('span', { class: 'nm', text: j.name, title: j.name }),
          j.state === 'running' || j.state === 'queued' ? h('button', { class: 'ghost ib', title: 'لغو', onclick: () => api('POST', '/api/jobs/cancel', { id: j.id }) }, icon('x')) : null),
        h('div', { class: 'bar' }, h('i', { style: `width:${Math.round(j.progress * 100)}%` })),
        h('div', { class: 'info' + (j.state === 'error' ? ' bad' : ''), text: `${names[j.state] || j.state} — ${sizeText(j.size)}${j.state === 'running' ? ' — ' + fa.format(Math.round(j.progress * 100)) + '٪' : ''}${j.error ? ' — ' + j.error : ''}` }))));
  }

  // ---------------------------------------------------------------- viewer
  function open(it) {
    if (it.kind === 'folder') return go(it.id);
    const f = it.o;
    if (unavailable(f)) return toast(OFFMSG);
    const k = kindOf(f);
    if (k === 'other' || k === 'zip') return (S.sel = new Set([keyOf(it)]), saveToPc());
    const playable = S.files.filter((x) => ['image', 'video', 'audio'].includes(kindOf(x)) && kindOf(x) === (k === 'image' ? 'image' : kindOf(x)));
    let i = Math.max(0, S.files.filter((x) => kindOf(x) === k).findIndex((x) => x.id === f.id));
    const same = S.files.filter((x) => kindOf(x) === k).sort(cmp);
    i = same.findIndex((x) => x.id === f.id);
    void playable;
    const v = h('div', { id: 'viewer' });
    const body = h('div', { class: 'vb' });
    const title = h('span', { class: 'nm' });
    const show = async () => {
      const cur = same[i];
      title.textContent = cur.name + (same.length > 1 ? `  (${fa.format(i + 1)}/${fa.format(same.length)})` : '');
      body.replaceChildren();
      const url = fileUrl(cur.id);
      if (unavailable(cur)) body.append(h('p', { text: OFFMSG }));
      else if (k === 'image') body.append(h('img', { src: url, alt: cur.name }));
      else if (k === 'video') body.append(h('video', { src: url, controls: true, autoplay: true }));
      else if (k === 'audio') body.append(h('audio', { src: url, controls: true, autoplay: true }));
      else if (k === 'pdf') body.append(h('iframe', { src: url }));
      else { body.append(h('pre', { text: 'در حال خواندن…' })); try { const r = await fetch(url, { headers: { range: 'bytes=0-1048575' } }); body.firstChild.textContent = await r.text(); } catch (e) { body.firstChild.textContent = e.message; } }
      if (same.length > 1) { body.append(h('button', { class: 'nav prev', onclick: () => { i = (i - 1 + same.length) % same.length; show(); } }, icon('next')), h('button', { class: 'nav next', onclick: () => { i = (i + 1) % same.length; show(); } }, icon('prev'))); }
    };
    const close = () => { v.querySelectorAll('video,audio').forEach((m) => { m.pause(); m.removeAttribute('src'); m.load(); }); v.remove(); document.removeEventListener('keydown', key); };
    const key = (e) => { if (e.key === 'Escape') close(); else if (same.length > 1 && e.key === 'ArrowLeft') { i = (i + 1) % same.length; show(); } else if (same.length > 1 && e.key === 'ArrowRight') { i = (i - 1 + same.length) % same.length; show(); } };
    document.addEventListener('keydown', key);
    v.append(h('div', { class: 'vt' }, title, h('button', { class: 'ib', title: 'ذخیره', onclick: () => { S.sel = new Set(['f:' + same[i].id]); saveToPc(); } }, icon('down')), h('button', { class: 'ib', title: 'بستن', onclick: close }, icon('x'))), body);
    document.body.append(v);
    show();
  }

  // ---------------------------------------------------------------- settings / lock
  async function lockNow() { try { await api('POST', '/api/lock'); lockInfo.autoFailed = true; showLock(); } catch (e) { toast(e.message); } }
  // a small dialog with some fields; run(values) may throw (the message is shown); anything else closes the dialog
  function form({ title, intro, fields, label, run, warn, extra }) {
    const inputs = {};
    const err = h('div', { class: 'err' });
    const m = h('div', { class: 'modal', onclick: (e) => e.target === m && m.remove() });
    const submit = async () => {
      err.textContent = '';
      try {
        const vals = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]));
        if ((await run(vals)) !== false) m.remove();
      } catch (e) { err.textContent = e.message; }
    };
    const kids = fields.map((f) => { const i = h('input', { type: f.type || 'password', placeholder: f.ph, class: f.ltr ? 'ltr' : '', inputmode: f.num ? 'numeric' : null }); i.addEventListener('keydown', (e) => e.key === 'Enter' && submit()); inputs[f.k] = i; return i; });
    m.append(h('div', { class: 'card' }, h('h1', { text: title }), intro ? h('p', { text: intro }) : null, extra, ...kids, warn ? h('p', { class: 'warn', text: warn }) : null, err,
      h('div', { class: 'row' }, btn(label, '', '', submit), btn('بستن', '', 'ghost', () => m.remove()))));
    document.body.append(m);
    setTimeout(() => kids[0] && kids[0].focus(), 50);
    return m;
  }
  async function settings() {
    let st = S.status || {};
    try { st = await api('GET', '/api/state'); S.status = st; } catch { /* keep the old one */ }
    const totpOn = !!st.totp;
    let hasMaster = false;
    try { hasMaster = !!(host && host.hasSaved && (await host.hasSaved())); } catch { hasMaster = false; }
    const codeField = totpOn ? [{ k: 'code', ph: 'کد ۶ رقمی Authenticator', type: 'text', ltr: true, num: true }] : [];
    const m = h('div', { class: 'modal', onclick: (e) => e.target === m && m.remove() }, h('div', { class: 'card' },
      h('h1', {}, icon('gear'), 'تنظیمات و امنیت'),
      hasMaster ? h('p', { class: 'meta', text: 'رمز و Secret Key این درایو همان رمز اصلی این کامپیوتر است (تنظیمات ← همگام‌سازی)؛ هر بار خودکار باز می‌شود.' }) : null,
      h('p', { class: 'meta', text: `رمز دومرحله‌ای: ${totpOn ? 'روشن' : 'خاموش'} — Secret Key: ${st.secretKey ? 'دارد' : 'ندارد'}` }),
      hasMaster ? null : h('div', { class: 'row' },
        btn('عوض کردن پسورد', 'lock', 'ghost', () => form({ title: 'عوض کردن پسورد', fields: [{ k: 'old', ph: 'پسورد فعلی' }, { k: 'n1', ph: 'پسورد جدید (حداقل ۱۲ حرف)' }, { k: 'n2', ph: 'تکرار پسورد جدید' }, ...codeField], label: 'عوض کن',
          warn: 'بعد از تغییر، در کامپیوترهای دیگر یک بار باید پسورد جدید را وارد کنی.',
          run: async (v) => {
            if (v.n1 !== v.n2) throw new Error('تکرار پسورد جدید یکی نیست');
            await api('POST', '/api/password', { old: v.old, new: v.n1, totp: v.code });
            toast('پسورد عوض شد');
          } }))),
      h('div', { class: 'row' },
        totpOn
          ? btn('خاموش کردن رمز دومرحله‌ای', 'x', 'ghost', () => form({ title: 'خاموش کردن رمز دومرحله‌ای', fields: [{ k: 'pw', ph: 'پسورد درایو' }, ...codeField], label: 'خاموش کن', run: async (v) => { await api('POST', '/api/2fa/disable', { password: v.pw, totp: v.code }); toast('خاموش شد'); } }))
          : btn('روشن کردن رمز دومرحله‌ای (Authenticator)', 'lock', 'ghost', async () => {
            try {
              const t = await api('POST', '/api/2fa/start', {});
              form({ title: 'رمز دومرحله‌ای', intro: 'در برنامهٔ Authenticator (Google Authenticator، Aegis، Microsoft Authenticator، 2FAS…) یک حساب جدید بساز، گزینهٔ «وارد کردن کلید دستی» را بزن و این کلید را بنویس (نوع: زمانی / Time-based). بعد کد ۶ رقمی را اینجا وارد کن.',
                extra: h('div', {}, h('div', { class: 'skbox', dir: 'ltr', text: t.secret }), h('div', { class: 'qrbox', text: t.uri })),
                fields: [{ k: 'code', ph: 'کد ۶ رقمی', type: 'text', ltr: true, num: true }], label: 'تأیید و روشن کردن',
                warn: 'این کد مثل یک قفل روی خود برنامه است. اگر گوشی را گم کنی و کلید بالا را جایی ننوشته باشی، باید با پسورد و Secret Key وارد شوی؛ کلید بالا را جای امن هم بنویس.',
                run: async (v) => { await api('POST', '/api/2fa/enable', { code: v.code }); toast('روشن شد'); } });
            } catch (e) { toast(e.message); }
          })),
      st.secretKey ? h('div', { class: 'row' }, btn('نمایش Secret Key', 'file', 'ghost', () => form({ title: 'نمایش Secret Key', fields: [{ k: 'pw', ph: 'پسورد درایو' }, ...codeField], label: 'نشان بده', run: async (v) => {
        const r = await api('POST', '/api/secret/show', { password: v.pw, totp: v.code });
        secretKeyScreenModal(r.secretKey);
      } }))) : null,
      cacheBox(),
      host && host.engine ? h('div', { class: 'row' }, btn('اجرای دوبارهٔ موتور', 'refresh', 'ghost', async () => { m.remove(); await host.engine('restart'); API = null; connect(); }), btn('باز کردن لاگ', 'file', 'ghost', () => host.engine('log'))) : null,
      h('div', { class: 'row' }, btn('بستن', '', '', () => m.remove()))));
    document.body.append(m);
  }
  // v59: encrypted disk cache. It keeps the pieces you watched exactly as they are in Telegram (still AES-256-GCM encrypted
  // with each file's own key), so nothing readable is ever written to the disk and a watched film does not need Telegram again.
  function cacheBox() {
    const GB = 1024 * 1024 * 1024;
    const box = h('div', { class: 'cachebox' });
    const info = h('p', { class: 'meta', text: 'کش رمزشده: در حال خواندن…' });
    const pinInfo = h('p', { class: 'meta pininfo' }); // v64: the pinned files are listed apart from the cache
    const sel = h('select', {});
    for (const [v, t] of [[0, 'خاموش'], [1, '۱ گیگابایت'], [5, '۵ گیگابایت'], [20, '۲۰ گیگابایت'], [50, '۵۰ گیگابایت'], [200, '۲۰۰ گیگابایت']]) sel.append(h('option', { value: String(v), text: t }));
    const clearPins = btn('پاک کردن Pinها', 'unpin', 'ghost', async () => {
      if (!(await sure('پاک کردن همهٔ Pinها', 'همهٔ فایل‌هایی که دستی روی این کامپیوتر نگه داشته‌ای از این کامپیوتر پاک می‌شوند (در درایو می‌مانند). بدون اینترنت دیگر باز نمی‌شوند.', 'پاک کردن'))) return;
      try { show(await api('POST', '/api/cache/clear', { pins: true })); toast('Pinها پاک شد'); } catch (e) { toast(e.message); }
    });
    const show = (c) => {
      const gb = Math.round(c.max / GB);
      if (![...sel.options].some((o) => +o.value === gb)) sel.append(h('option', { value: String(gb), text: fa.format(gb) + ' گیگابایت' }));
      sel.value = String(c.on ? gb : 0);
      info.textContent = c.on ? `کش رمزشده: ${sizeText(c.used)} از ${sizeText(c.max)} پر است (${fa.format(c.files)} تکه). فایل‌ها بدون رمزگشایی و فقط به همان شکلِ رمزشدهٔ تلگرام روی دیسک می‌مانند و بدون پسورد خوانده نمی‌شوند.` : 'کش خاموش است؛ هر بار فیلم دوباره از تلگرام خوانده می‌شود.';
      const pn = c.pin || { files: 0, bytes: 0 };
      pinInfo.textContent = pn.files ? `Pin: ${sizeText(pn.bytes)} (${fa.format(pn.files)} فایل). جدا از سقف کش است، با پر شدن کش یا «پاک کردن کش» پاک نمی‌شود و بدون اینترنت هم باز می‌شود.` : 'Pin: چیزی نگه داشته نشده. با راست‌کلیک روی فایل یا پوشه «نگه داشتن روی این کامپیوتر» را بزن.';
      clearPins.disabled = !pn.files;
    };
    const load = async () => { try { show(await api('GET', '/api/cache')); } catch (e) { info.textContent = 'کش: ' + e.message; } };
    sel.onchange = async () => { try { show(await api('POST', '/api/cache/limit', { max: Number(sel.value) * GB })); toast('اندازهٔ کش عوض شد'); } catch (e) { toast(e.message); load(); } };
    box.append(info, pinInfo, h('div', { class: 'row' }, h('span', { class: 'meta', text: 'حداکثر اندازهٔ کش:' }), sel,
      btn('پاک کردن کش', 'x', 'ghost', async () => { try { show(await api('POST', '/api/cache/clear', {})); toast('کش پاک شد (Pinها می‌مانند)'); } catch (e) { toast(e.message); } }), clearPins));
    load();
    return box;
  }
  function secretKeyScreenModal(key) {
    const m = h('div', { class: 'modal', onclick: (e) => e.target === m && m.remove() }, h('div', { class: 'card' }, h('h1', { text: 'Secret Key' }), h('div', { class: 'skbox', dir: 'ltr', text: key }),
      h('div', { class: 'row' }, btn('کپی', 'file', 'ghost', async () => { try { await navigator.clipboard.writeText(key); toast('کپی شد'); } catch { toast('کپی نشد'); } }), btn('بستن', '', '', () => m.remove()))));
    document.body.append(m);
  }

  if (host && host.onEngine) {
    host.onEngine((ev) => {
      if (!ev) return;
      if (ev.state === 'running' && !API && !connecting) connect();
      else if (ev.state === 'stopped' && API) { API = null; if (ev.requested) engineDown(); else connect(); }
      else if (ev.state === 'error' && API) { API = null; bootError(ev.error || 'موتور بسته شد', {}); }
    });
  }
  connect();
})();
