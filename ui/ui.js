// v35: an app without its own icon shows a real icon, not a letter
const ICON_PATHS_UI = {"appearance": "<path d=\"M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.8-.5-1.2-.3-.4-.5-.8-.5-1.3 0-.9.8-1.6 1.7-1.6H17a4 4 0 0 0 4-4c0-4.4-4-8.2-9-8.2Z\"/><circle cx=\"7.5\" cy=\"11\" r=\"1\"/><circle cx=\"10.5\" cy=\"7\" r=\"1\"/><circle cx=\"15.5\" cy=\"7.5\" r=\"1\"/>", "general": "<path d=\"M4 7h9M17 7h3M4 17h3M11 17h9\"/><circle cx=\"15\" cy=\"7\" r=\"2\"/><circle cx=\"9\" cy=\"17\" r=\"2\"/>", "apps": "<rect x=\"4\" y=\"4\" width=\"6.5\" height=\"6.5\" rx=\"1.6\"/><rect x=\"13.5\" y=\"4\" width=\"6.5\" height=\"6.5\" rx=\"1.6\"/><rect x=\"4\" y=\"13.5\" width=\"6.5\" height=\"6.5\" rx=\"1.6\"/><rect x=\"13.5\" y=\"13.5\" width=\"6.5\" height=\"6.5\" rx=\"1.6\"/>", "profiles": "<path d=\"M12 3 3 8l9 5 9-5-9-5Z\"/><path d=\"m3 12.5 9 5 9-5M3 16.5l9 5 9-5\"/>", "bookmarks": "<path d=\"M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1Z\"/>", "permissions": "<path d=\"M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z\"/><path d=\"m9 12 2.2 2.2L15 10.5\"/>", "blocker": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"m6 6 12 12\"/>", "servers": "<rect x=\"3.5\" y=\"4\" width=\"17\" height=\"6.5\" rx=\"2\"/><rect x=\"3.5\" y=\"13.5\" width=\"17\" height=\"6.5\" rx=\"2\"/><path d=\"M7 7.2h.01M7 16.7h.01\"/>", "data": "<ellipse cx=\"12\" cy=\"6\" rx=\"7.5\" ry=\"3\"/><path d=\"M4.5 6v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6\"/>", "about": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M12 11v5.5M12 7.6h.01\"/>", "info": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v5.5M12 7.6h.01\"/>", "globe": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z\"/>", "folder": "<path d=\"M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5Z\"/>", "music": "<path d=\"M9 18V6l10-2v12\"/><circle cx=\"6.5\" cy=\"18\" r=\"2.5\"/><circle cx=\"16.5\" cy=\"16\" r=\"2.5\"/>", "chat": "<path d=\"M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5v-8Z\"/>"};
const svgIconUI = (name, size) => '<svg viewBox="0 0 24 24" width="' + (size || 16) + '" height="' + (size || 16) + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON_PATHS_UI[name] || ICON_PATHS_UI.globe) + '</svg>';
const appSvg = (a) => svgIconUI(a.player ? 'music' : a.kind === 'local' ? 'folder' : a.notify ? 'chat' : 'globe', 18);
const $ = (s) => document.querySelector(s);
const tabsEl = $('#tabs');
const addr = $('#addr');
let state = { tabs: [], canBack: false, canForward: false };
let dragId = null;

