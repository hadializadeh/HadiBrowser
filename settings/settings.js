const $ = (s) => document.querySelector(s);
const radio = (name) => document.querySelector(`input[name="${name}"]:checked`);
const lines = (el) => el.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
// v35: real icons everywhere (no text glyphs)
const ICON_PATHS = {"appearance": "<path d=\"M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.8-.5-1.2-.3-.4-.5-.8-.5-1.3 0-.9.8-1.6 1.7-1.6H17a4 4 0 0 0 4-4c0-4.4-4-8.2-9-8.2Z\"/><circle cx=\"7.5\" cy=\"11\" r=\"1\"/><circle cx=\"10.5\" cy=\"7\" r=\"1\"/><circle cx=\"15.5\" cy=\"7.5\" r=\"1\"/>", "general": "<path d=\"M4 7h9M17 7h3M4 17h3M11 17h9\"/><circle cx=\"15\" cy=\"7\" r=\"2\"/><circle cx=\"9\" cy=\"17\" r=\"2\"/>", "apps": "<rect x=\"4\" y=\"4\" width=\"6.5\" height=\"6.5\" rx=\"1.6\"/><rect x=\"13.5\" y=\"4\" width=\"6.5\" height=\"6.5\" rx=\"1.6\"/><rect x=\"4\" y=\"13.5\" width=\"6.5\" height=\"6.5\" rx=\"1.6\"/><rect x=\"13.5\" y=\"13.5\" width=\"6.5\" height=\"6.5\" rx=\"1.6\"/>", "profiles": "<path d=\"M12 3 3 8l9 5 9-5-9-5Z\"/><path d=\"m3 12.5 9 5 9-5M3 16.5l9 5 9-5\"/>", "bookmarks": "<path d=\"M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1Z\"/>", "permissions": "<path d=\"M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z\"/><path d=\"m9 12 2.2 2.2L15 10.5\"/>", "blocker": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"m6 6 12 12\"/>", "servers": "<rect x=\"3.5\" y=\"4\" width=\"17\" height=\"6.5\" rx=\"2\"/><rect x=\"3.5\" y=\"13.5\" width=\"17\" height=\"6.5\" rx=\"2\"/><path d=\"M7 7.2h.01M7 16.7h.01\"/>", "storage": "<rect x=\"3.5\" y=\"4\" width=\"17\" height=\"16\" rx=\"2.4\"/><path d=\"M3.5 9.5h17M7 14.5h4\"/>", "data": "<ellipse cx=\"12\" cy=\"6\" rx=\"7.5\" ry=\"3\"/><path d=\"M4.5 6v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6\"/>", "about": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M12 11v5.5M12 7.6h.01\"/>", "passwords": "<rect x=\"3.5\" y=\"4.5\" width=\"17\" height=\"15\" rx=\"2.4\"/><circle cx=\"12\" cy=\"12\" r=\"3.2\"/><path d=\"M12 8.8v1.2M12 14v1.2M8.8 12H10M14 12h1.2M6.5 19.5v1.2M17.5 19.5v1.2\"/>", "downloads": "<path d=\"M14.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7.5Z\"/><path d=\"M14.5 3v4.5H19M12 10.8v5.4m-2.2-2.2 2.2 2.2 2.2-2.2\"/>", "sync": "<path d=\"M20 11a8 8 0 0 0-14.5-3.5M4 5v4h4M4 13a8 8 0 0 0 14.5 3.5M20 19v-4h-4\"/>", "info": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v5.5M12 7.6h.01\"/>", "globe": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z\"/>", "folder": "<path d=\"M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5Z\"/>", "music": "<path d=\"M9 18V6l10-2v12\"/><circle cx=\"6.5\" cy=\"18\" r=\"2.5\"/><circle cx=\"16.5\" cy=\"16\" r=\"2.5\"/>", "chat": "<path d=\"M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5v-8Z\"/>"};
const svgIcon = (name, size) => '<svg viewBox="0 0 24 24" width="' + (size || 16) + '" height="' + (size || 16) + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON_PATHS[name] || ICON_PATHS.globe) + '</svg>';
// the sidebar tabs
document.querySelectorAll('#nav button[data-tab]').forEach((b) => {
  const ic = b.querySelector('.nav-icon');
  if (ic && (!ic.querySelector('svg') || ['passwords', 'downloads'].includes(b.dataset.tab)) && ICON_PATHS[b.dataset.tab]) ic.innerHTML = svgIcon(b.dataset.tab, 16);
});
// the app fallback icon: by kind
const appFallbackIcon = (a) => (a.builtinId === 'downloader' ? 'folder' : a.player ? 'music' : a.kind === 'local' ? 'folder' : a.notify ? 'chat' : 'globe');

// v34: every message of the settings (saved / added / failed) shows in one place: a small note at the bottom
let toastTimer = null;
function toast(ok, text) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.append(t); }
  t.className = 'toast ' + (ok ? 'tok' : 'tbad');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3400);
}
const flash = (el, ok, text) => {
  toast(ok, text);
  if (el) { el.className = 'status'; el.textContent = ''; }
};
function mk(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// v37: icon buttons (no text) for every row action. ibtn(name, title, cls) -> <button class="ibtn cls" title=...>
const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  folderplus: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v5M9.5 12.5h5"/>',
  bookmarkplus: '<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z"/><path d="M12 8v5M9.5 10.5h5"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  export: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 15v4h14v-4"/>',
  import: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 15v4h14v-4"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m3.5 17.5 5-5 4 4 3-3 5 5"/>',
  imageoff: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m3.5 17.5 5-5 4 4M4 3.5l16 17"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 3.5l16 17"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.2"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H16"/>',
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>',
  tasks: '<path d="M9.5 6H21M9.5 12H21M9.5 18H21M3.5 6l1.3 1.3L7 5M3.5 12l1.3 1.3L7 11M3.5 18l1.3 1.3L7 17"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'
};
function setIcon(btn, name, title) {
  btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  if (title) { btn.title = title; btn.setAttribute('aria-label', title); }
}
function ibtn(name, title, cls) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ibtn' + (cls ? ' ' + cls : '');
  setIcon(b, name, title);
  return b;
}
// v44: the page buttons that were words are icons now (the old words stay as the tooltip). Buttons that sit in a row of
// similar ones (clear today / week / all, cookies / cache / storage) keep their words so that nobody clicks the wrong one.
function iconize() {
  const map = {
    bgPick: 'image', addAp: 'plus', addPf: 'plus', addPw: 'plus', bmAddFolder: 'folderplus', bmAddBookmark: 'bookmarkplus',
    upAdd: 'plus', svAdd: 'plus', workSave: 'save', saveVpn: 'save', saveDl: 'save', openBookmarks: 'open', openHistory: 'open',
    openDownloads: 'open', dataDirOpen: 'folder', logOpen: 'folder', dlPick: 'folder', v2pick: 'folder',
    test: 'check', v2run: 'play', refresh: 'refresh', updCheck: 'refresh',
    dataDirCopy: 'copy', logCopy: 'copy', logShow: 'list', permClear: 'trash', blkClear: 'trash', syRun: 'refresh', syPick: 'folder', syClear: 'trash'
  };
  for (const id of Object.keys(map)) {
    const el = document.getElementById(id);
    if (!el || el.classList.contains('ibtn')) continue;
    const label = el.textContent.replace(/^\s*\+\s*/, '').trim();
    setIcon(el, map[id], label);
    el.classList.add('ibtn');
  }
}
document.addEventListener('DOMContentLoaded', iconize);
if (document.readyState !== 'loading') iconize();

// v34: ONE pattern for every kind of "add" (app, space, password, local server, proxy, project site, bookmark):
// a blue button at the top-left of the page -> a pop-up -> after it is added the page list refreshes.
// build(close) returns the nodes of the pop-up; with opts.onSubmit the pop-up gets the Add / Cancel buttons itself.
function openModal(title, build, opts = {}) {
  const back = mk('div', 'modal-back');
  const dlg = mk('div', 'modal' + (opts.wide ? ' wide' : ''));
  const err = mk('div', 'modal-err');
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); };
  dlg.append(mk('h3', null, title), ...build(close), err);
  if (opts.onSubmit) {
    const ok = mk('button', 'primary', opts.submitText || 'افزودن');
    ok.type = 'button';
    const no = mk('button', 'primary', 'انصراف');
    no.type = 'button';
    const run = async () => {
      ok.disabled = true;
      let r;
      try { r = await opts.onSubmit(); } catch { r = { ok: false, error: 'انجام نشد' }; }
      ok.disabled = false;
      if (r && r.ok) close(); else err.textContent = (r && r.error) || 'انجام نشد';
    };
    ok.addEventListener('click', run);
    no.addEventListener('click', close);
    dlg.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { e.preventDefault(); run(); }
    });
    const foot = mk('div', 'mfoot');
    foot.append(ok, no);
    dlg.appendChild(foot);
  }
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey, true);
  back.appendChild(dlg);
  document.body.appendChild(back);
  const first = dlg.querySelector('input:not([readonly]):not([type=hidden]), select');
  if (first) setTimeout(() => first.focus(), 30);
  return { close, err };
}
const mfield = (label, input) => {
  const l = mk('label', 'mfield');
  l.append(mk('span', null, label), input);
  return l;
};
const avatarSrc = (a) => (String(a).startsWith('data:') ? a : '../avatars/' + a + '.svg');

// ------------------------------------------------------------ side tabs
const loaded = {};
function openTab(name) {
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== 'tab-' + name; });
  if (name === 'apps') loadApps();
  if (name === 'profiles') loadProfiles();
  if (name === 'passwords') loadPasswords();
  if (name === 'permissions') loadPermissions();
  if (name === 'bookmarks') loadBookmarksTab();
  if (name === 'blocker') loadBlocker();
  if (name === 'vpn') loadUpstreams();
  if (name === 'servers') loadServers();
  if (name === 'work') loadWork();
  if (name === 'data') loadDataTab();
  if (name === 'storage') loadStorage();
  if (name === 'general') loadDefaultBrowser();
  if (name === 'bookmarks' && window.loadSpeedDials) window.loadSpeedDials();
  if (name === 'sync') loadSync();
  else stopSyncPoll();
  if (name === 'about') { if (!loaded.about) { loaded.about = true; loadAbout(); } loadLogInfo(); }
}
document.querySelectorAll('#nav button').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));

// v22: settings navigation search and live page heading
const settingsSearch = document.getElementById('settingsSearch');
const pageTitle = document.getElementById('pageTitle');
const tabTitles = new Map([...document.querySelectorAll('#nav button')].map((b) => [b.dataset.tab, (b.querySelector('span:last-child')?.textContent || b.textContent).trim()]));
const originalOpenTab = openTab;
// v34: the buttons of a page (Save, + Add) live in the top-left corner of the settings, the same place on every page
let topHolder = null;
function setTopActions(name) {
  const bar = document.getElementById('topActions');
  if (!bar) return;
  if (topHolder) { topHolder.append(...[...bar.children]); topHolder = null; }
  const panel = document.getElementById('tab-' + name);
  const h = panel && panel.querySelector(':scope > .panel-actions');
  if (h) { bar.append(...[...h.children]); topHolder = h; }
}
openTab = function(name) {
  originalOpenTab(name);
  setTopActions(name);
  if (pageTitle) pageTitle.textContent = tabTitles.get(name) || 'تنظیمات';
  if (settingsSearch) settingsSearch.value = '';
  document.querySelectorAll('#nav button').forEach((b) => b.hidden = false);
};
if (settingsSearch) settingsSearch.addEventListener('input', () => {
  const q = settingsSearch.value.trim().toLocaleLowerCase('fa');
  document.querySelectorAll('#nav button').forEach((b) => {
    b.hidden = !!q && !b.innerText.toLocaleLowerCase('fa').includes(q);
  });
});


// ------------------------------------------------------------ appearance + general
document.querySelectorAll('input[name="theme"]').forEach((r) =>
  r.addEventListener('change', async () => {
    const ok = await bapi.saveSettings({ theme: radio('theme').value });
    flash($('#themeStatus'), ok, ok ? 'اعمال شد' : 'ذخیره نشد');
  })
);

document.querySelectorAll('input[name="lang"]').forEach((r) =>
  r.addEventListener('change', async () => {
    await bapi.saveSettings({ language: radio('lang').value }); // the page reloads itself in the new language
  })
);
// v20: accent colour, tab density, phone icon
document.querySelectorAll('input[name="accent"]').forEach((r) =>
  r.addEventListener('change', async () => {
    const ok = await bapi.saveSettings({ accent: radio('accent').value, accentCustom: $('#accentCustom').value });
    flash($('#accentStatus'), ok, ok ? 'اعمال شد' : 'ذخیره نشد');
  })
);
$('#accentCustom').addEventListener('input', async () => {
  const c = document.querySelector('input[name="accent"][value="custom"]');
  if (c) c.checked = true;
  const ok = await bapi.saveSettings({ accent: 'custom', accentCustom: $('#accentCustom').value });
  flash($('#accentStatus'), ok, ok ? 'اعمال شد' : 'ذخیره نشد');
});
document.querySelectorAll('input[name="density"]').forEach((r) =>
  r.addEventListener('change', async () => {
    const ok = await bapi.saveSettings({ tabDensity: radio('density').value });
    flash($('#densityStatus'), ok, ok ? 'اعمال شد' : 'ذخیره نشد');
  })
);
// v23: settings colour (light theme only), language of the right-click menu, translate target
function applySettingsColor(v) {
  if (v && v !== 'default') document.documentElement.dataset.sc = v;
  else delete document.documentElement.dataset.sc;
}
document.querySelectorAll('input[name="scolor"]').forEach((r) =>
  r.addEventListener('change', async () => {
    applySettingsColor(radio('scolor').value);
    const ok = await bapi.saveSettings({ settingsColor: radio('scolor').value });
    flash($('#scolorStatus'), ok, ok ? 'اعمال شد' : 'ذخیره نشد');
  })
);
async function saveCtx() {
  const ok = await bapi.saveSettings({ contextMenuLang: $('#ctxLang').value, translateTo: $('#translateTo').value });
  flash($('#ctxStatus'), ok, ok ? 'ذخیره شد' : 'ذخیره نشد');
}
$('#ctxLang').addEventListener('change', saveCtx);
$('#translateTo').addEventListener('change', saveCtx);
$('#mediaKeys').addEventListener('change', async () => {
  await bapi.saveSettings({ mediaKeys: $('#mediaKeys').checked });
});

async function saveGeneral() {
  const ok = await bapi.saveSettings({
    general: { startup: radio('startup').value, identity: $('#identity').value, googleLogin: $('#googleLogin').value, typeToSearch: $('#typeToSearch').value, dateConvert: $('#dateConvert').checked },
    suggest: { history: $('#sugHistory').checked, google: $('#sugGoogle').checked }
  });
  flash($('#generalStatus'), ok, ok ? 'ذخیره شد' : 'ذخیره نشد');
}
document.querySelectorAll('input[name="startup"]').forEach((r) => r.addEventListener('change', saveGeneral));
$('#sugHistory').addEventListener('change', saveGeneral);
$('#sugGoogle').addEventListener('change', saveGeneral);
$('#identity').addEventListener('change', saveGeneral);
$('#googleLogin').addEventListener('change', saveGeneral);
$('#typeToSearch').addEventListener('change', saveGeneral);
$('#dateConvert').addEventListener('change', saveGeneral);
async function saveInsta() {
  const ok = await bapi.saveSettings({ instaDl: { enabled: $('#igOn').checked, mode: $('#igMode').value, bot: $('#igBot').value, open: $('#igOpen').value } });
  flash($('#generalStatus'), ok, ok ? 'ذخیره شد' : 'ذخیره نشد');
  const s = await bapi.getSettings(); // shows the bot name that was really kept
  if (s && s.instaDl) $('#igBot').value = s.instaDl.bot;
}
['#igOn', '#igMode', '#igOpen', '#igBot'].forEach((q) => $(q).addEventListener('change', saveInsta));
async function savePin() {
  const ok = await bapi.saveSettings({ pinDl: { enabled: $('#pinOn').checked, mode: $('#pinMode').value, bot: $('#pinBot').value } });
  flash($('#generalStatus'), ok, ok ? 'ذخیره شد' : 'ذخیره نشد');
  const s = await bapi.getSettings();
  if (s && s.pinDl) $('#pinBot').value = s.pinDl.bot;
}
['#pinOn', '#pinMode', '#pinBot'].forEach((q) => $(q).addEventListener('change', savePin));
async function savePopup() {
  const ok = await bapi.saveSettings({ popup: { width: $('#popW').value, height: $('#popH').value } });
  flash($('#generalStatus'), ok, ok ? 'اندازهٔ پاپ‌آپ ذخیره شد' : 'ذخیره نشد');
  const s = await bapi.getSettings(); // shows the value that was really kept (limits are applied)
  if (s && s.popup) { $('#popW').value = s.popup.width; $('#popH').value = s.popup.height; }
}
$('#popW').addEventListener('change', savePopup);
$('#popH').addEventListener('change', savePopup);

