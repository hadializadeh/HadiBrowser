const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron');

// "Block this element": hide the elements the user blocked on this site, before the page is drawn.
if (/^https?:$/.test(location.protocol) && window.top === window) {
  try {
    const css = ipcRenderer.sendSync('blk:css');
    if (css) webFrame.insertCSS(css);
  } catch {
    /* no rules: nothing to do */
  }
}

// Typing while no text field has focus: tell the browser, which may put the character into the address bar.
// The page gets the first chance: if one of its own key handlers used the key (defaultPrevented), nothing happens.
if (window.top === window) {
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat || !e.key || e.key.length !== 1 || e.key === ' ') return;
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|IFRAME|OBJECT|EMBED|VIDEO|AUDIO)$/.test(el.tagName))) return;
    setTimeout(() => {
      if (!e.defaultPrevented) ipcRenderer.send('tab:key', e.key);
    }, 0);
  });
}

// ---- «تبدیل تاریخ به شمسی»: selecting a Gregorian date shows a small card next to it with the Persian date.
// The text is converted by the main process (datejalali.js, which also checks the on/off setting); anything that
// is not a date shows nothing, so selecting and copying work exactly as before.
if (window.top === window) {
  const CSS = `
    .card { position: fixed; direction: rtl; box-sizing: border-box; min-width: 190px; max-width: 290px; padding: 10px 12px;
      background: #1c1f25; color: #e6e8ee; border: 1px solid #2c3240; border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,.45);
      font: 13px/1.6 "Segoe UI", Tahoma, system-ui, sans-serif; text-align: right; user-select: none; cursor: default; }
    .t { font-size: 11px; color: #8b92a3; }
    .big { font-size: 17px; font-weight: 600; margin: 2px 0; }
    .sub { color: #b9bfcc; }
    .note { font-size: 11px; color: #e0b050; margin-top: 2px; }
    .src { font-size: 11px; color: #8b92a3; direction: ltr; text-align: left; margin-top: 4px; }
    .row { display: flex; gap: 6px; margin-top: 8px; }
    button { flex: 1; height: 26px; border: 1px solid #2c3240; border-radius: 13px; background: #2a303b; color: #e6e8ee;
      font: inherit; font-size: 12px; cursor: pointer; }
    button:hover { background: #2fb3a6; color: #fff; border-color: #2fb3a6; }`;
  let host = null;
  let shownFor = '';
  const hideDate = () => {
    if (host) host.remove();
    host = null;
    shownFor = '';
  };
  const el = (tag, cls, text) => {
    const n = document.createElement(tag); // no innerHTML: some sites (YouTube) forbid it
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  };
  const showDate = (r, rect, text) => {
    hideDate();
    host = document.createElement('hadi-date');
    for (const [k, v] of [['position', 'fixed'], ['left', '0'], ['top', '0'], ['width', '0'], ['height', '0'], ['z-index', '2147483647']]) {
      host.style.setProperty(k, v, 'important');
    }
    const root = host.attachShadow({ mode: 'closed' });
    try {
      const sheet = new CSSStyleSheet(); // constructed sheets are not blocked by a site's CSP
      sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet];
    } catch {
      /* the card still works, just unstyled */
    }
    const card = el('div', 'card');
    card.append(el('div', 't', 'تبدیل تاریخ به شمسی'), el('div', 'big', r.long), el('div', 'sub', r.weekday + '  ·  ' + r.numeric));
    if (r.assumedYear) card.append(el('div', 'note', 'سال در متن نبود؛ سال ' + r.assumedYear + ' فرض شد'));
    card.append(el('div', 'src', r.source));
    const row = el('div', 'row');
    const copyBtn = (label, value) => {
      const b = el('button', '', label);
      b.addEventListener('click', () => {
        ipcRenderer.send('tab:copyText', value);
        b.textContent = 'کپی شد ✓';
      });
      return b;
    };
    row.append(copyBtn('کپی متن', r.long), copyBtn('کپی عدد', r.numeric));
    card.append(row);
    card.addEventListener('mousedown', (e) => e.preventDefault()); // keep the selection
    root.append(card);
    document.documentElement.append(host);
    // below the end of the selection; above it when there is no room; always inside the window
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    let top = rect.bottom + 8;
    if (top + h > vh - 8) top = Math.max(8, rect.top - h - 8);
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - w / 2, vw - w - 8));
    card.style.left = left + 'px';
    card.style.top = top + 'px';
    shownFor = text;
  };
  const checkSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return hideDate();
    const text = sel.toString().trim();
    if (text.length < 5 || text.length > 90 || !/[0-9۰-۹٠-٩]/.test(text)) return hideDate();
    if (text === shownFor) return;
    ipcRenderer
      .invoke('tab:dateConvert', text)
      .then((r) => {
        const s2 = window.getSelection();
        if (!r || !s2 || s2.isCollapsed || s2.rangeCount === 0 || s2.toString().trim() !== text) return hideDate();
        const range = s2.getRangeAt(0);
        const rects = range.getClientRects();
        const rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
        showDate(r, rect, text);
      })
      .catch(() => {});
  };
  const inCard = (e) => host && e.composedPath().includes(host);
  window.addEventListener('mouseup', (e) => { if (!inCard(e)) setTimeout(checkSelection, 0); }, true);
  window.addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift') setTimeout(checkSelection, 0); }, true);
  window.addEventListener('mousedown', (e) => { if (!inCard(e)) hideDate(); }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideDate(); }, true);
  window.addEventListener('scroll', hideDate, true);
  window.addEventListener('resize', hideDate);
}

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