function render() {
  tabsEl.textContent = '';
  for (const t of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (t.active ? ' active' : '');
    el.draggable = true;
    el.title = t.title;

    const fav = document.createElement('span');
    fav.className = 'fav';
    if (t.loading) {
      fav.classList.add('spin');
    } else if (t.favicon) {
      const img = document.createElement('img');
      img.src = t.favicon;
      img.onerror = () => { img.remove(); fav.classList.add('noicon'); };
      fav.appendChild(img);
    } else if (t.url && /^https?:/i.test(t.url)) {
      fav.classList.add('noicon');
    }

    const title = document.createElement('span');
    title.className = 'title';
    title.dir = 'auto';
    title.textContent = t.title;

    const x = document.createElement('button');
    x.className = 'x';
    x.textContent = '×';
    x.title = 'بستن تب';
    x.addEventListener('mousedown', (e) => e.stopPropagation());
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      api.closeTab(t.id);
    });

    el.append(fav);
    if (t.audible || t.muted) {
      // a tab that plays sound (or was muted): click the speaker to mute / unmute it
      const snd = document.createElement('button');
      snd.className = 'snd' + (t.muted ? ' muted' : '');
      snd.title = t.muted ? 'صدای این تب قطع است؛ برای وصل کردن کلیک کن' : 'این تب صدا پخش می‌کند؛ برای قطع کردن کلیک کن';
      snd.innerHTML = t.muted
        ? '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        : '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      snd.addEventListener('mousedown', (e) => e.stopPropagation());
      snd.addEventListener('click', (e) => {
        e.stopPropagation();
        api.toggleMute(t.id);
      });
      el.append(snd);
    }
    if (t.pinned) el.classList.add('pinned');
    el.append(title, x);
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      api.tabMenu(t.id);
    });

    el.addEventListener('mousedown', (e) => {
      if (e.button === 1) {
        e.preventDefault();
        api.closeTab(t.id);
      } else if (e.button === 0) {
        api.activate(t.id);
      }
    });
    el.addEventListener('dragstart', () => { dragId = t.id; });
    el.addEventListener('dragover', (e) => e.preventDefault());
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      if (dragId !== null && dragId !== t.id) api.reorder(dragId, t.id);
      dragId = null;
    });

    tabsEl.appendChild(el);
  }
}

// ---- v14: Spaces column
const spacesEl = $('#spaces');
function renderSpaces(s) {
  spacesEl.textContent = '';
  let n = 0;
  for (const sp of s.spaces || []) {
    n++;
    const b = document.createElement('button');
    b.className = 'space' + (sp.id === s.activeSpace ? ' active' : '') + ((Number(sp.tabs) || 0) >= 1 ? ' has' : ' empty');
    b.title = sp.name + (sp.tabs ? ' — ' + sp.tabs + ' تب' : '') + (sp.fkey ? ' — ' + sp.fkey : '') + (n <= 9 ? ' — Ctrl+Alt+' + n : '');
    const img = document.createElement('img');
    img.src = sp.id === 'general' ? '../icon-round.png' : (String(sp.avatar).startsWith('data:') ? sp.avatar : '../avatars/' + sp.avatar + '.svg');
    img.alt = sp.name;
    img.draggable = false;
    b.append(img);
    const tabs = Number(sp.tabs) || 0;
    if (tabs >= 1) {
      const c = document.createElement('span');
      c.className = 'cnt';
      c.textContent = tabs > 99 ? '99+' : String(tabs);
      b.append(c);
    }
    if (sp.audible) {
      const d = document.createElement('span');
      d.className = 'snd';
      b.append(d);
    }
    b.addEventListener('click', () => api.space(sp.id));
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      api.spaceMenu(sp.id);
    });
    spacesEl.append(b);
  }
}