// ------------------------------------------------------------ vpn
function showMode() {
  $('#rulesBox').hidden = radio('mode').value !== 'rules';
}
function fill(s) {
  document.querySelector(`input[name="theme"][value="${s.theme}"]`).checked = true;
  { const lr = document.querySelector(`input[name="lang"][value="${s.language || 'fa'}"]`); if (lr) lr.checked = true; }
  $('#mediaKeys').checked = s.mediaKeys !== false;
  { const a = document.querySelector(`input[name="accent"][value="${s.accent || 'default'}"]`); if (a) a.checked = true; }
  $('#accentCustom').value = s.accentCustom || '#0e9488';
  { const c = document.querySelector(`input[name="scolor"][value="${s.settingsColor || 'day'}"]`); if (c) c.checked = true; applySettingsColor(s.settingsColor); }
  $('#ctxLang').value = s.contextMenuLang || 'follow';
  $('#translateTo').value = s.translateTo || 'fa';
  { const d = document.querySelector(`input[name="density"][value="${s.tabDensity || 'normal'}"]`); if (d) d.checked = true; }
  document.querySelector(`input[name="startup"][value="${s.general.startup}"]`).checked = true;
  $('#bmBarOn').checked = !!s.bookmarkBar;
  $('#netBtnOn').checked = s.showNetBtn !== false;
  $('#blkOn').checked = !!(s.blocker && s.blocker.enabled);
  if (s.suggest) { $('#sugHistory').checked = !!s.suggest.history; $('#sugGoogle').checked = !!s.suggest.google; }
  $('#identity').value = s.general.identity;
  $('#googleLogin').value = s.general.googleLogin || 'inapp';
  $('#typeToSearch').value = s.general.typeToSearch || 'internal';
  $('#dateConvert').checked = s.general.dateConvert !== false;
  if (s.instaDl) { $('#igOn').checked = s.instaDl.enabled !== false; $('#igMode').value = s.instaDl.mode; $('#igBot').value = s.instaDl.bot; $('#igOpen').value = s.instaDl.open; }
    if (s.pinDl) { $('#pinOn').checked = s.pinDl.enabled !== false; $('#pinMode').value = s.pinDl.mode; $('#pinBot').value = s.pinDl.bot; }
  if (s.popup) { $('#popW').value = s.popup.width; $('#popH').value = s.popup.height; }
  const p = s.proxy;
  document.querySelector(`input[name="mode"][value="${p.mode}"]`).checked = true;
  $('#type').value = p.type;
  $('#host').value = p.host;
  $('#port').value = p.port;
  $('#fallback').value = p.fallback;
  $('#proxySites').value = p.proxySites.join('\n');
  $('#directSites').value = p.directSites.join('\n');
  $('#v2path').value = s.v2ray.path || '';
  $('#v2auto').checked = !!s.v2ray.autostart;
  showMode();
  fillDownloads(s);
}
document.querySelectorAll('input[name="mode"]').forEach((r) => r.addEventListener('change', showMode));

$('#test').addEventListener('click', async () => {
  const out = $('#testResult');
  out.className = '';
  out.textContent = 'در حال تست…';
  const ok = await bapi.testProxy($('#host').value.trim(), $('#port').value);
  out.className = ok ? 'ok' : 'bad';
  out.textContent = ok ? 'متصل شد (V2rayN روشن است)' : 'اتصال برقرار نشد؛ V2rayN و پورت را بررسی کن';
});

const vpnPayload = () => ({
  proxy: {
    mode: radio('mode').value,
    type: $('#type').value,
    host: $('#host').value.trim(),
    port: $('#port').value,
    fallback: $('#fallback').value,
    proxySites: lines($('#proxySites')),
    directSites: lines($('#directSites'))
  },
  v2ray: { path: $('#v2path').value.trim(), autostart: $('#v2auto').checked }
});
const vpnPayloadWithActive = () => {
  const p = vpnPayload();
  if ($('#activeUp').value) p.proxy.active = $('#activeUp').value;
  return p;
};

$('#saveVpn').addEventListener('click', async () => {
  const ok = await bapi.saveSettings(vpnPayloadWithActive());
  flash($('#vpnStatus'), ok, ok ? 'ذخیره شد' : 'ذخیره نشد');
  if (ok) {
    const s = await bapi.getSettings(); // show the cleaned-up lists
    if (s) fill(s);
  }
});

$('#v2pick').addEventListener('click', async () => {
  const p = await bapi.v2Pick();
  if (p) $('#v2path').value = p;
});
$('#v2run').addEventListener('click', async () => {
  const st = $('#v2status');
  st.className = 'status';
  st.textContent = 'در حال اجرا…';
  await bapi.saveSettings(vpnPayloadWithActive()); // run with what is typed now
  const r = await bapi.v2Run();
  if (!r || !r.ok) return flash(st, false, (r && r.error) || 'اجرا نشد');
  const base = r.started ? 'V2rayN اجرا شد' : 'V2rayN از قبل باز بود';
  flash(st, r.portOpen, r.portOpen ? base + ' و پورت پروکسی آماده است' : base + '، ولی پورت پروکسی هنوز باز نشده؛ پورت را بررسی کن');
});

// ------------------------------------------------------------ profiles
let pf = { profiles: [], sites: [], avatars: [] };

async function loadProfiles() {
  pf = await bapi.pfList();
  renderProfiles();
  loadComputers();
}

// v91.1: the list of computers (names). It is saved in the sync part "computers"; Sync picks this computer's name from it.
async function loadComputers() {
  const r = await bapi.cnList();
  const box = $('#cnList');
  if (!r || !box) return;
  box.textContent = '';
  for (const n of r.names) {
    const t = mk('span', 'tg' + (n === r.me ? ' on' : ''));
    t.append(mk('span', '', n));
    if (n === r.me) t.append(mk('small', '', '(این کامپیوتر)'));
    const x = mk('button', 'x', '×');
    x.type = 'button';
    x.title = 'حذف از فهرست';
    x.addEventListener('click', async () => {
      if (!confirm(`«${n}» از فهرست کامپیوترها حذف شود؟`)) return;
      const d = await bapi.cnRemove(n);
      flash($('#cnStatus'), !!(d && d.ok), d && d.ok ? 'حذف شد' : (d && d.error) || 'حذف نشد');
      loadComputers();
    });
    t.append(x);
    box.append(t);
  }
  if (!r.names.length) box.append(mk('span', 'hint', 'هنوز کامپیوتری در فهرست نیست.'));
}
async function addComputer() {
  const inp = $('#cnName');
  const d = await bapi.cnAdd(inp.value);
  flash($('#cnStatus'), !!(d && d.ok), d && d.ok ? 'اضافه شد' : (d && d.error) || 'اضافه نشد');
  if (d && d.ok) inp.value = '';
  loadComputers();
}
$('#cnAdd').addEventListener('click', addComputer);
$('#cnName').addEventListener('keydown', (e) => { if (e.key === 'Enter') addComputer(); });

// v16.2: «کلید میانبر» of a space (F5 / F12 are not offered)
function fkeySelect(current, onChange) {
  const wrap = mk('label', 'count');
  const sel = mk('select');
  sel.append(Object.assign(mk('option'), { value: '', textContent: 'بدون کلید' }));
  for (const k of pf.fkeys || []) sel.append(Object.assign(mk('option'), { value: k, textContent: k }));
  sel.value = current || '';
  sel.addEventListener('change', () => onChange(sel.value));
  wrap.append('کلید: ', sel);
  return wrap;
}

function avatarGrid(selected, onPick) {
  const g = mk('div', 'avgrid');
  for (const a of pf.avatars) {
    const img = mk('img');
    img.src = avatarSrc(a);
    img.alt = '';
    if (a === selected) img.classList.add('sel');
    img.addEventListener('click', () => {
      g.querySelectorAll('img').forEach((x) => x.classList.toggle('sel', x === img));
      const o = g.querySelector('.avpick');
      if (o) o.classList.remove('sel');
      onPick(a);
    });
    g.appendChild(img);
  }
  // v20: a picture from the computer
  const own = mk('button', 'avpick', '+');
  own.type = 'button';
  own.title = 'انتخاب عکس از کامپیوتر…';
  if (selected && String(selected).startsWith('data:')) {
    own.textContent = '';
    own.classList.add('sel');
    own.style.backgroundImage = `url(${selected})`;
  }
  own.addEventListener('click', async () => {
    const icon = await bapi.apPickIcon();
    if (!icon) return;
    g.querySelectorAll('img').forEach((x) => x.classList.remove('sel'));
    own.textContent = '';
    own.classList.add('sel');
    own.style.backgroundImage = `url(${icon})`;
    onPick(icon);
  });
  g.appendChild(own);
  return g;
}

function renderProfiles() {
  const list = $('#pfList');
  list.textContent = '';
  // the general space: always there, uses the browser's own session, cannot be deleted
  const g = mk('div', 'pfrow');
  const gt = mk('div', 'top');
  const gi = mk('img', 'av');
  gi.src = '../icon-round.png';
  gi.alt = '';
  gt.append(gi, mk('strong', null, 'عمومی'), mk('span', 'count', 'پیش‌فرض'));
  gt.append(fkeySelect(pf.generalFkey, async (k) => { await bapi.pfSaveProfile({ id: 'general', fkey: k }); flash($('#pfStatus'), true, 'کلید ذخیره شد'); loadProfiles(); }));
  g.appendChild(gt);
  list.appendChild(g);
  if (!pf.profiles.length) list.appendChild(mk('p', 'hint', 'هنوز فضای دیگری نساخته‌ای. با دکمهٔ «+ فضای جدید» بالای صفحه یکی بساز.'));
  for (const p of pf.profiles) {
    const row = mk('div', 'pfrow');
    const top = mk('div', 'top');
    const av = mk('img', 'av');
    av.src = avatarSrc(p.avatar);
    av.alt = '';
    av.title = 'تغییر عکس';
    const name = mk('input');
    name.type = 'text';
    name.maxLength = 30;
    name.value = p.name;
    name.addEventListener('change', async () => {
      await bapi.pfSaveProfile({ id: p.id, name: name.value });
      flash($('#pfStatus'), true, 'نام ذخیره شد');
      loadProfiles();
    });
    const count = mk('span', 'count', p.tabs ? `${p.tabs} تب باز` : '');
    const del = ibtn('trash', 'حذف', 'danger');
    del.type = 'button';
    del.addEventListener('click', async () => {
      if (!confirm(`فضای «${p.name}» و همهٔ لاگین‌ها و داده‌هایش حذف شود؟`)) return;
      const r = await bapi.pfDeleteProfile(p.id);
      flash($('#pfStatus'), r.ok, r.ok ? 'حذف شد' : r.error);
      loadProfiles();
    });
    top.append(av, name, count, fkeySelect(p.fkey, async (k) => { await bapi.pfSaveProfile({ id: p.id, fkey: k }); flash($('#pfStatus'), true, 'کلید ذخیره شد'); loadProfiles(); }), del);
    row.appendChild(top);


    let grid = null;
    av.addEventListener('click', () => {
      if (grid) { grid.remove(); grid = null; return; }
      grid = avatarGrid(p.avatar, async (a) => {
        await bapi.pfSaveProfile({ id: p.id, avatar: a });
        loadProfiles();
      });
      row.appendChild(grid);
    });
    list.appendChild(row);
  }
}

$('#addPf').addEventListener('click', () => {
  let av = (pf.avatars || [])[(pf.profiles || []).length % Math.max(1, (pf.avatars || []).length)];
  const name = Object.assign(mk('input'), { type: 'text', maxLength: 30, placeholder: 'نام فضا (مثلاً مدیریت، ادمین، کاربر)' });
  openModal('فضای جدید', () => [mfield('نام فضا', name), mfield('عکس', avatarGrid(av, (a) => { av = a; }))], {
    submitText: 'ساخت فضا',
    onSubmit: async () => {
      const p = await bapi.pfSaveProfile({ name: name.value, avatar: av });
      if (!p) return { ok: false, error: 'ساخته نشد' };
      flash($('#pfStatus'), true, 'فضا ساخته شد');
      loadProfiles();
      return { ok: true };
    }
  });
});


// ------------------------------------------------------------ local servers
let servers = [];
let draft = null;

async function loadServers() {
  servers = await bapi.svList();
  renderServers();
}

function renderServers() {
  const list = $('#svList');
  list.textContent = '';
  const items = servers;
  if (!items.length) list.appendChild(mk('p', 'hint', 'هنوز سروری تعریف نشده. با «+ سرور جدید» بالای صفحه شروع کن.'));
  for (const sv of items) list.appendChild(serverCard(sv));
}

function field(label, input) {
  const l = mk('label');
  l.append(label, input);
  return l;
}

function serverCard(sv, opts) {
  const card = mk('div', 'sv');
  const type = mk('select');
  type.innerHTML = '<option value="static">سایت ثابت (پوشهٔ HTML)</option><option value="command">اجرای دستور (start.bat / node server.js)</option>';
  type.value = sv.type === 'command' ? 'command' : 'static';
  const name = mk('input'); name.type = 'text'; name.value = sv.name || ''; name.placeholder = 'مثلاً پلیر';
  const host = mk('input'); host.type = 'text'; host.value = sv.host || '127.0.0.1'; host.dir = 'ltr';
  const port = mk('input'); port.type = 'number'; port.min = 1; port.max = 65535; port.value = sv.port || ''; port.dir = 'ltr';
  const root = mk('input'); root.type = 'text'; root.value = sv.root || ''; root.dir = 'ltr'; root.placeholder = 'D:\\sites\\hadiplayer';
  const pick = mk('button', '', 'انتخاب…'); pick.type = 'button';
  pick.addEventListener('click', async () => { const p = await bapi.svPickFolder(); if (p) root.value = p; });
  const folder = mk('div', 'folder'); folder.append(root, pick);
  const cmd = mk('input'); cmd.type = 'text'; cmd.value = sv.command || ''; cmd.dir = 'ltr'; cmd.placeholder = 'start.bat   یا   node server.js';
  const auto = mk('input'); auto.type = 'checkbox'; auto.checked = sv.autostart !== false;
  const autoLabel = mk('label', 'check'); autoLabel.append(auto, ' اجرای خودکار با باز شدن مرورگر');

  const rootLabel = mk('span'); // label text changes with the type
  const cmdField = field('دستور اجرا (داخل همان پوشه اجرا می‌شود)', cmd);
  const grid = mk('div', 'grid');
  const rootField = field(rootLabel, folder);
  grid.append(field('نوع', type), field('نام', name), field('آدرس IP', host), field('پورت', port), rootField, cmdField);
  if (sv.builtin) {
    // an app that ships with HadiBrowser (HadiPlayer): the folder and type are fixed, the port can change
    type.disabled = true;
    name.disabled = true;
    root.readOnly = true;
    pick.hidden = true;
  }
  const sync = () => {
    const isCmd = type.value === 'command';
    rootLabel.textContent = isCmd ? 'پوشهٔ برنامه' : 'پوشهٔ سایت';
    cmdField.hidden = !isCmd;
  };
  type.addEventListener('change', sync);
  sync();

  const state = mk('span', 'state');
  const on = sv.ready || sv.running;
  const dot = mk('span', 'dot' + (on ? ' on' : sv.error ? ' err' : ''));
  state.append(dot);
  if (on) {
    state.append(sv.type === 'command' && !sv.running ? 'در حال اجرا (بیرون از مرورگر) ' : 'در حال اجرا ', mk('span', 'url', `http://${sv.host}:${sv.port}/`));
  } else if (sv.error) state.append(sv.error);
  else state.append(sv.id ? 'متوقف' : 'ذخیره نشده');

  const save = mk('button', 'primary', 'ذخیره'); save.type = 'button';
  save.addEventListener('click', async () => {
    const r = await bapi.svSave({
      id: sv.id, type: type.value, name: name.value, host: host.value, port: port.value,
      root: root.value, command: cmd.value, autostart: auto.checked
    });
    if (!r.ok) { state.textContent = ''; state.className = 'state bad'; state.append(r.error); return; }
    if (!sv.id) { draft = null; if (opts && opts.done) opts.done(); }
    loadServers();
  });
  const foot = mk('div', 'foot');
  foot.append(state, autoLabel, save);

  const logBox = mk('pre', 'log');
  logBox.hidden = true;
  if (sv.id) {
    const toggle = ibtn(sv.running ? 'stop' : 'play', sv.running ? 'توقف' : 'شروع'); toggle.type = 'button';
    toggle.addEventListener('click', async () => { await bapi.svToggle(sv.id, !sv.running); setTimeout(loadServers, 400); });
    const open = ibtn('open', 'باز کردن'); open.type = 'button';
    open.addEventListener('click', async () => { await bapi.svOpen(sv.id); loadServers(); });
    const del = ibtn('trash', 'حذف', 'danger'); del.type = 'button';
    del.addEventListener('click', async () => {
      if (!confirm('این سرور حذف شود؟ (فایل‌های برنامه پاک نمی‌شوند)')) return;
      await bapi.svDelete(sv.id);
      loadServers();
    });
    if (sv.builtin) {
      const folderBtn = mk('button', '', 'باز کردن پوشه'); folderBtn.type = 'button';
      folderBtn.addEventListener('click', () => bapi.svOpenFolder(sv.id));
      foot.append(toggle, open, folderBtn, mk('span', 'muted', 'برنامهٔ داخلی'));
    } else {
      foot.append(toggle, open, del);
    }
    if (sv.type === 'command') {
      const log = mk('button', '', 'لاگ'); log.type = 'button';
      log.addEventListener('click', async () => {
        logBox.hidden = !logBox.hidden;
        if (!logBox.hidden) logBox.textContent = (await bapi.svLog(sv.id)) || '(خروجی‌ای ثبت نشده)';
      });
      foot.append(log);
    }
  } else {
    const cancel = mk('button', '', 'انصراف'); cancel.type = 'button';
    cancel.addEventListener('click', () => { draft = null; if (opts && opts.cancel) opts.cancel(); else renderServers(); });
    foot.append(cancel);
  }
  card.append(grid, foot, logBox);
  return card;
}