// v47/v50: the address of the link under the mouse is shown at the bottom LEFT of the page.
// Besides normal links (Chromium tells main, which sends 'hb:linktip') it also reads the links that business platforms hide in
// script: ShowPage('link',''), ShowRun('link',''), ShowDialog('link','','',''), ShowRefresh('link','') in onclick, and ultra-action="..."
if (/^https?:$/.test(location.protocol) && window.top === window) {
  let host = null;
  let box = null;
  let timer = null;
  let custom = false; // the mouse is over an element whose link comes from script / ultra-action
  const ensure = () => {
    if (host && host.isConnected) return true;
    const root = document.documentElement;
    if (!root) return false;
    host = document.createElement('hb-linktip');
    for (const [k, v] of Object.entries({ position: 'fixed', left: '0', bottom: '0', 'z-index': '2147483647', 'pointer-events': 'none' })) host.style.setProperty(k, v, 'important');
    const sh = host.attachShadow({ mode: 'closed' });
    try {
      const css = new CSSStyleSheet();
      css.replaceSync('.t{box-sizing:border-box;max-width:min(92vw,1100px);margin:0 0 8px 8px;padding:5px 11px;border-radius:9px;font:12px/1.5 "Segoe UI",Tahoma,sans-serif;color:#e9f1ef;background:rgba(28,38,36,.94);border:1px solid rgba(255,255,255,.16);box-shadow:0 2px 10px rgba(0,0,0,.35);white-space:normal;overflow-wrap:anywhere;word-break:break-all;direction:ltr;text-align:left;opacity:0;transition:opacity .12s}.t.on{opacity:1}');
      sh.adoptedStyleSheets = [css];
    } catch {
      /* no style: the bubble is still readable */
    }
    box = document.createElement('div');
    box.className = 't';
    sh.appendChild(box);
    root.appendChild(host);
    return true;
  };
  const hide = () => {
    clearTimeout(timer);
    if (box) box.classList.remove('on');
  };
  const show = (url) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!ensure()) return;
      let shown = String(url);
      if (/^https?:/i.test(shown)) {
        try {
          shown = decodeURI(shown);
        } catch {
          /* keep the raw address */
        }
      }
      box.textContent = shown.length > 2000 ? shown.slice(0, 2000) + '…' : shown; // v86: the whole address (wraps over lines)
      box.classList.add('on');
    }, 60);
  };
  ipcRenderer.on('hb:linktip', (_e, url) => {
    if (custom) return; // the script link under the mouse wins over the page address
    if (!url) hide();
    else show(url);
  });
  const CALL_RE = /\bShow(?:Page|Run|Dialog|Refresh)\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/i;
  const URLISH_RE = /(['"])((?:https?:)?\/\/[^'"\s]+|\/[^'"\s]+|[^'"\s]+\.(?:aspx?|php|html?|jsp|do|cgi)(?:\?[^'"\s]*)?)\1/i;
  const customLink = (el) => {
    for (let n = el, i = 0; n && n.nodeType === 1 && i < 6; n = n.parentElement, i++) {
      const ua = n.getAttribute('ultra-action');
      if (ua && ua.trim()) return ua.trim();
      const oc = n.getAttribute('onclick');
      if (oc) {
        let m = CALL_RE.exec(oc);
        if (m && m[2]) return m[2];
        m = URLISH_RE.exec(oc);
        if (m) return m[2];
      }
    }
    return '';
  };
  document.addEventListener('mouseover', (e) => {
    let l = '';
    try {
      l = customLink(e.target);
    } catch {
      l = '';
    }
    if (l) {
      custom = true;
      show(l);
    } else if (custom) {
      custom = false;
      hide();
    }
  }, true);
  document.addEventListener('mouseleave', () => {
    custom = false;
    hide();
  }, true);
}

// v46: the Downloader page (hadidl://app/) controls the download engine; the main process checks the page address on every call
if (location.protocol === 'hadidl:' && window.top === window) {
  contextBridge.exposeInMainWorld('hdl', {
    list: call('hdl:list'),
    add: call('hdl:add'),
    pause: call('hdl:pause'),
    resume: call('hdl:resume'),
    remove: call('hdl:remove'),
    clear: call('hdl:clear'),
    open: call('hdl:open'),
    show: call('hdl:show'),
    copy: call('hdl:copy'),
    pickDir: call('hdl:pickDir'),
    setSettings: call('hdl:setSettings'),
    onUpdate: (cb) => ipcRenderer.on('hdl:update', (_e, jobs) => cb(jobs))
  });
}

// v81: the Player page (hadiplayer://app/): listening statistics are stored by the main process (and synced between computers)
if (location.protocol === 'hadiplayer:' && window.top === window) {
  contextBridge.exposeInMainWorld('hplays', { get: call('plays:get'), add: call('plays:add'), addOld: call('plays:addOld') });
  // v90: likes / dislikes + player settings (stored and synced by the main process)
  contextBridge.exposeInMainWorld('hprefs', { get: call('prefs:get'), song: call('prefs:song'), set: call('prefs:set'), tag: call('prefs:tag'), songTags: call('prefs:songTags'), onChange: (cb) => ipcRenderer.on('prefs:changed', () => cb()) });
}

// v92.9: Note has a small scoped native settings bridge. No file-system or database access on ordinary sites.
if (location.protocol === 'hadinote:' && location.hostname === 'app' && window.top === window) {
  contextBridge.exposeInMainWorld('hnote', {
    getSettings: call('note:settings'),
    choosePath: call('note:choosePath'),
    resetPath: call('note:resetPath'),
    openPath: call('note:openPath'),
    exportZip: call('note:export'),
    importZip: call('note:import'),
    openUpdates: call('note:updates'),
    openLink: call('note:link'),
    onProgress: cb => ipcRenderer.on('note:progress', (_e, v) => cb(v))
  });
}

// v56: the Hadi Drive page (hadidrive://app/): the engine's address and secret token, file dialogs, the password of this computer.
// The main process checks the page address again on every call.
if (location.protocol === 'hadidrive:' && window.top === window) {
  contextBridge.exposeInMainWorld('hdrive', {
    info: call('hdrive:info'),
    pickFiles: call('hdrive:pickFiles'),
    pickFolder: call('hdrive:pickFolder'),
    pickSaveDir: call('hdrive:pickSaveDir'),
    tempDir: call('hdrive:tempDir'),
    openFile: call('hdrive:openFile'),
    tempDiscard: call('hdrive:tempDiscard'),
    pickKey: call('hdrive:pickKey'), // v68
    pickExe: call('hdrive:pickExe'),
    master: call('hdrive:master'), // the sync password of this computer
    hasSaved: call('hdrive:hasSaved'),
    unlockSaved: call('hdrive:unlockSaved'),
    engine: call('hdrive:engine'),
    pathsOf: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } }, // dropped files -> their path on disk
    onEngine: (cb) => ipcRenderer.on('hdrive:engine', (_e, st) => cb(st))
  });
}