// ---- v14/v15: apps in the top bar
const appsEl = $('#apps');
const SPK = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SPK_OFF = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const trimCache = new Map();
// the part of the picture that is really drawn (not transparent), as a square CSS object-view-box; '' = nothing to cut
function trimView(img) {
  try {
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) return '';
    const k = Math.min(1, 128 / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    const cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, cw, ch);
    const d = cx.getImageData(0, 0, cw, ch).data;
    let x0 = cw, y0 = ch, x1 = -1, y1 = -1;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      if (d[(y * cw + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return '';
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw >= cw * 0.9 && bh >= ch * 0.9) return '';
    const side = Math.max(bw, bh);
    let sx = x0 + bw / 2 - side / 2, sy = y0 + bh / 2 - side / 2;
    sx = Math.min(Math.max(0, sx), Math.max(0, cw - side)); sy = Math.min(Math.max(0, sy), Math.max(0, ch - side));
    const l = (sx / cw) * 100, t = (sy / ch) * 100;
    const r = Math.max(0, 100 - ((sx + side) / cw) * 100), bt = Math.max(0, 100 - ((sy + side) / ch) * 100);
    return `inset(${t.toFixed(1)}% ${r.toFixed(1)}% ${bt.toFixed(1)}% ${l.toFixed(1)}%)`;
  } catch {
    return '';
  }
}
// v85: the dock is rebuilt only when something in it changed; a changing download percentage only moves the bar. Before, every state
// update (drive dot, progress, unread) rebuilt every icon, so icons without a picture of their own flashed (image fails -> letter) each time.
const badIcons = new Set();
let appsSig = '';
function renderApps(s) {
  const apps = s.apps || [];
  const sig = JSON.stringify(apps.map((a) => ({ ...a, progress: typeof a.progress === 'number' && a.progress >= 0 ? 1 : 0 })));
  const btns = appsEl.querySelectorAll('.appbtn');
  if (sig === appsSig && btns.length === apps.length) {
    apps.forEach((a, k) => {
      if (typeof a.progress !== 'number' || a.progress < 0) return;
      const b = btns[k];
      const bar = b && b.querySelector('.aprog i');
      if (!bar) return;
      const pct = Math.round(a.progress * 100);
      bar.style.width = pct + '%';
      b.title = b.title.replace(/ — \d+%$/, '') + ' — ' + pct + '%';
    });
    return;
  }
  appsSig = sig;
  appsEl.textContent = '';
  for (const a of s.apps || []) {
    const b = document.createElement('button');
    b.className = 'appbtn' + (a.open ? ' open' : '') + (a.active ? ' active' : '');
    b.title = a.name + (a.mini ? ' (پاپ‌آپ)' : '') + (a.open ? (a.downloader ? ' — در حال دانلود' : ' — باز است') : '');
    if (a.icon && !badIcons.has(a.icon)) {
      const img = document.createElement('img');
      img.src = /^data:image\//.test(a.icon) ? a.icon : '../' + a.icon;
      img.alt = a.name;
      img.draggable = false;
      img.onerror = () => {
        badIcons.add(a.icon);
        img.replaceWith(Object.assign(document.createElement('span'), { className: 'letter', innerHTML: appSvg(a) }));
      };
      // v28: icons the user added (favicons) often have empty margins: cut them away so every icon looks the same size
      if (/^data:image\/(png|jpe?g|webp|gif|x-icon|vnd\.microsoft\.icon)/i.test(img.src)) {
        const key = img.src.length + ':' + img.src.slice(-80);
        const apply = (v) => { if (v) img.style.objectViewBox = v; };
        if (trimCache.has(key)) apply(trimCache.get(key));
        else img.addEventListener('load', () => { const v = trimView(img); trimCache.set(key, v); apply(v); }, { once: true });
      }
      b.append(img);
    } else {
      b.append(Object.assign(document.createElement('span'), { className: 'letter', innerHTML: appSvg(a) }));
    }
    if (a.open && a.custom) b.append(Object.assign(document.createElement('span'), { className: 'dot' })); // v26: only for apps the user added
    if (a.unread) {
      b.classList.add('unread');
      b.title += ' — پیام خوانده‌نشده' + (a.unreadCount ? ' (' + a.unreadCount + ')' : '');
      b.append(Object.assign(document.createElement('span'), { className: 'udot' }));
    }
    if (typeof a.progress === 'number' && a.progress >= 0) { // v47: download progress under the icon
      const pct = Math.round(a.progress * 100);
      const pr = document.createElement('span');
      pr.className = 'aprog';
      const bar = document.createElement('i');
      bar.style.width = pct + '%';
      pr.append(bar);
      b.append(pr);
      b.title += ' — ' + pct + '%';
    }
    b.addEventListener('click', (e) => {
      const r = b.getBoundingClientRect();
      api.app(a.i, e.shiftKey, { right: r.right, bottom: r.bottom });
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      api.appMenu(a.i);
    });
    // the speaker: only for HadiPlayer, shown while it plays (like the speaker on a tab); click mutes / unmutes
    // v26: it sits ABOVE the player icon now
    if (a.mini && (a.playing || a.muted)) {
      const sp = document.createElement('button');
      sp.className = 'appsnd' + (a.muted ? ' muted' : ' on');
      sp.title = a.muted ? 'صدای پلیر قطع است؛ برای وصل کردن کلیک کن' : 'صدای پلیر پخش می‌شود؛ برای قطع کردن کلیک کن';
      sp.innerHTML = a.muted ? SPK_OFF : SPK;
      sp.addEventListener('click', () => api.appMute(a.i));
      appsEl.append(sp);
    }
    appsEl.append(b);
  }
}
$('#vault').addEventListener('click', () => api.openPasswords());

let lastBmKey = null;
api.onState((s) => {
  state = s;
  render();
  renderSpaces(s);
  if (s.bmKey !== lastBmKey) { // another profile (or list) is on screen: show its bookmarks
    lastBmKey = s.bmKey;
    if (typeof loadBar === 'function') loadBar();
  }
  renderApps(s);
  $('#vault').classList.toggle('on', !!(s.pw && s.pw.unlocked));
  $('#vault').classList.toggle('off', !(s.pw && s.pw.unlocked));
  {
    const n = s.pw && s.pw.unlocked ? Number(s.pw.count) || 0 : 0;
    const pb = $('#pwBadge');
    pb.hidden = n < 1;
    pb.textContent = n > 9 ? '9+' : String(n);
    $('#vault').title = n ? `رمزها (گاوصندوق) — ${n} ورود ذخیره‌شده برای این سایت` : 'رمزها (گاوصندوق)';
  }
  $('#back').disabled = !s.canBack;
  $('#fwd').disabled = !s.canForward;
  renderRoute(s);
  $('#upstream').title = 'پروکسی و VPN — فعال: ' + (s.upstream || 'V2rayN');
  $('#upstream').classList.toggle('on', s.proxyMode !== 'all-direct');
  $('#net').classList.toggle('on', s.proxyMode !== 'all-direct');
  $('#net').hidden = s.showNetBtn === false; // v85.1: a tick in the settings hides the globe
  $('#netDot').hidden = !s.netLevel;
  $('#netDot').className = s.netLevel || '';
  // star, zoom badge, bookmark bar
  $('#work').classList.toggle('on', !!s.work);
  $('#work').disabled = !s.bookmarkable;
  $('#work').title = s.work ? 'سایت کاری است — کلیک: برداشتن از فهرست · راست‌کلیک: وظایف همه' : 'افزودن به سایت‌های کاری (راست‌کلیک: وظایف همه) — ' + (s.workCount || 0) + ' سایت کاری';
  $('#star').classList.toggle('on', !!s.bookmarked);
  $('#star').disabled = !s.bookmarkable;
  $('#star').title = s.bookmarked ? 'ویرایش بوکمارک (Ctrl+D)' : 'افزودن به بوکمارک‌ها (Ctrl+D)';
  const zb = $('#zoom');
  zb.hidden = !s.zoom || Math.abs(s.zoom - 1) < 0.005;
  zb.textContent = Math.round((s.zoom || 1) * 100) + '٪';
  $('#bmbar').hidden = !s.bmBar;

  // downloads: pulsing while something downloads, green with a tick once one has finished and was not looked at yet
  const dlBtn = $('#downloads');
  const dl = $('#dlBadge');
  dlBtn.classList.toggle('busy', !!s.dlActive);
  dlBtn.classList.toggle('done', !s.dlActive && !!s.dlDone);
  dl.hidden = !s.dlActive && !s.dlDone;
  dl.classList.toggle('ok', !s.dlActive && !!s.dlDone);
  dl.textContent = s.dlActive ? s.dlActive : s.dlDone ? '✓' : '';
  dlBtn.title = s.dlActive ? 'در حال دانلود (Ctrl+J)' : s.dlDone ? `${s.dlDone} دانلود تمام شد (Ctrl+J)` : 'دانلودها (Ctrl+J)';
  const a = s.tabs.find((t) => t.active);
  // v26: after Enter the bar always gets the address of the page that opened, even if it somehow still has the focus
  const shown = a ? a.url : '';
  if (document.activeElement !== addr || (Date.now() < navWatchUntil && shown && shown !== lastShownUrl)) addr.value = shown;
  if (shown !== lastShownUrl) lastShownUrl = shown;
});
let navWatchUntil = 0;
let lastShownUrl = '';

api.onFocusAddr(() => {
  addr.focus();
  addr.select();
});

// v21: the "select everything" on focus must not run for a focus caused by typing: Chromium delivers that focus event late,
// after the first typed character is already in the bar, and the next character then replaced it (or the typing stopped)
let typingUntil = 0;
addr.addEventListener('focus', () => {
  if (Date.now() < typingUntil) addr.setSelectionRange(addr.value.length, addr.value.length);
  else addr.select();
});

// typing without a text field focused (e.g. after clicking the tab bar) starts a search in the address bar
function typeIntoAddr(text) {
  typingUntil = Date.now() + 600;
  keepAddrUntil = Date.now() + 1500;
  // characters that were typed while the keyboard focus was still on its way here are added, not replaced
  const had = document.activeElement === addr && addr.value;
  addr.focus();
  if (had && !(addr.selectionStart === 0 && addr.selectionEnd === addr.value.length)) {
    addr.setRangeText(text, addr.selectionStart, addr.selectionEnd, 'end');
    suggestNow();
    return;
  }
  addr.value = text;
  addr.setSelectionRange(text.length, text.length);
  suggestNow();
}
api.onTypeToAddr(typeIntoAddr);
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat || !e.key || e.key.length !== 1 || e.key === ' ') return;
  const el = document.activeElement;
  if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
  e.preventDefault();
  typeIntoAddr(e.key);
});
// ---- address bar: suggestions (history + Google) and keyboard navigation
let typed = ''; // what the user typed before moving through the suggestions with the arrow keys
function suggestNow() {
  if (document.activeElement !== addr) return;
  const v = addr.value;
  if (!v.trim()) return api.suggestHide();
  const r = addr.getBoundingClientRect();
  typed = v;
  api.suggest(v, { left: r.left, bottom: r.bottom, width: r.width });
}
addr.addEventListener('input', (e) => {
  // v26: while the user types, the address bar keeps the keyboard for a moment (the list / a page load must not take it away)
  if (document.activeElement === addr) keepAddrUntil = Date.now() + 700;
  inlineKind = e && e.inputType ? e.inputType : '';
  suggestNow();
});
// v26: inline completion (like Chrome): typing "re" fills in "reddit.com" with the rest selected; Enter opens it
let inlineText = '';
let inlineKind = '';
api.onInlineComplete((d) => {
  if (!d || document.activeElement !== addr) return;
  if (addr.value !== d.query || !d.full) return;
  if (/^delete/.test(inlineKind)) return; // never fight Backspace / Delete
  if (addr.selectionStart !== addr.value.length || addr.selectionEnd !== addr.value.length) return;
  if (d.full.toLowerCase().indexOf(d.query.toLowerCase()) !== 0) return;
  const start = d.query.length;
  addr.value = d.query + d.full.slice(start);
  addr.setSelectionRange(start, addr.value.length);
  inlineText = addr.value;
});
let blurTimer = null;
// v21.1: for a moment after the first typed character the address bar takes its focus back if something stole it
// (a click anywhere in the toolbar ends this at once)
let keepAddrUntil = 0;
document.addEventListener('mousedown', () => { keepAddrUntil = 0; }, true);
const regrabAddr = () => {
  if (Date.now() >= keepAddrUntil) return;
  api.refocus();
  if (document.activeElement !== addr) addr.focus();
  addr.setSelectionRange(addr.value.length, addr.value.length);
};
window.addEventListener('blur', () => setTimeout(regrabAddr, 0));
addr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') keepAddrUntil = 0; }, true);
addr.addEventListener('blur', () => {
  if (Date.now() < keepAddrUntil) { setTimeout(regrabAddr, 0); return; }
  clearTimeout(blurTimer);
  blurTimer = setTimeout(() => api.suggestHide(), 120);
});
addr.addEventListener('focus', () => clearTimeout(blurTimer));
addr.addEventListener('keydown', async (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const r = await api.suggestNav(e.key === 'ArrowDown' ? 1 : -1);
    if (r && typeof r.text === 'string') addr.value = r.text; // fills the bar like Chrome does
  } else if (e.key === 'Enter') {
    api.suggestHide();
    inlineText = '';
    navWatchUntil = Date.now() + 15000; // v26: the full address of the opened page must show in the bar
    api.go(addr.value);
    addr.blur();
  } else if (e.key === 'Escape') {
    api.suggestHide();
    const a = state.tabs.find((t) => t.active);
    addr.value = a ? a.url : '';
    addr.blur();
  }
});