$('#svAdd').addEventListener('click', () => {
  draft = { id: null, type: 'static', name: '', host: '127.0.0.1', port: '', root: '', command: '', autostart: true };
  openModal('سرور جدید', (close) => [serverCard(draft, { done: close, cancel: close })], { wide: true });
});

// ------------------------------------------------------------ default browser (Windows, v54)
async function loadDefaultBrowser() {
  const st = await bapi.defStatus();
  const g = $('#defGroup');
  if (!st || !st.supported) { g.hidden = true; return; }
  g.hidden = false;
  const is = st.http && st.https;
  $('#defTitle').textContent = is ? 'HadiBrowser مرورگر پیش‌فرض است ✓' : 'HadiBrowser مرورگر پیش‌فرض نیست';
  $('#defHint').textContent = is
    ? 'لینک‌هایی که از برنامه‌های دیگر (ایمیل، چت، ...) باز می‌شوند، در HadiBrowser باز می‌شوند.'
    : st.packaged
      ? 'دکمه را بزن؛ صفحهٔ «برنامه‌های پیش‌فرض» ویندوز باز می‌شود. آنجا HadiBrowser را برای HTTP و HTTPS (و در صورت دلخواه فایل‌های HTML) انتخاب کن. ویندوز عمداً اجازه نمی‌دهد برنامه خودش را پیش‌فرض کند.'
      : 'این گزینه فقط در نسخهٔ نصب‌شده (Setup) کار می‌کند، نه با npm start.';
  $('#defBtn').disabled = !st.packaged;
}
$('#defBtn').addEventListener('click', async () => {
  const r = await bapi.defRegister();
  toast(!!(r && r.ok), r && r.ok ? 'HadiBrowser ثبت شد؛ در صفحهٔ ویندوز آن را انتخاب کن' : 'ثبت در ویندوز انجام نشد');
  setTimeout(loadDefaultBrowser, 4000);
});

// ------------------------------------------------------------ history + session / cookies / storage + data folder + backup (v50)
const fmtSize = (n) => {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
};
let overview = null;
const curProfile = () => $('#dataProfile').value || null;
async function loadProfilesForData() {
  const l = await bapi.pfList();
  const sel = $('#dataProfile');
  const keep = sel.value;
  sel.textContent = '';
  const def = mk('option', '', 'پیش‌فرض (بدون پروفایل)'); def.value = '';
  sel.appendChild(def);
  for (const p of l.profiles) { const o = mk('option', '', p.name); o.value = p.id; sel.appendChild(o); }
  sel.value = [...sel.options].some((o) => o.value === keep) ? keep : '';
}
function card(k, v) {
  const d = mk('div', 'card');
  const b = mk('div', 'v', String(v)); b.dir = 'ltr';
  d.append(mk('div', 'k', k), b);
  return d;
}
async function loadData() {
  overview = await bapi.dataOverview(curProfile());
  if (!overview) return;
  const c = $('#cards');
  c.textContent = '';
  c.append(
    card('کل کوکی‌ها', overview.total),
    card('سایت‌ها', overview.domains.length),
    card('کوکی‌های دائمی', overview.persistent),
    card('کوکی‌های نشست', overview.session),
    card('Local Storage', fmtSize(overview.sizes.localStorage)),
    card('Session Storage', fmtSize(overview.sizes.sessionStorage)),
    card('IndexedDB', fmtSize(overview.sizes.indexedDB)),
    card('Service Worker', fmtSize(overview.sizes.serviceWorkers)),
    card('کش', fmtSize(overview.sizes.cache))
  );
  $('#profileDir').textContent = 'پوشهٔ داده: ' + overview.profileDir;
  loadCkSites();
}