// Only local pages (start page, settings, profile picker) get this API. Regular websites get nothing,
// and the main process checks the page address again on every call.
if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('hadiLang', ipcRenderer.sendSync('i18n:lang'));
  contextBridge.exposeInMainWorld('bapi', {
    // start page
    getConfig: call('nt:getConfig'),
    onAppsChanged: (cb) => ipcRenderer.on('nt-apps-changed', () => cb()),
    saveApps: call('nt:saveApps'),
    go: (text) => ipcRenderer.send('nt:go', text),
    open: (text) => ipcRenderer.send('nt:open', text),
    siteIcon: call('nt:siteIcon'),
    pickIcon: call('nt:pickIcon'),
    suggest: call('nt:suggest'),
    getBackground: call('nt:background'),
    onBgChanged: (cb) => ipcRenderer.on('nt-bg-changed', () => cb()),
    bgPick: call('bg:pick'),
    bgMode: call('bg:mode'),
    bgPreview: call('bg:preview'),
    // settings: general / vpn
    getSettings: call('s:get'),
    saveSettings: call('s:save'),
    testProxy: call('s:test'),
    getAbout: call('s:about'),
    // v52: sync between computers
    syState: call('sy:state'),
    sySave: call('sy:save'),
    syPickDir: call('sy:pickDir'),
    syServerTest: call('sy:serverTest'),
    syResetSeen: call('sy:resetSeen'),
    netCfgGet: call('net:cfgGet'),
    netCfgSet: call('net:cfgSet'),
    netHistory: call('net:history'),
    netHistoryClear: call('net:historyClear'),
    syRun: call('sy:run'),
    syClearLog: call('sy:clearLog'),
    syReport: call('sy:report'),
    syReportSave: call('sy:reportSave'),
    syProtSet: call('sy:protSet'),
    syProtJoin: call('sy:protJoin'),
    syProtForget: call('sy:protForget'),
    caState: call('ca:state'),
    caSave: call('ca:save'),
    caPickExe: call('ca:pickExe'),
    caLaunch: call('ca:launch'),
    drState: call('dr:state'),
    drSave: call('dr:save'),
    drPickExe: call('dr:pickExe'),
    drAction: call('dr:action'),
    drCache: call('dr:cache'),
    defStatus: call('def:status'),
    defRegister: call('def:register'),
    sdGet: call('sd:get'),
    sdSave: call('sd:save'),
    sdPickPic: call('sd:pickPic'),
    sdClearPic: call('sd:clearPic'),
    updState: call('upd:state'),
    updCheck: call('upd:check'),
    onUpdState: (cb) => ipcRenderer.on('upd:state', (_e, st) => cb(st)),
    onCfgSynced: (cb) => ipcRenderer.on('cfg:synced', () => cb()),
    v2Pick: call('v2:pick'),
    v2Run: call('v2:run'),
    // settings: cookies / storage (optionally for one profile)
    dataOverview: call('d:overview'),
    deleteDomain: call('d:deleteDomain'),
    clearData: call('d:clear'),
    // settings: manual cookie export/import (one Space, chosen sites -> an .hbck file -> another computer/Space)
    // settings: profiles
    pfList: call('pf:list'),
    pfSaveProfile: call('pf:saveProfile'),
    pfDeleteProfile: call('pf:deleteProfile'),
    pfSaveSite: call('pf:saveSite'),
    pfDeleteSite: call('pf:deleteSite'),
    pfOpen: call('pf:open'),
    // profile picker page
    pkInfo: call('pk:info'),
    pkCreate: call('pk:create'),
    pkChoose: call('pk:choose'),
    // settings: local servers
    svList: call('sv:list'),
    svSave: call('sv:save'),
    svToggle: call('sv:toggle'),
    svDelete: call('sv:delete'),
    svPickFolder: call('sv:pickFolder'),
    svOpen: call('sv:open'),
    // settings: data folder
    bkOpenFolder: call('bk:openFolder'),
    dataDir: call('s:dataDir'),
    dataSize: call('s:dataSize'),
    // settings: password manager
    pwStatus: call('pw:status'),
    pwSetup: call('pw:setup'),
    pwUnlock: call('pw:unlock'),
    pwLock: call('pw:lock'),
    pwChangeMaster: call('pw:changeMaster'),
    pwList: call('pw:list'),
    pwReveal: call('pw:reveal'),
    pwCopy: call('pw:copy'),
    pwDelete: call('pw:delete'),
    pwMove: call('pw:move'),
    pwAdd: call('pw:add'),
    pwExportFile: call('pw:exportFile'),
    pwPickImport: call('pw:pickImport'),
    pwImportFile: call('pw:importFile'),
    pwImportPreview: call('pw:importPreview'),
    pwSetOffer: call('pw:setOffer'),
    pwClearNever: call('pw:clearNever'),
    // settings: servers (log), proxy servers, permissions, downloads, Downloader
    svLog: call('sv:log'),
    svOpenFolder: call('sv:openFolder'),
    pgOpen: call('pg:open'),
    upList: call('up:list'),
    upSave: call('up:save'),
    upDelete: call('up:delete'),
    upSetActive: call('up:setActive'),
    pmList: call('pm:list'),
    pmDelete: call('pm:delete'),
    pmClear: call('pm:clear'),
    pmExport: call('pm:export'),
    pmImport: call('pm:import'),
    dlPickDir: call('dl:pickDir'),
    hdlOpenApp: call('hdl:openApp'),
    // bookmarks (manager page + settings tab)
    bmList: call('bm:list'),
    bmSave: call('bm:save'),
    bmDelete: call('bm:delete'),
    bmMove: call('bm:move'),
    bmOpen: call('bm:open'),
    bmSetMode: call('bm:setMode'),
    apList: call('ap:list'),
    apSave: call('ap:save'),
    apDelete: call('ap:delete'),
    apMove: call('ap:move'),
    apPickIcon: call('ap:pickIcon'),
    svPickFolder: call('sv:pickFolder'),
    bmExport: call('bm:export'),
    bmImport: call('bm:import'),
    // settings: element blocker, log, crash page
    blkList: call('blk:list'),
    blkDelete: call('blk:delete'),
    blkClear: call('blk:clear'),
    logTail: call('log:tail'),
    logOpenDir: call('log:openDir'),
    logInfo: call('log:info'),
    crReload: call('cr:reload'),
    // "this site did not open" page (v20)
    workGet: call('work:get'),
    workSave: call('work:save'),
    workAdd: call('work:add'),
    workRemove: call('work:remove'),
    workOpenTasks: call('work:openTasks'),
    workOpenSite: call('work:openSite'),
    workExport: call('work:export'),
    workImport: call('work:import'),
    neRetry: call('ne:retry'),
    neRoute: call('ne:route'),
    neHome: call('ne:home'),
    neVpnSettings: call('ne:vpnSettings'),
    // history page
    hsList: call('hs:list'),
    hsDays: call('hs:days'),
    hsDelete: call('hs:delete'),
    hsClear: call('hs:clear'),
    hsOpen: call('hs:open'),
    // downloads page
    dlList: call('dl:list'),
    dlCancel: call('dl:cancel'),
    dlPause: call('dl:pause'),
    dlResume: call('dl:resume'),
    dlRemove: call('dl:remove'),
    dlClear: call('dl:clear'),
    dlOpen: call('dl:open'),
    dlShow: call('dl:show'),
    dlOpenDir: call('dl:openDir')
  });
}