$('#newtab').addEventListener('click', () => api.newTab());
$('#back').addEventListener('click', () => api.back());
$('#fwd').addEventListener('click', () => api.forward());
$('#reload').addEventListener('click', () => api.reload());
$('#settings').addEventListener('click', () => api.openSettings());
$('#upstream').addEventListener('click', () => api.upstreamMenu());
$('#net').addEventListener('click', () => {
  const r = $('#net').getBoundingClientRect();
  api.netOpen({ left: Math.round(r.left), right: Math.round(r.right) });
});
$('#downloads').addEventListener('click', () => api.openDownloads());

// ---- find in page
const findBar = $('#findbar');
const findInput = $('#findInput');
function findOpen() {
  findBar.hidden = false;
  findInput.focus();
  findInput.select();
}
function findClosed() {
  findBar.hidden = true;
  findInput.value = '';
  $('#findCount').textContent = '';
}
api.onFindOpen(findOpen);
api.onFindClose(findClosed);
api.onFindResult((r) => {
  $('#findCount').textContent = findInput.value ? (r.total ? `${r.active} / ${r.total}` : 'پیدا نشد') : '';
});
findInput.addEventListener('input', () => api.find(findInput.value, true, false));
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') api.find(findInput.value, !e.shiftKey, true);
  else if (e.key === 'Escape') api.findClose();
});
$('#findNext').addEventListener('click', () => api.find(findInput.value, true, true));
$('#findPrev').addEventListener('click', () => api.find(findInput.value, false, true));
$('#findClose').addEventListener('click', () => api.findClose());