// ------------------------------------------------------------ v91.5: manual cookie export, searchable multi-select
// (sites grouped by registrable domain through ck:listSites, so one tick covers all of a site's related cookies)
let ckSiteRows = []; // [{site, count}], for the current profile
const ckSelected = new Set(); // sites the person ticked
async function loadCkSites() {
  ckSelected.clear();
  const r = await bapi.ckListSites(curProfile());
  ckSiteRows = (r && r.ok && r.sites) || [];
  $('#ckSiteSearch').value = '';
  renderCkSiteList('');
  renderCkChips();
}
function renderCkSiteList(q) {
  const box = $('#ckSiteList');
  box.textContent = '';
  if (!ckSiteRows.length) { box.append(mk('p', 'ck-empty', 'این پروفایل هنوز کوکی‌ای ندارد.')); return; }
  const needle = q.trim().toLowerCase();
  const rows = needle ? ckSiteRows.filter((d) => d.site.includes(needle)) : ckSiteRows;
  if (!rows.length) { box.append(mk('p', 'ck-empty', 'سایتی با این نام پیدا نشد.')); return; }
  for (const d of rows) {
    const b = mk('button', 'tg' + (ckSelected.has(d.site) ? ' on' : ''));
    b.type = 'button';
    b.append(document.createTextNode(d.site + ' '), mk('small', '', '(' + d.count + ')'));
    b.addEventListener('click', () => {
      if (ckSelected.has(d.site)) ckSelected.delete(d.site); else ckSelected.add(d.site);
      b.classList.toggle('on');
      renderCkChips();
    });
    box.appendChild(b);
  }
}
function renderCkChips() {
  const box = $('#ckSiteChips');
  box.textContent = '';
  for (const site of ckSelected) {
    const t = mk('span', 'tg on');
    t.append(document.createTextNode(site + ' '));
    const x = mk('button', 'x', '×');
    x.type = 'button';
    x.title = 'برداشتن ' + site;
    x.addEventListener('click', () => { ckSelected.delete(site); renderCkChips(); renderCkSiteList($('#ckSiteSearch').value); });
    t.appendChild(x);
    box.appendChild(t);
  }
}
$('#ckSiteSearch').addEventListener('input', (e) => renderCkSiteList(e.target.value));
$('#ckExport').addEventListener('click', async () => {
  if (!ckSelected.size) return flash($('#ckExportStatus'), false, 'اول حداقل یک سایت را انتخاب کن');
  const r = await bapi.ckExportFile(curProfile(), [...ckSelected]);
  if (r && r.canceled) return;
  flash($('#ckExportStatus'), !!(r && r.ok), r && r.ok ? `ذخیره شد: ${r.count} کوکی (${r.path})` : (r && r.error) || 'ذخیره نشد');
});
async function loadCkImportSpaces() {
  const l = await bapi.pfList();
  const sel = $('#ckImportSpace');
  const keep = sel.value;
  sel.textContent = '';
  const def = mk('option', '', 'پیش‌فرض (بدون پروفایل)'); def.value = '';
  sel.appendChild(def);
  for (const p of l.profiles) { const o = mk('option', '', p.name); o.value = p.id; sel.appendChild(o); }
  sel.value = [...sel.options].some((o) => o.value === keep) ? keep : '';
}
let ckPicked = '';
$('#ckPickImport').addEventListener('click', async () => {
  const p = await bapi.ckPickImport();
  if (!p) return;
  const pv = await bapi.ckImportPreview(p);
  if (!pv || !pv.ok) { $('#ckImportGo').hidden = true; $('#ckImportInfo').textContent = ''; return flash($('#ckImportStatus'), false, (pv && pv.error) || 'خواندن فایل ممکن نشد'); }
  ckPicked = p;
  $('#ckImportGo').hidden = false;
  $('#ckImportInfo').textContent = `فضای مبدأ: ${pv.spaceName || 'پیش‌فرض'} — سایت‌ها: ${pv.sites.join('، ')} — ${pv.count} کوکی` + (pv.date ? ' — ساخته‌شده: ' + new Date(pv.date).toLocaleString('fa-IR-u-ca-persian') : '');
  flash($('#ckImportStatus'), true, 'فایل خوانده شد؛ فضای مقصد را انتخاب کن و «وارد کن» را بزن.');
});
$('#ckImportGo').addEventListener('click', async () => {
  if (!ckPicked) return;
  const r = await bapi.ckImportFile(ckPicked, $('#ckImportSpace').value, $('#ckKeepFresher').checked);
  if (!r || !r.ok) return flash($('#ckImportStatus'), false, (r && r.error) || 'وارد نشد');
  ckPicked = '';
  $('#ckImportGo').hidden = true;
  $('#ckImportInfo').textContent = '';
  const keptMsg = r.kept ? ` — ${r.kept} تا چون ورود فعلی مقصد تازه‌تر بود دست‌نخورده ماند` : '';
  flash($('#ckImportStatus'), true, `وارد شد: ${r.count} کوکی${keptMsg}. سایت‌های انتخاب‌شده در این فضا باید دیگر لاگین باشند.`);
  if (curProfile() === $('#ckImportSpace').value || (!curProfile() && !$('#ckImportSpace').value)) loadData();
});
async function loadHistoryBox() {
  const s = await bapi.getSettings();
  if (!s) return;
  $('#hsOn').checked = !!s.history.enabled;
  $('#hsCount').textContent = `${s.history.count} صفحه در تاریخچه ثبت شده است.`;
}
async function loadDataSize() {
  const el = $('#dataDirSize');
  const parts = $('#dataDirParts');
  el.textContent = '…';
  parts.textContent = '';
  const r = await bapi.dataSize();
  if (!r) { el.textContent = '—'; return; }
  el.textContent = fmtSize(r.total);
  parts.textContent = r.parts.filter((x) => x.size > 0).map((x) => x.name + (x.dir ? '/' : '') + ' — ' + fmtSize(x.size)).join('   |   ');
}
$('#dataDirSizeBtn').addEventListener('click', loadDataSize);
async function loadDataTab() {
  loadHistoryBox();
  loadDataSize();
  $('#dataDirPath').value = (await bapi.dataDir()) || '';
  await loadProfilesForData();
  await loadCkImportSpaces();
  loadData();
}
async function clearKind(kind, question) {
  if (!confirm(question)) return;
  const ok = await bapi.clearData(kind, curProfile());
  flash($('#dataStatus'), ok, ok ? 'انجام شد' : 'انجام نشد');
  loadData();
}
$('#dataProfile').addEventListener('change', loadData);
$('#refresh').addEventListener('click', loadData);
$('#clearCache').addEventListener('click', () => clearKind('cache', 'کش پاک شود؟'));
$('#clearStorage').addEventListener('click', () => clearKind('storage', 'Storage سایت‌ها (Local Storage، IndexedDB و …) پاک شود؟ ممکن است بعضی سایت‌ها اطلاعاتشان را از دست بدهند.'));
$('#clearCookies').addEventListener('click', () => clearKind('cookies', 'همهٔ کوکی‌های این پروفایل پاک شوند؟ از همهٔ سایت‌ها خارج می‌شوی.'));
$('#hsOn').addEventListener('change', async () => {
  const ok = await bapi.saveSettings({ history: { enabled: $('#hsOn').checked } });
  flash(null, ok, ok ? 'ذخیره شد' : 'ذخیره نشد');
  loadHistoryBox();
});
$('#openHistory').addEventListener('click', () => bapi.pgOpen('history'));
document.querySelectorAll('[data-clear]').forEach((b) =>
  b.addEventListener('click', async () => {
    if (!confirm('تاریخچه پاک شود؟')) return;
    await bapi.hsClear(b.dataset.clear);
    loadHistoryBox();
  })
);
$('#dataDirOpen').addEventListener('click', async () => {
  const ok = await bapi.bkOpenFolder();
  flash($('#dataDirStatus'), !!ok, ok ? 'پوشه باز شد' : 'باز نشد');
});
$('#dataDirCopy').addEventListener('click', async () => {
  const v = $('#dataDirPath').value;
  try {
    await navigator.clipboard.writeText(v);
    flash($('#dataDirStatus'), true, 'مسیر کپی شد');
  } catch {
    $('#dataDirPath').select();
    flash($('#dataDirStatus'), false, 'کپی نشد؛ مسیر انتخاب شد، Ctrl+C بزن');
  }
});
// ------------------------------------------------------------ v52: sync between computers
const SY_ACTIONS = { run: 'اجرا', cleanup: 'پاک‌سازی ابر', send: 'ارسال به ابر', receive: 'دریافت از ابر', merge: 'ادغام', reset: 'ریست (جایگزین از ابر)', error: 'خطا' };
const SY_NAMES = { computers: 'فهرست کامپیوترها', speeddial: 'اسپید دیال‌ها', sdpics: 'عکس اسپید دیال‌ها', general: 'تنظیمات عمومی', apps: 'برنامه‌ها', spaces: 'فضاها', passwords: 'رمزها', work: 'مدیریت پروژه‌ها', bookmarks: 'بوکمارک‌ها', permissions: 'مجوز سایت‌ها', blocker: 'مسدودسازی عناصر', vpn: 'سایت‌های VPN', servers: 'سرورهای محلی', cookies: 'کوکی‌ها و ورودها', history: 'تاریخچه', session: 'تب‌های باز', plays: 'آمار پخش پلیر', playerprefs: 'لایک و دیسلایک پلیر' };
const syDate = (t) => (t ? new Date(t).toLocaleString('fa-IR-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
let syPoll = null;
let syBuilt = false;
function stopSyncPoll() { clearInterval(syPoll); syPoll = null; }

let myApp = { v: '', b: '' };
function syRenderComputers(c) {
  const box = $('#syComputers');
  if (!box) return;
  box.textContent = '';
  // one row per computer: an entry with this computer's name (an old id of it) is not another computer; the same name twice = one
  const norm = (n) => String(n || '').trim().toLowerCase();
  const others = new Map();
  for (const x of c.computers || []) {
    const k = norm(x.name) || x.id;
    if (!k || (c.deviceName && k === norm(c.deviceName))) continue;
    const ex = others.get(k);
    if (!ex || (x.seen || 0) > (ex.seen || 0)) others.set(k, x);
  }
  const rows = [{ id: c.deviceId, name: c.deviceName, me: true, seen: 0 }, ...[...others.values()].map((x) => ({ ...x, me: false }))];
  for (const r of rows) {
    const d = mk('div', 'syc' + (r.me ? ' me' : ''));
    const vr = r.me ? { v: myApp.v, b: myApp.b } : { v: r.ver || '', b: r.build || '' };
    d.append(mk('b', '', r.name || r.id), mk('span', 'muted', r.me ? 'این کامپیوتر' : r.seen ? 'آخرین بار دیده شد: ' + syDate(r.seen) : ''));
    if (vr.v) {
      const diff = !r.me && myApp.v && (vr.v !== myApp.v || (vr.b && myApp.b && vr.b !== myApp.b));
      const t = mk('span', 'syver' + (diff ? ' bad' : ''), 'نسخه ' + vr.v + (diff ? (vr.v !== myApp.v ? ' — با این کامپیوتر فرق دارد' : ' — شمارهٔ نسخه یکی است ولی ساختش (' + vr.b + ') فرق دارد') : ''));
      t.title = vr.b ? 'تاریخ ساخت: ' + vr.b : '';
      d.append(t);
    } else if (!r.me) d.append(mk('span', 'syver', 'نسخه: نامشخص'));
    box.append(d);
  }
  if (rows.length === 1) box.append(mk('p', 'hint', 'هنوز کامپیوتر دیگری با این پوشه همگام نشده است.'));
}
// the version column: this computer's program, and (receive / merge / errors) the program that wrote the file; red when they differ
function syVerCell(e) {
  const td = mk('td', 'syver');
  if (!e.ver && !e.rver) { td.textContent = '—'; td.title = 'این خط را نسخهٔ قدیمی‌تر از ۷۳ ثبت کرده'; return td; }
  const diff = !!(e.rver !== undefined && e.ver && (e.rver !== e.ver || (e.rbuild && e.build && e.rbuild !== e.build)));
  const unknown = e.rver === '';
  td.textContent = e.rver !== undefined ? (e.rver ? e.rver : '؟') + ' ← ' + (e.ver || '؟') : (e.ver || '');
  td.title = e.rver !== undefined ? 'نسخهٔ نویسندهٔ فایل ← نسخهٔ این کامپیوتر' + (e.rbuild || e.build ? ' (ساخت: ' + (e.rbuild || '؟') + ' ← ' + (e.build || '؟') + ')' : '') : 'نسخهٔ این کامپیوتر' + (e.build ? ' (ساخت: ' + e.build + ')' : '');
  if (diff || unknown) td.classList.add('bad');
  return td;
}
// v91.1: the name of this computer is chosen (tag select) from the list made in Spaces -> Computers
function syRenderDevTags(c) {
  const box = $('#syDev');
  if (!box) return;
  const names = c.computerNames || [];
  const key = JSON.stringify([names, c.deviceName]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.textContent = '';
  const all = names.includes(c.deviceName) ? names : [c.deviceName, ...names];
  for (const n of all) {
    const b = mk('button', 'tg' + (n === c.deviceName ? ' on' : ''), n);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', n === c.deviceName ? 'true' : 'false');
    b.addEventListener('click', async () => {
      if (n === c.deviceName) return;
      await syPersist({ deviceName: n });
    });
    box.append(b);
  }
}
function syRender(st) {
  const c = st.cfg;
  myApp = (st.view && st.view.app) || myApp;
  syRenderComputers(c);
  $('#syOn').checked = !!c.enabled;
  $('#syMoved').hidden = !c.moved;
  $('#syDir').placeholder = 'مثلاً P:\\ یا C:\\Users\\...\\pCloudDrive';
  if (document.activeElement !== $('#syDir')) $('#syDir').value = c.dir || '';
  syRenderDevTags(c);
  $('#syInt').value = String(c.interval || 10);
  if (![...$('#syInt').options].some((o) => o.value === String(c.interval))) {
    const o = mk('option', '', c.interval + ' دقیقه'); o.value = String(c.interval); $('#syInt').append(o); $('#syInt').value = String(c.interval);
  }
  const v = st.view;
  let msg = '';
  if (v.running) msg = 'در حال همگام‌سازی…';
  else if (!c.enabled) msg = 'خاموش است';
  else if (v.lastError) msg = v.lastError;
  else if (v.lastOk) msg = 'آخرین همگام‌سازی موفق: ' + syDate(v.lastOk);
  else msg = 'هنوز همگام‌سازی نشده است';
  const sEl = $('#syStatus');
  sEl.textContent = msg;
  sEl.className = 'status' + (v.lastError && c.enabled ? ' bad' : '');
  $('#syRun').disabled = !!v.running;
  // the cloud folders that were found
  const cd = $('#syCands');
  cd.textContent = '';
  for (const k of st.candidates) {
    const b = mk('button', '', 'pCloud: ' + k.path);
    b.type = 'button';
    b.dir = 'ltr';
    b.addEventListener('click', async () => { await syPersist({ dir: k.path }); });
    cd.append(b);
  }
  // the parts
  if (!syBuilt) {
    syBuilt = true;
    const box = $('#syCats');
    box.textContent = '';
    for (const k of v.cats) {
      const lab = mk('label', 'check');
      const inp = mk('input');
      inp.type = 'checkbox';
      inp.dataset.cat = k.id;
      inp.addEventListener('change', () => syPersist({ cats: { [k.id]: inp.checked } }));
      const t = mk('span', '', k.label);
      lab.append(inp, t);
      box.append(lab);
    }
  }
  for (const inp of document.querySelectorAll('#syCats input[data-cat]')) inp.checked = c.cats[inp.dataset.cat] !== false;
  // the history
  const body = $('#syLog');
  body.textContent = '';
  const showRuns = $('#syShowRuns').checked;
  const rows = v.log.filter((e) => showRuns || e.action !== 'run').slice(0, 120);
  $('#syLogEmpty').hidden = rows.length > 0;
  for (const e of rows) {
    const tr = mk('tr', 'sy-' + e.action);
    tr.append(mk('td', '', syDate(e.t)), mk('td', '', SY_NAMES[e.cat] || e.cat || '—'), mk('td', '', SY_ACTIONS[e.action] || e.action),
      mk('td', '', e.count !== undefined && e.count !== null ? String(e.count) : ''), mk('td', '', e.device || ''), syVerCell(e), mk('td', '', e.note || ''));
    body.append(tr);
  }
}
async function syRefresh() {
  const st = await bapi.syState();
  if (st) syRender(st);
  return st;
}
async function syPersist(d) {
  const r = await bapi.sySave(d);
  if (r && r.ok === false) { toast(false, r.error || 'ذخیره نشد'); await syRefresh(); return r; }
  await syRefresh();
  return r;
}
const CA_NAMES = { pcloud: 'pCloud Drive' };
let caBusy = false;
async function caRefresh() {
  const box = $('#caRows');
  if (!box || caBusy || box.contains(document.activeElement)) return;
  const st = await bapi.caState();
  if (!st || !st.pcloud) return;
  const k = 'pcloud';
  const a = st[k];
  box.textContent = '';
  const stat = mk('div', 'stat');
  stat.append(mk('span', 'dot ' + (a.running ? 'ok' : a.found ? 'wait' : 'bad')), mk('span', '', CA_NAMES[k] + ': ' + (!a.found ? 'پیدا نشد' : a.running ? 'در حال اجرا' : 'بسته است')));
  const run = mk('button', 'sm', 'اجرا'); run.type = 'button';
  run.addEventListener('click', async () => {
    caBusy = true;
    const r = await bapi.caLaunch(k);
    caBusy = false;
    if (r && r.ok) toast(true, r.already ? CA_NAMES[k] + ' از قبل باز است' : CA_NAMES[k] + ' اجرا شد');
    else toast(false, (r && r.error) || 'اجرا نشد');
    caRefresh();
  });
  const head = mk('div', 'spread'); head.append(stat, run);
  const lab = mk('label', 'check');
  const inp = mk('input'); inp.type = 'checkbox'; inp.checked = !!a.auto;
  inp.addEventListener('change', () => bapi.caSave(k, { auto: inp.checked }));
  lab.append(inp, mk('span', '', 'اگر بسته بود، با باز شدن مرورگر (و هر وقت همگام‌سازی به پوشه‌اش نیاز دارد) خودکار اجرا شود'));
  const exe = mk('input'); exe.type = 'text'; exe.dir = 'ltr'; exe.spellcheck = false;
  exe.placeholder = 'مسیر pCloud.exe (خودکار پیدا می‌شود)';
  exe.value = a.chosen || a.exe || '';
  exe.addEventListener('change', async () => { await bapi.caSave(k, { exe: exe.value }); caRefresh(); });
  const pick = mk('button', 'sm', 'انتخاب برنامه…'); pick.type = 'button';
  pick.addEventListener('click', async () => {
    const p = await bapi.caPickExe(k);
    if (p) { await bapi.caSave(k, { exe: p }); caRefresh(); }
  });
  const adv = mk('details', 'adv');
  const row = mk('div', 'kvrow'); row.append(exe, pick);
  adv.append(mk('summary', '', 'پیشرفته: مسیر برنامه'), row);
  box.append(head, lab, adv);
}
// v57: the password of the sync
let spBusy = false;
function spSecretDialog(key) {
  const m = mk('div', '');
  m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);display:grid;place-items:center;z-index:99;padding:14px';
  const card = mk('div', 'box');
  card.style.cssText = 'max-width:460px;width:100%';
  const box = mk('div', '', key);
  box.dir = 'ltr';
  box.style.cssText = 'font:600 15px Consolas,monospace;letter-spacing:.5px;padding:12px;border:1px dashed var(--acc,#2f6fed);border-radius:10px;text-align:center;user-select:all;margin:10px 0';
  const ok = mk('input'); ok.type = 'checkbox';
  const done = mk('button', '', 'ادامه'); done.type = 'button'; done.disabled = true;
  ok.addEventListener('change', () => { done.disabled = !ok.checked; });
  done.addEventListener('click', () => m.remove());
  const cp = mk('button', '', 'کپی'); cp.type = 'button';
  cp.addEventListener('click', async () => { try { await navigator.clipboard.writeText(key); toast(true, 'کپی شد'); } catch { toast(false, 'کپی نشد؛ دستی بنویس'); } });
  const lab = mk('label', 'check'); lab.append(ok, mk('span', '', 'Secret Key را جای امن ذخیره کردم'));
  card.append(mk('h3', '', 'Secret Key همگام‌سازی'),
    mk('p', 'hint', 'این کلید با پسورد ترکیب می‌شود. روی هر کامپیوتر دیگر یک بار پسورد و این کلید را می‌زنی و بعد دیگر چیزی نمی‌پرسد. آن را در مدیر رمز یا روی کاغذ هم نگه دار؛ اگر پسورد و کلید هر دو گم شوند، اطلاعات همگام‌شده و فایل‌های Hadi Drive برای همیشه از دست می‌روند. (روی همین کامپیوتر بعداً هم با «نمایش Secret Key» دیده می‌شود.)'),
    box, cp, mk('p', 'hint warn', 'بدون آن، کامپیوتر دیگری نمی‌تواند وصل شود.'), lab, done);
  m.append(card);
  document.body.append(m);
}
async function spRefresh() {
  const box = $('#spRow');
  if (!box || spBusy || box.contains(document.activeElement)) return;
  const st = await bapi.syState();
  if (!st) return;
  const pr = (st.view && st.view.protection) || { mode: 'legacy' };
  box.textContent = '';
  const inp = (ph) => { const i = mk('input'); i.type = 'password'; i.placeholder = ph; i.autocomplete = 'off'; return i; };
  const go = (btn, fn) => btn.addEventListener('click', async () => {
    spBusy = true; btn.disabled = true;
    try { await fn(); } finally { spBusy = false; btn.disabled = false; }
    spRefresh();
  });
  const stat = (cls, text) => { const d = mk('div', 'stat'); d.append(mk('span', 'dot ' + cls), mk('span', '', text)); return d; };
  const joinForm = (needKey, label) => {
    const pw = inp('پسورد');
    const sk = mk('input'); sk.type = 'text'; sk.dir = 'ltr'; sk.placeholder = 'Secret Key'; sk.autocomplete = 'off'; sk.spellcheck = false;
    const b = mk('button', '', label); b.type = 'button';
    const f = mk('div', 'kvrow'); f.append(pw);
    if (needKey) f.append(sk);
    f.append(b);
    go(b, async () => {
      const r = await bapi.syProtJoin({ password: pw.value, secretKey: needKey ? sk.value : '' });
      if (!r.ok) return toast(false, r.error || 'انجام نشد');
      toast(true, 'ذخیره شد؛ از این به بعد چیزی نمی‌پرسد');
    });
    return f;
  };
  if (pr.mode === 'legacy') {
    box.append(stat('wait', 'هنوز رمزی ساخته نشده'));
    box.append(mk('p', 'hint', 'فقط روی اولین کامپیوتر: یک پسورد بلند بنویس (حداقل ۱۲ حرف؛ یک جمله بهتر از یک کلمه است). برنامه یک Secret Key هم می‌سازد و یک بار نشان می‌دهد. روی کامپیوترهای دیگر همین پسورد و Secret Key را یک بار می‌زنی. این دو، هم همگام‌سازی و هم Hadi Drive را باز می‌کنند.'));
    if (!(st.cfg && st.cfg.dir)) box.append(mk('p', 'hint warn', 'اول پوشهٔ pCloud را در بخش بالا انتخاب کن.'));
    const pw = inp('پسورد'); const pw2 = inp('تکرار پسورد');
    const b = mk('button', '', 'ساخت رمز'); b.type = 'button';
    const f = mk('div', 'kvrow'); f.append(pw, pw2, b);
    go(b, async () => {
      if (pw.value !== pw2.value) return toast(false, 'تکرار پسورد با پسورد یکی نیست');
      const r = await bapi.syProtSet({ password: pw.value, useSecretKey: true });
      if (!r.ok) return toast(false, r.error || 'انجام نشد');
      toast(true, 'رمز ساخته و روی این کامپیوتر ذخیره شد');
      if (r.secretKey) spSecretDialog(r.secretKey);
    });
    box.append(f);
  } else if (pr.mode === 'protected') {
    box.append(stat(st.master ? 'ok' : 'wait', st.master ? 'فعال است؛ روی این کامپیوتر ذخیره شده' : 'همگام‌سازی باز است، ولی پسورد و Secret Key روی این کامپیوتر ذخیره نشده'));
    if (st.master) {
      box.append(mk('p', 'hint', 'همگام‌سازی و Hadi Drive هر بار خودکار باز می‌شوند؛ دوباره نمی‌پرسد.'));
      const act = mk('div', 'btns');
      const show = mk('button', 'sm', 'نمایش Secret Key'); show.type = 'button';
      go(show, async () => { const r = await bapi.syMasterShow(); if (r && r.secretKey) spSecretDialog(r.secretKey); else toast(false, 'Secret Key ذخیره نشده است'); });
      const fg = mk('button', 'sm danger', 'فراموش کردن رمز روی این کامپیوتر'); fg.type = 'button';
      go(fg, async () => {
        if (!confirm('پسورد و Secret Key از این کامپیوتر پاک شوند؟ بعد از آن باید دوباره بزنی تا همگام‌سازی و Hadi Drive کار کنند.')) return;
        await bapi.syProtForget();
        toast(true, 'پاک شد');
      });
      act.append(show, fg);
      box.append(act);
    } else {
      box.append(mk('p', 'hint', 'یک بار پسورد و Secret Key را بزن تا ذخیره شود و Hadi Drive هم بدون پرسیدن باز شود.'));
      box.append(joinForm(pr.secretKey !== false, 'ذخیره'));
    }
  } else if (pr.mode === 'locked') {
    const why = { 'needs-password': 'این کامپیوتر هنوز پسورد و Secret Key را نمی‌داند. یک بار بزن؛ ذخیره می‌شود و دیگر نمی‌پرسد.', 'key-changed': 'رمز در کامپیوتر دیگری عوض شده؛ پسورد (و Secret Key) جدید را بزن.', 'key-missing': 'فایل key.json در پوشهٔ همگام‌سازی نیست (حذف شده یا pCloud هنوز آن را نیاورده). برای امنیت چیزی ارسال نمی‌شود.' }[pr.reason] || 'قفل است.';
    box.append(stat('bad', 'قفل'), mk('p', 'hint', why));
    if (pr.reason !== 'key-missing') box.append(joinForm(pr.secretKey !== false, 'وصل شدن'));
  } else {
    box.append(stat('bad', 'خطا'), mk('p', 'hint', pr.reason || ''));
  }
}
// v56/v58: Hadi Drive engine (HadiDrive.exe) status and settings
let drBusy = false;
const DR_STATES = { running: 'در حال اجرا', starting: 'در حال اجرا شدن…', stopped: 'بسته است', error: 'خطا' };
async function drRefresh() {
  const box = $('#drRow');
  if (!box || drBusy || box.contains(document.activeElement)) return;
  const st = await bapi.drState();
  if (!st) return;
  const s = st.status;
  box.textContent = '';
  // the state and the buttons
  const stat = mk('div', 'stat');
  stat.append(mk('span', 'dot ' + (s.state === 'running' ? 'ok' : s.state === 'error' ? 'bad' : 'wait')),
    mk('span', '', 'موتور: ' + (DR_STATES[s.state] || s.state) + (s.state === 'running' && s.busy ? ' — انتقال در جریان' : '')));
  const mkBtn = (label, action, msg) => {
    const b = mk('button', 'sm', label); b.type = 'button';
    b.addEventListener('click', async () => {
      drBusy = true; b.disabled = true;
      const r = await bapi.drAction(action);
      drBusy = false; b.disabled = false;
      if (r && r.ok === false) toast(false, r.error || 'انجام نشد'); else if (msg) toast(true, msg);
      drRefresh();
    });
    return b;
  };
  const btns = mk('div', 'btns');
  btns.append(mkBtn('اجرا', 'start', 'موتور آماده است'), mkBtn('اجرای دوباره', 'restart', 'موتور دوباره اجرا شد'), mkBtn('توقف', 'stop', 'موتور بسته شد'), mkBtn('لاگ', 'log'));
  const head = mk('div', 'spread'); head.append(stat, btns);
  box.append(head);
  if (s.error || s.hint) box.append(mk('p', 'hint warn', (s.error || '') + (s.error && s.hint ? ' — ' : '') + (s.hint || '')));
  // options
  const lab = mk('label', 'check');
  const inp = mk('input'); inp.type = 'checkbox'; inp.checked = !!st.cfg.auto;
  inp.addEventListener('change', () => bapi.drSave({ auto: inp.checked }));
  lab.append(inp, mk('span', '', 'همراه با باز شدن مرورگر اجرا شود (وگرنه با باز کردن آیکون آبی)'));
  box.append(lab);
  const prx = mk('input'); prx.type = 'text'; prx.dir = 'ltr'; prx.spellcheck = false;
  prx.placeholder = 'auto | off | socks5://127.0.0.1:10808';
  prx.value = st.cfg.proxy || 'auto';
  prx.addEventListener('change', async () => { await bapi.drSave({ proxy: prx.value }); toast(true, 'با اجرای بعدی موتور اعمال می‌شود'); });
  const prow = mk('div', 'kvrow');
  prow.append(mk('span', 'lbl', 'پروکسی تلگرام'), prx);
  box.append(prow, mk('p', 'hint', 'auto = همان پروکسی SOCKS خود مرورگر؛ off = بدون پروکسی.'));
  // the password: the one of this computer
  box.append(mk('p', 'hint ' + (st.cfg.master ? '' : 'warn'), st.cfg.master ? 'رمز: همان پسورد و Secret Key این کامپیوتر (بالا) است؛ درایو بدون پرسیدن باز می‌شود.' : 'رمز اصلی این کامپیوتر هنوز تنظیم نشده؛ در «رمز و Secret Key» بالا بزن تا درایو هم خودکار باز شود.'));
  // advanced: the program file
  const exe = mk('input'); exe.type = 'text'; exe.dir = 'ltr'; exe.spellcheck = false;
  exe.placeholder = s.exe ? s.exe : 'HadiDrive.exe پیدا نشد؛ مسیرش را انتخاب کن';
  exe.value = st.cfg.exe || '';
  exe.addEventListener('change', async () => { await bapi.drSave({ exe: exe.value }); drRefresh(); });
  const pick = mk('button', 'sm', 'انتخاب برنامه…'); pick.type = 'button';
  pick.addEventListener('click', async () => { const p = await bapi.drPickExe(); if (p) { await bapi.drSave({ exe: p }); drRefresh(); } });
  const erow = mk('div', 'kvrow'); erow.append(exe, pick);
  const adv = mk('details', 'adv');
  const cur = mk('p', 'hint', s.exe ? 'برنامهٔ در حال استفاده: ' + s.exe + (s.exeKind === 'node' ? ' (حالت توسعه با Node)' : '') : '');
  cur.dir = 'auto';
  adv.append(mk('summary', '', 'پیشرفته: مسیر HadiDrive.exe'), erow, cur);
  box.append(adv);
}
async function loadSync() {
  caRefresh();
  drRefresh();
  spRefresh();
  await syRefresh();
  stopSyncPoll();
  syPoll = setInterval(() => { if (!$('#tab-sync').hidden) { syRefresh(); caRefresh(); drRefresh(); spRefresh(); } }, 3000);
}
$('#syOn').addEventListener('change', async () => {
  const on = $('#syOn').checked;
  const r = await syPersist({ enabled: on, dir: $('#syDir').value });
  if (on && r && r.ok) toast(true, 'همگام‌سازی روشن شد');
});
$('#syDir').addEventListener('change', () => syPersist({ dir: $('#syDir').value }));
$('#syGoComputers').addEventListener('click', (e) => { e.preventDefault(); const b = document.querySelector('#nav button[data-tab="profiles"]'); if (b) b.click(); });
$('#syResetSeen').addEventListener('click', async () => { await bapi.syResetSeen(); toast(true, 'انجام شد'); });
$('#syInt').addEventListener('change', () => syPersist({ interval: $('#syInt').value }));
$('#syPick').addEventListener('click', async () => {
  const p = await bapi.syPickDir();
  if (p) await syPersist({ dir: p });
});
$('#syRun').addEventListener('click', async () => {
  if (!$('#syOn').checked) { toast(false, 'اول همگام‌سازی را روشن کن'); return; }
  $('#syRun').disabled = true;
  const r = await bapi.syRun();
  if (r && r.view) { const st = await bapi.syState(); if (st) syRender(st); }
  const x = r && r.result;
  if (x && x.ok) toast(true, 'همگام‌سازی انجام شد');
  else if (x && x.busy) toast(false, 'همگام‌سازی در حال انجام است');
  else toast(false, (x && x.error) || 'بعضی بخش‌ها همگام نشدند؛ تاریخچه را ببین');
  $('#syRun').disabled = false;
});
$('#syClear').addEventListener('click', async () => { await bapi.syClearLog(); await syRefresh(); });
$('#syShowRuns').addEventListener('change', () => syRefresh());
// v91: the report of the sync (to send), and the clean-up of the folder
let syRepText = '';
async function syRepBuild() {
  flash($('#syRepStatus'), true, 'در حال ساخت…');
  const r = await bapi.syReport();
  if (!r || !r.ok) { flash($('#syRepStatus'), false, (r && r.error) || 'ساخته نشد'); return false; }
  syRepText = r.text;
  const box = $('#syRepBox');
  box.textContent = syRepText;
  box.hidden = false;
  flash($('#syRepStatus'), true, 'ساخته شد (' + syRepText.split('\n').length + ' خط)');
  return true;
}
$('#syRepMake').addEventListener('click', syRepBuild);
$('#syRepCopy').addEventListener('click', async () => {
  if (!syRepText && !(await syRepBuild())) return;
  try { await navigator.clipboard.writeText(syRepText); flash($('#syRepStatus'), true, 'کپی شد'); } catch { flash($('#syRepStatus'), false, 'کپی نشد؛ متن را دستی انتخاب کن یا فایل ذخیره کن'); }
});
$('#syRepSave').addEventListener('click', async () => {
  if (!(await syRepBuild())) return;
  const r = await bapi.syReportSave(syRepText);
  if (r && r.ok) flash($('#syRepStatus'), true, 'ذخیره شد: ' + r.path);
  else if (!r || !r.canceled) flash($('#syRepStatus'), false, (r && r.error) || 'ذخیره نشد');
});
$('#syRepOpen').addEventListener('click', () => bapi.logOpenDir());
$('#syClean').addEventListener('click', async () => {
  $('#syClean').disabled = true;
  const r = await bapi.syCleanup();
  $('#syClean').disabled = false;
  if (!r || !r.ok) { flash($('#syCleanStatus'), false, (r && r.error) || 'انجام نشد'); return; }
  if (r.skipped) flash($('#syCleanStatus'), false, r.skipped);
  else flash($('#syCleanStatus'), true, r.removed.length ? r.removed.length + ' فایل اضافه پاک شد' : 'فایل اضافه‌ای نبود');
  await syRefresh();
});


// ------------------------------------------------------------ v66: storage / cache management (like Telegram's "Storage usage")
const ST_CATS = [['photos', 'عکس‌ها', '#4f8cff'], ['videos', 'ویدئوها', '#e0558a'], ['music', 'موسیقی', '#f2a33a'], ['files', 'فایل‌ها', '#3ecf8e'], ['other', 'سایر (تکه‌های بی‌صاحب)', '#9aa4b8']];
const ST_LIMITS = [[1, '۱ گیگابایت'], [5, '۵ گیگابایت'], [10, '۱۰ گیگابایت'], [20, '۲۰ گیگابایت'], [50, '۵۰ گیگابایت'], [0, 'بدون محدودیت']];
const ST_KEEP = [[3, '۳ روز'], [7, '۱ هفته'], [30, '۱ ماه'], [0, 'همیشه']];
const ST_UNLIMITED = 1e14;
const stFa = new Intl.NumberFormat('fa-IR');
const stSize = (n) => {
  n = Number(n) || 0;
  if (n < 1024) return stFa.format(n) + ' B';
  if (n < 1048576) return stFa.format(+(n / 1024).toFixed(1)) + ' KB';
  if (n < 1073741824) return stFa.format(+(n / 1048576).toFixed(1)) + ' MB';
  return stFa.format(+(n / 1073741824).toFixed(2)) + ' GB';
};
let stBusy = false;
let stSel = new Set(['photos', 'videos', 'music', 'files', 'other']);
async function loadStorage() {
  const box = $('#stBody');
  if (!box || stBusy) return;
  const r = await bapi.drCache('info');
  box.textContent = '';
  if (!r || !r.ok || !r.info) {
    const why = r && r.locked ? 'درایو قفل است. اول «رمز و Secret Key» را در همگام‌سازی بزن یا Hadi Drive را باز کن.' : ((r && r.error) || 'موتور Hadi Drive اجرا نیست.') + ' از همگام‌سازی ← Hadi Drive «اجرا» را بزن.';
    box.append(mk('p', 'hint warn', why));
    const b = mk('button', 'sm', 'دوباره بخوان'); b.type = 'button'; b.addEventListener('click', loadStorage);
    box.append(b);
    return;
  }
  stRender(box, r.info);
}
function stRender(box, c) {
  const total = ST_CATS.reduce((a, [k]) => a + (c.cats[k] ? c.cats[k].bytes : 0), 0);
  // the big number + the coloured bar
  box.append(mk('div', 'st-total', stSize(total)), mk('p', 'hint', total ? 'کش موقت روی این کامپیوتر (رمزشده)' : 'کش خالی است.'));
  const bar = mk('div', 'st-bar');
  for (const [k, , col] of ST_CATS) {
    const v = c.cats[k] ? c.cats[k].bytes : 0;
    if (!v || !total) continue;
    const seg = mk('span'); seg.style.width = (v / total * 100) + '%'; seg.style.background = col; bar.append(seg);
  }
  box.append(bar);
  // the kinds, each with a checkbox
  const list = mk('div', 'st-list');
  for (const [k, name, col] of ST_CATS) {
    const v = c.cats[k] ? c.cats[k].bytes : 0;
    const row = mk('label', 'st-row');
    const cb = mk('input'); cb.type = 'checkbox'; cb.checked = stSel.has(k) && v > 0; cb.disabled = !v;
    cb.addEventListener('change', () => { if (cb.checked) stSel.add(k); else stSel.delete(k); upd(); });
    const dot = mk('i', 'st-dot'); dot.style.background = col;
    row.append(cb, dot, mk('span', 'st-nm', name), mk('span', 'st-sz', stSize(v)));
    list.append(row);
  }
  box.append(list);
  const clr = mk('button', 'danger', 'پاک کردن کش انتخاب‌شده'); clr.type = 'button';
  const chosen = () => ST_CATS.map(([k]) => k).filter((k) => stSel.has(k) && c.cats[k] && c.cats[k].bytes > 0);
  const upd = () => {
    const sum = chosen().reduce((a, k) => a + c.cats[k].bytes, 0);
    clr.disabled = !sum;
    clr.textContent = sum ? 'پاک کردن کش (' + stSize(sum) + ')' : 'پاک کردن کش';
  };
  upd();
  clr.addEventListener('click', async () => {
    const cats = chosen();
    if (!cats.length || !confirm('کش انتخاب‌شده از این کامپیوتر پاک شود؟ فایل‌های درایو (در تلگرام) می‌مانند و دفعهٔ بعد دوباره گرفته می‌شوند. Pinها پاک نمی‌شوند.')) return;
    stBusy = true; clr.disabled = true;
    const r = await bapi.drCache('clear', { cats });
    stBusy = false;
    if (r && r.ok) toast(true, 'کش پاک شد'); else toast(false, (r && r.error) || 'انجام نشد');
    loadStorage();
  });
  box.append(mk('div', 'actions', ''));
  box.lastChild.append(clr);
  if (c.pin && c.pin.files) box.append(mk('p', 'hint', 'Pin‌شده‌ها: ' + stSize(c.pin.bytes) + ' (' + stFa.format(c.pin.files) + ' فایل) — جدا از کش‌اند و با این بخش پاک نمی‌شوند.'));

  // max size (like Telegram's "Maximum cache size")
  const h1 = mk('h3', 'spaced3', 'حداکثر حجم کش'); box.append(h1);
  box.append(mk('p', 'hint', 'وقتی کش پر شود، قدیمی‌ترین استفاده‌شده‌ها پاک می‌شوند. ' + (c.on ? 'اکنون: ' + (c.max >= ST_UNLIMITED ? 'بدون محدودیت' : stSize(c.max)) + '.' : 'کش خاموش است.')));
  const lim = mk('div', 'st-chips');
  const curGB = !c.on ? -1 : c.max >= ST_UNLIMITED ? 0 : Math.round(c.max / 1073741824);
  for (const [gb, label] of ST_LIMITS) {
    const b = mk('button', 'chip' + (curGB === gb ? ' on' : ''), label); b.type = 'button';
    b.addEventListener('click', async () => {
      stBusy = true;
      const r = await bapi.drCache('limit', { max: gb === 0 ? ST_UNLIMITED : gb * 1073741824 });
      stBusy = false;
      if (r && r.ok) toast(true, 'سقف کش عوض شد'); else toast(false, (r && r.error) || 'انجام نشد');
      loadStorage();
    });
    lim.append(b);
  }
  const off = mk('button', 'chip' + (!c.on ? ' on' : ''), 'خاموش'); off.type = 'button';
  off.addEventListener('click', async () => {
    if (!confirm('کش خاموش شود؟ کش فعلی پاک می‌شود و هر بار فایل دوباره از تلگرام گرفته می‌شود (Pinها می‌مانند).')) return;
    stBusy = true; const r = await bapi.drCache('limit', { max: 0 }); stBusy = false;
    if (r && r.ok) toast(true, 'کش خاموش شد'); else toast(false, (r && r.error) || 'انجام نشد');
    loadStorage();
  });
  lim.append(off);
  box.append(lim);

  // keep media (like Telegram's "Keep media")
  box.append(mk('h3', 'spaced3', 'مدت نگه‌داری'));
  const keepNow = Number(c.keepDays) || 0;
  const keepLabel = (ST_KEEP.find(([d]) => d === keepNow) || [0, keepNow ? stFa.format(keepNow) + ' روز' : 'همیشه'])[1];
  box.append(mk('p', 'hint', 'تکه‌ای که این مدت اصلاً باز نشده، خودکار از کش پاک می‌شود (فایل در درایو می‌ماند).'));
  box.append(mk('p', 'st-now', 'اکنون: ' + (keepNow ? keepLabel + ' نگه داشته می‌شود' : 'همیشه نگه داشته می‌شود (پاک شدن خودکار خاموش است)') + '.'));
  const keep = mk('div', 'st-chips');
  const keepList = ST_KEEP.some(([d]) => d === keepNow) ? ST_KEEP : [...ST_KEEP, [keepNow, keepLabel]];
  for (const [d, label] of keepList) {
    const b = mk('button', 'chip' + ((c.keepDays || 0) === d ? ' on' : ''), label); b.type = 'button';
    b.addEventListener('click', async () => {
      stBusy = true; const r = await bapi.drCache('keep', { days: d }); stBusy = false;
      if (r && r.ok) toast(true, 'مدت نگه‌داری ذخیره شد'); else toast(false, (r && r.error) || 'انجام نشد');
      loadStorage();
    });
    keep.append(b);
  }
  box.append(keep);

  // the cache folder
  box.append(mk('h3', 'spaced3', 'پوشهٔ کش'));
  const dir = mk('p', 'hint st-dir', c.dir || ''); dir.dir = 'ltr';
  const open = mk('button', 'sm', 'باز کردن پوشه'); open.type = 'button';
  open.addEventListener('click', async () => { const r = await bapi.drCache('open'); if (!r || !r.ok) toast(false, (r && r.error) || 'باز نشد'); });
  box.append(dir, open);
  box.append(mk('p', 'hint', 'نام و محتوای فایل‌های این پوشه بی‌معنی و رمزشده است (همان قاب‌های AES-256-GCM تلگرام)؛ بدون پسورد و Secret Key خوانده نمی‌شود، پس دستی چیزی را آنجا پاک یا جابه‌جا نکن.'));
}

// ------------------------------------------------------------ permissions
const PERM_ROWS = [
  ['camera', 'دوربین'], ['microphone', 'میکروفون'], ['geolocation', 'موقعیت مکانی'],
  ['notifications', 'اعلان‌ها'], ['clipboard-read', 'خواندن کلیپ‌بورد'], ['openExternal', 'باز کردن برنامهٔ دیگر']
];
async function loadPermissions() {
  const s = await bapi.getSettings();
  const box = $('#permPolicy');
  box.textContent = '';
  for (const [k, label] of PERM_ROWS) {
    const sel = mk('select');
    sel.innerHTML = '<option value="ask">بپرس</option><option value="block">همیشه مسدود</option><option value="allow">همیشه اجازه بده</option>';
    sel.value = (s.permPolicy && s.permPolicy[k]) || 'ask';
    sel.addEventListener('change', async () => {
      const ok = await bapi.saveSettings({ permPolicy: { [k]: sel.value } });
      flash($('#permStatus'), ok, ok ? 'ذخیره شد' : 'ذخیره نشد');
    });
    const l = mk('label');
    l.append(label, sel);
    box.appendChild(l);
  }
  const list = await bapi.pmList();
  const out = $('#permList');
  out.textContent = '';
  if (!list.length) out.appendChild(mk('p', 'hint', 'هنوز پاسخی ذخیره نشده.'));
  for (const p of list) {
    const row = mk('div', 'perm');
    row.append(
      mk('span', 'o', p.origin.replace(/^https?:\/\//, '')),
      mk('span', 'k', p.label + (p.profileName ? ' — ' + p.profileName : '')),
      mk('span', 'd ' + (p.decision === 'allow' ? 'ok' : 'bad'), p.decision === 'allow' ? 'اجازه' : 'مسدود')
    );
    const del = ibtn('trash', 'حذف', 'danger'); del.type = 'button';
    del.addEventListener('click', async () => { await bapi.pmDelete({ profile: p.profile, origin: p.origin, kind: p.kind }); loadPermissions(); });
    row.appendChild(del);
    out.appendChild(row);
  }
}
$('#permExport').addEventListener('click', async () => {
  const r = await bapi.pmExport();
  if (!r || r.canceled) return;
  flash($('#permStatus'), !!r.ok, r.ok ? `${r.count} پاسخ ذخیره شد` : (r.error || 'ذخیره نشد'));
});
$('#permImport').addEventListener('click', async () => {
  const r = await bapi.pmImport();
  if (!r || r.canceled) return;
  if (!r.ok) return flash($('#permStatus'), false, r.error || 'ورود نشد');
  flash($('#permStatus'), true, `${r.added} جدید، ${r.updated} به‌روز` + (r.general ? `، ${r.general} فضای ناموجود → عمومی` : '') + (r.skipped ? `، ${r.skipped} نامعتبر` : ''));
  loadPermissions();
});
$('#permClear').addEventListener('click', async () => {
  if (!confirm('همهٔ پاسخ‌های ذخیره‌شده پاک شوند؟')) return;
  await bapi.pmClear();
  loadPermissions();
});

// ------------------------------------------------------------ proxy servers with username / password
let up = { active: 'v2rayn', servers: [] };
let upDraft = null;

async function loadUpstreams() {
  up = await bapi.upList();
  const sel = $('#activeUp');
  sel.textContent = '';
  const add = (v, t) => { const o = mk('option', '', t); o.value = v; sel.appendChild(o); };
  add('v2rayn', 'V2rayN (برنامهٔ محلی)');
  add('system', 'پروکسی سیستم ویندوز (مثل Chrome؛ پروکسی شرکت)');
  up.servers.forEach((u) => add(u.id, u.name));
  sel.value = [...sel.options].some((o) => o.value === up.active) ? up.active : 'v2rayn';
  renderUpstreams();
}
$('#activeUp').addEventListener('change', async () => {
  const ok = await bapi.upSetActive($('#activeUp').value);
  flash($('#vpnStatus'), ok, ok ? 'پروکسی فعال عوض شد' : 'انجام نشد');
});

function renderUpstreams() {
  const list = $('#upList');
  list.textContent = '';
  const items = up.servers;
  if (!items.length) list.appendChild(mk('p', 'hint', 'هنوز پروکسی‌ای ذخیره نشده.'));
  for (const u of items) list.appendChild(upCard(u));
}

function upCard(u, opts) {
  const card = mk('div', 'sv');
  const name = mk('input'); name.type = 'text'; name.value = u.name || ''; name.placeholder = 'مثلاً پروکسی شرکت';
  const type = mk('select');
  type.innerHTML = '<option value="http">HTTP</option><option value="https">HTTPS</option><option value="socks5">SOCKS5 (بدون رمز)</option>';
  type.value = u.type || 'http';
  const host = mk('input'); host.type = 'text'; host.value = u.host || ''; host.dir = 'ltr'; host.placeholder = 'proxy.example.com';
  const port = mk('input'); port.type = 'number'; port.min = 1; port.max = 65535; port.value = u.port || ''; port.dir = 'ltr';
  const user = mk('input'); user.type = 'text'; user.value = u.user || ''; user.dir = 'ltr'; user.autocomplete = 'off';
  const pass = mk('input'); pass.type = 'password'; pass.autocomplete = 'new-password'; pass.dir = 'ltr';
  pass.placeholder = u.hasPass ? '•••••• (بدون تغییر)' : '';

  const grid = mk('div', 'grid');
  grid.append(field('نام', name), field('نوع', type), field('آدرس سرور', host), field('پورت', port), field('نام کاربری', user), field('رمز', pass));
  const state = mk('span', 'state');
  const save = mk('button', 'primary', 'ذخیره'); save.type = 'button';
  save.addEventListener('click', async () => {
    const r = await bapi.upSave({ id: u.id, name: name.value, type: type.value, host: host.value, port: port.value, user: user.value, password: pass.value });
    if (!r.ok) { state.className = 'state bad'; state.textContent = r.error; return; }
    if (!u.id) { upDraft = null; if (opts && opts.done) opts.done(); }
    loadUpstreams();
  });
  const test = mk('button', '', 'تست اتصال'); test.type = 'button';
  test.addEventListener('click', async () => {
    state.className = 'state';
    state.textContent = 'در حال تست…';
    const ok = await bapi.testProxy(host.value.trim(), port.value);
    state.className = 'state ' + (ok ? 'ok' : 'bad');
    state.textContent = ok ? 'سرور جواب داد' : 'اتصال برقرار نشد';
  });
  const foot = mk('div', 'foot');
  foot.append(state, save, test);
  if (u.id) {
    const use = mk('button', '', up.active === u.id ? 'فعال است' : 'استفاده کن'); use.type = 'button';
    use.disabled = up.active === u.id;
    use.addEventListener('click', async () => { await bapi.upSetActive(u.id); loadUpstreams(); });
    const del = ibtn('trash', 'حذف', 'danger'); del.type = 'button';
    del.addEventListener('click', async () => {
      if (!confirm('این پروکسی حذف شود؟')) return;
      await bapi.upDelete(u.id);
      loadUpstreams();
    });
    foot.append(use, del);
  } else {
    const cancel = mk('button', '', 'انصراف'); cancel.type = 'button';
    cancel.addEventListener('click', () => { upDraft = null; if (opts && opts.cancel) opts.cancel(); else renderUpstreams(); });
    foot.append(cancel);
  }
  card.append(grid, foot);
  return card;
}
$('#upAdd').addEventListener('click', () => {
  upDraft = { id: null, name: '', type: 'http', host: '', port: '', user: '' };
  openModal('پروکسی جدید', (close) => [upCard(upDraft, { done: close, cancel: close })], { wide: true });
});

// (v49) downloads moved to the Downloader app; history, cookies, session and storage settings live on hadibrowser://history

// ------------------------------------------------------------ bookmarks tab
let bmMgr = null;
function loadBookmarksTab() {
  if (bmMgr) bmMgr.reload();
  else bmMgr = initBookmarkManager($('#bmRoot'));
}
$('#bmAddBookmark').addEventListener('click', () => { if (!bmMgr) loadBookmarksTab(); bmMgr && bmMgr.addBookmark(); });
$('#bmAddFolder').addEventListener('click', () => { if (!bmMgr) loadBookmarksTab(); bmMgr && bmMgr.addFolder(); });
$('#bmBarOn').addEventListener('change', () => bapi.saveSettings({ bookmarkBar: $('#bmBarOn').checked }));
$('#netBtnOn').addEventListener('change', () => bapi.saveSettings({ showNetBtn: $('#netBtnOn').checked }));
$('#openBookmarks').addEventListener('click', () => bapi.pgOpen('bookmarks'));

// ------------------------------------------------------------ element blocker tab
async function loadBlocker() {
  const s = await bapi.getSettings();
  if (s) $('#blkOn').checked = !!s.blocker.enabled;
  const list = (await bapi.blkList()) || [];
  const box = $('#blkList');
  box.textContent = '';
  if (!list.length) box.appendChild(mk('p', 'hint', 'هنوز عنصری مسدود نکرده‌ای.'));
  for (const h of list) {
    const card = mk('div', 'blkhost');
    const head = mk('div', 'blkhead');
    head.append(mk('span', 'blkname', h.host), mk('span', 'muted', `${h.rules.length} عنصر`));
    const clr = ibtn('trash', 'حذف همهٔ این سایت', 'danger'); clr.type = 'button';
    clr.addEventListener('click', async () => { await bapi.blkClear(h.host); loadBlocker(); });
    head.appendChild(clr);
    card.appendChild(head);
    for (const r of h.rules) {
      const row = mk('div', 'blkrule');
      const info = mk('div', 'blkinfo');
      info.append(mk('div', 'blknote', r.note || '(بدون توضیح)'), mk('code', 'blksel', r.sel));
      const del = mk('button', '', 'برگرداندن'); del.type = 'button';
      del.addEventListener('click', async () => { await bapi.blkDelete(h.host, r.sel); loadBlocker(); });
      row.append(info, del);
      card.appendChild(row);
    }
    box.appendChild(card);
  }
}
$('#blkOn').addEventListener('change', async () => {
  const ok = await bapi.saveSettings({ blocker: { enabled: $('#blkOn').checked } });
  flash($('#blkStatus'), ok, ok ? 'ذخیره شد؛ صفحه‌های باز بعد از بارگذاری دوباره اثر می‌گیرند' : 'ذخیره نشد');
});
$('#blkClear').addEventListener('click', async () => {
  if (!confirm('همهٔ عنصرهای مسدودشده در همهٔ سایت‌ها برگردانده شوند؟')) return;
  await bapi.blkClear();
  loadBlocker();
});

// ------------------------------------------------------------ log / crash info (about tab)
async function loadLogInfo() {
  const i = await bapi.logInfo();
  if (!i) return;
  const when = i.lastUnclean ? new Date(i.lastUnclean).toLocaleString('fa-IR') : '';
  $('#logInfo').textContent = i.count
    ? `آخرین بسته شدن غیرعادی: ${when} (در مجموع ${i.count} بار). پوشهٔ گزارش‌ها: ${i.dir}`
    : `تا حالا بسته شدن غیرعادی ثبت نشده است. پوشهٔ گزارش‌ها: ${i.dir}`;
}
$('#logOpen').addEventListener('click', () => bapi.logOpenDir());
$('#logShow').addEventListener('click', async () => {
  const box = $('#logBox');
  box.hidden = !box.hidden;
  if (!box.hidden) box.textContent = (await bapi.logTail()) || '(گزارشی ثبت نشده)';
});
$('#logCopy').addEventListener('click', async () => {
  const text = await bapi.logTail();
  try {
    await navigator.clipboard.writeText(text || '');
    flash($('#logStatus'), true, 'کپی شد');
  } catch {
    flash($('#logStatus'), false, 'کپی نشد؛ «نمایش» را بزن و متن را دستی انتخاب کن');
  }
});

// ------------------------------------------------------------ about
// 2026-10-30 -> «۸ آبان ۱۴۰۵ (2026-10-30)»
function fmtBuildDate(iso) {
  const d = new Date(iso + 'T12:00:00');
  if (isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric' }).format(d) + '  (\u2066' + iso + '\u2069)';
  } catch {
    return iso;
  }
}
async function loadAbout() {
  const a = await bapi.getAbout();
  if (!a) return;
  $('#version').textContent = 'نسخهٔ ' + a.version;
  $('#built').textContent = a.buildDate ? 'تاریخ ساخت: ' + fmtBuildDate(a.buildDate) : '';
  $('#engine').textContent = `Chromium ${a.chrome}  ·  Electron ${a.electron}`;
  showUpd(await bapi.updState());
  if (!loadAbout.hooked) {
    loadAbout.hooked = true;
    bapi.onUpdState(showUpd);
    $('#updCheck').addEventListener('click', async () => showUpd(await bapi.updCheck()));
  }
}
// v55: sizes in the update line: 2.1 مگابایت / 850 کیلوبایت
function fmtBytes(n) {
  n = Number(n) || 0;
  if (n >= 1048576) return (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' مگابایت';
  return Math.max(0, Math.round(n / 1024)) + ' کیلوبایت';
}
// v42: update state line in the About page
function showUpd(u) {
  const el = $('#updStatus');
  if (!el || !u) return;
  const m = {
    idle: u.enabled ? '' : 'به‌روزرسانی خودکار فقط در نسخهٔ نصبی (Setup) فعال است',
    checking: 'در حال بررسی به‌روزرسانی…',
    none: '✓ HadiBrowser بروز است',
    available: 'نسخهٔ ' + u.version + ' آمده است',
    downloading: 'در حال دانلود به‌روزرسانی از GitHub… ' + (u.total ? fmtBytes(u.transferred) + ' از ' + fmtBytes(u.total) + ' (' + (u.percent || 0) + '٪)' : (u.percent || 0) + '٪') + (u.speed ? ' — ' + fmtBytes(u.speed) + ' در ثانیه' : ''),
    ready: 'نسخهٔ ' + u.version + ' آمادهٔ نصب است' + (u.total ? ' (' + fmtBytes(u.total) + ' دانلود شد)' : ''),
    error: 'بررسی به‌روزرسانی انجام نشد'
  };
  el.textContent = m[u.status] || '';
  $('#updCheck').disabled = u.status === 'checking' || u.status === 'downloading';
}

// ------------------------------------------------------------ start-page background
function bgShow(mode, dataUrl) {
  const prev = $('#bgPreview');
  prev.dataset.bg = mode;
  if (mode === 'custom' && dataUrl) prev.style.setProperty('--user-bg', `url("${dataUrl}")`);
  else prev.style.removeProperty('--user-bg');
  document.querySelectorAll('input[name=bgmode]').forEach((r) => (r.checked = r.value === mode));
}
async function bgLoad(bg) {
  $('input[name=bgmode][value=custom]').disabled = !bg.hasCustom;
  const url = bg.hasCustom ? await bapi.bgPreview() : '';
  bgShow(bg.mode === 'custom' && !url ? 'default' : bg.mode, url);
}
document.querySelectorAll('input[name=bgmode]').forEach((r) =>
  r.addEventListener('change', async () => {
    const ok = await bapi.bgMode(r.value);
    flash($('#bgStatus'), ok, ok ? 'ذخیره شد' : 'ذخیره نشد');
    const s = await bapi.getSettings();
    if (s && s.bg) bgLoad(s.bg);
  })
);
$('#bgPick').addEventListener('click', async () => {
  const r = await bapi.bgPick();
  if (!r || r.canceled) return;
  if (r.ok) {
    $('input[name=bgmode][value=custom]').disabled = false;
    bgShow('custom', r.preview);
    return flash($('#bgStatus'), true, 'تصویر انتخاب و یک کپی از آن ذخیره شد');
  }
  const msg = { TYPE: 'فرمت این فایل پشتیبانی نمی‌شود', SIZE: 'حجم تصویر بیشتر از ۲۵ مگابایت است', COPY: 'کپی کردن تصویر ناموفق بود' }[r.error] || 'انجام نشد';
  flash($('#bgStatus'), false, msg);
});

// ------------------------------------------------------------ "i" buttons: the explanation of a section opens in a small popup
(function setupInfoIcons() {
  const pop = document.createElement('div');
  pop.id = 'infoPop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  document.body.append(pop);
  let openBtn = null;
  const close = () => {
    pop.hidden = true;
    pop.textContent = '';
    if (openBtn) openBtn.classList.remove('open');
    openBtn = null;
  };
  // the heading a paragraph belongs to: the nearest h2/h3 before it (also when the paragraph is nested in a box)
  const headingOf = (p) => {
    for (let cur = p; cur && cur.tagName !== 'BODY'; cur = cur.parentElement) {
      for (let sib = cur.previousElementSibling; sib; sib = sib.previousElementSibling) {
        if (/^H[23]$/.test(sib.tagName)) return sib;
        const inner = sib.querySelectorAll ? sib.querySelectorAll('h2, h3') : [];
        if (inner.length) return inner[inner.length - 1];
      }
    }
    return null;
  };
  const groups = new Map(); // heading -> its paragraphs
  document.querySelectorAll('p.hint:not([id])').forEach((p) => {
    const h = headingOf(p);
    if (!h) return;
    p.classList.add('hint-src');
    if (!groups.has(h)) groups.set(h, []);
    groups.get(h).push(p);
  });
  for (const [h, paras] of groups) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'info';
    b.innerHTML = svgIcon('info', 14);
    b.title = 'توضیحات';
    b.setAttribute('aria-label', 'توضیحات');
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (openBtn === b) return close();
      close();
      for (const p of paras) {
        const c = document.createElement('p');
        for (const n of p.childNodes) c.append(n.cloneNode(true));
        pop.append(c);
      }
      pop.hidden = false;
      b.classList.add('open');
      openBtn = b;
      const r = b.getBoundingClientRect();
      const w = pop.offsetWidth;
      const left = Math.max(12, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 12));
      let top = r.bottom + 8;
      if (top + pop.offsetHeight > window.innerHeight - 12) top = Math.max(12, r.top - pop.offsetHeight - 8);
      pop.style.left = left + 'px';
      pop.style.top = top + 'px';
    });
    h.append(b);
  }
  document.addEventListener('mousedown', (e) => {
    if (!pop.hidden && !pop.contains(e.target) && !(e.target.classList && e.target.classList.contains('info'))) close();
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  window.addEventListener('resize', close);
  document.querySelector('main, body').addEventListener('scroll', close, true);
  // switching to another tab of the settings closes it too
  document.querySelectorAll('[data-tab]').forEach((t) => t.addEventListener('click', close));
})();

(async () => {
  const s = await bapi.getSettings();
  if (s) {
    fill(s);
    if (s.bg) bgLoad(s.bg);
  }
})();


// ------------------------------------------------------------ v14: passwords
async function loadPasswords() {
  const body = $('#pwBody');
  const st = await bapi.pwStatus();
  body.textContent = '';
  if (!st) return;
  const msg = (ok, t) => flash($('#pwStatusMsg'), ok, t);
  const field = (ph) => Object.assign(mk('input'), { type: 'password', placeholder: ph, autocomplete: 'off' });

  // v21: pop-up before an import: new logins (will be imported) / duplicates (already saved)
  const importPopup = (pv) =>
    new Promise((resolve) => {
      const back = mk('div', 'modal-back');
      const dlg = mk('div', 'modal');
      const line = (label, n, cls) => {
        const r = mk('div', 'mrow ' + (cls || ''));
        r.append(mk('span', null, label), mk('b', null, String(n)));
        return r;
      };
      dlg.append(
        mk('h3', null, 'وارد کردن رمزها'),
        mk('p', 'hint', pv.first ? 'این فایل روی این کامپیوتر نصب می‌شود و به قفل اصلی تبدیل می‌شود.' : 'نتیجهٔ بررسی فایل (هنوز چیزی تغییر نکرده):'),
        line('کل رمزهای داخل فایل', pv.total),
        line('جدید — وارد می‌شود', pv.added, 'new'),
        line('تکراری — از قبل هست (وارد نمی‌شود)', pv.duplicate, 'dup')
      );
      const btns = mk('div', 'row fields');
      const ok = mk('button', 'primary', pv.added ? `وارد کن (${pv.added} رمز)` : 'بستن');
      ok.type = 'button';
      const no = mk('button', null, 'انصراف');
      no.type = 'button';
      const done = (v) => { back.remove(); resolve(v); };
      ok.addEventListener('click', () => done(pv.added > 0 || !!pv.first));
      no.addEventListener('click', () => done(false));
      btns.append(ok);
      if (pv.added) btns.append(no);
      dlg.appendChild(btns);
      back.appendChild(dlg);
      document.body.appendChild(back);
      ok.focus();
    });

  const resultPopup = (r) =>
    new Promise((resolve) => {
      const back = mk('div', 'modal-back');
      const dlg = mk('div', 'modal');
      const line = (label, n, cls) => {
        const x = mk('div', 'mrow ' + (cls || ''));
        x.append(mk('span', null, label), mk('b', null, String(n)));
        return x;
      };
      const same = Math.max(0, (r.duplicate || 0) - (r.updated || 0));
      dlg.append(
        mk('h3', null, 'رمزها وارد شد'),
        line('رمز جدید', r.added || 0, 'new'),
        line('جایگزین شده (رمز تازه‌تر از فایل)', r.updated || 0, 'upd'),
        line('تکراری بدون تغییر', same, 'dup'),
        line('کل رمزهای فایل', r.total || 0),
        ...(r.skipped ? [line('بدون آدرس وب (ردّ شد)', r.skipped, 'dup')] : [])
      );
      const btns = mk('div', 'row fields');
      const ok = mk('button', 'primary', 'باشه');
      ok.type = 'button';
      ok.addEventListener('click', () => { back.remove(); resolve(); });
      btns.appendChild(ok);
      dlg.appendChild(btns);
      back.appendChild(dlg);
      document.body.appendChild(back);
      ok.focus();
    });

  // v16: «دریافت فایل» — take the password file with you / bring one from another computer
  // v28: no password: the file is AES-256 encrypted; also files of other password managers (Bitwarden .json/.csv, Chrome/Edge/Firefox CSV)
  const transferBox = (canExport) => {
    const box = mk('div', 'box');
    box.append(
      mk('h3', null, 'خروجی رمزها و ورود از مدیریت رمزهای دیگر'),
      mk('p', 'hint', 'برای بردن رمزها به کامپیوتر دیگر «دریافت فایل رمزها» را بزن؛ نیازی به رمز نیست، فایل با AES-256 رمزنگاری می‌شود و برنامه‌های دیگر نمی‌توانند آن را بخوانند. فایل را فقط خودت نگه دار. برای وارد کردن از Bitwarden (یا Chrome، Edge، Firefox، LastPass، 1Password) در آن برنامه خروجی «.csv» یا «.json (Unencrypted)» بگیر و اینجا انتخاب کن؛ بعد از وارد کردن، آن فایل را پاک کن چون رمزها در آن خوانا هستند.')
    );
    const row = mk('div', 'row fields');
    if (canExport) {
      const ex = mk('button', 'primary', 'دریافت فایل رمزها');
      ex.type = 'button';
      ex.addEventListener('click', async () => {
        const r = await bapi.pwExportFile();
        if (r && r.canceled) return;
        msg(!!(r && r.ok), r && r.ok ? 'فایل ذخیره شد: ' + r.path : (r && r.error) || 'ذخیره نشد');
      });
      row.appendChild(ex);
    }
    const imp = mk('button', null, 'وارد کردن رمزها (فایل HadiBrowser / Bitwarden / CSV)');
    imp.type = 'button';
    const spSel = mk('select');
    for (const sp of st.spaces) spSel.append(Object.assign(mk('option'), { value: sp.id, textContent: 'فضا: ' + sp.name }));
    spSel.hidden = true;
    const pass = field('رمز این فایل (فایل قدیمی)');
    pass.hidden = true;
    const go = mk('button', 'primary', 'وارد کن');
    go.type = 'button';
    go.hidden = true;
    let picked = '';
    const foreign = () => /\.(csv|json)$/i.test(picked);
    const run = async () => {
      if (!picked) return;
      // first a pop-up tells how many logins are new (will be imported) and how many are duplicates
      const pv = await bapi.pwImportPreview(picked, pass.value, spSel.value);
      if (!pv || !pv.ok) {
        if (pv && pv.needPassword) { pass.hidden = false; pass.focus(); }
        return msg(false, (pv && pv.error) || 'خواندن فایل ممکن نشد');
      }
      if (!(await importPopup(pv))) return msg(true, 'وارد کردن لغو شد');
      const r = await bapi.pwImportFile(picked, pass.value, spSel.value);
      if (!r || !r.ok) return msg(false, (r && r.error) || 'وارد نشد');
      pass.value = '';
      picked = '';
      pass.hidden = go.hidden = spSel.hidden = true;
      await resultPopup(r); // how many were new and how many replaced an existing login
      msg(true, `وارد شد: ${r.added} رمز تازه` + (r.updated ? `، ${r.updated} به‌روز شد` : '') + (r.skipped ? ` (${r.skipped} مورد بدون آدرس وب ردّ شد)` : '') + '.');
      loadPasswords();
    };
    imp.addEventListener('click', async () => {
      const p = await bapi.pwPickImport();
      if (!p) return;
      picked = p;
      go.hidden = false;
      spSel.hidden = !foreign();
      pass.hidden = true;
      msg(true, foreign() ? 'فایل انتخاب شد؛ فضای مقصد را بگو و «وارد کن» را بزن.' : 'فایل انتخاب شد؛ «وارد کن» را بزن.');
    });
    go.addEventListener('click', run);
    pass.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
    row.append(imp, spSel, pass, go);
    box.appendChild(row);
    return box;
  };

  // v21.3: a calm centred card for creating / entering the master password (one field, one key icon)
  const KEY_SVG = '<svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true"><rect x="7" y="9" width="34" height="29" rx="5" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="24" cy="23.5" r="6.5" fill="none" stroke="currentColor" stroke-width="3"/><path d="M24 17v2.5M24 27.5V30M17.5 23.5H20M28 23.5h2.5M14 38v4M34 38v4" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
  const lockCard = (title, sub, setup) => {
    const wrap = mk('div', 'lockwrap');
    const card = mk('div', 'lockcard');
    const ico = mk('div', 'lockico');
    ico.innerHTML = KEY_SVG;
    const f1 = mk('input');
    f1.type = 'password'; f1.placeholder = setup ? 'رمز اصلی (حداقل ۶ نویسه)' : 'رمز اصلیِ قبلی'; f1.autocomplete = 'off';
    f1.setAttribute('aria-label', 'رمز اصلی');
    let f2 = null;
    if (setup) { f2 = mk('input'); f2.type = 'password'; f2.placeholder = 'تکرار رمز اصلی'; f2.autocomplete = 'off'; }
    const go = mk('button', 'primary', setup ? 'ساخت رمز اصلی' : 'باز کن و دیگر نپرس');
    go.type = 'button';
    const err = mk('div', 'lockerr');
    const run = async () => {
      const r = setup ? await bapi.pwSetup(f1.value, f2.value) : await bapi.pwUnlock(f1.value);
      if (!r.ok) { err.textContent = r.error || 'ناموفق'; f1.select(); return; }
      loadPasswords();
    };
    go.addEventListener('click', run);
    for (const f of [f1, f2]) if (f) f.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
    card.append(ico, mk('h3', null, title), mk('p', 'hint', sub), f1);
    if (f2) card.appendChild(f2);
    card.append(go, err);
    wrap.appendChild(card);
    body.appendChild(wrap);
    setTimeout(() => f1.focus(), 50);
  };

  // v27: no master password. The passwords are open as soon as the browser starts; a file made by an older version asks its old
  // password ONE time (it is converted, then never asked again)
  if (!st.unlocked) {
    if (st.legacy) {
      lockCard('یک بار رمز قبلی را بزن', 'رمزهای ذخیره‌شدهٔ تو هنوز با رمز اصلیِ قدیمی قفل‌اند. فقط همین یک بار آن را بزن؛ بعد از آن هرگز رمزی خواسته نمی‌شود و رمزها همیشه با ورود به ویندوز باز هستند.', false);
    } else {
      const r = await bapi.pwSetup('', '');
      if (r && r.ok) return loadPasswords();
      body.appendChild(mk('p', 'hint', (r && r.error) || 'باز کردن رمزها ممکن نشد.'));
    }
    return;
  }

  // unlocked
  const offerLbl = mk('label', 'check');
  const offer = Object.assign(mk('input'), { type: 'checkbox', checked: st.offer });
  offer.addEventListener('change', () => bapi.pwSetOffer(offer.checked));
  offerLbl.append(offer, document.createTextNode(' بعد از ورود به سایت‌ها پیشنهاد ذخیرهٔ رمز بده'));
  body.appendChild(offerLbl);

  const bar = mk('div', 'row fields');
  const filter = mk('select');
  filter.append(Object.assign(mk('option'), { value: 'all', textContent: 'همهٔ فضاها' }));
  for (const sp of st.spaces) filter.append(Object.assign(mk('option'), { value: sp.id, textContent: sp.name }));
  bar.append(filter);
  body.appendChild(bar);

  body.appendChild(transferBox(true));

  const countEl = mk('p', 'pwcount');
  body.appendChild(countEl);
  const listBox = mk('div');
  const spaceName = (id) => (st.spaces.find((x) => x.id === id) || { name: 'فضای حذف‌شده' }).name;
  async function renderList() {
    const rows = (await bapi.pwList(filter.value)) || [];
    listBox.textContent = '';
    { // v21: how many logins there are (this Space / everywhere)
      const all = filter.value === 'all' ? rows : (await bapi.pwList('all')) || [];
      const sites = new Set(rows.map((x) => x.origin)).size;
      countEl.textContent = filter.value === 'all'
        ? `تعداد رمزها: ${rows.length} (در ${sites} سایت)`
        : `تعداد رمزها در این فضا: ${rows.length} (در ${sites} سایت) — کل همهٔ فضاها: ${all.length}`;
    }
    if (!rows.length) listBox.appendChild(mk('p', 'hint', 'هنوز رمزی در این فضا ذخیره نشده. بعد از ورود به یک سایت، نوار «ذخیره شود؟» بالای صفحه ظاهر می‌شود؛ یا با «+ افزودن رمز» بالای صفحه دستی اضافه کن.'));
    rows.sort((x, y) => x.origin.localeCompare(y.origin));
    for (const e of rows) {
      const row = mk('div', 'pfrow');
      const top = mk('div', 'top');
      const site = mk('strong', null, e.origin.replace(/^https?:\/\//, ''));
      site.dir = 'ltr';
      const user = mk('span', 'count', e.user || '(بدون نام کاربری)');
      user.dir = 'ltr';
      const sp = mk('span', 'count', 'فضا: ' + spaceName(e.space));
      const pass = mk('input');
      pass.type = 'password';
      pass.readOnly = true;
      pass.value = '••••••••';
      const show = ibtn('eye', 'نمایش');
      show.type = 'button';
      show.addEventListener('click', async () => {
        if (pass.dataset.open) { pass.type = 'password'; pass.value = '••••••••'; delete pass.dataset.open; setIcon(show, 'eye', 'نمایش'); return; }
        const v = await bapi.pwReveal(e.id);
        if (v == null) return;
        pass.type = 'text'; pass.value = v; pass.dataset.open = '1'; setIcon(show, 'eyeoff', 'پنهان');
      });
      const copy = ibtn('copy', 'کپی');
      copy.type = 'button';
      copy.addEventListener('click', async () => msg(await bapi.pwCopy(e.id), 'رمز کپی شد (بعد از ۳۰ ثانیه از کلیپ‌بورد پاک می‌شود)'));
      const del = ibtn('trash', 'حذف', 'danger');
      del.type = 'button';
      del.addEventListener('click', async () => {
        if (!confirm('این رمز حذف شود؟')) return;
        await bapi.pwDelete(e.id);
        renderList();
      });
      const mv = mk('select', 'pwmove');
      mv.title = 'جابه‌جایی به فضای دیگر';
      mv.append(Object.assign(mk('option'), { value: '', textContent: 'جابه‌جایی…' }));
      for (const x of st.spaces) if (x.id !== e.space) mv.append(Object.assign(mk('option'), { value: x.id, textContent: '← ' + x.name }));
      mv.addEventListener('change', async () => {
        if (!mv.value) return;
        const r = await bapi.pwMove(e.id, mv.value);
        msg(!!(r && r.ok), r && r.ok ? (r.merged ? 'در آن فضا همین رمز بود؛ تازه‌تر نگه داشته شد' : 'جابه‌جا شد') : (r && r.error) || 'جابه‌جا نشد');
        renderList();
      });
      top.append(site, user, sp, pass, show, copy, mv, del);
      row.appendChild(top);
      listBox.appendChild(row);
    }
  }
  filter.addEventListener('change', renderList);
  body.appendChild(listBox);
  renderList();

}

// ------------------------------------------------------------ v14: deep links from the browser (#spaces, #spaces-new, #passwords)
function openFromHash() {
  const h = location.hash.replace('#', '');
  if (h === 'spaces' || h === 'spaces-new') {
    openTab('profiles');
    if (h === 'spaces-new') setTimeout(() => $('#addPf').click(), 150);
  } else if (h === 'passwords') openTab('passwords');
  else if (h === 'work') openTab('work');
  else if (h === 'vpn') openTab('vpn');
  else if (h === 'data' || h === 'history') openTab('data');
  else if (h === 'sync') openTab('sync');
}
window.addEventListener('hashchange', openFromHash);
openFromHash();


// ------------------------------------------------------------ v17: apps of the top bar
function apLetterIcon(a) {
  if (a.icon && /^data:image\//.test(a.icon)) return a.icon;
  return a.icon ? '../' + a.icon : '';
}
async function loadApps() {
  const r = await bapi.apList();
  const list = $('#apList');
  list.textContent = '';
  if (!r) return;
  const save = async (a, patch, text) => {
    const res = await bapi.apSave({ id: a.id, name: a.name, ...patch });
    flash($('#apStatus'), !!(res && res.ok), res && res.ok ? text || 'ذخیره شد' : (res && res.error) || 'ذخیره نشد');
    loadApps();
  };
  for (const a of r.apps) {
    const row = mk('div', 'pfrow');
    const top = mk('div', 'top');
    const src = apLetterIcon(a);
    if (src) {
      const im = mk('img', 'av');
      im.src = src;
      im.alt = '';
      if (!(a.player || a.private)) {
        im.title = 'تغییر آیکن';
        im.addEventListener('click', async () => {
          const icon = await bapi.apPickIcon();
          if (icon) save(a, { icon }, 'آیکن عوض شد');
        });
      }
      top.appendChild(im);
    } else {
      const lt = mk('span', 'av');
      lt.innerHTML = svgIcon(appFallbackIcon(a), 20);
      lt.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;background:var(--tab);cursor:pointer';
      lt.title = 'انتخاب آیکن';
      lt.addEventListener('click', async () => {
        const icon = await bapi.apPickIcon();
        if (icon) save(a, { icon }, 'آیکن عوض شد');
      });
      top.appendChild(lt);
    }
    if (a.player || a.private) {
      // v28: the built-in apps have a fixed title: no text box
      const title = mk('strong', null, a.name);
      title.style.flex = '1';
      top.appendChild(title);
    } else {
      const name = mk('input');
      name.type = 'text';
      name.maxLength = 30;
      name.value = a.name;
      name.addEventListener('change', () => save({ ...a }, { name: name.value }, 'نام ذخیره شد'));
      top.appendChild(name);
    }
    if (!a.player) {
      const where = a.kind === 'local' ? 'محلی' : a.private ? 'اختصاصی' : 'صفحهٔ وب';
      top.appendChild(mk('span', 'count', where));
    }
    // v38: the built-in apps have no move / icon / delete controls
    if (!(a.player || a.private)) {
      const up = ibtn('up', 'بالا');
      const dn = ibtn('down', 'پایین');
      up.type = dn.type = 'button';
      up.addEventListener('click', async () => { await bapi.apMove(a.id, -1); loadApps(); });
      dn.addEventListener('click', async () => { await bapi.apMove(a.id, 1); loadApps(); });
      top.append(up, dn);
      // v21.2: an explicit way to give an app its own icon (or go back to the automatic one)
      const pick = ibtn('image', 'انتخاب عکس آیکن از کامپیوتر');
      pick.type = 'button';
      pick.title = 'انتخاب عکس آیکن از کامپیوتر';
      pick.addEventListener('click', async () => {
        const icon = await bapi.apPickIcon();
        if (icon) save(a, { icon }, 'آیکن عوض شد');
      });
      top.appendChild(pick);
      if (a.icon && !a.player) {
        const clr = ibtn('imageoff', 'حذف آیکن');
        clr.type = 'button';
        clr.addEventListener('click', () => save(a, { clearIcon: true }, 'آیکن برداشته شد'));
        top.appendChild(clr);
      }
      if (!a.player) {
        const del = ibtn('trash', 'حذف', 'danger');
        del.type = 'button';
        del.addEventListener('click', async () => {
          if (!confirm(`برنامهٔ «${a.name}» از نوار حذف شود؟`)) return;
          await bapi.apDelete(a.id);
          loadApps();
        });
        top.appendChild(del);
      }
    }
    row.appendChild(top);

    const opts = mk('div', 'row fields');
    const chk = (label, checked, onChange, disabled) => {
      const l = mk('label', 'check');
      const c = mk('input');
      c.type = 'checkbox';
      c.checked = checked;
      c.disabled = !!disabled;
      c.addEventListener('change', () => onChange(c.checked));
      l.append(c, ' ' + label);
      return l;
    };
    // built-in apps (player, Downloader, Drive) are always active: no "active" tick and no hint text
    if (a.player) {
      opts.append(
        ...(a.toggle ? [chk('نمایش در نوار (فقط روی همین کامپیوتر)', !a.hidden, (v) => save(a, { hidden: !v}))] : []),
        chk('بزرگ', a.size === 'large', (v) => save(a, { size: v ? 'large' : 'normal' })),
        chk('سنجاق (نمایش همیشگی)', a.pinned, (v) => save(a, { pinned: v }))
      );
      if (a.builtinId === 'downloader') {
        for (const t of ['امکان دانلود ویدئو و تصویر از اینستاگرام', 'امکان دانلود ویدئو و تصویر از پینترست']) { const h = mk('span', 'hint', t); h.style.margin = '0 8px'; opts.appendChild(h); }
      }
    } else if (a.private) {
      opts.append(chk('نمایش در نوار', !a.hidden, (v) => save(a, { hidden: !v })));
      { const h = mk('span', 'hint', 'همیشه به‌صورت صفحهٔ وب در تب باز می‌شود.'); h.style.margin = '0 8px'; opts.appendChild(h); }
    } else {
      opts.append(
        chk('نمایش در نوار', !a.hidden, (v) => save(a, { hidden: !v })),
        chk('پاپ‌آپ', a.mini, (v) => save(a, { mini: v })),
        chk('بزرگ', a.size === 'large', (v) => save(a, { size: v ? 'large' : 'normal' }), !a.mini),
        chk('نشانهٔ قرمز برای پیام جدید', a.notify, (v) => save(a, { notify: v }), !a.mini),
        chk('سنجاق (نمایش همیشگی)', a.pinned, (v) => save(a, { pinned: v }), !a.mini)
      );
    }
    row.appendChild(opts);
    if (!a.fixed && a.kind === 'page') {
      const url = mk('input');
      url.type = 'text';
      url.dir = 'ltr';
      url.spellcheck = false;
      url.value = a.url;
      url.addEventListener('change', () => save(a, { url: url.value }, 'آدرس ذخیره شد'));
      row.appendChild(url);
    } else if (a.kind === 'local') {
      row.appendChild(mk('p', 'hint', 'پوشه: ' + a.folder + ' — ' + a.url));
    }
    list.appendChild(row);
  }
}
$('#addAp').addEventListener('click', () => {
  let icon = '';
  const name = Object.assign(mk('input'), { type: 'text', maxLength: 30, placeholder: 'نام برنامه' });
  const url = Object.assign(mk('input'), { type: 'text', dir: 'ltr', spellcheck: false, placeholder: 'https://example.com  یا  127.0.0.1:3000' });
  const prev = Object.assign(mk('img'), { width: 28, height: 28, hidden: true, alt: '' });
  const iconBtn = mk('button', 'primary', 'انتخاب عکس آیکن…');
  iconBtn.type = 'button';
  iconBtn.addEventListener('click', async () => { const i = await bapi.apPickIcon(); if (!i) return; icon = i; prev.src = i; prev.hidden = false; });
  const irow = mk('div', 'folder');
  irow.append(iconBtn, prev);
  openModal('افزودن برنامه', () => [mfield('نام', name), mfield('آدرس', url), mfield('آیکن', irow)], {
    onSubmit: async () => {
      const res = await bapi.apSave({ name: name.value, kind: 'page', url: url.value, icon, mini: false });
      if (!(res && res.ok)) return { ok: false, error: (res && res.error) || 'اضافه نشد' };
      flash($('#apStatus'), true, 'برنامه اضافه شد');
      loadApps();
      return { ok: true };
    }
  });
});


// ------------------------------------------------------------ v21: project management (work sites)
let workTaskPath = '';
async function loadWork() {
  const w = await bapi.workGet();
  if (!w) return;
  const n = w.sites.length;
  $('#workCount').textContent = n ? `(${n} سایت)` : '';
  $('#workAdminPath').value = w.adminPath;
  workTaskPath = w.taskPath; // kept as it is (the task button is gone)
  $('#workAutoSubmit').checked = !!w.autoSubmit;
  const list = $('#workSites');
  list.textContent = '';
  if (!n) list.appendChild(mk('p', 'hint', 'هنوز سایتی نیست. یک سایت را باز کن و روی کیف‌کار (💼) کنار ستاره بزن.'));
  for (const s of w.sites) {
    const row = mk('div', 'pfrow');
    const top = mk('div', 'top');
    const name = mk('strong', null, s.origin.replace(/^https?:\/\//, ''));
    name.dir = 'ltr';
    const del = ibtn('trash', 'حذف از فهرست', 'danger');
    del.type = 'button';
    del.addEventListener('click', async () => { await bapi.workRemove(s.origin); loadWork(); });
    top.append(name, del);
    row.appendChild(top);
    list.appendChild(row);
  }
  const sp = $('#workSpaces');
  sp.textContent = '';
  for (const s of w.spaces) {
    const row = mk('div', 'pfrow workspace');
    row.dataset.id = s.id;
    const top = mk('div', 'top');
    const label = mk('label', 'check');
    const adm = Object.assign(mk('input'), { type: 'checkbox', checked: !!s.admin });
    adm.className = 'wsAdmin';
    label.append(adm, document.createTextNode(' ' + s.name + ': آدرس خالی سایت‌های کاری خودکار به /admin برود'));
    const user = Object.assign(mk('input'), { type: 'text', value: s.user || '', placeholder: 'نام کاربری ورود (مثلاً administrator)', dir: 'ltr', autocomplete: 'off' });
    user.className = 'wsUser';
    top.append(label, user);
    row.appendChild(top);
    sp.appendChild(row);
  }
}
async function saveWork(msgOk) {
  const spaces = [...document.querySelectorAll('#workSpaces .workspace')].map((r) => ({ id: r.dataset.id, admin: r.querySelector('.wsAdmin').checked, user: r.querySelector('.wsUser').value.trim() }));
  const ok = await bapi.workSave({ adminPath: $('#workAdminPath').value.trim(), taskPath: workTaskPath, autoSubmit: $('#workAutoSubmit').checked, spaces });
  flash($('#workStatus'), ok, ok ? msgOk || 'ذخیره شد' : 'ذخیره نشد (مسیرها باید با / شروع شوند)');
  loadWork();
}
$('#workSave').addEventListener('click', () => saveWork());
$('#workExport').addEventListener('click', async () => {
  const r = await bapi.workExport();
  if (!r || r.canceled) return;
  flash($('#workIoStatus'), !!r.ok, r.ok ? `ذخیره شد (${r.count} سایت): ${r.path}` : r.error || 'ذخیره نشد');
});
$('#workImport').addEventListener('click', async () => {
  const r = await bapi.workImport();
  if (!r || r.canceled) return;
  flash($('#workIoStatus'), !!r.ok, r.ok ? `وارد شد: ${r.added} سایت تازه (کل: ${r.total})` : r.error || 'وارد نشد');
  if (r.ok) loadWork();
});

// ------------------------------------------------------------ v34: add a password (pop-up)
$('#addPw').addEventListener('click', async () => {
  const st = await bapi.pwStatus();
  if (!st || !st.unlocked) return flash($('#pwStatusMsg'), false, 'اول رمزها باید باز شوند (بالای همین صفحه)');
  const url = Object.assign(mk('input'), { type: 'text', placeholder: 'mysite.com/admin', dir: 'ltr' });
  const usr = Object.assign(mk('input'), { type: 'text', placeholder: 'نام کاربری / شماره', dir: 'ltr', autocomplete: 'off' });
  const pw = Object.assign(mk('input'), { type: 'password', autocomplete: 'new-password', dir: 'ltr' });
  const sp = mk('select');
  for (const x of st.spaces) sp.append(Object.assign(mk('option'), { value: x.id, textContent: x.name }));
  openModal('افزودن رمز', () => [mfield('آدرس سایت', url), mfield('نام کاربری', usr), mfield('رمز', pw), mfield('فضا', sp)], {
    onSubmit: async () => {
      const r = await bapi.pwAdd({ url: url.value, user: usr.value, pass: pw.value, space: sp.value });
      if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'ذخیره نشد' };
      flash($('#pwStatusMsg'), true, 'رمز ذخیره شد');
      loadPasswords();
      return { ok: true };
    }
  });
});

// ---- v75: the "Network" check: the country that some sites need + the history of the checks (the icon next to the work bag runs them)
const NC_LEAK = { ok: 'سالم', leak: 'لیک', info: '—', unknown: '؟' };
const NC_LEVEL = { ok: 'سالم', warn: 'نکته', bad: 'مشکل' };
async function ncLoad() {
  const c = await bapi.netCfgGet();
  if (c) { $('#ncCountry').value = c.requiredCountry; $('#ncSites').value = (c.needSites || []).join('\n'); }
  const rows = (await bapi.netHistory()) || [];
  const tb = $('#ncLog');
  tb.textContent = '';
  $('#ncLogEmpty').hidden = rows.length > 0;
  for (const r of rows) {
    const tr = document.createElement('tr');
    const leaks = [r.ip, r.dns, r.webrtc].map((x) => NC_LEAK[x] || '؟').join(' / ');
    const need = r.us === null || r.us === undefined ? '؟' : (r.us ? '✓ ' : '✗ ') + (r.need || '');
    const res = mk('td', 'nc-' + r.level, NC_LEVEL[r.level] || r.level);
    res.title = (r.findings || []).join('\n') || r.summary || '';
    tr.append(mk('td', '', syDate(r.t)), mk('td', '', r.host || '—'), mk('td', '', r.exitIp ? r.exitIp + ' ' + (r.exitCc || '') : '—'),
      mk('td', '', r.vpn === false ? 'VPN خاموش' : r.directIp ? r.directIp + ' ' + (r.directCc || '') : '—'), mk('td', '', need), mk('td', '', leaks), res);
    tr.querySelectorAll('td').forEach((td, i) => { if (i === 1 || i === 2 || i === 3) td.style.direction = 'ltr'; });
    tb.append(tr);
  }
}
$('#ncSave').addEventListener('click', async () => {
  const r = await bapi.netCfgSet({ requiredCountry: $('#ncCountry').value, needSites: $('#ncSites').value });
  if (r && r.ok) { $('#ncCountry').value = r.cfg.requiredCountry; $('#ncSites').value = r.cfg.needSites.join('\n'); }
  toast(!!(r && r.ok), r && r.ok ? 'ذخیره شد' : 'ذخیره نشد');
});
$('#ncClear').addEventListener('click', async () => {
  if (!confirm('تاریخچهٔ بررسی‌های شبکه پاک شود؟')) return;
  await bapi.netHistoryClear();
  ncLoad();
});
document.querySelector('#nav button[data-tab="vpn"]').addEventListener('click', ncLoad);
ncLoad();