// ---------------------------------------------------------------- password manager (normal web pages, top frame only)
// The page never talks to the password file: it only reports a login that was just typed, and asks main whether
// this site has a saved login in the current Space. The password arrives here only to be put in the form.
if (/^https?:$/.test(location.protocol) && window.top === window) {
  const isShown = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const passFields = () => [...document.querySelectorAll('input[type="password"]')].filter(isShown);
  const userFieldFor = (pw) => {
    const scope = pw.form || document;
    const all = [...scope.querySelectorAll('input')].filter((el) => {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      return ['text', 'email', 'tel', 'number', 'url'].includes(t) && isShown(el);
    });
    let best = null;
    for (const el of all) {
      if (el.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING) best = el; // the last one before the password
    }
    return best;
  };
  const setVal = (el, v) => {
    if (!el) return;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, v); // works with React/Vue style controlled inputs
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  let filledFor = null; // the password field already filled, so we never overwrite what the user types
  const tryFill = async () => {
    const pws = passFields();
    if (!pws.length) return;
    const pw = pws[0];
    if (filledFor === pw || pw.value) return;
    let r;
    try {
      r = await ipcRenderer.invoke('pw:probe');
    } catch {
      return;
    }
    if (!r || r.state !== 'ready' || !r.users || !r.users.length) return;
    const cred = await ipcRenderer.invoke('pw:fill', r.users[0].id); // most recently used login of this site in this Space (work sites: the usual user of the Space)
    if (!cred) return;
    filledFor = pw;
    const u = userFieldFor(pw);
    if (u && !u.value) setVal(u, cred.user);
    setVal(pw, cred.pass);
    if (r.submit && pw.form) {
      // v21: work sites: the login form is sent by itself (main allows this once a minute per site)
      setTimeout(() => {
        try {
          pw.form.requestSubmit();
        } catch {
          /* the form refused */
        }
      }, 300);
    }
  };

  let lastSent = '';
  let lastAt = 0;
  const report = () => {
    const pw = passFields().find((el) => el.value);
    if (!pw) return;
    const u = userFieldFor(pw);
    const user = u ? u.value : '';
    const sig = user + '\u0000' + pw.value;
    if (sig === lastSent && Date.now() - lastAt < 4000) return;
    lastSent = sig;
    lastAt = Date.now();
    ipcRenderer.send('pw:captured', { user, pass: pw.value });
  };
  document.addEventListener('submit', report, true);
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest && e.target.closest('button, input[type="submit"], input[type="button"], [role="button"]');
    if (b) setTimeout(report, 0);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') report();
  }, true);

  let t = 0;
  const schedule = () => {
    clearTimeout(t);
    t = setTimeout(tryFill, 350);
  };
  window.addEventListener('DOMContentLoaded', () => {
    schedule();
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true }); // login forms that appear later
  });
  // v20: the user picked one of several logins in the list under the toolbar
  ipcRenderer.on('pw-fill-id', async (_e, id) => {
    const pws = passFields();
    if (!pws.length) return;
    const pw = pws[0];
    let cred;
    try {
      cred = await ipcRenderer.invoke('pw:fill', id);
    } catch {
      return;
    }
    if (!cred) return;
    filledFor = pw;
    const u = userFieldFor(pw);
    if (u) setVal(u, cred.user);
    setVal(pw, cred.pass);
  });
  ipcRenderer.on('pw-retry', () => {
    filledFor = null;
    tryFill();
  });
}