// v18.2: the VPN / direct chip is always in the address bar (also on the start page, before any site is open).
// Click = choose "direct" or "VPN" for this site; on an empty page the choice is used for the next address typed.
let routeProbeSeq = 0;
function paintRoute(route, pending, mode) {
  const b = $('#route');
  const sys = route === 'system';
  const kind = route === 'local' ? pending || 'auto' : route;
  const vpn = kind === 'proxy';
  b.hidden = false;
  // v44: an icon instead of the words (the colour and the tooltip tell the state)
  const word = sys ? 'سیستم' : vpn ? 'VPN' : kind === 'direct' ? 'مستقیم' : 'خودکار';
  const shape = vpn
    ? '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="m9 12 2 2 4-4"/>'
    : kind === 'direct'
      ? '<path d="M4 12h14M13 6l6 6-6 6"/>'
      : sys
        ? '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'
        : '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>';
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + shape + '</svg>';
  b.setAttribute('aria-label', word);
  b.className = 'route ' + (sys ? 'sys' : vpn ? 'vpn' : kind === 'direct' ? 'direct' : 'auto');
  b.disabled = false;
  b.title = sys
    ? 'این سایت با پروکسی سیستم ویندوز (مثل Chrome) باز می‌شود'
    : mode && mode !== 'rules'
      ? 'حالت پروکسی روی «' + (mode === 'all-proxy' ? 'همه با VPN' : 'همه مستقیم') + '» است؛ برای تغییر کلیک کن'
      : route === 'local' && !pending
        ? 'مسیر را از همین حالا انتخاب کن: مستقیم یا VPN'
        : 'برای انتخاب مسیر این سایت (مستقیم / VPN) کلیک کن';
  b.title = word + ' — ' + b.title;
}
function renderRoute(s) {
  lastRouteState = s;
  if (document.activeElement === addr && addr.value.trim() && addr.value !== (s.tabs.find((t) => t.active) || {}).url) return; // the typed text decides while typing
  paintRoute(s.route, s.pendingRoute, s.proxyMode);
}
let lastRouteState = null;
async function probeTyped() {
  const seq = ++routeProbeSeq;
  const r = await api.routeProbe(addr.value);
  if (seq !== routeProbeSeq || !r || !lastRouteState) return;
  paintRoute(r.route, r.pending, lastRouteState.proxyMode);
}
let probeTimer = null;
addr.addEventListener('input', () => {
  clearTimeout(probeTimer);
  probeTimer = setTimeout(probeTyped, 120);
});
addr.addEventListener('blur', () => { if (lastRouteState) renderRoute(lastRouteState); });
$('#route').addEventListener('mousedown', (e) => e.preventDefault()); // keep the typed text in the bar
$('#route').addEventListener('click', () => api.routeMenu(addr.value === ((state.tabs.find((t) => t.active) || {}).url || '') ? '' : addr.value));
api.onRouteChanged(() => { if (document.activeElement === addr) probeTyped(); else if (lastRouteState) renderRoute(lastRouteState); });