// ---------------------------------------------------------------- v24: Instagram download button
// On an open post / reel a small "Download" pill sits on the corner of the picture. A click first tries to get the file
// straight from Instagram (the page's own login is used); when that is not possible the link is copied and the
// Telegram bot chosen in Settings is opened. All text is built with createElement (Instagram forbids innerHTML).
if (window.top === window && /(^|\.)instagram\.com$/.test(location.hostname)) {
  const T = {
    fa: { btn: 'دانلود', busy: 'در حال دریافت…', ok: (n) => (n > 1 ? n + ' فایل در حال دانلود است' : 'دانلود شروع شد'), bot: 'لینک کپی شد و ربات تلگرام باز شد؛ لینک را در چت ربات Paste کن', err: 'دانلود نشد' },
    en: { btn: 'Download', busy: 'Fetching…', ok: (n) => (n > 1 ? n + ' files are downloading' : 'Download started'), bot: 'Link copied and the Telegram bot opened; paste the link in the bot chat', err: 'Download failed' }
  };
  const CSS = `
    .pill { position: fixed; display: flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px; box-sizing: border-box; direction: rtl;
      background: rgba(20,22,28,.82); color: #fff; border: 1px solid rgba(255,255,255,.28); border-radius: 16px; cursor: pointer;
      font: 600 13px \"Segoe UI\", Tahoma, system-ui, sans-serif; -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
      box-shadow: 0 4px 14px rgba(0,0,0,.4); user-select: none; white-space: nowrap; }
    .pill:hover { background: #0e9488; border-color: #0e9488; }
    .pill.busy { opacity: .75; pointer-events: none; }
    .pill svg { width: 15px; height: 15px; stroke: currentColor; fill: none; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .msg { position: fixed; max-width: 320px; padding: 8px 12px; box-sizing: border-box; direction: rtl; text-align: right; background: #1c1f25; color: #e6e8ee;
      border: 1px solid #2c3240; border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.45); font: 12.5px/1.7 \"Segoe UI\", Tahoma, system-ui, sans-serif; }`;
  const POST_RE = /\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/;
  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let cfgOn = true;
  let lang = 'fa';
  let host = null;
  let pill = null;
  let msg = null;
  let label = null;
  let msgTimer = 0;
  let busy = false;
  const tr = () => T[lang] || T.fa;
  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  };
  const postInfo = () => {
    const m = POST_RE.exec(location.pathname);
    if (!m) return null;
    const kind = /\/(reel|reels)\//.test(location.pathname) ? 'reel' : /\/tv\//.test(location.pathname) ? 'tv' : 'p';
    return { code: m[1], url: 'https://www.instagram.com/' + kind + '/' + m[1] + '/' };
  };
  const mediaId = (code) => {
    let id = 0n;
    for (const ch of code.slice(0, 11)) {
      const i = ALPHA.indexOf(ch);
      if (i < 0) return '';
      id = id * 64n + BigInt(i);
    }
    return id.toString();
  };
  // the biggest picture / video of the post that is open (the modal on top, otherwise the post page)
  const postRoot = () => {
    const dlg = document.querySelector('[role="dialog"] article') || document.querySelector('div[role="dialog"]');
    return dlg || document.querySelector('main article') || document.querySelector('article') || document.querySelector('main');
  };
  const bigMedia = () => {
    const root = postRoot();
    if (!root) return null;
    let best = null;
    let area = 0;
    for (const el of root.querySelectorAll('video, img')) {
      const r = el.getBoundingClientRect();
      if (r.width < 200 || r.height < 200 || r.bottom < 0 || r.top > innerHeight) continue;
      if (r.width * r.height > area) { area = r.width * r.height; best = el; }
    }
    return best;
  };
  const place = () => {
    if (!host || !pill) return;
    const m = bigMedia();
    let left = innerWidth / 2 - 50;
    let top = 14;
    if (m) {
      const r = m.getBoundingClientRect();
      left = r.left + 12;
      top = Math.max(12, r.top + 12);
    }
    left = Math.max(8, Math.min(left, innerWidth - 120));
    top = Math.max(8, Math.min(top, innerHeight - 48));
    pill.style.left = left + 'px';
    pill.style.top = top + 'px';
    if (msg) {
      msg.style.left = left + 'px';
      msg.style.top = Math.min(top + 40, innerHeight - 70) + 'px';
    }
  };
  const showMsg = (text, ms) => {
    if (!host) return;
    if (!msg) {
      msg = mk('div', 'msg');
      host.shadowRoot_.append(msg);
    }
    msg.textContent = text;
    place();
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => { if (msg) msg.remove(); msg = null; }, ms || 6000);
  };
  const setLabel = (t) => { if (label) label.textContent = t; };

  // 1) the files straight from Instagram's own API (works while logged in), 2) the picture on screen
  const collect = (item) => {
    const out = [];
    const one = (n) => {
      if (!n) return;
      const v = n.video_versions && n.video_versions[0] && n.video_versions[0].url;
      const i = n.image_versions2 && n.image_versions2.candidates && n.image_versions2.candidates[0] && n.image_versions2.candidates[0].url;
      if (v) out.push(v);
      else if (i) out.push(i);
    };
    if (item && Array.isArray(item.carousel_media) && item.carousel_media.length) item.carousel_media.forEach(one);
    else one(item);
    return out;
  };
  const viaApi = async (code) => {
    const id = mediaId(code);
    if (!id) return [];
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch('https://www.instagram.com/api/v1/media/' + id + '/info/', {
        credentials: 'include',
        signal: ctl.signal,
        headers: { 'X-IG-App-ID': '936619743392459', 'X-ASBD-ID': '129477', 'X-Requested-With': 'XMLHttpRequest' }
      });
      if (!r.ok) return [];
      const j = await r.json();
      return collect(j && j.items && j.items[0]);
    } catch {
      return [];
    } finally {
      clearTimeout(to);
    }
  };
  const viaScreen = () => {
    const m = bigMedia();
    if (!m) return [];
    const src = m.currentSrc || m.src || '';
    return /^https:/i.test(src) ? [src] : []; // a video on screen is a blob: it can not be saved this way
  };
  const run = async () => {
    if (busy) return;
    const info = postInfo();
    if (!info) return;
    busy = true;
    pill.classList.add('busy');
    setLabel(tr().busy);
    try {
      const r = await ipcRenderer.invoke('ig:state');
      let urls = [];
      const screen = bigMedia();
      let isVideo = !!(screen && screen.tagName === 'VIDEO'); // a video pin: never download its cover picture
      if (r && r.mode !== 'bot') {
        for (const get of [() => viaApi(id), () => viaPage(id)]) {
          const arr = await get();
          if (arr && arr.isVideo) isVideo = true;
          urls = await withGuess(arr || []);
          if (urls.length) break;
        }
        if (!urls.length && !isVideo) urls = viaScreen();
      }
      if (urls.length) {
        const n = await ipcRenderer.invoke('ig:save', { urls, post: info.url });
        if (n > 0) return showMsg(tr().ok(n), 4500);
      }
      const ok = await ipcRenderer.invoke('ig:bot', info.url);
      showMsg(ok ? tr().bot : tr().err, ok ? 9000 : 5000);
    } catch {
      showMsg(tr().err, 5000);
    } finally {
      busy = false;
      if (pill) pill.classList.remove('busy');
      setLabel(tr().btn);
    }
  };
  const build = () => {
    host = document.createElement('hadi-igdl');
    for (const [k, v] of [['position', 'fixed'], ['left', '0'], ['top', '0'], ['width', '0'], ['height', '0'], ['z-index', '2147483647']]) host.style.setProperty(k, v, 'important');
    const root = host.attachShadow({ mode: 'closed' });
    host.shadowRoot_ = root;
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet];
    } catch {
      /* unstyled but still works */
    }
    pill = mk('button', 'pill');
    pill.type = 'button';
    pill.title = 'Instagram';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p1.setAttribute('d', 'M12 4v10M7.5 10l4.5 4.5 4.5-4.5M5 19h14');
    svg.append(p1);
    label = mk('span', '', tr().btn);
    pill.append(svg, label);
    pill.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); run(); });
    pill.addEventListener('mousedown', (e) => e.stopPropagation());
    root.append(pill);
    (document.body || document.documentElement).append(host);
    place();
  };
  const drop = () => {
    if (host) host.remove();
    host = pill = msg = label = null;
  };
  const tick = () => {
    if (!cfgOn || !postInfo()) return drop();
    if (host && !host.isConnected) drop();
    if (!host) build();
    place();
  };
  ipcRenderer.invoke('ig:state').then((r) => {
    if (r) { cfgOn = r.enabled !== false; lang = r.lang === 'en' ? 'en' : 'fa'; }
    setInterval(tick, 500);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
  }).catch(() => {});
}


// ---------------------------------------------------------------- v86: Pinterest download button
// On an open pin a small "Download" pill sits on the corner of the picture / video. A click first tries to get the file
// straight from Pinterest (the page's own login is used); when that is not possible the pin link goes to the Telegram bot
// chosen in Settings (PinterestDownloaderDevsBot by default). All text is built with createElement.
if (window.top === window && /(^|\.)pinterest\.[a-z.]{2,}$/.test(location.hostname)) {
  const T = {
    fa: { btn: 'دانلود', busy: 'در حال دریافت…', ok: (n) => (n > 1 ? n + ' فایل در حال دانلود است' : 'دانلود شروع شد'), bot: 'لینک کپی شد و ربات تلگرام باز شد؛ لینک را در چت ربات Paste کن', err: 'دانلود نشد' },
    en: { btn: 'Download', busy: 'Fetching…', ok: (n) => (n > 1 ? n + ' files are downloading' : 'Download started'), bot: 'Link copied and the Telegram bot opened; paste the link in the bot chat', err: 'Download failed' }
  };
  const CSS = `
    .pill { position: fixed; display: flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px; box-sizing: border-box; direction: rtl;
      background: rgba(20,22,28,.82); color: #fff; border: 1px solid rgba(255,255,255,.28); border-radius: 16px; cursor: pointer;
      font: 600 13px \"Segoe UI\", Tahoma, system-ui, sans-serif; -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
      box-shadow: 0 4px 14px rgba(0,0,0,.4); user-select: none; white-space: nowrap; }
    .pill:hover { background: #0e9488; border-color: #0e9488; }
    .pill.busy { opacity: .75; pointer-events: none; }
    .pill svg { width: 15px; height: 15px; stroke: currentColor; fill: none; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .msg { position: fixed; max-width: 320px; padding: 8px 12px; box-sizing: border-box; direction: rtl; text-align: right; background: #1c1f25; color: #e6e8ee;
      border: 1px solid #2c3240; border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.45); font: 12.5px/1.7 \"Segoe UI\", Tahoma, system-ui, sans-serif; }`;
  const PIN_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?pin\/(\d{5,25})/i;
  let cfgOn = true;
  let lang = 'fa';
  let host = null;
  let pill = null;
  let msg = null;
  let label = null;
  let msgTimer = 0;
  let busy = false;
  const tr = () => T[lang] || T.fa;
  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  };
  const pinId = () => {
    const m = PIN_RE.exec(location.pathname);
    return m ? m[1] : '';
  };
  const bigMedia = () => {
    const root = document.querySelector('[data-test-id="closeup-body"], [data-test-id="pin-closeup-image"], [data-test-id="closeup-image"], main') || document.body;
    let best = null;
    let area = 0;
    for (const el of root.querySelectorAll('video, img')) {
      const r = el.getBoundingClientRect();
      if (r.width < 200 || r.height < 200 || r.bottom < 0 || r.top > innerHeight) continue;
      if (r.width * r.height > area) { area = r.width * r.height; best = el; }
    }
    return best;
  };
  const place = () => {
    if (!host || !pill) return;
    const m = bigMedia();
    let left = innerWidth / 2 - 50;
    let top = 14;
    if (m) {
      const r = m.getBoundingClientRect();
      left = r.left + 12;
      top = Math.max(12, r.top + 12);
    }
    left = Math.max(8, Math.min(left, innerWidth - 120));
    top = Math.max(8, Math.min(top, innerHeight - 48));
    pill.style.left = left + 'px';
    pill.style.top = top + 'px';
    if (msg) {
      msg.style.left = left + 'px';
      msg.style.top = Math.min(top + 40, innerHeight - 70) + 'px';
    }
  };
  const showMsg = (text, ms) => {
    if (!host) return;
    if (!msg) {
      msg = mk('div', 'msg');
      host.shadowRoot_.append(msg);
    }
    msg.textContent = text;
    place();
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => { if (msg) msg.remove(); msg = null; }, ms || 6000);
  };
  const setLabel = (t) => { if (label) label.textContent = t; };

  const isPin = (u) => /^https:\/\/[a-z0-9.-]*pinimg\.com\//i.test(u);
  // the best mp4 of a video_list ({ V_720P: { url, width }, V_HLSV3_MOBILE: { url: ...m3u8 } ... }): HLS playlists can not be saved as one file
  const bestVideo = (vl) => {
    let best = '';
    let w = -1;
    for (const k of Object.keys(vl || {})) {
      const v = vl[k];
      if (!v || typeof v.url !== 'string' || !/\.mp4(\?|$)/i.test(v.url) || !isPin(v.url)) continue;
      const vw = Number(v.width) || 0;
      if (vw > w) { w = vw; best = v.url; }
    }
    return best;
  };
  const origImg = (im) => {
    if (!im) return '';
    const o = (im.orig && im.orig.url) || (im.originals && im.originals.url);
    if (o && isPin(o)) return o;
    let best = '';
    let w = -1;
    for (const k of Object.keys(im)) {
      const v = im[k];
      if (v && typeof v.url === 'string' && isPin(v.url) && (Number(v.width) || 0) > w) { w = Number(v.width) || 0; best = v.url; }
    }
    return best;
  };
  // the files of one pin object (normal pin, video pin, carousel, story pin)
  // out.isVideo = the pin is a video (even when no mp4 was found: then the cover picture must NOT be downloaded instead)
  // out.hls = playlist addresses; the mp4 next to them is looked for by the main process (pin:probe)
  const collect = (d) => {
    const out = [];
    out.isVideo = false;
    out.hls = [];
    const add = (u) => { if (u && !out.includes(u)) out.push(u); };
    if (!d || typeof d !== 'object') return out;
    const video = (vl) => {
      if (!vl || typeof vl !== 'object' || !Object.keys(vl).length) return;
      out.isVideo = true;
      const v = bestVideo(vl);
      if (v) { add(v); return; }
      for (const k of Object.keys(vl)) {
        const u = vl[k] && vl[k].url;
        if (typeof u === 'string' && /\.m3u8(\?|$)/i.test(u) && isPin(u)) out.hls.push(u);
      }
    };
    video(d.videos && d.videos.video_list);
    const slots = d.carousel_data && d.carousel_data.carousel_slots;
    if (Array.isArray(slots)) for (const sl of slots) add(origImg(sl && sl.images));
    const pages = d.story_pin_data && d.story_pin_data.pages;
    if (Array.isArray(pages)) {
      for (const pg of pages) {
        for (const b of (pg && pg.blocks) || []) {
          if (b && b.video && b.video.video_list) video(b.video.video_list);
          else if (b && b.image) add(origImg(b.image.images));
        }
      }
    }
    if (!out.length && !out.isVideo) add(origImg(d.images));
    return out;
  };
  // the mp4 files that usually sit next to an HLS playlist (checked one by one by the main process)
  const mp4Guesses = (list) => {
    const out = [];
    for (const u of list) {
      const base = u.split('?')[0];
      out.push(
        base.replace('/hls/', '/720p/').replace(/\.m3u8$/i, '.mp4'),
        base.replace('/hls/', '/expMp4/').replace(/\.m3u8$/i, '.mp4'),
        base.replace('/hls/', '/720p/').replace(/_[A-Za-z0-9]+\.m3u8$/i, '.mp4'),
        base.replace('/hls/', '/expMp4/').replace(/_[A-Za-z0-9]+\.m3u8$/i, '.mp4')
      );
    }
    return [...new Set(out)].filter((x) => /\.mp4$/i.test(x));
  };
  const withGuess = async (arr) => {
    if (arr.length || !arr.hls || !arr.hls.length) return arr;
    try {
      const ok = await ipcRenderer.invoke('pin:probe', mp4Guesses(arr.hls));
      if (ok) return Object.assign([ok], { isVideo: true, hls: arr.hls });
    } catch {
      /* no mp4 found */
    }
    return arr;
  };
  // 1) Pinterest's own pin API (same address the page itself uses, the login of the page is used)
  const viaApi = async (id) => {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 12000);
    try {
      const src = '/pin/' + id + '/';
      const data = JSON.stringify({ options: { id, field_set_key: 'detailed', noCache: true }, context: {} });
      const r = await fetch(location.origin + '/resource/PinResource/get/?source_url=' + encodeURIComponent(src) + '&data=' + encodeURIComponent(data), {
        credentials: 'include',
        signal: ctl.signal,
        headers: { Accept: 'application/json, text/javascript, */*, q=0.01', 'X-Requested-With': 'XMLHttpRequest', 'X-Pinterest-AppState': 'active', 'X-Pinterest-Source-Url': src, 'X-Pinterest-PWS-Handler': 'www/pin/[id].js' }
      });
      if (!r.ok) return [];
      const j = await r.json();
      return collect(j && j.resource_response && j.resource_response.data);
    } catch {
      return [];
    } finally {
      clearTimeout(to);
    }
  };
  // 2) the data the page was delivered with (script tags with JSON)
  const findPin = (node, id, depth) => {
    if (!node || typeof node !== 'object' || depth > 12) return null;
    if (!Array.isArray(node) && String(node.id) === id && (node.images || node.videos || node.story_pin_data || node.carousel_data)) return node;
    for (const k of Object.keys(node)) {
      const r = findPin(node[k], id, depth + 1);
      if (r) return r;
    }
    return null;
  };
  const viaPage = (id) => {
    for (const sel of ['script#__PWS_INITIAL_PROPS__', 'script#__PWS_DATA__', 'script[data-relay-response="true"]']) {
      for (const el of document.querySelectorAll(sel)) {
        try {
          const d = findPin(JSON.parse(el.textContent), id, 0);
          const out = d ? collect(d) : [];
          if (out.length) return out;
        } catch {
          /* not json */
        }
      }
    }
    return [];
  };
  // 3) the picture on screen, in its original size
  const viaScreen = () => {
    const m = bigMedia();
    if (!m) return [];
    const src = m.currentSrc || m.src || '';
    if (m.tagName === 'VIDEO' || !/^https:/i.test(src) || !isPin(src)) return []; // a video on screen is a blob: it can not be saved this way
    return [m.tagName === 'IMG' ? src.replace(/\/(?:\d+x(?:\d+)?|[a-z]+_?\d*x?)\//i, '/originals/') : src];
  };
  const run = async () => {
    if (busy) return;
    const id = pinId();
    if (!id) return;
    busy = true;
    pill.classList.add('busy');
    setLabel(tr().busy);
    try {
      const r = await ipcRenderer.invoke('pin:state');
      let urls = [];
      if (r && r.mode !== 'bot') {
        urls = await viaApi(id);
        if (!urls.length) urls = viaPage(id);
        if (!urls.length) urls = viaScreen();
      }
      if (urls.length) {
        const n = await ipcRenderer.invoke('pin:save', { urls });
        if (n > 0) return showMsg(tr().ok(n), 4500);
      }
      const ok = await ipcRenderer.invoke('pin:bot', id);
      showMsg(ok ? tr().bot : tr().err, ok ? 9000 : 5000);
    } catch {
      showMsg(tr().err, 5000);
    } finally {
      busy = false;
      if (pill) pill.classList.remove('busy');
      setLabel(tr().btn);
    }
  };
  const build = () => {
    host = document.createElement('hadi-pindl');
    for (const [k, v] of [['position', 'fixed'], ['left', '0'], ['top', '0'], ['width', '0'], ['height', '0'], ['z-index', '2147483647']]) host.style.setProperty(k, v, 'important');
    const root = host.attachShadow({ mode: 'closed' });
    host.shadowRoot_ = root;
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet];
    } catch {
      /* unstyled but still works */
    }
    pill = mk('button', 'pill');
    pill.type = 'button';
    pill.title = 'Pinterest';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p1.setAttribute('d', 'M12 4v10M7.5 10l4.5 4.5 4.5-4.5M5 19h14');
    svg.append(p1);
    label = mk('span', '', tr().btn);
    pill.append(svg, label);
    pill.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); run(); });
    pill.addEventListener('mousedown', (e) => e.stopPropagation());
    root.append(pill);
    (document.body || document.documentElement).append(host);
    place();
  };
  const drop = () => {
    if (host) host.remove();
    host = pill = msg = label = null;
  };
  const tick = () => {
    if (!cfgOn || !pinId()) return drop();
    if (host && !host.isConnected) drop();
    if (!host) build();
    place();
  };
  ipcRenderer.invoke('pin:state').then((r) => {
    if (r) { cfgOn = r.enabled !== false; lang = r.lang === 'en' ? 'en' : 'fa'; }
    setInterval(tick, 500);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
  }).catch(() => {});
}