// ---- bookmarks: star, bookmark bar
const rectOf = (node) => {
  const r = node.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
};
$('#work').addEventListener('click', () => api.workToggle());
// v52: right-click on the tab bar (not on a tab): New tab
for (const el of [$('#tabbar'), $('#tabs')]) {
  el.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.tab, #navgrp')) return;
    e.preventDefault();
    api.stripMenu();
  });
}
$('#work').addEventListener('contextmenu', (e) => { e.preventDefault(); api.workMenu(); });
$('#star').addEventListener('click', () => api.starClick(rectOf($('#star'))));
$('#zoom').addEventListener('click', () => api.zoomReset());
api.onOpenStar(() => { if (!$('#star').disabled) api.starClick(rectOf($('#star'))); });

const FOLDER_SVG = '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.2h8a1.5 1.5 0 0 1 1.5 1.5v8.8a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
const MARK_SVG = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

async function loadBar() {
  const items = await api.bmBar();
  const bar = $('#bmbar');
  bar.textContent = '';
  if (!items.length) {
    const h = document.createElement('span');
    h.className = 'bmhint';
    h.textContent = 'بوکمارک‌ها اینجا نشان داده می‌شوند؛ با ستارهٔ نوار آدرس یکی اضافه کن.';
    bar.appendChild(h);
    return;
  }
  for (const it of items) {
    const b = document.createElement('button');
    b.className = 'bmitem';
    b.title = it.url || it.title;
    b.innerHTML = it.type === 'folder' ? FOLDER_SVG : MARK_SVG;
    const t = document.createElement('span');
    t.textContent = it.title;
    t.dir = 'auto';
    b.appendChild(t);
    b.addEventListener('click', (e) => api.bmClick(it.id, e.ctrlKey || e.metaKey, rectOf(b)));
    b.addEventListener('auxclick', (e) => { if (e.button === 1) api.bmClick(it.id, true, rectOf(b)); });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (it.id !== 'other') api.bmContext(it.id, rectOf(b));
    });
    bar.appendChild(b);
  }
}
api.onBookmarksChanged(loadBar);
loadBar();


// ---- v18: quick tab switching
let wheelAt = 0;
tabsEl.addEventListener('wheel', (e) => {
  // the mouse wheel over the tabs moves to the next / previous tab
  e.preventDefault();
  const now = Date.now();
  if (now - wheelAt < 90 || !e.deltaY) return;
  wheelAt = now;
  api.cycleTab(e.deltaY > 0 ? 1 : -1);
}, { passive: false });
api.onState((s) => {
  document.body.dataset.density = s.density || 'normal';
});