// ---------------------------------------------------------------- v24.1: Telegram Web: paste the Instagram / Pinterest link into the bot chat and send it
// Only after the "Download" button of an Instagram post sent the link here (main process holds it for 3 minutes), and only
// when the open chat really is the chosen bot (the address ends with #@botname); otherwise nothing is sent.
if (window.top === window && /(^|\.)web\.telegram\.org$/.test(location.hostname)) {
  ipcRenderer.invoke('tg:pending').then((job) => {
    if (!job || !job.link || !job.bot) return;
    const want = '@' + String(job.bot).toLowerCase();
    let tries = 0;
    let busy = false;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const box = () => {
      for (const el of document.querySelectorAll('.input-message-input[contenteditable="true"], #editable-message-text, div[contenteditable="true"][data-placeholder]')) {
        if (el.offsetParent) return el;
      }
      return null;
    };
    const t = setInterval(async () => {
      if (busy) return;
      if (++tries > 360) return clearInterval(t);
      if (!decodeURIComponent(location.hash).toLowerCase().includes(want)) return;
      const b = box();
      if (!b) return;
      busy = true;
      clearInterval(t);
      try {
        await sleep(900); // let the chat finish opening
        b.focus();
        document.execCommand('selectAll', false);
        document.execCommand('insertText', false, job.link);
        await sleep(450);
        if (!(b.textContent || '').includes(job.link.slice(0, 40))) return;
        const btn = document.querySelector('button.btn-send, .btn-send-container button, button[aria-label="Send Message"], button.Button.send');
        if (btn) btn.click();
        else for (const type of ['keydown', 'keypress', 'keyup']) b.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      } catch {
        /* the link is on the clipboard anyway */
      }
    }, 500);
  }).catch(() => {});
}

// ---------------------------------------------------------------- HadiPlayer only: remember the page's media-session handlers
// so the keyboard media keys (Play/Pause, Next, Previous) can drive the player even when it is hidden.
if (process.argv.includes('--hadi-player')) {
  webFrame.executeJavaScript(`(function(){try{var ms=navigator.mediaSession;if(!ms||window.__hadiMS)return;var H={};var orig=ms.setActionHandler.bind(ms);ms.setActionHandler=function(a,f){H[a]=f;return orig(a,f)};window.__hadiMS=function(a){if(H[a]){try{H[a]({action:a});return true}catch(e){}}return false}}catch(e){}})();`);
}

// v78: the sign-in hosts' identity (Firefox, no userAgentData) is set by main.js (headers + CDP); nothing is faked here any more.

