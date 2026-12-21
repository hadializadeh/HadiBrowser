const { app, protocol, Notification, Tray, nativeImage, BrowserWindow, WebContentsView, ipcMain, Menu, nativeTheme, session, dialog, shell, safeStorage, net: electronNet, clipboard, screen, globalShortcut, webContents: allWebContents } = require('electron');
const crypto = require('crypto');
const os = require('os');
const syncLib = require('./sync'); // v52: sync between computers through a cloud folder
const spaceKeys = require('./spacekeys');
const sdSync = require('./sdsync'); // v91.6
const M3 = require('./merge3'); // v91.7: three-way merge with deletions (sync.js keeps the base of every part) // v89: Spaces (and their cookies) are matched by name between computers
const serverSync = require('./serversync'); // v70: sync through your own server (when pCloud / the international internet is not reachable)
const cloudApps = require('./cloudapps'); // v55: starts the pCloud program when it is not running
const net = require('net');
const proxyLib = require('./proxy');
const localServers = require('./localserver');
const v2ray = require('./v2ray');
const permissions = require('./permissions');
const downloads = require('./downloads');
const history = require('./history');
const suggest = require('./suggest');
const logger = require('./logger');
const dns = require('dns');
const netcheck = require('./netcheck');
const updater = require('./updater'); // v42: updates from GitHub Releases
const { Engine: HdlEngine } = require('./hdl'); // v46: the Downloader (built-in app)
const noteLib = require('./notemgr');
let noteMgr = null;
const driveMgrLib = require('./drivemgr'); // v56: Hadi Drive (encrypted cloud drive on Telegram): starts / watches HadiDrive.exe
const { EventEmitter } = require('events');
const { execFile } = require('child_process');
const bm = require('./bookmarks');
const blocker = require('./blocker');
const vault = require('./vault');
const datejalali = require('./datejalali');
const pwlib = require('./passwords');
const translateEn = require('./i18n/core').make(require('./i18n/en.js'));
let uiLang = 'en'; // 'en' (default) | 'fa'; mirrors cfg.language
const T = (s) => (uiLang === 'en' ? translateEn(s) : s);
let menuBuildRaw = null; // v23: Menu.buildFromTemplate without the automatic translation
let menuTranslate = (t) => t;
{
  // native menus and dialogs go through the translator, so no call site has to care about the language
  const trTemplate = (t) => (Array.isArray(t) ? t.map((i) => ({ ...i, ...(i.label ? { label: T(i.label) } : {}), ...(i.sublabel ? { sublabel: T(i.sublabel) } : {}), ...(i.submenu ? { submenu: trTemplate(i.submenu) } : {}) })) : t);
  const origBuild = Menu.buildFromTemplate.bind(Menu);
  Menu.buildFromTemplate = (t) => origBuild(trTemplate(t));
  menuBuildRaw = origBuild;
  menuTranslate = trTemplate;
  const trOpts = (o) => {
    if (!o || typeof o !== 'object') return o;
    const c = { ...o };
    for (const k of ['message', 'detail', 'title', 'buttonLabel', 'checkboxLabel']) if (typeof c[k] === 'string') c[k] = T(c[k]);
    if (Array.isArray(c.buttons)) c.buttons = c.buttons.map(T);
    if (Array.isArray(c.filters)) c.filters = c.filters.map((f) => ({ ...f, name: T(f.name) }));
    return c;
  };
  for (const fn of ['showMessageBox', 'showMessageBoxSync', 'showOpenDialog', 'showOpenDialogSync', 'showSaveDialog', 'showSaveDialogSync']) {
    const orig = dialog[fn].bind(dialog);
    dialog[fn] = (...a) => {
      const i = a.length > 1 && typeof a[1] === 'object' ? 1 : 0;
      a[i] = trOpts(a[i]);
      return orig(...a);
    };
  }
}
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// Only one HadiBrowser at a time: two copies fighting over the same profile folder can lose cookies.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

const CHROME_H = 84; // tab bar (38) + toolbar (46)
const NEWTAB = pathToFileURL(path.join(__dirname, 'newtab', 'newtab.html')).href;
const SETTINGS = pathToFileURL(path.join(__dirname, 'settings', 'settings.html')).href;
const PICKER = pathToFileURL(path.join(__dirname, 'picker', 'picker.html')).href;
const SETTINGS_ALIAS = 'hadibrowser://settings';
const PICKER_ALIAS = 'hadibrowser://profile';
const HISTORY = pathToFileURL(path.join(__dirname, 'history', 'history.html')).href;
const DOWNLOADS = pathToFileURL(path.join(__dirname, 'downloads', 'downloads.html')).href;
const HISTORY_ALIAS = 'hadibrowser://history';
const DOWNLOADS_ALIAS = 'hadibrowser://downloads';
const BOOKMARKS = pathToFileURL(path.join(__dirname, 'bookmarks', 'bookmarks.html')).href;
const CRASH = pathToFileURL(path.join(__dirname, 'crash', 'crash.html')).href;
const BOOKMARKS_ALIAS = 'hadibrowser://bookmarks';
const CRASH_ALIAS = 'hadibrowser://crash';
const NETERR = pathToFileURL(path.join(__dirname, 'neterror', 'neterror.html')).href; // v20: "this site did not open" page
const FIND_H = 40; // height of the find-in-page bar
const DT_BAR_H = 30; // v34: the bar inside the DevTools (move / close)
const DT_GAP = 6; // v30: the splitter between the page and the docked DevTools
const SIDEBAR_W = 56; // width of the Spaces column on the left
const BMBAR_H = 32; // height of the bookmark bar
const CFG_VERSION = 2;
const ROOT_IDS = ['bar', 'other'];
// v16.2: the keys that can be given to a profile (F5 reloads the page and F12 opens DevTools, so they are left out)
const FKEYS = ['F1', 'F2', 'F3', 'F4', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11'];

// ---------------------------------------------------------------- config
// v16: the start page no longer has the Hadi apps (they stay in the top bar); the user adds their own sites
const DEFAULT_APPS = [];

// v17: "full" = the author's own build (private Hadi apps included), "friend" = the build that is handed to other people
const EDITION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'edition.json'), 'utf8')).edition === 'friend' ? 'friend' : 'full';
  } catch {
    return 'full';
  }
})();

// v40: the Player lives INSIDE the browser: it is served by our own address hadiplayer://app/ (no port, no local server),
// so another program using port 8081 (or any other port) can never be opened instead of it.
const PLAYER_URL = 'hadiplayer://app/';
const DOWNLOADER_URL = 'hadidl://app/'; // v46: the Downloader page, also served from inside the browser
const JSON_URL = 'hadijson://app/'; // v86: Json Parser (checks JSON on this computer only)
const NOTE_URL = 'hadinote://app/'; // v92.9: local notes and documents
const DRIVE_URL = 'hadidrive://app/'; // v56: the Hadi Drive page (file explorer); the engine is the separate HadiDrive.exe
protocol.registerSchemesAsPrivileged([
  { scheme: 'hadiplayer', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, allowServiceWorkers: true } },
  { scheme: 'hadidl', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'hadidrive', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: 'hadinote', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  { scheme: 'hadijson', privileges: { standard: true, secure: true, supportFetchAPI: true } }
]);

// v14: the apps that live in the top bar (next to the window buttons). They belong to the general space.
// v17: every app has an id; { hidden } = not shown, { mini } = opens as a popup, { size: 'large' } = a big popup,
// { notify } = a blue dot shows when the page has something unread, { private } = only in the author's build.
const DEFAULT_TOP_APPS = [
  { id: 'player', name: 'پلیر', url: PLAYER_URL, icon: 'App/HadiPlayer.png', mini: true },
  { id: 'downloader', name: 'Downloader', url: DOWNLOADER_URL, icon: 'App/Downloader.png', mini: true },
  { id: 'drive', name: 'Hadi Drive', url: DRIVE_URL, icon: 'App/HadiDrive.png', mini: true, size: 'large' }, // v56
  { id: 'note', name: 'Note', url: NOTE_URL, icon: 'App/Note.png', mini: true, size: 'large' }, // v92.9
  { id: 'jsonparser', name: 'Json Parser', url: JSON_URL, icon: 'App/JsonParser.png', mini: true, size: 'large' }, // v86
  { id: 'telegram', name: 'تلگرام', url: 'https://web.telegram.org/k/', icon: 'App/Telegram.png', mini: true, size: 'large', notify: true, hidden: EDITION !== 'friend' }
];

const DEFAULT_PROXY = {
  mode: 'rules', // rules | all-proxy | all-direct
  type: 'socks5', // socks5 | http
  active: 'v2rayn', // 'v2rayn' (the local client above) or the id of a saved proxy server (cfg.upstreams)
  host: '127.0.0.1',
  port: 10808,
  fallback: 'direct', // route for sites that are in neither list (rules mode)
  proxySites: [
    'chatgpt.com', 'openai.com', 'oaistatic.com', 'oaiusercontent.com', 'claude.ai', 'anthropic.com', 'claudeusercontent.com',
    'youtube.com', 'youtu.be', 'googlevideo.com', 'ytimg.com', 'ggpht.com',
    'google.com', 'gstatic.com', 'googleapis.com', 'googleusercontent.com',
    'instagram.com', 'cdninstagram.com', 'fbcdn.net',
    'pinterest.com', 'pinimg.com',
    // v23: iCloud login uses several Apple hosts (icloud.com + idmsa/appleid.apple.com + cdn-apple.com); all must take the same route
    'icloud.com', 'icloud-content.com', 'apple.com', 'cdn-apple.com', 'apple-cloudkit.com', 'mzstatic.com'
  ],
  directSites: ['ir', 'my.gov.ir']
};

const BG_FILE_RE = /^bg-[\w.-]+\.(png|jpe?g|webp|gif|bmp|avif)$/i;
const DEFAULT_V2RAY = { path: '', autostart: false };

const DEFAULT_PROFILE_SITES = [
  { domain: 'chatgpt.com', mode: 'ask', profiles: [], last: null },
  { domain: 'claude.ai', mode: 'ask', profiles: [], last: null },
  { domain: 'instagram.com', mode: 'ask', profiles: [], last: null }
];

const DEFAULTS = {
  version: CFG_VERSION,
  startup: 'restore', // restore | newtab  (what to open when the browser starts)
  keepSessionCookies: true, // keep cookies that have no expiry after the browser is closed
  googleLogin: 'inapp', // v78: inapp (Google sign-in inside HadiBrowser, Firefox identity) | chrome (hand the sign-in page to the installed Chrome)
  identity: 'chrome-header', // genuine | chrome-header (User-Agent looks like Chrome, Google sites included since v64) | chrome-ua (everything, restart needed)
  profiles: [], // v14 "Spaces": { id, name, avatar, startUrls } (the general space has no entry: it is the default session)
  topApps: DEFAULT_TOP_APPS,
  miniOnTop: false, // the small HadiPlayer window stays above other windows
  pwOffer: true, // offer to save passwords after a login
  pwNever: [], // 'space|origin' pairs the user said never to save
  profileSites: DEFAULT_PROFILE_SITES, // { domain, mode: ask|last, profiles: [ids], last }
  servers: [], // { id, name, host, port, root, autostart }
  v2ray: DEFAULT_V2RAY,
  upstreams: [], // proxy servers with username/password: { id, name, type: http|https|socks5, host, port, user, passEnc }
  permPolicy: { camera: 'ask', microphone: 'ask', geolocation: 'ask', notifications: 'ask', 'clipboard-read': 'ask', openExternal: 'ask' },
  permissions: [], // remembered answers: { profile, origin, kind, decision }
  downloads: { dir: '', ask: false },
  // v52: sync between computers through a folder kept by pCloud (see sync.js; v58: pCloud is the only service)
  sync: { enabled: false, provider: 'pcloud', dir: '', interval: 10, cats: {}, server: { url: '', tokenEnc: '' } },
  // v55: the cloud program of this computer (pCloud): started when the browser opens if it is not running (exe '' = find it automatically)
  cloudApps: { pcloud: { auto: true, exe: '' } },
  // v56: Hadi Drive. auto = start the engine together with the browser (otherwise it starts when the blue icon is opened);
  // exe = HadiDrive.exe chosen by hand; proxy = 'auto' (the browser's SOCKS server) | 'off' | 'socks5://host:port'; (the sync password of this computer opens the drive)
  drive: { auto: false, exe: '', proxy: 'auto' },
  // v54: speed dials belong to the COMPUTER (not to a Space): the other computers' lists are only a copy kept here, own = when this computer's list last changed
  sdOwn: { hash: '', t: 0 },
  defaultReg: '', // v54: the browser path that was last registered with Windows as an installed browser
  // v46: the built-in Downloader app: connections per file, files at once, which browser downloads it takes over (only files of at least minMB)
  downloader: { takeOver: true, connections: 8, maxActive: 3, minMB: 20, autoOpen: true, dir: '', excludeSites: ['chatgpt.com', 'claude.ai', 'instagram.com'] },
  history: { enabled: true }, // v92.6: the number of entries is not limited
  historyPurges: [], // v91.10: synced deletions of history, see history.js (purged / mergePurges)
  suggest: { history: true, google: true }, // address-bar suggestions
  bookmarks: [], // see bookmarks.js
  bookmarkBar: true,
  showNetBtn: true, // v85.1: the network icon (globe) next to the briefcase can be hidden
  generalFkey: 'F1', // v16.2: key that shows the general space; every profile has its own p.fkey ('' = none)
  bookmarkMode: 'perProfile', // v16: perProfile (every profile has its own list) | shared (one list for all profiles)
  bookmarkShared: 'general', // v16: in shared mode: the list (general or a profile id) that every profile uses
  newtabBg: { mode: 'default', file: '' }, // start-page background: default (light abstract picture) | custom (own copy in <userData>/backgrounds) | none
  dateConvert: true, // selecting a Gregorian date shows the Persian date next to it
  // v24: Instagram download button on open posts: mode auto (direct file first, then the Telegram bot) | bot (always the bot)
  instaDl: { enabled: true, mode: 'auto', bot: 'instasavejnbot', open: 'web' }, // open: app (Telegram app) | web (Telegram Web in a tab)
  // v86: Pinterest download button on open pins: direct file first, then the Telegram bot (it opens the same way as the Instagram one)
  pinDl: { enabled: true, mode: 'auto', bot: 'PinterestDownloaderDevsBot' },
  hiddenApps: [], // v87: ids of built-in apps this COMPUTER does not show in the bar (not part of the sync)
  typeToSearch: 'internal', // typing without a text field focused goes to the address bar: off | internal (start page + browser pages) | all (every site)
  popup: { width: 520, height: 760 }, // size of the "open in popup" window
  zoom: {}, // page zoom per site: { 'example.com': 1.25 }
  blocker: { enabled: true, rules: {} }, // "block this element": { 'example.com': [{ sel, note, added }] }
  crash: { lastUnclean: 0, count: 0 }, // closed without a normal exit (power loss, crash, shutdown)
  theme: 'dark', // dark | light | system
  language: 'en', // fa | en (English is the default since v92.8)
  contextMenuLang: 'follow', // v23: language of the right-click menu of pages: follow (as the browser) | fa | en
  translateTo: 'fa', // v23: target language of the "Translate" item (Google Translate)
  // v75: the "Network" check (icon next to the work bag): the country that some sites need the VPN exit to be in, and which sites those are
  netcheck: { requiredCountry: 'US', needSites: ['chatgpt.com', 'openai.com', 'claude.ai', 'anthropic.com', 'gemini.google.com', 'aistudio.google.com', 'perplexity.ai'] },
  settingsColor: 'day', // v23: colour of the settings page (light theme only): day (soft green, the default) | default (plain grey). v34: no reading mode
  mediaKeys: true, // the keyboard media keys control HadiPlayer
  // v21: project management: the admin sites the user works on (see docs/PROJECT_MANAGEMENT.md)
  work: { sites: [], adminPath: '/admin', taskPath: '/admin/repository/task/', autoSubmit: true, spaces: {} },
  devDock: 'right', // v30: where the DevTools (F12) sit: right | bottom | left | undocked
  devSize: { right: 560, left: 560, bottom: 360 },
  accent: 'default', // v20: accent colour of the browser pages: default | a preset name | custom
  accentCustom: '#0e9488', // used when accent is 'custom'
  tabDensity: 'normal', // v20: compact | normal | comfortable
  proxy: DEFAULT_PROXY,
  apps: DEFAULT_APPS,
  engines: {
    g: 'https://www.google.com/search?q=%s',
    d: 'https://duckduckgo.com/?q=%s',
    yt: 'https://www.youtube.com/results?search_query=%s',
    w: 'https://fa.wikipedia.org/w/index.php?search=%s',
    gh: 'https://github.com/search?q=%s'
  },
  defaultEngine: 'g',
  session: [],
  activeIndex: 0
};

let cfg = null;
const cfgPath = () => path.join(app.getPath('userData'), 'config.json');

const clone = (o) => JSON.parse(JSON.stringify(o));

// Apps that ship inside HadiBrowser and are served by the built-in web server.
// Files are copied to <userData>/apps/<dir> (a normal, writable folder) so music / podcast folders can be put next to them.
const BUILTIN_APPS = [{ key: 'hadiplayer', id: 'sv-builtin-hadiplayer', name: 'پلیر', port: 8081, dir: 'HadiPlayer' }];
const builtinRoot = (b) => path.join(app.getPath('userData'), 'apps', b.dir);

// v17: the player is served straight from the browser's own files (never copied to AppData, so it can not get old or broken).
// The folder in <userData>/apps/<dir> is only an optional extra place: whatever the user puts there (music folders) is added next to the player.
const builtinSrc = (b) => path.join(__dirname, 'apps', b.dir);
function installBuiltinApps() {
  for (const b of BUILTIN_APPS) {
    try {
      fs.mkdirSync(builtinRoot(b), { recursive: true });
      // files an older version copied here would hide the new player: remove only those (same names as in the bundle)
      const marker = path.join(builtinRoot(b), '.hadibrowser-version');
      if (fs.existsSync(marker)) {
        for (const f of fs.readdirSync(builtinSrc(b))) {
          try {
            fs.unlinkSync(path.join(builtinRoot(b), f));
          } catch {
            /* not there */
          }
        }
        fs.unlinkSync(marker);
      }
    } catch (e) {
      console.error('built-in app cleanup failed', b.key, e.message);
    }
  }
}

// v40: serve the Player (and the optional music folder next to it) from hadiplayer://app/ with Range support (seeking in audio)
function registerPlayerProtocol(ses) {
  const b = BUILTIN_APPS[0];
  const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
    '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
    '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac',
    '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.vtt': 'text/vtt; charset=utf-8', '.srt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8'
  };
  const playerBases = [path.resolve(builtinSrc(b)), path.resolve(builtinRoot(b))];
  const dlBases = [path.resolve(path.join(__dirname, 'downloader'))]; // v46
  const driveBases = [path.resolve(path.join(__dirname, 'drive'))]; // v56
  const jsonBases = [path.resolve(path.join(__dirname, 'jsonparser'))]; // v86
  const plain = (code, text) => new Response(text, { status: code, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const makeHandler = (bases) => (request) => {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405, 'Method Not Allowed');
      let rel = decodeURIComponent(new URL(request.url).pathname);
      if (rel.includes('\0')) return plain(400, 'Bad Request');
      if (rel.endsWith('/')) rel += 'index.html';
      for (const base of bases) {
        const full = path.resolve(base, '.' + rel);
        if (full !== base && !full.startsWith(base + path.sep)) return plain(403, 'Forbidden');
        let st;
        try { st = fs.statSync(full); } catch { continue; }
        if (st.isDirectory()) continue;
        const headers = { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
        let start = 0;
        let end = st.size - 1;
        let code = 200;
        const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
        if (m && st.size > 0) {
          if (m[1] === '' && m[2] !== '') start = Math.max(0, st.size - parseInt(m[2], 10));
          else {
            start = parseInt(m[1], 10);
            if (m[2] !== '') end = Math.min(end, parseInt(m[2], 10));
          }
          if (isNaN(start) || start > end || start >= st.size) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + st.size } });
          code = 206;
          headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
        }
        headers['Content-Length'] = String(st.size === 0 ? 0 : end - start + 1);
        if (request.method === 'HEAD' || st.size === 0) return new Response(null, { status: code, headers });
        const body = require('stream').Readable.toWeb(fs.createReadStream(full, { start, end }));
        return new Response(body, { status: code, headers });
      }
      return plain(404, 'Not Found');
    } catch (e) {
      return plain(500, 'Error');
    }
  };
  ses.protocol.handle('hadiplayer', makeHandler(playerBases));
  ses.protocol.handle('hadidl', makeHandler(dlBases));
  ses.protocol.handle('hadidrive', makeHandler(driveBases));
  ses.protocol.handle('hadijson', makeHandler(jsonBases));
}

function ensureBuiltinServers(c) {
  // v40: the Player is no longer a local server: remove the old built-in entry from saved settings
  c.servers = (c.servers || []).filter((x) => !x.builtin);
}

// ---------------------------------------------------------------- v21: work sites (project management)
// v28: project-management sites always run over https, except IP addresses (and localhost), which keep what was typed
const isIpHost = (h) => {
  h = String(h || '').replace(/^\[|\]$/g, '');
  return net.isIP(h) !== 0 || h === 'localhost';
};
function workOrigin(u) {
  try {
    const t = String(u || '').trim();
    if (!t) return '';
    const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(t);
    const x = new URL(hasScheme ? t : 'https://' + t);
    if (!/^https?:$/.test(x.protocol)) return '';
    if (!isIpHost(x.hostname)) x.protocol = 'https:';
    else if (!hasScheme) x.protocol = 'http:';
    return x.origin;
  } catch {
    return '';
  }
}
const workHostKey = (o) => {
  try {
    return new URL(o).host.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};
const cleanPath = (p, d) => {
  const t = String(p || '').trim();
  return /^\/[^\s?#]*$/.test(t) && t.length <= 200 ? t : d;
};
function sanitizeWork(w) {
  w = w && typeof w === 'object' ? w : {};
  const sites = [];
  const seen = new Set();
  for (const s of Array.isArray(w.sites) ? w.sites : []) {
    const origin = workOrigin(s && s.origin);
    const k = workHostKey(origin);
    if (!origin || seen.has(k)) continue;
    seen.add(k);
    sites.push({ origin, added: Number(s.added) || Date.now() });
  }
  const spaces = {};
  for (const [id, v] of Object.entries(w.spaces && typeof w.spaces === 'object' ? w.spaces : {})) {
    if (v && typeof v === 'object') spaces[String(id).slice(0, 60)] = { admin: v.admin === true, user: String(v.user || '').slice(0, 100) };
  }
  return {
    sites: sites.slice(0, 200),
    adminPath: cleanPath(w.adminPath, '/admin'),
    taskPath: cleanPath(w.taskPath, '/admin/repository/task/'),
    autoSubmit: w.autoSubmit !== false,
    spaces
  };
}

function cleanNetcheck(n) {
  n = n && typeof n === 'object' ? n : {};
  const cc = String(n.requiredCountry || DEFAULTS.netcheck.requiredCountry).trim().toUpperCase();
  const sites = Array.isArray(n.needSites) ? proxyLib.cleanList(n.needSites) : proxyLib.cleanList(DEFAULTS.netcheck.needSites);
  return { requiredCountry: /^[A-Z]{2}$/.test(cc) ? cc : 'US', needSites: sites.slice(0, 100) };
}

function mergeCfg(saved) {
  saved = saved && typeof saved === 'object' ? saved : {};
  const c = {
    ...clone(DEFAULTS),
    ...saved,
    engines: { ...DEFAULTS.engines, ...(saved.engines || {}) },
    proxy: { ...DEFAULT_PROXY, ...(saved.proxy || {}) },
    v2ray: { ...DEFAULT_V2RAY, ...(saved.v2ray || {}) },
    permPolicy: { ...DEFAULTS.permPolicy, ...(saved.permPolicy || {}) },
    downloads: { ...DEFAULTS.downloads, ...(saved.downloads || {}) },
    downloader: { ...clone(DEFAULTS.downloader), ...(saved.downloader || {}) },
    sdOwn: { ...DEFAULTS.sdOwn, ...(saved.sdOwn && typeof saved.sdOwn === 'object' ? saved.sdOwn : {}) },
    defaultReg: typeof saved.defaultReg === 'string' ? saved.defaultReg : '',
    history: { ...DEFAULTS.history, ...(saved.history || {}) },
    suggest: { ...DEFAULTS.suggest, ...(saved.suggest || {}) },
    blocker: { ...clone(DEFAULTS.blocker), ...(saved.blocker || {}) },
    crash: { ...DEFAULTS.crash, ...(saved.crash || {}) },
    popup: { ...DEFAULTS.popup, ...(saved.popup || {}) },
    newtabBg: { ...DEFAULTS.newtabBg, ...(saved.newtabBg || {}) },
    sync: { ...DEFAULTS.sync, ...(saved.sync && typeof saved.sync === 'object' ? saved.sync : {}), cats: { ...((saved.sync && saved.sync.cats) || {}) } },
    cloudApps: {
      pcloud: { ...DEFAULTS.cloudApps.pcloud, ...((saved.cloudApps && saved.cloudApps.pcloud) || {}) }
    },
    drive: { ...DEFAULTS.drive, ...(saved.drive && typeof saved.drive === 'object' ? saved.drive : {}) },
    netcheck: cleanNetcheck(saved.netcheck)
  };
  // v58: the sync folder is a pCloud folder; a sync that was set up with another service is switched off until the pCloud folder is chosen
  if (!c.sync.server || typeof c.sync.server !== 'object') c.sync.server = { url: '', tokenEnc: '' };
  c.sync.server = { url: String(c.sync.server.url || '').slice(0, 300), tokenEnc: String(c.sync.server.tokenEnc || '').slice(0, 2000) };
  if (c.sync.provider !== 'pcloud') { // v91.1: pCloud is the only way to sync (the server and flash-drive ways are gone)
    c.sync.provider = 'pcloud';
    if (c.sync.enabled || c.sync.dir) c.sync.moved = true;
    c.sync.enabled = false;
    c.sync.dir = '';
  }
  delete c.drive.pw; // v58: the drive password is no longer stored by itself
  c.cloudApps.pcloud.auto = c.cloudApps.pcloud.auto !== false;
  c.cloudApps.pcloud.exe = typeof c.cloudApps.pcloud.exe === 'string' ? c.cloudApps.pcloud.exe.slice(0, 500) : '';
  // v92: nothing in the sync belongs to a computer: no id, no name, no list of computers (leftovers of older config files are dropped)
  delete c.sync.deviceId; delete c.sync.deviceName; delete c.sync.computers; delete c.computerNames; delete c.sdDevices;
  if (c.newtabBg.mode === 'default2') c.newtabBg.mode = 'default'; // v37: only one default picture remains
  if (!['default', 'custom', 'none'].includes(c.newtabBg.mode)) c.newtabBg.mode = 'default';
  if (!BG_FILE_RE.test(String(c.newtabBg.file || ''))) c.newtabBg = { mode: c.newtabBg.mode === 'none' ? 'none' : 'default', file: '' };
  if (!['off', 'internal', 'all'].includes(c.typeToSearch)) c.typeToSearch = 'internal';
  if (!['default', 'custom', ...Object.keys(ACCENT_PRESETS)].includes(c.accent)) c.accent = 'default';
  if (!/^#[0-9a-f]{6}$/i.test(String(c.accentCustom))) c.accentCustom = DEFAULTS.accentCustom;
  if (!['compact', 'normal', 'comfortable'].includes(c.tabDensity)) c.tabDensity = 'normal';
  if (!['follow', 'fa', 'en'].includes(c.contextMenuLang)) c.contextMenuLang = 'follow';
  if (!/^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(String(c.translateTo))) c.translateTo = 'fa';
  if (!saved.migrated340) { c.settingsColor = 'day'; c.migrated340 = true; } // v34: day mode is the default, reading mode is gone
  if (!['default', 'day'].includes(c.settingsColor)) c.settingsColor = 'day';
  c.keepSessionCookies = true; // v34: logins always stay after the browser is closed (no switch in Settings)
  if (!['right', 'bottom', 'left', 'undocked'].includes(c.devDock)) c.devDock = 'right';
  {
    const d = c.devSize && typeof c.devSize === 'object' ? c.devSize : {};
    const n = (v, def) => (Number.isFinite(v) ? Math.min(1600, Math.max(160, Math.round(v))) : def);
    c.devSize = { right: n(d.right, 560), left: n(d.left, 560), bottom: n(d.bottom, 360) };
  }
  c.work = sanitizeWork(c.work);
  if (!c.blocker.rules || typeof c.blocker.rules !== 'object') c.blocker.rules = {};
  if (!c.zoom || typeof c.zoom !== 'object') c.zoom = {};
  for (const k of ['upstreams', 'permissions', 'bookmarks', 'pwNever']) if (!Array.isArray(c[k])) c[k] = [];
  if (!Array.isArray(c.topApps) || !c.topApps.length) c.topApps = clone(DEFAULT_TOP_APPS);
  // v17: ids for the apps, Telegram added once, private apps never in the friend build
  if (!saved.migrated170) {
    for (const a of c.topApps) {
      if (a.id) continue;
      const u = String(a.url || '');
      if (/:8081\b/.test(u)) a.id = 'player';
    }
    if (!c.topApps.some((a) => a.id === 'telegram')) c.topApps.push(clone(DEFAULT_TOP_APPS.find((a) => a.id === 'telegram')));
    c.migrated170 = true;
  }
  // v39: no private apps any more: only the built-in apps stay; the rest are web pages the user adds
  c.topApps = c.topApps.filter((a) => !a.private);
  {
    const ids = new Set();
    for (const a of c.topApps) {
      if (!a.id || ids.has(a.id)) a.id = 'a' + crypto.randomBytes(4).toString('hex');
      ids.add(a.id);
    }
  }
  // v26: the built-in apps are part of the browser (always shown)
  for (const a of c.topApps) {
    // v28: the names of the built-in apps are fixed
    if (a.id === 'player' || a.private) {
      const def = DEFAULT_TOP_APPS.find((d) => d.id === a.id);
      if (def) a.name = def.name;
    }
    if (a.id === 'player') { a.hidden = false; a.url = PLAYER_URL; } // v40: always the built-in address
    if (a.id === 'downloader') { a.hidden = false; a.url = DOWNLOADER_URL; a.name = 'Downloader'; a.mini = true; } // v46
    if (a.id === 'jsonparser') { a.hidden = false; a.url = JSON_URL; a.name = 'Json Parser'; a.mini = true; a.size = 'large'; a.icon = 'App/JsonParser.png'; } // v86
    if (a.id === 'note') { a.hidden = false; a.url = NOTE_URL; a.name = 'Note'; a.mini = true; a.size = 'large'; a.icon = 'App/Note.png'; }
    if (a.id === 'drive') { a.hidden = false; a.url = DRIVE_URL; a.name = 'Hadi Drive'; a.mini = true; a.size = 'large'; a.icon = 'App/HadiDrive.png'; } // v56
    if (a.private) {
      a.mini = false;
      a.size = 'normal';
      a.notify = false;
      a.pinned = false;
    }
  }
  if (!c.topApps.some((a) => a.id === 'downloader')) {
    // v46: the Downloader is built in: older settings get it right after the Player
    const at = Math.max(0, c.topApps.findIndex((a) => a.id === 'player') + 1);
    c.topApps.splice(at, 0, clone(DEFAULT_TOP_APPS.find((d) => d.id === 'downloader')));
  }
  if (!c.topApps.some((a) => a.id === 'drive')) {
    // v56: Hadi Drive is built in: older settings get it right after the Downloader
    const at = Math.max(0, c.topApps.findIndex((a) => a.id === 'downloader') + 1);
    c.topApps.splice(at, 0, clone(DEFAULT_TOP_APPS.find((d) => d.id === 'drive')));
  }
  if (!c.topApps.some((a) => a.id === 'jsonparser')) {
    // v86: Json Parser is built in: older settings get it right after Hadi Drive
    const at = Math.max(0, c.topApps.findIndex((a) => a.id === 'drive') + 1);
    c.topApps.splice(at, 0, clone(DEFAULT_TOP_APPS.find((d) => d.id === 'jsonparser')));
  }
  if (!c.topApps.some((a) => a.id === 'note')) {
    const at = Math.max(0, c.topApps.findIndex((a) => a.id === 'drive') + 1);
    c.topApps.splice(at, 0, clone(DEFAULT_TOP_APPS.find((d) => d.id === 'note')));
  }
  for (const p of c.profiles || []) if (!Array.isArray(p.startUrls)) p.startUrls = [];
  ensureBuiltinServers(c);
  {
    const d = c.downloader;
    if (!Array.isArray(d.excludeSites)) d.excludeSites = [];
    d.connections = Math.max(1, Math.min(16, parseInt(d.connections, 10) || 8));
    d.maxActive = Math.max(1, Math.min(8, parseInt(d.maxActive, 10) || 3));
    d.minMB = Math.max(0, Math.min(100000, parseInt(d.minMB, 10) || 0));
    d.takeOver = true; // v87: always on
    d.autoOpen = d.autoOpen !== false;
    d.dir = typeof d.dir === 'string' ? d.dir : '';
    if (!d.dir && c.downloads && c.downloads.dir) d.dir = c.downloads.dir; // v49: one folder for the Downloader and the browser's own downloads
  }
  delete c.fdm; // v46: the hand-over to Free Download Manager is gone
  for (const k of ['profiles', 'profileSites', 'servers']) if (!Array.isArray(c[k])) c[k] = clone(DEFAULTS[k]);
  // v91.9: every Space has a fixed sync key (see spacekeys.js); the title can be renamed without losing the link to the other computers
  for (const p of c.profiles) if (p && typeof p === 'object') p.sk = spaceKeys.skOf(p);
  c.deletedSpaces = spaceKeys.mergeDeleted(c.deletedSpaces);
  c.historyPurges = history.mergePurges(c.historyPurges);
  // v0.6: ChatGPT / Claude need the VPN too; add them once to an existing list (the user can remove them again)
  if (saved.proxy && !saved.migrated60) {
    for (const d of ['chatgpt.com', 'openai.com', 'oaistatic.com', 'oaiusercontent.com', 'claude.ai', 'anthropic.com', 'claudeusercontent.com']) {
      if (!c.proxy.proxySites.includes(d) && !c.proxy.directSites.includes(d)) c.proxy.proxySites.push(d);
    }
  }
  c.migrated60 = true;
  // v23: iCloud (login page + the Apple sign-in frame + CDN) goes through the VPN together; added once, the user can remove them
  if (saved.proxy && !saved.migrated230) {
    for (const d of ['icloud.com', 'icloud-content.com', 'apple.com', 'cdn-apple.com', 'apple-cloudkit.com', 'mzstatic.com']) {
      if (!c.proxy.proxySites.includes(d) && !c.proxy.directSites.includes(d)) c.proxy.proxySites.push(d);
    }
  }
  c.migrated230 = true;
  // v0.9: sites should see "Chrome" instead of "Electron"; existing configs on the old default move to the new one once
  if (!saved.migrated90) {
    if (!saved.identity || saved.identity === 'genuine') c.identity = 'chrome-header';
    c.migrated90 = true;
  }
  // v16: bookmarks belong to a list (general or a profile); old ones: a bookmark saved with a profile goes to that profile's list
  if (!saved.migrated160b) {
    for (const it of c.bookmarks) {
      if (it.space) continue;
      const own = it.type === 'bookmark' && it.profile && ROOT_IDS.includes(it.parent) && (c.profiles || []).some((p) => p.id === it.profile);
      it.space = own ? it.profile : 'general';
    }
    for (const it of c.bookmarks) {
      // a bookmark inside a folder stays in its folder's list
      const f = it.parent && !ROOT_IDS.includes(it.parent) ? c.bookmarks.find((x) => x.id === it.parent) : null;
      if (f && f.space) it.space = f.space;
    }
    c.migrated160b = true;
  }
  // v16.2: a function key per profile. First time: general = F1, profiles get the next keys in order.
  {
    if (!saved.migrated162) {
      c.generalFkey = 'F1';
      let n = 1;
      for (const p of c.profiles || []) p.fkey = FKEYS[n++] || '';
      c.migrated162 = true;
    }
    const used = new Set();
    if (!FKEYS.includes(c.generalFkey)) c.generalFkey = '';
    if (c.generalFkey) used.add(c.generalFkey);
    for (const p of c.profiles || []) {
      if (!FKEYS.includes(p.fkey) || used.has(p.fkey)) p.fkey = '';
      if (p.fkey) used.add(p.fkey);
    }
  }
  if (!['perProfile', 'shared'].includes(c.bookmarkMode)) c.bookmarkMode = 'perProfile';
  if (c.bookmarkShared !== 'general' && !(c.profiles || []).some((p) => p.id === c.bookmarkShared)) c.bookmarkShared = 'general';
  // v16: take the old Hadi apps off the start page, once
  if (!saved.migrated160) {
    const HADI_PORT = /^https?:\/\/(127\.0\.0\.1|localhost):(8081|8080|3000|3100)(\/|$)/i;
    const HADI_NAME = /هادی\s*(پلیر|نوت)|hadi\s*(player|note)/i;
    if (Array.isArray(c.apps)) c.apps = c.apps.filter((a) => !(a && (HADI_PORT.test(String(a.url || '')) || HADI_NAME.test(String(a.name || '')))));
    c.migrated160 = true;
  }
  if (saved.version !== CFG_VERSION) {
    c.apps = clone(DEFAULT_APPS); // v0.2: the four Hadi apps on the start page
    c.version = CFG_VERSION;
  }
  return c;
}

function loadCfg() {
  try {
    cfg = mergeCfg(JSON.parse(fs.readFileSync(cfgPath(), 'utf8')));
  } catch {
    cfg = mergeCfg({});
  }
}
// The list of open tabs (their addresses) is kept in its own AES-256-GCM encrypted file, not in config.json.
const sessionFile = () => path.join(app.getPath('userData'), 'session.hadi');
function loadSecureSession() {
  try {
    const r = vault.readText(sessionFile());
    const d = r.text ? JSON.parse(r.text) : null;
    if (d && Array.isArray(d.session)) cfg.session = d.session;
  } catch {
    /* no encrypted session (first start of this version): the list inside config.json is used */
  }
}
function writeCfg() {
  try {
    fs.mkdirSync(path.dirname(cfgPath()), { recursive: true });
    let body = cfg;
    if (app.isReady() && vault.active()) {
      vault.writeText(sessionFile(), JSON.stringify({ session: cfg.session }));
      body = { ...cfg, session: [] };
    }
    fs.writeFileSync(cfgPath(), JSON.stringify(body, null, 2));
    if (syncReady) syncLib.schedule(); // v52: a change was made: sync a little later
  } catch (e) {
    console.error('config write failed', e);
  }
}
let syncReady = false;

// ---------------------------------------------------------------- v18: self-signed certificates of devices on the own network
// ESXi, routers, NAS ... use a certificate nobody signed. For addresses of the own network (and only those) the user is
// asked once; "remember" keeps the answer for that device's certificate in the settings file.
const certSeen = new Map(); // host -> { fp, error }
const certSession = new Set(); // "host|fingerprint" allowed until the browser closes
const certAsking = new Set();
const certKey = (h, fp) => h + '|' + fp;
app.on('certificate-error', (event, _wc, url, error, certificate, callback) => {
  const host = hostOf(url);
  if (!isLocalHost(host)) return callback(false); // never for public sites
  event.preventDefault();
  const fp = certificate && certificate.fingerprint ? certificate.fingerprint : '';
  certSeen.set(host, { fp, error });
  const ok = certSession.has(certKey(host, fp)) || (cfg.certAllow || []).some((c) => c.host === host && c.fp === fp);
  callback(ok);
});
async function askCertificate(tab, url, error) {
  const host = hostOf(url);
  if (!isLocalHost(host) || certAsking.has(host)) return;
  const seen = certSeen.get(host);
  if (!seen) return;
  certAsking.add(host);
  try {
    const r = await dialog.showMessageBox(win, {
      type: 'warning',
      title: 'گواهی امن نیست',
      message: `گواهی ${host} را کسی تأیید نکرده است (${error || seen.error}).`,
      detail: 'دستگاه‌هایی مثل ESXi، مودم و NAS معمولاً گواهی خودساخته دارند. فقط اگر این آدرس را می‌شناسی ادامه بده.',
      buttons: ['ادامه (فقط همین بار)', 'ادامه و به خاطر بسپار', 'لغو'],
      defaultId: 2,
      cancelId: 2
    });
    if (r.response === 2) return;
    certSession.add(certKey(host, seen.fp));
    if (r.response === 1) {
      cfg.certAllow = (cfg.certAllow || []).filter((c) => !(c.host === host && c.fp === seen.fp)).concat({ host, fp: seen.fp, added: Date.now() }).slice(-200);
      writeCfg();
    }
    if (tab && !tab.view.webContents.isDestroyed()) tab.view.webContents.loadURL(url);
  } finally {
    certAsking.delete(host);
  }
}

// ---------------------------------------------------------------- address bar logic
function searchUrl(engineKey, text) {
  const tpl = cfg.engines[engineKey] || cfg.engines[cfg.defaultEngine] || DEFAULTS.engines.g;
  return tpl.replace('%s', encodeURIComponent(text));
}

// v18: addresses of the own network (IPs, esxi.local, nas:8080 ...) are opened with http:// - devices like ESXi
// answer there (and redirect to https themselves when they want to)
function isLocalHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (/^[0-9a-f:]+$/.test(h) && h.includes(':')) return h === '::1' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h); // IPv6: loopback, ULA, link-local
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  if (!h.includes('.')) return true; // a single name such as "esxi01"
  return /\.(local|lan|home|internal|localdomain|intranet|corp|home\.arpa)$/.test(h);
}
// a typed ip / name like 192.168.1.5, 10.0.0.2:8443/ui, esxi.local, nas:5000 -> true
function looksLocalInput(t) {
  const m = /^(\[[0-9a-f:.]+\]|[^\s/:?#]+)(:\d+)?([/?#].*)?$/i.exec(t);
  if (!m) return false;
  const host = m[1];
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true; // any IPv4 (a wrong one simply fails to load)
  if (host.startsWith('[')) return true;
  if (!host.includes('.') && !m[2] && !m[3]) return false; // one bare word is a search
  return isLocalHost(host);
}

function resolveInput(raw) {
  const t = String(raw || '').trim().replace(/^hadi:\/\//i, 'hadibrowser://'); // v87: the old hadi:// address keeps working
  if (!t) return NEWTAB;
  if (t.toLowerCase() === SETTINGS_ALIAS) return SETTINGS;
  if (t.toLowerCase() === PICKER_ALIAS) return NEWTAB;
  if (t.toLowerCase() === HISTORY_ALIAS) return HISTORY;
  if (t.toLowerCase() === DOWNLOADS_ALIAS) return DOWNLOADER_URL; // v87: hadibrowser://downloads = the Downloader
  if (t.toLowerCase() === BOOKMARKS_ALIAS) return BOOKMARKS;
  if (/^view-source:(https?|file):\/\//i.test(t)) return t; // Ctrl+U: "view-source:https://..." is an address, not a search
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return t; // already has a scheme
  if (looksLocalInput(t)) return 'http://' + t;
  if (!/\s/.test(t) && /^[^\s\/]+\.[^\s\/.]{2,}([\/?#].*)?$/.test(t)) return 'https://' + t;
  const m = t.match(/^(\S+)\s+([\s\S]+)$/);
  if (m && cfg.engines[m[1].toLowerCase()]) return searchUrl(m[1].toLowerCase(), m[2]);
  return searchUrl(cfg.defaultEngine, t);
}

function normalizeAppUrl(u) {
  const t = String(u || '').trim();
  if (!t) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return t;
  // local apps (127.0.0.1:3000, localhost, 192.168.x.x ...) run without https
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\]|[^./:]+(:|\/|$))/i.test(t)) return 'http://' + t;
  return 'https://' + t;
}

// ---------------------------------------------------------------- profiles + sessions
// Every profile has its own persistent partition ("persist:profile-<id>"), so cookies, sessions,
// localStorage, IndexedDB and cache are completely separate per profile. profile = null is the default session.
const AVATARS = ['windmill', 'mountain-dawn', 'mountain-snow', 'mountain-night', 'mountain-forest', 'sea-sunset', 'sea-calm', 'sea-night', 'sea-turquoise', 'orange', 'budgie'];
const profileById = (id) => (id ? cfg.profiles.find((p) => p.id === id) || null : null);
const partitionOf = (id) => 'persist:profile-' + id;
const sessionOf = (id) => (id && profileById(id) ? session.fromPartition(partitionOf(id)) : session.defaultSession);
const prepared = new Set(); // sessions that already got proxy + cookie hooks

const cookieDomain = (c) => String(c.domain || '').replace(/^\./, '');

function cookieSetDetails(c, persistSession) {
  const host = cookieDomain(c);
  const d = {
    url: (c.secure ? 'https://' : 'http://') + host + (c.path || '/'),
    name: c.name,
    value: c.value,
    path: c.path || '/',
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    sameSite: c.sameSite || 'unspecified'
  };
  if (!c.hostOnly) d.domain = c.domain;
  if (c.expirationDate) d.expirationDate = c.expirationDate;
  else if (persistSession) d.expirationDate = Math.floor(Date.now() / 1000) + 30 * 86400;
  return d;
}

// Cookies without an expiry normally die when the browser closes. Like Chrome's "continue where you
// left off", turn them into 30-day cookies so logins survive a restart / shutdown.
// ---- identity
// Sites show "Electron_44.9.0" as the login device because of the User-Agent request header. For every site that header is
// replaced by a normal Chrome one.
// v64 fix: Google's own sites used to get the genuine Electron User-Agent ("Electron/45 HadiBrowser/63"). Google now rejects
// sign-in from that with "The browser you're using doesn't support JavaScript, or has JavaScript turned off". So Google
// hosts now get the same Chrome identity as every other site, plus matching Client Hints (sec-ch-ua says "Google Chrome").
const GENUINE_UA = app.userAgentFallback;
const CHROME_UA = GENUINE_UA
  .replace(/\s*Electron\/\S+/i, '')
  .replace(/\s*(HadiBrowser|MyBrowser|my-browser)\/\S+/i, '')
  .replace(/Chrome\/(\d+)\.[\d.]+/, 'Chrome/$1.0.0.0'); // Chrome only reports "152.0.0.0"
const GOOGLE_HOST = /(^|\.)(google\.[a-z.]{2,7}|googleapis\.com|gstatic\.com|googleusercontent\.com|ggpht\.com|youtube\.com|youtu\.be|ytimg\.com|googlevideo\.com|youtube-nocookie\.com|gvt1\.com|gvt2\.com|recaptcha\.net|googletagmanager\.com|google-analytics\.com|doubleclick\.net|googlesyndication\.com|withgoogle\.com)$/i;

// v77: Google blocks sign-in from any embedded Chromium (Electron, CEF, ...) with "This browser or app may not be
// secure", no matter what User-Agent / Client Hints are sent, because it checks the engine itself, not just headers.
// There is no header-level fix for that. Instead, only the actual Google LOGIN host is handed off to the user's real,
// already-installed Chrome, where it is a normal first-party sign-in. Everything else (YouTube playback, Gmail once
// already signed in elsewhere, etc.) keeps working inside HadiBrowser as before.
const GOOGLE_LOGIN_HOST = /^accounts\.(google|youtube)\.com$/i;

function findRealChromePath() {
  const candidates = process.platform === 'win32'
    ? [
        path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
        path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
        path.join(process.env['LOCALAPPDATA'] || '', 'Google\\Chrome\\Application\\chrome.exe')
      ]
    : process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
    : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome'];
  for (const c of candidates) {
    try { if (c && fs.existsSync(c)) return c; } catch { /* keep looking */ }
  }
  return null;
}
let _chromePathCache; // undefined = not looked up yet, null = looked up, not found
function openInRealChrome(url) {
  if (_chromePathCache === undefined) _chromePathCache = findRealChromePath();
  if (_chromePathCache) {
    execFile(_chromePathCache, [url], (err) => { if (err) shell.openExternal(url); });
  } else {
    // Chrome not found at the usual paths: fall back to whatever the OS default browser is,
    // still outside HadiBrowser, which is the important part.
    shell.openExternal(url);
  }
}
// v78: the hand-off to Chrome broke every "Continue with Google" button that works with a pop-up (claude.ai ...): the pop-up goes to
// Chrome, nothing returns to the opener window ("Google didn't open"), and Chrome's cookies never reach HadiBrowser. So it is now
// only used when the user chooses it (cfg.googleLogin === 'chrome'); by default the sign-in runs inside the browser.
function isGoogleLoginUrl(url) {
  if (cfg.googleLogin !== 'chrome') return false;
  try { return GOOGLE_LOGIN_HOST.test(new URL(url).hostname); } catch { return false; }
}
// v78: in-app sign-in: the sign-in hosts get a Firefox identity (header, navigator.userAgent, no Client Hints, no userAgentData).
// Google rejects "Chromium that pretends to be Chrome" but lets Firefox-like clients through, which is what other Electron apps do.
const FIREFOX_UA = process.platform === 'win32'
  ? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'
  : process.platform === 'darwin'
  ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0'
  : 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
function isInAppGoogleLogin(url) {
  if (cfg.googleLogin === 'chrome') return false;
  try { return GOOGLE_LOGIN_HOST.test(new URL(url).hostname); } catch { return false; }
}
const CHROME_MAJOR = ((CHROME_UA.match(/Chrome\/(\d+)/) || [])[1]) || '130';
const CH_BRANDS = `"Chromium";v="${CHROME_MAJOR}", "Google Chrome";v="${CHROME_MAJOR}", "Not.A/Brand";v="99"`;
const CH_FULL_BRANDS = `"Chromium";v="${CHROME_MAJOR}.0.0.0", "Google Chrome";v="${CHROME_MAJOR}.0.0.0", "Not.A/Brand";v="99.0.0.0"`;

function hookIdentity(ses) {
  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    if (isInAppGoogleLogin(details.url)) {
      const hh = details.requestHeaders;
      hh['User-Agent'] = FIREFOX_UA;
      for (const k of Object.keys(hh)) if (k.toLowerCase().startsWith('sec-ch-')) delete hh[k]; // Firefox sends no Client Hints
      return callback({ requestHeaders: hh });
    }
    if (cfg.identity !== 'chrome-header') return callback({});
    let host = '';
    try {
      host = new URL(details.url).hostname;
    } catch {
      return callback({});
    }
    if (!host) return callback({});
    const h = details.requestHeaders;
    h['User-Agent'] = CHROME_UA;
    if (GOOGLE_HOST.test(host)) {
      // Client Hints must agree with the User-Agent (Electron sends brands without "Google Chrome")
      for (const k of Object.keys(h)) {
        const lk = k.toLowerCase();
        if (lk === 'sec-ch-ua') h[k] = CH_BRANDS;
        else if (lk === 'sec-ch-ua-full-version-list') h[k] = CH_FULL_BRANDS;
      }
    }
    callback({ requestHeaders: h });
  });
}

const APPLE_HOST = /(^|\.)(apple\.com|icloud\.com|icloud-content\.com|cdn-apple\.com|apple-cloudkit\.com)$/i;
// v89: a login cookie was set / renewed: send the cookies soon (not only every 10 minutes or at exit). A fixed wait, NOT a debounce:
// a busy page changes cookies all the time and a debounce would never fire.
let cookieSyncTimer = null;
function cookieSyncSoon(c) {
  if (cookieSyncTimer || !syncReady || !cfg.sync.enabled || !c.httpOnly || !c.secure) return; // login cookies are HttpOnly + Secure; trackers mostly are not
  cookieSyncTimer = setTimeout(() => {
    cookieSyncTimer = null;
    syncLib.run('change', { only: ['cookies'] }).catch(() => {});
  }, 3 * 60 * 1000);
}
function hookCookies(ses) {
  ses.cookies.on('changed', (_e, c, _cause, removed) => {
    if (!removed) cookieSyncSoon(c);
    if (removed || !c.session || !cfg.keepSessionCookies) return;
    if (APPLE_HOST.test(cookieDomain(c))) return; // v23: Apple sign-in cookies are left exactly as Apple set them
    ses.cookies.set(cookieSetDetails(c, true)).catch(() => {});
  });
}

const upSecret = (u) => {
  try {
    return u.passEnc ? safeStorage.decryptString(Buffer.from(u.passEnc, 'base64')) : '';
  } catch {
    return '';
  }
};
function activeUpstream() {
  return cfg.proxy.active && cfg.proxy.active !== 'v2rayn' ? cfg.upstreams.find((u) => u.id === cfg.proxy.active) || null : null;
}
// the server that "VPN" routes use: the saved proxy server that is active, or the local V2rayN port
function effectiveProxy() {
  const u = activeUpstream();
  return u ? { type: u.type, host: u.host, port: u.port } : { type: cfg.proxy.type, host: cfg.proxy.host, port: cfg.proxy.port };
}

async function applyProxyTo(ses) {
  const p = { ...cfg.proxy, ...effectiveProxy() };
  try {
    if (p.mode === 'all-direct') {
      await ses.setProxy({ mode: 'direct' });
    } else if (cfg.proxy.active === 'system') {
      // exactly what Chrome does: use the proxy, exceptions list and PAC / auto-detect of Windows
      await ses.setProxy({ mode: 'system' });
    } else {
      const pac = proxyLib.buildPac(p);
      await ses.setProxy({
        mode: 'pac_script',
        pacScript: 'data:application/x-ns-proxy-autoconfig;base64,' + Buffer.from(pac).toString('base64')
      });
    }
    await ses.closeAllConnections();
    await ses.clearHostResolverCache();
  } catch (e) {
    console.error('applyProxy failed', e);
  }
}

async function ensureSession(profileId) {
  const ses = sessionOf(profileId);
  if (!prepared.has(ses)) {
    prepared.add(ses);
    hookCookies(ses);
    hookIdentity(ses);
    permissions.attach(ses, profileId || null);
    downloads.attach(ses, profileId || null);
    await applyProxyTo(ses);
  }
  return ses;
}

async function applyProxy() {
  for (const ses of prepared) {
    await applyProxyTo(ses);
    try {
      await ses.clearAuthCache(); // forget old proxy passwords, so a changed password / server is really used
    } catch {
      /* ignore */
    }
  }
}

async function flushAll() {
  for (const ses of prepared) {
    try {
      await ses.cookies.flushStore();
      ses.flushStorageData();
    } catch {
      /* session already gone */
    }
  }
}

// which profile rule (if any) applies to this url
function ruleFor(url) {
  if (!/^https?:/i.test(String(url))) return null;
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  let best = null;
  for (const r of cfg.profileSites) {
    if (host === r.domain || host.endsWith('.' + r.domain)) if (!best || r.domain.length > best.domain.length) best = r;
  }
  return best;
}

// -> { type: 'load' } | { type: 'ask' } | { type: 'switch', profile }
function profileDecision() {
  // v14: the Space a tab lives in decides the profile; the old "which profile?" question is gone
  return { type: 'load' };
}
function profileDecisionOld(tab, url, source) {
  const rule = ruleFor(url);
  if (!rule) {
    // Typing an address / using Home or a speed dial for a site that has no profile rule must not reuse
    // the profile of the page that was open before (e.g. YouTube opening inside "Claude / Profile 1" and
    // appearing logged out). Links clicked inside a page keep the profile (login redirects need it).
    if (source !== 'link' && tab.profile) return { type: 'switch', profile: null };
    return { type: 'load' };
  }
  const allowed = rule.profiles.filter((id) => profileById(id));
  const cur = tab.profile;
  if (cur && allowed.includes(cur)) {
    if (source === 'link') return { type: 'load' };
    if (ruleFor(tab.view.webContents.getURL()) === rule) return { type: 'load' }; // already on this site in a good profile
  }
  if (rule.mode === 'last' && rule.last && allowed.includes(rule.last)) {
    return rule.last === cur ? { type: 'load' } : { type: 'switch', profile: rule.last };
  }
  return { type: 'ask' };
}

// ---------------------------------------------------------------- window + tabs
let win = null;
const tabs = new Map(); // id -> { id, view, favicon, profile }
let order = [];
let activeId = null;
let nextId = 1;
let activeSpace = null; // profile id of the Space on screen; null = the general space
const lastTabOf = new Map(); // space key -> tab id that was active there
const skey = (sp) => sp || 'general';
// v16: which bookmark list is on screen: the active Space's own, or (shared mode) the one list every Space uses
const bmKey = () => (cfg.bookmarkMode === 'shared' ? cfg.bookmarkShared : skey(activeSpace));
const fromKey = (k) => (k && k !== 'general' && profileById(k) ? k : null);
const spaceOf = (t) => (t && !t.app && profileById(t.profile) ? t.profile : null);
const spaceTabIds = (sp) => order.filter((id) => {
  const t = tabs.get(id);
  return t && !t.app && spaceOf(t) === sp;
});
// v28: the number on a Space does not count the start page (new tab) and the Settings tab
const countedTabs = (sp) =>
  spaceTabIds(sp).filter((id) => {
    let u = '';
    try {
      u = tabs.get(id).view.webContents.getURL();
    } catch {
      /* gone */
    }
    return !isNewtabUrl(u) && !isSettingsUrl(u);
  }).length;
const pwBar = { open: false, mode: '', tabId: 0, cred: null, space: null, origin: '' };

const isNewtabUrl = (u) => typeof u === 'string' && u.startsWith(NEWTAB);
const isSettingsUrl = (u) => typeof u === 'string' && u.startsWith(SETTINGS);
const isPickerUrl = (u) => typeof u === 'string' && u.startsWith(PICKER);
const isHistoryUrl = (u) => typeof u === 'string' && u.startsWith(HISTORY);
const isDownloadsUrl = (u) => typeof u === 'string' && u.startsWith(DOWNLOADS);
const isBookmarksUrl = (u) => typeof u === 'string' && u.startsWith(BOOKMARKS);
const isCrashUrl = (u) => typeof u === 'string' && u.startsWith(CRASH);
const isNetErrUrl = (u) => typeof u === 'string' && u.startsWith(NETERR);
const netErrTarget = (u) => {
  try {
    return new URL(u).searchParams.get('u') || '';
  } catch {
    return '';
  }
};
const LOCAL_PAGES = [
  [SETTINGS, SETTINGS_ALIAS, 'تنظیمات'],
  [PICKER, PICKER_ALIAS, 'انتخاب پروفایل'],
  [HISTORY, HISTORY_ALIAS, 'تاریخچه'],
  [BOOKMARKS, BOOKMARKS_ALIAS, 'بوکمارک‌ها'],
  [CRASH, CRASH_ALIAS, 'خطا در صفحه']
];
const localPage = (u) => (typeof u === 'string' && LOCAL_PAGES.find(([base]) => u.startsWith(base))) || null;
const tabOfWC = (wc) => [...tabs.values()].find((t) => t.view.webContents === wc);

function hostOf(u) {
  try {
    return new URL(u).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return '';
  }
}

let findOpen = false;
const chromeH = () => {
  return CHROME_H + (cfg.bookmarkBar ? BMBAR_H : 0) + (findOpen ? FIND_H : 0);
};

function layout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const top = chromeH();
  if (typeof visibleMini === 'function') {
    const vm = visibleMini();
    if (vm) {
      if (vm.app.pinned) placeMini(vm);
      else hideMini(vm);
    }
  }
  if (typeof pwPlace === 'function' && pwBar.open) pwPlace();
  for (const t of tabs.values()) {
    // a page in HTML full screen (YouTube's full-screen button) covers the whole window: no tab bar, no address bar
    const y = t.htmlFs && t.id === activeId ? 0 : top;
    const x = t.htmlFs && t.id === activeId ? 0 : SIDEBAR_W;
    let rect = { x, y, width: Math.max(0, w - x), height: Math.max(0, h - y) };
    // v30: DevTools docked to the page (right / bottom / left) take their part of the area; the page gets what is left, like in Chrome and Vivaldi
    if (t.dt && !t.dt.win) {
      if (t.id === activeId && !t.htmlFs) {
        const d = dtRects(rect);
        t.dt.bar.setBounds({ x: d.dt.x, y: d.dt.y, width: d.dt.width, height: DT_BAR_H });
        t.dt.view.setBounds({ x: d.dt.x, y: d.dt.y + DT_BAR_H, width: d.dt.width, height: Math.max(0, d.dt.height - DT_BAR_H) });
        t.dt.bar.setVisible(true);
        t.dt.view.setVisible(true);
        placeDockHandle(d.handle);
        rect = d.page;
      } else {
        t.dt.bar.setVisible(false);
        t.dt.view.setVisible(false);
      }
    }
    t.view.setBounds(rect);
  }
  if (!tabs.get(activeId) || !tabs.get(activeId).dt || tabs.get(activeId).dt.win) hideDockHandle();
}

let fsByPage = false; // the window went full screen because a page asked for it
function syncFullscreen() {
  if (!win || win.isDestroyed()) return;
  const a = tabs.get(activeId);
  const want = !!(a && a.htmlFs);
  if (want) {
    hideSuggest();
    hideBookmarkPopup();
    if (!win.isFullScreen()) {
      fsByPage = true;
      win.setFullScreen(true);
    }
  } else if (fsByPage) {
    fsByPage = false;
    if (win.isFullScreen()) win.setFullScreen(false);
  }
  layout();
}

function openFind() {
  if (!win) return;
  findOpen = true;
  layout();
  win.webContents.focus(); // the keyboard focus is still in the page; the search box can only be typed into once the toolbar page has it
  win.webContents.send('find-open');
}
function closeFind() {
  if (!findOpen) return;
  findOpen = false;
  layout();
  const wc = activeWC();
  if (wc) {
    try {
      wc.stopFindInPage('clearSelection');
    } catch {
      /* page is gone */
    }
  }
  if (win) win.webContents.send('find-close');
}

function broadcast() {
  if (!win || win.isDestroyed()) return;
  const list = spaceTabIds(activeSpace).map((id) => {
    const t = tabs.get(id);
    const wc = t.view.webContents;
    const url = wc.getURL();
    const nt = isNewtabUrl(url);
    const lp = localPage(url);
    const ne = isNetErrUrl(url) ? netErrTarget(url) : '';
    const pf = profileById(t.profile);
    return {
      id,
      title: nt ? 'تب جدید' : ne ? 'صفحه باز نشد' : lp ? lp[2] : wc.getTitle() || url || '...',
      url: nt ? '' : ne ? ne : lp ? lp[1] : url,
      loading: wc.isLoading(),
      favicon: nt || lp || ne ? '' : t.favicon,
      profile: pf ? { id: pf.id, name: pf.name, avatar: pf.avatar } : null,
      pinned: !!t.pinned,
      audible: wc.isCurrentlyAudible(),
      muted: wc.audioMuted,
      active: id === activeId
    };
  });
  const a = tabs.get(activeId);
  const nav = a ? a.view.webContents.navigationHistory : null;
  const au0 = a ? a.view.webContents.getURL() : '';
  const au = isNetErrUrl(au0) ? netErrTarget(au0) : au0; // on the error page the failed address is what the bar shows
  let route = !a || isNewtabUrl(au) || localPage(au) || !/^https?:/i.test(au)
    ? 'local'
    : proxyLib.routeFor(cfg.proxy, hostOf(au));
  if (route !== 'local' && cfg.proxy.active === 'system' && cfg.proxy.mode !== 'all-direct') route = 'system';
  const up = activeUpstream();
  win.webContents.send('state', {
    route,
    pendingRoute,
    proxyMode: cfg.proxy.mode,
    netLevel: netLast && Date.now() - netLast.at < 30 * 60 * 1000 ? netLast.level : '', // v75: colour of the dot on the network icon
    upstream: cfg.proxy.active === 'system' ? 'سیستم ویندوز' : up ? up.name : 'V2rayN',
    dlActive: downloads.activeCount(),
    dlDone: downloads.unseenCount(),
    bmBar: cfg.bookmarkBar,
    showNetBtn: cfg.showNetBtn !== false,
    work: !!(a && isWorkOrigin(workOrigin(au))),
    workCount: cfg.work.sites.length,
    density: cfg.tabDensity,
    bookmarkable: /^https?:/i.test(au),
    bookmarked: /^https?:/i.test(au) && !!bm.findByUrl(cfg.bookmarks, au, bmKey()),
    bmKey: bmKey(),
    zoom: a ? Math.round(a.view.webContents.getZoomFactor() * 100) / 100 : 1,
    tabs: list,
    activeSpace: skey(activeSpace),
    spaces: [{ id: 'general', name: 'عمومی', avatar: '', fkey: cfg.generalFkey, tabs: countedTabs(null), audible: spaceAudible(null) }].concat(
      cfg.profiles.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, fkey: p.fkey || '', tabs: countedTabs(p.id), audible: spaceAudible(p.id) }))
    ),
    apps: topAppsState(),
    pw: { exists: pwlib.exists(), unlocked: pwlib.isUnlocked(), count: pwCountFor(a) },
    canBack: nav ? nav.canGoBack() : false,
    canForward: nav ? nav.canGoForward() : false
  });
  scheduleSave();
}

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSession, 600);
}
function saveSession() {
  try {
    const keep = order.filter((id) => !tabs.get(id).app); // top-bar apps are not part of the tab list
    cfg.session = keep.map((id) => {
      const t = tabs.get(id);
      const u = t.view.webContents.getURL();
      let url = u;
      if (isNewtabUrl(u)) url = '';
      else if (isSettingsUrl(u) || isHistoryUrl(u) || isDownloadsUrl(u) || isBookmarksUrl(u)) url = localPage(u)[1];
      else if (isPickerUrl(u) || isCrashUrl(u) || isNetErrUrl(u)) url = new URL(u).searchParams.get('u') || '';
      return { url, profile: t.profile || null, ...(t.pinned ? { pinned: true } : {}) };
    });
    cfg.activeIndex = Math.max(0, keep.indexOf(activeId));
    writeCfg();
  } catch {
    /* window is closing; ignore */
  }
}

function activateTab(id) {
  if (!tabs.has(id)) return;
  hideSuggest();
  hideBookmarkPopup();
  if (findOpen && id !== activeId) closeFind();
  if (pwBar.open && pwBar.tabId !== id) pwHide();
  activeId = id;
  {
    const nt = tabs.get(id);
    activeSpace = spaceOf(nt); // a top-bar app counts as the general space
    if (!nt.app) lastTabOf.set(skey(activeSpace), id);
  }
  for (const t of tabs.values()) t.view.setVisible(t.id === id);
  layout();
  syncFullscreen();
  tabs.get(id).view.webContents.focus();
  broadcast();
}

function makeView(profileId, opts = {}) {
  const ses = sessionOf(profileId);
  if (!prepared.has(ses)) {
    // safety net: normally every session is prepared at startup / when the profile is created
    prepared.add(ses);
    hookCookies(ses);
    hookIdentity(ses);
    permissions.attach(ses, profileId || null);
    downloads.attach(ses, profileId || null);
    applyProxyTo(ses);
  }
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'tab-preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      ...(opts.noThrottle ? { backgroundThrottling: false } : {}),
      ...(opts.noteViewer ? { plugins: true } : {}),
      ...(opts.player ? { additionalArguments: ['--hadi-player'] } : {}),
      ...(profileId ? { partition: partitionOf(profileId) } : {})
    }
  });
  // The browser's global Ctrl+S accelerator must not steal Note's Save shortcut.
  view.webContents.on('before-input-event', (e, input) => {
    const wc = view.webContents;
    if (noteLib.isOwn(wc.getURL()) && input.type === 'keyDown' && (input.control || input.meta) && !input.alt && !input.shift && String(input.key).toLowerCase() === 's') {
      e.preventDefault();
      wc.executeJavaScript("document.body.classList.contains('editing') && document.getElementById('btn-save')?.click()").catch(() => {});
    }
  });
  // the User-Agent header AND navigator.userAgent must say the same thing (sites like claude.ai / Cloudflare
  // compare them: "Couldn't verify your browser"). v64: Google hosts use the Chrome one as well (see applyIdentityUA).
  if (cfg.identity === 'chrome-header') view.webContents.setUserAgent(CHROME_UA);
  {
    const wc = view.webContents;
    const rawLoad = wc.loadURL.bind(wc);
    wc.loadURL = (url, o) => {
      try {
        if (/^https?:/i.test(String(url))) prepareUA(wc, String(url));
      } catch {
        /* never block a navigation because of the User-Agent */
      }
      return rawLoad(url, o);
    };
  }
  return view;
}

// per page: Chrome-like User-Agent for everything except Google's own sites, in the header and in JavaScript.
// v18.2 fix: Chromium RELOADS the current page when setUserAgent() is called while a load is in progress. Changing it
// in did-start-navigation / will-redirect therefore reloaded the Google results page instead of opening the clicked
// site. The User-Agent is now only changed while the tab is idle (or the navigation is restarted cleanly).
function wantedUA(wc, url) {
  if (isInAppGoogleLogin(url)) return FIREFOX_UA; // v78
  if (cfg.identity !== 'chrome-header') return null;
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  if (!host) return null;
  return CHROME_UA; // v64: Google hosts too (see the identity block)
}
const uaDeferred = new WeakSet();
function applyIdentityUA(wc, url) {
  if (wc.isDestroyed()) return;
  const want = wantedUA(wc, url);
  if (!want || wc.getUserAgent() === want) return;
  if (wc.isLoading()) {
    // not now: wait until the page has stopped loading, then set it for the page that is on screen
    if (uaDeferred.has(wc)) return;
    uaDeferred.add(wc);
    wc.once('did-stop-loading', () => {
      uaDeferred.delete(wc);
      if (!wc.isDestroyed()) applyIdentityUA(wc, wc.getURL());
    });
    return;
  }
  wc.setUserAgent(want);
}
// before a navigation that WE start: make the User-Agent right first (stopping the old load so nothing is reloaded)
function prepareUA(wc, url) {
  if (wc.isDestroyed()) return;
  const want = wantedUA(wc, url);
  if (!want || wc.getUserAgent() === want) return;
  if (wc.isLoading()) wc.stop();
  wc.setUserAgent(want);
}
// a link click / redirect that switches between Google and non-Google hosts: restart it after fixing the User-Agent
function restartWithUA(wc, url, referrer) {
  setTimeout(() => {
    if (wc.isDestroyed()) return;
    prepareUA(wc, url);
    wc.loadURL(url, referrer ? { httpReferrer: referrer } : undefined);
  }, 0);
}

// remembers which listeners wireView added, so a tab's page can later be handed to another window (detachTab)
function wireView(tab) {
  const wc = tab.view.webContents;
  if (tab.unwire) tab.unwire();
  const before = new Map(wc.eventNames().map((n) => [n, new Set(wc.listeners(n))]));
  wireViewInner(tab);
  const added = [];
  for (const n of wc.eventNames()) for (const f of wc.listeners(n)) if (!(before.get(n) && before.get(n).has(f))) added.push([n, f]);
  tab.unwire = () => {
    for (const [n, f] of added) wc.removeListener(n, f);
    tab.unwire = null;
  };
}
// v20: our own page for a site that did not open; it can offer "open directly" / "open with VPN"
function showNetError(tab, url, code, desc) {
  const wc = tab.view.webContents;
  if (wc.isDestroyed()) return;
  const host = routeHostOf(url);
  const route = host ? proxyLib.routeFor(cfg.proxy, host) : 'local';
  const q = new URLSearchParams({
    u: url, c: String(code), d: String(desc || '').slice(0, 80), r: route, m: cfg.proxy.mode, h: host,
    s: cfg.proxy.active === 'system' && cfg.proxy.mode !== 'all-direct' ? '1' : '0'
  });
  logger.log('warn', 'page did not open', { url, code, desc, route });
  wc.loadURL(NETERR + '?' + q.toString()).catch(() => {});
  wc.once('did-finish-load', () => {
    // the failed address should not stay behind the error page in the history (Back would try it again and again)
    try {
      const nh = wc.navigationHistory;
      const i = nh.getActiveIndex();
      if (i > 0 && isNetErrUrl(wc.getURL())) {
        const prev = nh.getEntryAtIndex(i - 1);
        if (prev && prev.url === url) nh.removeEntryAtIndex(i - 1);
      }
    } catch {
      /* history API not available */
    }
  });
}
const fromNetErr = (e) => isNetErrUrl(e.sender.getURL());
ipcMain.handle('ne:retry', (e, url) => {
  const tab = tabOfWC(e.sender);
  if (!fromNetErr(e) || !tab || !/^https?:\/\//i.test(String(url))) return false;
  tab.view.webContents.loadURL(String(url)).catch(() => {});
  return true;
});
ipcMain.handle('ne:route', async (e, url, route) => {
  const tab = tabOfWC(e.sender);
  if (!fromNetErr(e) || !tab || !/^https?:\/\//i.test(String(url)) || !['direct', 'proxy'].includes(route)) return false;
  const host = routeHostOf(url);
  if (!host || cfg.proxy.mode !== 'rules' || cfg.proxy.active === 'system') return false;
  try {
    await setHostRoute(host, route);
  } catch {
    /* try to open it anyway */
  }
  if (tabs.has(tab.id)) tab.view.webContents.loadURL(String(url)).catch(() => {});
  broadcast();
  return true;
});
ipcMain.handle('ne:home', (e) => {
  const tab = tabOfWC(e.sender);
  if (!fromNetErr(e) || !tab) return false;
  tab.view.webContents.loadURL(NEWTAB).catch(() => {});
  return true;
});
ipcMain.handle('ne:vpnSettings', (e) => {
  if (!fromNetErr(e)) return false;
  openSettingsAt('#vpn');
  return true;
});

function routeNoteLink(wc, url, newWindow = false) {
  if (!noteLib.isOwn(wc.getURL())) return false;
  if (/^https?:/i.test(url)) {
    createTab(url, true, { profile: null, source: 'link' });
    return true;
  }
  if (noteLib.isOwn(url)) {
    const p = new URL(url).pathname;
    if (p.startsWith('/File/')) {
      if (/\.(png|jpe?g|gif|webp|ico|pdf|txt|mp4|mp3)$/i.test(p)) {
        createTab(url, true, { profile: null, direct: true });
      } else wc.downloadURL(url);
      return true;
    }
    if (newWindow) { createTab(url, true, { profile: null, direct: true }); return true; }
    return false;
  }
  return true;
}
function wireViewInner(tab) {
  const wc = tab.view.webContents;
  wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (isMain && code <= -200 && code > -300) askCertificate(tab, url, desc);
    else if (isMain && code !== -3 && /^https?:/i.test(url) && !tab.app) showNetError(tab, url, code, desc);
  });
  {
    // F5 / "reload" on the error page tries the failed address again
    const origReload = wc.reload.bind(wc);
    wc.reload = () => {
      const u = wc.getURL();
      if (isNetErrUrl(u) && netErrTarget(u)) return wc.loadURL(netErrTarget(u));
      return origReload();
    };
  }
  wc.on('did-start-navigation', (_e, url, _inPlace, isMain) => {
    if (isMain && /^https?:/i.test(url)) applyIdentityUA(wc, url);
  });
  wc.on('will-redirect', (e, url, _inPlace, isMain) => {
    if (isMain === false || !/^https?:/i.test(url)) return;
    if (isGoogleLoginUrl(url)) { e.preventDefault(); openInRealChrome(url); return; }
    {
      const up = upgradeWorkUrl(url);
      if (up !== url) {
        e.preventDefault();
        wc.loadURL(up);
        return;
      }
    }
    const want = wantedUA(wc, url);
    if (want && wc.getUserAgent() !== want) {
      // e.g. google.com/url?q=... -> the real site: restart the navigation with the right User-Agent
      e.preventDefault();
      restartWithUA(wc, url, '');
    }
  });
  wc.on('page-title-updated', (_e, title) => {
    if (cfg.history.enabled) history.setTitle(wc.getURL(), title, tab.profile);
    broadcast();
  });
  wc.on('context-menu', (_e, params) => showContextMenu(tab, params));
  wc.on('update-target-url', (_e, u) => { // v47: the address of the link under the mouse (the page shows it bottom right)
    try {
      if (!wc.isDestroyed()) wc.send('hb:linktip', String(u || ''));
    } catch {
      /* closing */
    }
  });
  wc.on('audio-state-changed', () => broadcast());
  wc.on('dom-ready', () => applyZoom(tab));
  wc.on('enter-html-full-screen', () => {
    tab.htmlFs = true;
    syncFullscreen();
  });
  wc.on('leave-html-full-screen', () => {
    tab.htmlFs = false;
    syncFullscreen();
  });
  wc.on('zoom-changed', (_e, dir) => {
    if (tab.id === activeId) stepZoom(dir === 'in' ? 1 : -1); // Ctrl + mouse wheel
  });
  wc.on('render-process-gone', (_e, d) => {
    logger.log('error', 'tab process gone', { reason: d.reason, exitCode: d.exitCode, url: wc.getURL() });
    if (d.reason === 'clean-exit') return;
    const u = wc.getURL();
    if (/^https?:/i.test(u)) wc.loadURL(CRASH + '?u=' + encodeURIComponent(u) + '&r=' + encodeURIComponent(d.reason));
  });
  wc.on('unresponsive', () => logger.log('warn', 'tab not responding', wc.getURL()));
  wc.on('found-in-page', (_e, r) => onFindResult(tab, r));
  wc.on('page-favicon-updated', async (_e, favs) => {
    tab.favicon = (favs && favs[0]) || '';
    broadcast();
    // v23: the tab bar is not routed through the VPN, so icons of VPN-only sites (YouTube ...) failed to load there.
    // The icon is fetched here with the session of the tab (same route as the page) and sent as a data: URL.
    const seq = (tab.favSeq = (tab.favSeq || 0) + 1);
    const data = await loadFavicon(wc, favs || []);
    if (data && seq === tab.favSeq && !wc.isDestroyed()) {
      tab.favicon = data;
      broadcast();
    }
  });
  wc.on('did-start-loading', broadcast);
  wc.on('did-stop-loading', () => {
    broadcast();
    // no icon was announced by the page: try /favicon.ico of the site (through the tab's own route)
    setTimeout(async () => {
      if (wc.isDestroyed() || tab.favicon) return;
      let u;
      try { u = new URL(wc.getURL()); } catch { return; }
      if (!/^https?:$/.test(u.protocol)) return;
      const seq = tab.favSeq || 0;
      const data = await loadFavicon(wc, [u.origin + '/favicon.ico']);
      if (data && !tab.favicon && seq === (tab.favSeq || 0) && !wc.isDestroyed()) {
        tab.favicon = data;
        broadcast();
      }
    }, 1500);
  });
  wc.on('did-navigate', (_e, url) => {
    // keep the icon while the site stays the same (some sites never repeat their icon event)
    let o = '';
    try { o = new URL(url).origin; } catch { /* internal page */ }
    if (o !== tab.favOrigin) {
      tab.favicon = '';
      tab.favOrigin = o;
    }
    if (cfg.history.enabled) history.add(url, '', tab.profile, cfg.history.max);
    broadcast();
  });
  wc.on('did-navigate-in-page', (_e, url, isMain) => {
    if (isMain && cfg.history.enabled) history.add(url, '', tab.profile, cfg.history.max);
    broadcast();
  });
  // a link that leads to a "profile site" from a tab that has no suitable profile -> ask first
  wc.on('will-navigate', (e, url) => {
    if (noteLib.isOwn(wc.getURL())) { if (routeNoteLink(wc, url)) e.preventDefault(); return; }
    if (!/^https?:/i.test(url)) return;
    if (isGoogleLoginUrl(url)) { e.preventDefault(); openInRealChrome(url); return; }
    {
      const up = upgradeWorkUrl(url);
      if (up !== url) {
        e.preventDefault();
        wc.loadURL(up);
        return;
      }
    }
    {
      // clicking a result on a Google page: the User-Agent must change BEFORE the navigation starts
      const want = wantedUA(wc, url);
      if (want && wc.getUserAgent() !== want) {
        e.preventDefault();
        restartWithUA(wc, url, wc.getURL());
        return;
      }
    }
    if (profileDecision(tab, url, 'link').type !== 'load') {
      e.preventDefault();
      navigateTab(tab, url, 'link');
    }
  });
  wc.setWindowOpenHandler(({ url, disposition, features }) => {
    if (routeNoteLink(wc, url, true)) return { action: 'deny' };
    // v77: the Google sign-in pop-up itself (the url this pop-up opens WITH) is sent straight to real Chrome;
    // see GOOGLE_LOGIN_HOST above for why no amount of header/UA matching makes Electron's embedded Chromium
    // acceptable to Google here.
    if (isGoogleLoginUrl(url)) { openInRealChrome(url); return { action: 'deny' }; }
    // real popups (e.g. "Sign in with Google") must keep window.opener, so they get their own window
    if (disposition === 'new-window' && features) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
        }
      };
    }
    createTab(url, true, { profile: tab.profile, source: 'link' });
    return { action: 'deny' };
  });
}

// v28: a page of a work (project-management) site that is asked for over http is opened over https (not for IP addresses)
function upgradeWorkUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' || isIpHost(u.hostname)) return url;
    const k = workHostKey(u.origin);
    if (!k || !cfg.work || !cfg.work.sites.some((s) => workHostKey(s.origin) === k)) return url;
    u.protocol = 'https:';
    return u.toString();
  } catch {
    return url;
  }
}

// every navigation that starts in the browser goes through here so the profile question can be asked
function navigateTab(tab, url, source) {
  if (isGoogleLoginUrl(url)) { openInRealChrome(url); return; } // typed in the address bar / a bookmark, same as any other link
  url = upgradeWorkUrl(url);
  hideSuggest();
  hideBookmarkPopup();
  const wc = tab.view.webContents;
  const d = profileDecision(tab, url, source);
  if (d.type === 'ask') {
    wc.loadURL(PICKER + '?u=' + encodeURIComponent(url));
  } else if (d.type === 'switch') {
    const rule = ruleFor(url);
    if (rule) rule.last = d.profile;
    switchTabProfile(tab, d.profile, url);
  } else {
    wc.loadURL(url);
  }
}

// a webContents can not change its session, so a profile switch swaps in a fresh view
function switchTabProfile(tab, profileId, url) {
  profileId = profileById(profileId) ? profileId : null;
  if (!tabs.has(tab.id)) return;
  if (tab.profile === profileId) {
    tab.view.webContents.loadURL(url);
    return;
  }
  const old = tab.view;
  tab.htmlFs = false;
  tab.view = makeView(profileId);
  tab.profile = profileId;
  tab.favicon = '';
  win.contentView.addChildView(tab.view);
  wireView(tab);
  win.contentView.removeChildView(old);
  try {
    old.webContents.close();
  } catch {
    /* already gone */
  }
  tab.view.setVisible(tab.id === activeId);
  layout();
  tab.view.webContents.loadURL(url);
  if (tab.id === activeId) tab.view.webContents.focus();
  broadcast();
}

function createTab(input, activate = true, opts = {}) {
  const id = nextId++;
  const wanted = Object.prototype.hasOwnProperty.call(opts, 'profile') ? opts.profile : activeSpace; // new tabs open in the Space on screen
  const profile = opts.app ? null : profileById(wanted) ? wanted : null;
  const tab = { id, view: makeView(profile, { noThrottle: !!opts.app, noteViewer: noteLib.isOwn(input) && /\/File\//.test(String(input)) }), favicon: '', profile };
  if (opts.app) {
    tab.app = true;
    tab.appKey = opts.app;
  }
  tabs.set(id, tab);
  order.push(id);
  win.contentView.addChildView(tab.view);
  tab.view.setVisible(false);
  wireView(tab);

  const url = resolveInput(input);
  if (opts.direct) tab.view.webContents.loadURL(upgradeWorkUrl(url));
  else navigateTab(tab, url, opts.source || 'address');
  layout();
  if (activate) activateTab(id);
  else broadcast();
  return id;
}

const closedTabs = []; // for "reopen closed tab"

// the address that restores a tab, '' for an empty start page
function restorableUrl(wc) {
  const u = wc.getURL();
  if (!u || isNewtabUrl(u)) return '';
  if (isPickerUrl(u) || isCrashUrl(u) || isNetErrUrl(u)) return new URL(u).searchParams.get('u') || '';
  const lp = localPage(u);
  return lp ? lp[1] : u;
}

function closeTab(id, keepView) {
  const tab = tabs.get(id);
  if (!tab) return;
  const remembered = keepView ? '' : restorableUrl(tab.view.webContents);
  if (remembered) {
    closedTabs.push({ url: remembered, profile: tab.profile, pinned: !!tab.pinned });
    if (closedTabs.length > 25) closedTabs.shift();
  }
  const sp = spaceOf(tab);
  const inSpace = spaceTabIds(sp);
  const idxIn = inSpace.indexOf(id);
  const idx = order.indexOf(id);
  order.splice(idx, 1);
  tabs.delete(id);
  if (lastTabOf.get(skey(sp)) === id) lastTabOf.delete(skey(sp));
  if (tab.htmlFs) {
    tab.htmlFs = false;
    if (fsByPage && win && !win.isDestroyed()) {
      fsByPage = false;
      win.setFullScreen(false);
    }
  }
  if (tab.dt) closeDockedDevTools(tab);
  win.contentView.removeChildView(tab.view);
  if (!keepView) {
    try {
      tab.view.webContents.close();
    } catch {
      /* already gone */
    }
  }
  if (activeId === id) {
    const rest = spaceTabIds(sp);
    if (tab.app) {
      const g = spaceTabIds(null);
      const back = lastTabOf.get('general');
      if (back && tabs.has(back)) activateTab(back);
      else if (g.length) activateTab(g[g.length - 1]);
      else createTab('', true, { profile: null });
    } else if (rest.length) activateTab(rest[Math.min(Math.max(idxIn, 0), rest.length - 1)]);
    else if (sp) {
      // v18.2: the last tab of a profile Space was closed -> go to the General space; the profile stays empty (grey, no number)
      const g = spaceTabIds(null);
      const back = lastTabOf.get('general');
      if (back && tabs.has(back) && spaceOf(tabs.get(back)) === null) activateTab(back);
      else if (g.length) activateTab(g[g.length - 1]);
      else createTab('', true, { profile: null });
    } else createTab('', true, { profile: sp }); // the General space always keeps at least one tab
  } else broadcast();
}

function cycleTab(dir) {
  const ids = spaceTabIds(activeSpace);
  if (ids.length < 2) return;
  const i = ids.indexOf(activeId);
  activateTab(ids[(i + dir + ids.length) % ids.length]);
}

// v18: Ctrl+1..9 = the n-th tab of this space (9 = the last one)
function gotoTabNumber(n) {
  const ids = spaceTabIds(activeSpace);
  if (!ids.length) return;
  activateTab(n === 9 ? ids[ids.length - 1] : ids[n - 1] || ids[ids.length - 1]);
}
// v18: a list of every tab (all spaces): one click / arrow keys + Enter / the first letter of a title
function showTabList() {
  if (!win) return;
  const mk = (id) => {
    const t = tabs.get(id);
    const wc = t.view.webContents;
    const title = (wc.getTitle() || wc.getURL() || 'تب جدید').replace(/&/g, '&&').slice(0, 70);
    return { label: title, type: 'checkbox', checked: id === activeId, click: () => { if (tabs.has(id)) { switchSpace(spaceOf(t)); activateTab(id); } } };
  };
  const items = [];
  const spaces = [null, ...cfg.profiles.map((p) => p.id)];
  for (const sp of spaces) {
    const ids = spaceTabIds(sp);
    if (!ids.length) continue;
    if (spaces.length > 1) items.push({ label: sp ? (profileById(sp) || {}).name || sp : 'عمومی', enabled: false });
    ids.forEach((id) => items.push(mk(id)));
    items.push({ type: 'separator' });
  }
  items.pop();
  Menu.buildFromTemplate(items).popup({ window: win, x: SIDEBAR_W + 8, y: 40 });
}
ipcMain.on('ui:cycleTab', (e, dir) => fromUI(e) && cycleTab(dir < 0 ? -1 : 1));
ipcMain.on('ui:tabList', (e) => fromUI(e) && showTabList());
const activeWC = () => (tabs.get(activeId) ? tabs.get(activeId).view.webContents : null);

// ---------------------------------------------------------------- v30: DevTools docked to the page (right / bottom / left) or in their own window
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
const dtSize = (mode) => (cfg.devSize && cfg.devSize[mode]) || (mode === 'bottom' ? 360 : 560);
// area = the free area for the page + the DevTools; returns where the page, the splitter and the DevTools go
function dtRects(a) {
  const mode = cfg.devDock;
  const g = DT_GAP;
  if (mode === 'bottom') {
    const s = clampN(dtSize('bottom'), 120, Math.max(120, a.height - 140 - g));
    return {
      page: { x: a.x, y: a.y, width: a.width, height: a.height - s - g },
      handle: { x: a.x, y: a.y + a.height - s - g, width: a.width, height: g },
      dt: { x: a.x, y: a.y + a.height - s, width: a.width, height: s }
    };
  }
  const s = clampN(dtSize(mode), 200, Math.max(200, a.width - 260 - g));
  if (mode === 'left') {
    return {
      page: { x: a.x + s + g, y: a.y, width: a.width - s - g, height: a.height },
      handle: { x: a.x + s, y: a.y, width: g, height: a.height },
      dt: { x: a.x, y: a.y, width: s, height: a.height }
    };
  }
  return {
    page: { x: a.x, y: a.y, width: a.width - s - g, height: a.height },
    handle: { x: a.x + a.width - s - g, y: a.y, width: g, height: a.height },
    dt: { x: a.x + a.width - s, y: a.y, width: s, height: a.height }
  };
}
let dtHandle = null;
let dtHandleMode = '';
function ensureDockHandle() {
  if (dtHandle && !dtHandle.webContents.isDestroyed()) return dtHandle;
  dtHandle = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'dockhandle-preload.js'), sandbox: true, contextIsolation: true } });
  dtHandle.webContents.loadFile(path.join(__dirname, 'dockhandle', 'handle.html'));
  dtHandleMode = '';
  win.contentView.addChildView(dtHandle);
  return dtHandle;
}
let dtHandleShown = false;
function placeDockHandle(r) {
  const v = ensureDockHandle();
  if (!dtHandleShown) {
    dtHandleShown = true;
    win.contentView.addChildView(v); // (re)added = on top
  }
  v.setBounds(r);
  v.setVisible(true);
  if (dtHandleMode !== cfg.devDock) {
    dtHandleMode = cfg.devDock;
    const send = () => v.webContents.send('dock:mode', cfg.devDock);
    if (v.webContents.isLoading()) v.webContents.once('did-finish-load', send);
    else send();
  }
}
function hideDockHandle() {
  dtHandleShown = false;
  if (dtHandle && !dtHandle.webContents.isDestroyed()) dtHandle.setVisible(false);
}
function closeDockedDevTools(tab) {
  if (!tab || !tab.dt) return;
  const dt = tab.dt;
  tab.dt = null;
  try {
    if (win && !win.isDestroyed() && !dt.win) {
      win.contentView.removeChildView(dt.view);
      win.contentView.removeChildView(dt.bar);
    }
  } catch {
    /* gone */
  }
  for (const v of [dt.view, dt.bar]) {
    try {
      v.webContents.close();
    } catch {
      /* gone */
    }
  }
  if (dt.win && !dt.win.isDestroyed()) {
    const w = dt.win;
    dt.win = null;
    try {
      w.destroy();
    } catch {
      /* gone */
    }
  }
  layout();
}
// v35: put the DevTools (view + bar) where cfg.devDock says, WITHOUT closing them: docked in the main window or in an own window.
// A view that is added to another parent leaves the old one, so the DevTools keep their state and the change is instant.
function attachDt(tab) {
  const dt = tab && tab.dt;
  if (!dt || !win || win.isDestroyed()) return;
  const wantWin = cfg.devDock === 'undocked';
  if (wantWin && !dt.win) {
    try { win.contentView.removeChildView(dt.view); } catch { /* not there */ }
    try { win.contentView.removeChildView(dt.bar); } catch { /* not there */ }
    const dw = new BrowserWindow({ width: 1100, height: 720, title: 'ابزار توسعه', autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'), backgroundColor: '#1f2125' });
    dt.win = dw;
    dw.contentView.addChildView(dt.view);
    dw.contentView.addChildView(dt.bar);
    const place = () => {
      if (dw.isDestroyed()) return;
      const [w, h] = dw.getContentSize();
      dt.bar.setBounds({ x: 0, y: 0, width: w, height: DT_BAR_H });
      dt.view.setBounds({ x: 0, y: DT_BAR_H, width: w, height: Math.max(0, h - DT_BAR_H) });
      dt.view.setVisible(true);
      dt.bar.setVisible(true);
    };
    place();
    dw.on('resize', place);
    dw.on('closed', () => {
      if (tab.dt && tab.dt.win === dw) {
        tab.dt.win = null;
        closeDevToolsNow(tab);
      }
    });
  } else if (!wantWin && dt.win) {
    const dw = dt.win;
    dt.win = null; // so its 'closed' does not close the DevTools
    try { dw.contentView.removeChildView(dt.view); } catch { /* gone */ }
    try { dw.contentView.removeChildView(dt.bar); } catch { /* gone */ }
    try { dw.destroy(); } catch { /* gone */ }
    win.contentView.addChildView(dt.view);
    win.contentView.addChildView(dt.bar);
  } else if (!wantWin) {
    win.contentView.addChildView(dt.view);
    win.contentView.addChildView(dt.bar);
  }
  if (dt.sendMode) dt.sendMode();
  layout();
}
// v38: DevTools in their own window: bring that window to the front and focus it (Inspect Element used to leave it behind the browser)
function showDtWindow(tab) {
  const w = tab && tab.dt && tab.dt.win;
  if (!w || w.isDestroyed()) return;
  const front = () => {
    if (w.isDestroyed()) return;
    try {
      if (w.isMinimized()) w.restore();
      w.show();
      w.moveTop();
      w.focus();
      if (tab.dt.view && !tab.dt.view.webContents.isDestroyed()) tab.dt.view.webContents.focus();
    } catch { /* closing */ }
  };
  front();
  setTimeout(front, 120); // the main window can take the focus back right after the context menu closes
  setTimeout(front, 400);
}
function openDevTools(tab, at) {
  tab = tab || tabs.get(activeId);
  if (!tab || !win || win.isDestroyed()) return;
  const wc = tab.view.webContents;
  if (wc.isDestroyed()) return;
  if (!tab.dt) {
    if (wc.isDevToolsOpened()) {
      try { wc.closeDevTools(); } catch { /* ok */ }
    }
    // v34: the DevTools always sit in a view of ours with a small bar on top (move / close)
    const view = new WebContentsView({ webPreferences: { backgroundThrottling: false } });
    const bar = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'dtbar-preload.js'), sandbox: true, contextIsolation: true } });
    bar.webContents.loadFile(path.join(__dirname, 'dtbar', 'bar.html'));
    const sendMode = () => { if (!bar.webContents.isDestroyed()) bar.webContents.send('dtbar:mode', cfg.devDock); };
    bar.webContents.once('did-finish-load', sendMode);
    tab.dt = { view, bar, sendMode, win: null };
    // F12 / Ctrl+Shift+I also work while the DevTools have the keyboard focus
    view.webContents.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown') return;
      const k = String(input.key || '').toLowerCase();
      if (k === 'f12' || ((input.control || input.meta) && input.shift && k === 'i')) {
        e.preventDefault();
        closeDevToolsNow(tab);
      }
    });
    // v41: a link clicked inside the DevTools (an image address in the Elements tooltip, a source URL, "Open in new tab")
    // opens as a new browser tab (e.g. the picture itself) instead of going nowhere / to the system browser
    const openFromDt = (url) => {
      if (/^(https?|file|data|blob|ftp):/i.test(String(url || ''))) createTab(String(url), true);
    };
    view.webContents.setWindowOpenHandler(({ url }) => { openFromDt(url); return { action: 'deny' }; });
    view.webContents.on('will-navigate', (e, url) => {
      if (/^(https?|file|data|blob|ftp):/i.test(String(url || ''))) { e.preventDefault(); openFromDt(url); }
    });
    if (!tab.dtOpenUrlHooked) {
      tab.dtOpenUrlHooked = true;
      wc.on('devtools-open-url', (_e, url) => openFromDt(url));
    }
    attachDt(tab);
    if (cfg.devDock !== 'undocked') {
      view.setVisible(tab.id === activeId);
      bar.setVisible(tab.id === activeId);
    }
    wc.setDevToolsWebContents(view.webContents);
    wc.openDevTools({ mode: 'detach', activate: false });
    const mine = tab.dt;
    wc.once('devtools-closed', () => { if (tab.dt === mine) closeDockedDevTools(tab); }); // an old event must not close a newer DevTools
    layout();
  }
  if (at) wc.inspectElement(at.x, at.y);
  showDtWindow(tab);
}
// v35: closing does not wait for Chromium to say "closed" (it does not always do): the DevTools go away right now
function closeDevToolsNow(tab) {
  if (!tab) return;
  try {
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.closeDevTools();
  } catch {
    /* already closed */
  }
  closeDockedDevTools(tab);
}
function toggleDevTools(tab) {
  tab = tab || tabs.get(activeId);
  if (!tab) return;
  if (tab.dt || tab.view.webContents.isDevToolsOpened()) closeDevToolsNow(tab);
  else openDevTools(tab);
}
// the user changes the side while the DevTools are open: they move at once (no new Inspect needed)
function setDevDock(mode) {
  if (!['right', 'bottom', 'left', 'undocked'].includes(mode)) return;
  cfg.devDock = mode;
  writeCfg();
  for (const tt of tabs.values()) if (tt.dt) attachDt(tt);
  dtHandleMode = '';
  layout();
}
const DOCK_NAMES = { right: 'کنار صفحه، سمت راست', bottom: 'زیر صفحه', left: 'کنار صفحه، سمت چپ', undocked: 'پنجرهٔ جدا' };
function showDockMenu() {
  if (!win) return;
  const t = tabs.get(activeId);
  Menu.buildFromTemplate([
    { label: 'جای ابزار توسعه', enabled: false },
    ...['right', 'bottom', 'left', 'undocked'].map((m) => ({ label: DOCK_NAMES[m], type: 'radio', checked: cfg.devDock === m, click: () => setDevDock(m) })),
    { type: 'separator' },
    { label: 'اندازهٔ اولیه', click: () => { cfg.devSize[cfg.devDock] = cfg.devDock === 'bottom' ? 360 : 560; writeCfg(); layout(); } },
    { label: 'بستن ابزار توسعه', click: () => t && toggleDevTools(t) }
  ]).popup({ window: win });
}
// the buttons of the bar inside the DevTools
ipcMain.on('dtbar:act', (e, a) => {
  let owner = null;
  for (const t of tabs.values()) if (t.dt && t.dt.bar && !t.dt.bar.webContents.isDestroyed() && t.dt.bar.webContents === e.sender) owner = t;
  if (!owner) return;
  if (a === 'close') return toggleDevTools(owner);
  if (['right', 'bottom', 'left', 'undocked'].includes(a)) setDevDock(a);
});
function cycleDevDock() {
  const order = ['right', 'bottom', 'left', 'undocked'];
  setDevDock(order[(order.indexOf(cfg.devDock) + 1) % order.length]);
}
// dragging the splitter: the size follows the mouse (read in the main process, so it also works outside the thin view)
let dtDrag = null;
ipcMain.on('dock:start', (e) => {
  if (!dtHandle || e.sender !== dtHandle.webContents || dtDrag) return;
  const mode = cfg.devDock;
  dtDrag = setInterval(() => {
    if (!win || win.isDestroyed()) return;
    const c = screen.getCursorScreenPoint();
    const cb = win.getContentBounds();
    let v;
    if (mode === 'right') v = cb.x + cb.width - c.x - DT_GAP / 2;
    else if (mode === 'left') v = c.x - (cb.x + SIDEBAR_W) - DT_GAP / 2;
    else v = cb.y + cb.height - c.y - DT_GAP / 2;
    cfg.devSize[mode] = Math.round(clampN(v, mode === 'bottom' ? 120 : 200, 1600));
    layout();
  }, 16);
});
ipcMain.on('dock:end', (e) => {
  if (!dtHandle || e.sender !== dtHandle.webContents || !dtDrag) return;
  clearInterval(dtDrag);
  dtDrag = null;
  writeCfg();
});
ipcMain.on('dock:menu', (e) => dtHandle && e.sender === dtHandle.webContents && showDockMenu());
ipcMain.on('dock:reset', (e) => {
  if (!dtHandle || e.sender !== dtHandle.webContents) return;
  cfg.devSize[cfg.devDock] = cfg.devDock === 'bottom' ? 360 : 560;
  writeCfg();
  layout();
});

// ---------------------------------------------------------------- proxy + theme
function themeColors() {
  return nativeTheme.shouldUseDarkColors
    ? { color: '#14161a', symbolColor: '#e6e8ee' }
    : { color: '#dfe3ea', symbolColor: '#1c1f26' };
}

function applyTitleBar() {
  if (!win || win.isDestroyed()) return;
  const tc = themeColors();
  win.setBackgroundColor(tc.color);
  try {
    win.setTitleBarOverlay({ color: tc.color, symbolColor: tc.symbolColor, height: 38 });
  } catch {
    /* not supported on this platform */
  }
}

// ---- v20: accent colour. One CSS variable is injected into every page of the browser itself (file: pages),
// never into websites. 'default' = each page keeps its own blue.
const ACCENT_PRESETS = { blue: '#1f7ae0', teal: '#0e9488', green: '#2e9d4f', purple: '#8359e8', pink: '#d4439a', orange: '#d9702a', red: '#d23f36' };
function accentHex() {
  if (cfg.accent === 'custom') return cfg.accentCustom;
  return ACCENT_PRESETS[cfg.accent] || ACCENT_PRESETS.teal; // v37: default = teal (blue-green)
}
function shade(hex, f) { // f > 0 lighter, f < 0 darker
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f)))));
  return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('');
}
function accentCss() {
  const hex = accentHex();
  if (!hex) return '';
  const dark = nativeTheme.shouldUseDarkColors;
  const base = dark ? shade(hex, 0.18) : hex; // on a dark page the colour is a little lighter so it stays readable
  const lum = (() => {
    const n = parseInt(base.slice(1), 16);
    return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  })();
  return `html:root{--accent:${base};--accent-strong:${dark ? shade(hex, 0.32) : shade(hex, -0.15)};--on-accent:${lum > 0.6 ? '#0b0b0b' : '#ffffff'};}`;
}
const accentKeys = new WeakMap();
async function paintAccent(wc) {
  try {
    if (!wc || wc.isDestroyed() || !/^file:/i.test(wc.getURL())) return;
    const old = accentKeys.get(wc);
    if (old) {
      accentKeys.delete(wc);
      await wc.removeInsertedCSS(old).catch(() => {});
    }
    const css = accentCss();
    if (css) accentKeys.set(wc, await wc.insertCSS(css));
  } catch {
    /* page is gone */
  }
}
function repaintAccent() {
  for (const wc of allWebContents.getAllWebContents()) paintAccent(wc);
}
app.on('web-contents-created', (_e, wc) => {
  wc.on('dom-ready', () => paintAccent(wc));
});

function applyTheme() {
  nativeTheme.themeSource = ['dark', 'light', 'system'].includes(cfg.theme) ? cfg.theme : 'dark';
  applyTitleBar();
}
nativeTheme.on('updated', () => {
  applyTitleBar();
  repaintAccent();
});

// v28: only ONE Settings tab and only ONE start page (new tab) per Space: pressing the button again selects the open one
const anyTabWith = (test) =>
  order.find((id) => {
    const t = tabs.get(id);
    return t && !t.app && test(t.view.webContents.getURL());
  }) || 0;
function openSettings() {
  const ex = anyTabWith(isSettingsUrl);
  if (ex) return activateTab(ex);
  createTab(SETTINGS_ALIAS);
}
function newBlankTab(sp = activeSpace) {
  const ex = spaceTabIds(sp).find((id) => isNewtabUrl(tabs.get(id).view.webContents.getURL()));
  if (ex) return activateTab(ex);
  createTab('', true, { profile: sp });
}
// open Settings on a given part (#spaces, #spaces-new, #passwords)
function openSettingsAt(hash) {
  const ex = anyTabWith(isSettingsUrl);
  if (ex) {
    activateTab(ex);
    tabs.get(ex).view.webContents.loadURL(SETTINGS + hash);
  } else {
    createTab(SETTINGS + hash, true, { direct: true });
  }
}

// ---------------------------------------------------------------- tab features
function normalizePinned() {
  const pinned = order.filter((i) => tabs.get(i).pinned);
  const rest = order.filter((i) => !tabs.get(i).pinned);
  order.splice(0, order.length, ...pinned, ...rest);
}

function togglePin(id) {
  const t = tabs.get(id);
  if (!t) return;
  t.pinned = !t.pinned;
  normalizePinned();
  broadcast();
}

function duplicateTab(id) {
  const t = tabs.get(id);
  if (!t) return;
  const url = restorableUrl(t.view.webContents);
  createTab(url, true, { profile: t.profile, direct: true });
}

function reopenClosedTab() {
  const c = closedTabs.pop();
  if (!c) return;
  const id = createTab(c.url, true, { profile: c.profile, direct: true });
  if (c.pinned) {
    tabs.get(id).pinned = true;
    normalizePinned();
    broadcast();
  }
}

function toggleMute(id) {
  const t = tabs.get(id);
  if (!t) return;
  const wc = t.view.webContents;
  wc.setAudioMuted(!wc.audioMuted);
  broadcast();
}

function showTabMenu(id) {
  const t = tabs.get(id);
  if (!t || !win) return;
  const wc = t.view.webContents;
  Menu.buildFromTemplate([
    { label: 'تب جدید', click: () => newBlankTab() },
    { label: 'بارگذاری دوباره', click: () => wc.reload() },
    { label: 'تکثیر تب', click: () => duplicateTab(id) },
    { label: 'باز کردن در پاپ‌آپ', enabled: /^https?:/i.test(wc.getURL()), click: () => popupFromTab(t, wc.getURL()) },
    { label: 'جدا کردن در پنجرهٔ مستقل (مانیتور دیگر)', click: () => detachTab(id) },
    { label: t.pinned ? 'برداشتن سنجاق' : 'سنجاق کردن تب', click: () => togglePin(id) },
    ...(wc.isCurrentlyAudible() || wc.audioMuted ? [{ label: wc.audioMuted ? 'وصل کردن صدای تب' : 'قطع صدای تب', click: () => toggleMute(id) }] : []),
    { type: 'separator' },
    { label: 'بستن تب', click: () => closeTab(id) },
    { label: 'بستن تب‌های دیگر', enabled: order.length > 1, click: () => order.filter((x) => x !== id && !tabs.get(x).pinned).forEach(closeTab) },
    { type: 'separator' },
    { label: 'بازگرداندن تب بسته‌شده', enabled: closedTabs.length > 0, click: () => reopenClosedTab() }
  ]).popup({ window: win });
}

// v52: right-click on the empty part of the tab bar: New tab (+ bring back a closed tab)
function showStripMenu() {
  if (!win || win.isDestroyed()) return;
  Menu.buildFromTemplate([
    { label: 'تب جدید', accelerator: 'CmdOrCtrl+T', registerAccelerator: false, click: () => newBlankTab() },
    { label: 'بازگرداندن تب بسته‌شده', accelerator: 'CmdOrCtrl+Shift+T', registerAccelerator: false, enabled: closedTabs.length > 0, click: () => reopenClosedTab() }
  ]).popup({ window: win });
}

// ---------------------------------------------------------------- zoom (remembered per site)
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
function zoomKey(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '').toLowerCase() : '';
  } catch {
    return '';
  }
}
function applyZoom(tab) {
  const wc = tab.view.webContents;
  const key = zoomKey(wc.getURL());
  if (!key) return;
  const f = cfg.zoom[key] || 1;
  if (Math.abs(wc.getZoomFactor() - f) > 0.001) wc.setZoomFactor(f);
}
function stepZoom(dir) {
  const wc = activeWC();
  if (!wc) return;
  const cur = wc.getZoomFactor();
  let i = ZOOMS.reduce((best, z, k) => (Math.abs(z - cur) < Math.abs(ZOOMS[best] - cur) ? k : best), 0);
  i = dir === 0 ? ZOOMS.indexOf(1) : Math.max(0, Math.min(ZOOMS.length - 1, i + dir));
  const f = ZOOMS[i];
  wc.setZoomFactor(f);
  const key = zoomKey(wc.getURL());
  if (key) {
    if (f === 1) delete cfg.zoom[key];
    else cfg.zoom[key] = f;
    writeCfg();
  }
  broadcast();
}

// ---------------------------------------------------------------- print / PDF
function printPage() {
  const wc = activeWC();
  if (wc) wc.print({ printBackground: true });
}
async function savePdf() {
  const wc = activeWC();
  if (!wc || !win) return;
  const name = (wc.getTitle() || 'page').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 80) || 'page';
  const r = await dialog.showSaveDialog(win, {
    title: 'ذخیرهٔ صفحه به‌صورت PDF',
    defaultPath: path.join(app.getPath('documents'), name + '.pdf'),
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  if (r.canceled || !r.filePath) return;
  fs.writeFileSync(r.filePath, await wc.printToPDF({ printBackground: true }));
  shell.showItemInFolder(r.filePath);
}

// v29: Ctrl+U = the source of the page in a new tab (same Space / profile)
function viewSource() {
  const t = tabs.get(activeId);
  if (!t) return;
  let u = t.view.webContents.getURL();
  if (isNetErrUrl(u)) u = netErrTarget(u);
  if (/^view-source:/i.test(u)) return;
  if (!/^(https?|file):/i.test(u)) return; // the browser's own pages have no source to show
  createTab('view-source:' + u, true, { profile: t.profile, direct: true });
}

// v29: Ctrl+S = save the page: complete (html + a folder of files), a single .mhtml file, or html only (.htm)
// v30: a file that is not a web page (a .css / .js / .json / .txt / image / PDF opened in its own tab) is saved AS IT IS,
// with its own name and extension, never as html
const MIME_EXT = {
  'text/css': '.css', 'text/javascript': '.js', 'application/javascript': '.js', 'application/x-javascript': '.js', 'text/ecmascript': '.js',
  'application/json': '.json', 'text/json': '.json', 'application/ld+json': '.json', 'application/xml': '.xml', 'text/xml': '.xml',
  'text/plain': '.txt', 'text/csv': '.csv', 'text/markdown': '.md', 'image/svg+xml': '.svg', 'application/pdf': '.pdf',
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif', 'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico', 'image/bmp': '.bmp', 'application/wasm': '.wasm', 'audio/mpeg': '.mp3', 'video/mp4': '.mp4',
  'video/webm': '.webm', 'audio/ogg': '.ogg', 'audio/wav': '.wav', 'application/zip': '.zip', 'font/woff2': '.woff2', 'font/woff': '.woff'
};
const FILE_EXTS_UNUSED = new Set(['.css', '.js', '.mjs', '.json', '.xml', '.txt', '.csv', '.md', '.svg', '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico', '.bmp', '.wasm', '.mp3', '.mp4', '.webm', '.ogg', '.wav', '.zip', '.woff', '.woff2', '.map', '.ts', '.tsx', '.jsx', '.yml', '.yaml', '.ini', '.log', '.sql', '.php', '.py', '.sh']);
async function saveRawFile(wc, u, mime) {
  let name = 'file';
  let ext = '';
  try {
    const pu = new URL(u);
    const seg = decodeURIComponent(pu.pathname.split('/').filter(Boolean).pop() || '');
    if (seg) name = seg;
  } catch {
    /* keep the default */
  }
  ext = path.extname(name).toLowerCase();
  if (!ext) {
    // no extension in the address (e.g. /assets/app): take it from the type of the file
    const byMime = MIME_EXT[String(mime || '').toLowerCase()];
    if (byMime) {
      name += byMime;
      ext = byMime;
    }
  }
  name = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120) || 'file';
  const r = await dialog.showSaveDialog(win, {
    title: 'ذخیرهٔ فایل',
    defaultPath: path.join(app.getPath('downloads'), name),
    filters: [...(ext ? [{ name: `فایل ${ext.slice(1).toUpperCase()}`, extensions: [ext.slice(1)] }] : []), { name: 'همهٔ فایل‌ها', extensions: ['*'] }]
  });
  if (r.canceled || !r.filePath) return;
  try {
    if (/^file:/i.test(u)) fs.copyFileSync(require('url').fileURLToPath(u), r.filePath);
    else {
      const res = await wc.session.fetch(u, { credentials: 'include' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      fs.writeFileSync(r.filePath, Buffer.from(await res.arrayBuffer()));
    }
    shell.showItemInFolder(r.filePath);
  } catch (e) {
    dialog.showMessageBox(win, { type: 'error', message: 'ذخیرهٔ فایل ممکن نشد', detail: String((e && e.message) || e) });
  }
}
async function savePage() {
  const focused = allWebContents.getFocusedWebContents();
  if (focused && noteLib.isOwn(focused.getURL())) {
    await focused.executeJavaScript("document.body.classList.contains('editing') && document.getElementById('btn-save')?.click()").catch(() => {});
    return;
  }
  const wc = activeWC();
  if (!wc || !win) return;
  let u = wc.getURL();
  const viewSrc = /^view-source:/i.test(u);
  if (viewSrc) u = u.replace(/^view-source:/i, '');
  if (!/^(https?|file):/i.test(u)) return;
  let mime = '';
  if (!viewSrc) {
    try {
      mime = String(await wc.executeJavaScript('document.contentType')).split(';')[0].trim().toLowerCase();
    } catch {
      mime = '';
    }
  }
  const isHtml = !mime || mime === 'text/html' || mime === 'application/xhtml+xml';
  // a CSS / JS / ... file: save it as it is. (A page whose address ends in .css but that really is html is still saved as a page.)
  if (viewSrc || !isHtml) return saveRawFile(wc, u, mime);
  const name = (wc.getTitle() || hostOf(u) || 'page').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 80) || 'page';
  const r = await dialog.showSaveDialog(win, {
    title: 'ذخیرهٔ صفحه',
    defaultPath: path.join(app.getPath('downloads'), name + '.html'),
    filters: [
      { name: 'صفحهٔ وب کامل (html + پوشهٔ فایل‌ها)', extensions: ['html'] },
      { name: 'یک فایل (mhtml)', extensions: ['mhtml'] },
      { name: 'فقط html (بدون عکس و فایل‌ها)', extensions: ['htm'] }
    ]
  });
  if (r.canceled || !r.filePath) return;
  const ext = path.extname(r.filePath).toLowerCase();
  const type = ext === '.mhtml' ? 'MHTML' : ext === '.htm' ? 'HTMLOnly' : 'HTMLComplete';
  try {
    await wc.savePage(r.filePath, type);
    shell.showItemInFolder(r.filePath);
  } catch (e) {
    dialog.showMessageBox(win, { type: 'error', message: 'ذخیرهٔ صفحه ممکن نشد', detail: String((e && e.message) || e) });
  }
}

// ---------------------------------------------------------------- "block this element"
const blockKey = (url) => blocker.hostKey(hostOf(url));

async function blockElement(tab, x, y, climb) {
  const wc = tab.view.webContents;
  const host = blockKey(wc.getURL());
  if (!host || !/^https?:/i.test(wc.getURL())) return false;
  const z = wc.getZoomFactor() || 1;
  let r = null;
  try {
    r = await wc.executeJavaScript(blocker.pickScript(x / z, y / z, climb));
  } catch {
    r = null;
  }
  if (!r || r.error || !r.selector) {
    if (win) dialog.showMessageBox(win, { type: 'info', message: 'این عنصر قابل مسدود کردن نیست (بخش اصلی صفحه است).', buttons: ['باشه'] });
    return false;
  }
  const list = cfg.blocker.rules[host] || (cfg.blocker.rules[host] = []);
  if (!list.some((q) => q.sel === r.selector)) list.push({ sel: r.selector, note: (r.tag + (r.text ? ' — ' + r.text : '')).slice(0, 90), added: Date.now() });
  writeCfg();
  logger.log('info', 'element blocked', { host, selector: r.selector });
  if (cfg.blocker.enabled) wc.insertCSS(`${r.selector}{display:none!important}`).catch(() => {});
  return true;
}


// ---------------------------------------------------------------- popup window ("open in popup")
// A link or page opens in a small separate window (same profile / logins as the tab it came from). Its size comes
// from the settings. "Convert to tab" moves the very same page (video position, form text...) into the main window.
const POP_BAR = 40; // height of the popup's own toolbar
const popups = new Set();
const clampInt = (v, lo, hi, d) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};

function openPopup(url, profileId, opts = {}) {
  if (!win || win.isDestroyed() || (!opts.view && !/^https?:/i.test(String(url)))) return null;
  const profile = profileById(profileId) ? profileId : null;
  const w = clampInt(cfg.popup.width, 320, 4000, 520);
  const h = clampInt(cfg.popup.height, 240, 3000, 760);
  // centred over the main window, but always fully on a screen
  const mb = win.getBounds();
  let wa = screen.getDisplayMatching(mb).workArea;
  let pw = Math.min(w, wa.width);
  let ph = Math.min(h, wa.height);
  let x = Math.max(wa.x, Math.min(Math.round(mb.x + (mb.width - pw) / 2), wa.x + wa.width - pw));
  let y = Math.max(wa.y, Math.min(Math.round(mb.y + (mb.height - ph) / 2), wa.y + wa.height - ph));
  if (opts.independent) {
    // v18: a tab taken out of the main window: its own window, on the other monitor when there is one
    const here = screen.getDisplayMatching(mb);
    const other = screen.getAllDisplays().find((d) => d.id !== here.id);
    wa = (other || here).workArea;
    const kx = other ? 0.9 : 0.8;
    pw = Math.round(wa.width * kx);
    ph = Math.round(wa.height * kx);
    x = other ? wa.x + Math.round((wa.width - pw) / 2) : Math.min(wa.x + wa.width - pw, mb.x + 40);
    y = other ? wa.y + Math.round((wa.height - ph) / 2) : Math.min(wa.y + wa.height - ph, mb.y + 40);
  }

  const pop = new BrowserWindow({
    x, y, width: pw, height: ph, minWidth: 320, minHeight: 240,
    ...(opts.independent ? {} : { parent: win }),
    backgroundColor: themeColors().color,
    title: 'HadiBrowser',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'popup-win-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  pop.removeMenu();
  const view = opts.view || makeView(profile);
  pop.contentView.addChildView(view);
  const wc = view.webContents;
  const rec = { win: pop, view, profile, fs: false, favicon: '', converted: false, offs: [] };
  popups.add(rec);
  const on = (ev, fn) => {
    wc.on(ev, fn);
    rec.offs.push(() => wc.removeListener(ev, fn));
  };

  rec.layout = () => {
    if (pop.isDestroyed()) return;
    const [cw, ch] = pop.getContentSize();
    const top = rec.fs ? 0 : POP_BAR;
    view.setBounds({ x: 0, y: top, width: cw, height: Math.max(0, ch - top) });
  };
  rec.push = () => {
    if (pop.isDestroyed() || pop.webContents.isDestroyed() || wc.isDestroyed()) return;
    const nav = wc.navigationHistory;
    const title = wc.getTitle();
    pop.setTitle(title || 'HadiBrowser');
    pop.webContents.send('pw-state', { url: wc.getURL(), title, canBack: nav.canGoBack(), canForward: nav.canGoForward(), loading: wc.isLoading() });
  };

  pop.loadFile(path.join(__dirname, 'popup', 'popup.html'));
  pop.webContents.on('did-finish-load', rec.push);
  pop.on('resize', rec.layout);
  pop.on('maximize', rec.layout);
  pop.on('unmaximize', rec.layout);
  pop.on('enter-full-screen', rec.layout);
  pop.on('leave-full-screen', () => {
    if (rec.fs) {
      rec.fs = false;
      wc.executeJavaScript('document.fullscreenElement && document.exitFullscreen()').catch(() => {});
    }
    rec.layout();
  });
  rec.layout();

  on('page-title-updated', (_e, title) => {
    if (cfg.history.enabled) history.setTitle(wc.getURL(), title, profile);
    rec.push();
  });
  on('page-favicon-updated', (_e, favs) => {
    rec.favicon = (favs && favs[0]) || '';
  });
  on('dom-ready', () => applyZoom(rec));
  on('did-start-loading', rec.push);
  on('did-stop-loading', rec.push);
  on('did-navigate', (_e, u) => {
    rec.favicon = '';
    if (cfg.history.enabled) history.add(u, '', profile, cfg.history.max);
    rec.push();
  });
  on('did-navigate-in-page', (_e, u, isMain) => {
    if (isMain && cfg.history.enabled) history.add(u, '', profile, cfg.history.max);
    rec.push();
  });
  on('enter-html-full-screen', () => {
    rec.fs = true;
    if (!pop.isFullScreen()) pop.setFullScreen(true);
    rec.layout();
  });
  on('leave-html-full-screen', () => {
    rec.fs = false;
    if (pop.isFullScreen()) pop.setFullScreen(false);
    rec.layout();
  });
  on('render-process-gone', (_e, d) => logger.log('error', 'popup process gone', { reason: d.reason, url: wc.getURL() }));
  on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.control && !input.alt && !input.shift && String(input.key).toLowerCase() === 'w') {
      e.preventDefault();
      pop.close();
    }
  });
  on('context-menu', (_e, params) => {
    const T = [];
    if (params.linkURL) {
      T.push(
        { label: 'باز کردن لینک در تب جدید', click: () => createTab(params.linkURL, true, { profile, source: 'link' }) },
        { label: 'باز کردن لینک در پاپ‌آپ جدید', click: () => openPopup(params.linkURL, profile) },
        { label: 'کپی آدرس لینک', click: () => clipboard.writeText(params.linkURL) },
        { type: 'separator' }
      );
    }
    if (params.isEditable) {
      const f = params.editFlags || {};
      T.push(
        { label: 'برش', role: 'cut', enabled: !!f.canCut },
        { label: 'کپی', role: 'copy', enabled: !!f.canCopy },
        { label: 'چسباندن', role: 'paste', enabled: !!f.canPaste },
        { label: 'انتخاب همه', role: 'selectAll' },
        { type: 'separator' }
      );
    } else if (params.selectionText) {
      T.push({ label: 'کپی', role: 'copy' }, { type: 'separator' });
    }
    T.push({ label: 'بارگذاری دوباره', click: () => wc.reload() }, { label: 'تبدیل به تب', click: () => popupToTab(rec) });
    Menu.buildFromTemplate(T).popup({ window: pop });
  });
  on('will-navigate', (e, url) => { if (routeNoteLink(wc, url)) e.preventDefault(); });
  wc.setWindowOpenHandler(({ url: u, disposition, features }) => {
    if (routeNoteLink(wc, u, true)) return { action: 'deny' };
    // sign-in popups keep window.opener; every other new window becomes a tab of the main window
    if (disposition === 'new-window' && features) {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } };
    }
    createTab(u, true, { profile, source: 'link' });
    return { action: 'deny' };
  });

  pop.on('closed', () => {
    popups.delete(rec);
    if (!rec.converted && !wc.isDestroyed()) {
      try {
        wc.close(); // stops audio / video of the popup
      } catch {
        /* already gone */
      }
    }
  });
  if (!opts.view) wc.loadURL(url);
  else rec.push();
  wc.focus();
  return rec;
}

// v18: a tab leaves the list and lives on in its own window (the same page: video position, form text ...).
// "Convert to tab" in that window puts it back.
function detachTab(id) {
  const tab = tabs.get(id || activeId);
  if (!tab || !win || win.isDestroyed()) return;
  const wc = tab.view.webContents;
  if (tab.htmlFs) wc.executeJavaScript('document.fullscreenElement && document.exitFullscreen()').catch(() => {});
  if (tab.unwire) tab.unwire();
  const profile = tab.profile;
  const view = tab.view;
  closeTab(tab.id, true);
  openPopup(wc.getURL(), profile, { view, independent: true });
}

// the page moves, with its current state, into a normal tab of the main window
function popupToTab(rec) {
  if (rec.converted || !win || win.isDestroyed() || rec.win.isDestroyed()) return;
  rec.converted = true;
  const wc = rec.view.webContents;
  if (rec.fs) wc.executeJavaScript('document.fullscreenElement && document.exitFullscreen()').catch(() => {});
  rec.offs.forEach((off) => off());
  rec.win.contentView.removeChildView(rec.view);
  const id = nextId++;
  const tab = { id, view: rec.view, favicon: rec.favicon, profile: rec.profile };
  tabs.set(id, tab);
  order.push(id);
  win.contentView.addChildView(tab.view);
  tab.view.setVisible(false);
  wireView(tab); // replaces the popup's window-open handler and context menu
  rec.win.destroy();
  if (win.isMinimized()) win.restore();
  activateTab(id);
  win.focus();
}

const popupOfSender = (e) => [...popups].find((r) => !r.win.isDestroyed() && r.win.webContents === e.sender) || null;
ipcMain.on('pw:back', (e) => {
  const r = popupOfSender(e);
  if (r && r.view.webContents.navigationHistory.canGoBack()) r.view.webContents.navigationHistory.goBack();
});
ipcMain.on('pw:forward', (e) => {
  const r = popupOfSender(e);
  if (r && r.view.webContents.navigationHistory.canGoForward()) r.view.webContents.navigationHistory.goForward();
});
ipcMain.on('pw:reload', (e) => {
  const r = popupOfSender(e);
  if (!r) return;
  const wc = r.view.webContents;
  if (wc.isLoading()) wc.stop();
  else wc.reload();
});
ipcMain.on('pw:toTab', (e) => {
  const r = popupOfSender(e);
  if (r) popupToTab(r);
});
ipcMain.on('pw:close', (e) => {
  const r = popupOfSender(e);
  if (r) r.win.close();
});

// a link / page of a tab -> popup. Sites that need the profile question go to a normal tab, where it can be asked.
function popupFromTab(tab, url) {
  if (!/^https?:/i.test(String(url))) return;
  if (profileDecision(tab, url, 'link').type !== 'load') return createTab(url, true, { profile: tab.profile, source: 'link' });
  openPopup(url, tab.profile);
}

// v23: fetch a tab icon with the session of the tab -> data: URL (cached; small images only)
const favCache = new Map();
async function loadFavicon(wc, urls) {
  for (const u of (urls || []).slice(0, 4)) {
    if (typeof u !== 'string') continue;
    if (u.startsWith('data:image/')) return u;
    if (!/^https?:/i.test(u)) continue;
    if (favCache.has(u)) return favCache.get(u);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      if (wc.isDestroyed()) return '';
      const res = await wc.session.fetch(u, { signal: ctrl.signal, redirect: 'follow' });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 30 || buf.length > 300000) continue;
      let mime = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!/^image\//.test(mime)) {
        if (!/\.ico(\?|$)/i.test(u)) continue;
        mime = 'image/x-icon';
      }
      const data = `data:${mime};base64,${buf.toString('base64')}`;
      if (favCache.size > 400) favCache.delete(favCache.keys().next().value);
      favCache.set(u, data);
      return data;
    } catch {
      /* try the next candidate */
    } finally {
      clearTimeout(timer);
    }
  }
  return '';
}

// ---------------------------------------------------------------- right-click menu of a page
function showContextMenu(tab, params) {
  if (!win) return;
  const wc = tab.view.webContents;
  const url = wc.getURL();
  const http = /^https?:/i.test(url);
  const T = [];
  const add = (item) => T.push(item);
  const sep = () => {
    if (T.length && T[T.length - 1].type !== 'separator') T.push({ type: 'separator' });
  };
  const sel = String(params.selectionText || '').trim();
  const openNew = (u, activate) => createTab(u, activate, { profile: tab.profile, source: 'link' });

  if (params.linkURL) {
    add({ label: 'باز کردن لینک در تب جدید', click: () => openNew(params.linkURL, true) });
    add({ label: 'باز کردن لینک در تب پس‌زمینه', click: () => openNew(params.linkURL, false) });
    add({ label: 'باز کردن لینک در پاپ‌آپ', click: () => popupFromTab(tab, params.linkURL) });
    add({ label: 'کپی آدرس لینک', click: () => clipboard.writeText(params.linkURL) });
    if (/^https?:/i.test(params.linkURL)) add({ label: 'دانلود با Downloader', click: () => hdlAddFromTab(tab, params.linkURL) });
    sep();
  }
  if (params.mediaType === 'image' && params.srcURL) {
    add({ label: 'باز کردن عکس در تب جدید', click: () => openNew(params.srcURL, true) });
    add({ label: 'ذخیرهٔ عکس…', click: () => wc.downloadURL(params.srcURL) });
    add({ label: 'کپی عکس', click: () => wc.copyImageAt(params.x, params.y) });
    add({ label: 'کپی آدرس عکس', click: () => clipboard.writeText(params.srcURL) });
    if (/^https?:/i.test(params.srcURL)) add({ label: 'دانلود با Downloader', click: () => hdlAddFromTab(tab, params.srcURL) });
    sep();
  } else if ((params.mediaType === 'video' || params.mediaType === 'audio') && /^https?:/i.test(params.srcURL || '')) {
    add({ label: 'کپی آدرس فایل', click: () => clipboard.writeText(params.srcURL) });
    add({ label: 'دانلود با Downloader', click: () => hdlAddFromTab(tab, params.srcURL) });
    sep();
  }
  if (params.isEditable) {
    const f = params.editFlags || {};
    add({ label: 'بازگردانی', role: 'undo', enabled: !!f.canUndo });
    add({ label: 'انجام دوباره', role: 'redo', enabled: !!f.canRedo });
    sep();
    add({ label: 'برش', role: 'cut', enabled: !!f.canCut });
    add({ label: 'کپی', role: 'copy', enabled: !!f.canCopy });
    add({ label: 'چسباندن', role: 'paste', enabled: !!f.canPaste });
    add({ label: 'انتخاب همه', role: 'selectAll' });
  } else if (sel) {
    add({ label: 'کپی', role: 'copy' });
  }
  if (sel) {
    const short = sel.length > 28 ? sel.slice(0, 28) + '…' : sel;
    add({ label: `ترجمهٔ «${short}» با گوگل`, click: () => createTab(googleTranslateUrl(sel, false), true, { source: 'address' }) });
    add({ label: `جستجوی «${short}» در گوگل`, click: () => createTab('https://www.google.com/search?q=' + encodeURIComponent(sel.slice(0, 300)), true, { source: 'address' }) });
  }
  if (!params.isEditable && !params.linkURL && !sel && params.mediaType === 'none') {
    const h = wc.navigationHistory;
    add({ label: 'عقب', enabled: h.canGoBack(), click: () => h.goBack() });
    add({ label: 'جلو', enabled: h.canGoForward(), click: () => h.goForward() });
    add({ label: 'بارگذاری دوباره', click: () => wc.reload() });
    if (http) add({ label: 'باز کردن این سایت در پاپ‌آپ', click: () => popupFromTab(tab, url) });
    if (http) add({ label: 'ترجمهٔ این صفحه (Google Translate)', click: () => createTab(googleTranslateUrl(url, true), true, { profile: tab.profile, source: 'link' }) });
    sep();
    if (/^(https?|file):/i.test(url)) add({ label: 'ذخیرهٔ صفحه… (Ctrl+S)', click: () => savePage() });
    add({ label: 'ذخیرهٔ صفحه به‌صورت PDF…', click: () => savePdf() });
    if (/^(https?|file):/i.test(url)) add({ label: 'مشاهدهٔ سورس صفحه (Ctrl+U)', click: () => viewSource() });
    add({ label: 'چاپ…', click: () => wc.print({ printBackground: true }) });
    if (http) {
      const marked = bm.findByUrl(cfg.bookmarks, url, bmKey());
      add({ label: marked ? 'حذف از بوکمارک‌ها' : 'افزودن به بوکمارک‌ها', click: () => quickBookmark(tab) });
      const inDial = speedDialIndex(url) >= 0;
      add({ label: inDial ? 'حذف از اسپیددایال' : 'افزودن به اسپیددایال', click: () => setSpeedDial(url, wc.getTitle(), !inDial) });
    }
  }
  if (http && !params.isEditable) {
    sep();
    add({ label: 'مسدود کردن این عنصر', click: () => blockElement(tab, params.x, params.y, 0) });
    add({ label: 'مسدود کردن بلوک بالاتر (والد)', click: () => blockElement(tab, params.x, params.y, 1) });
    const key = blockKey(url);
    if ((cfg.blocker.rules[key] || []).length) {
      add({
        label: `برگرداندن عنصرهای مسدودشدهٔ این سایت (${cfg.blocker.rules[key].length})`,
        click: () => {
          delete cfg.blocker.rules[key];
          writeCfg();
          wc.reload();
        }
      });
    }
  }
  sep();
  add({
    label: 'بازرسی عنصر',
    click: () => {
      openDevTools(tabOfWC(wc) || tabs.get(activeId), { x: params.x, y: params.y }); // v30: docked like Chrome (see Settings > General)
    }
  });
  // v23: the language of this menu can differ from the language of the browser (Settings > General)
  const ml = cfg.contextMenuLang === 'follow' ? uiLang : cfg.contextMenuLang;
  const finalT = ml === 'en' ? menuTranslateWith(translateEn, T) : T;
  (menuBuildRaw || Menu.buildFromTemplate)(finalT).popup({ window: win });
}

// v23: "Translate" -> Google Translate (a selected text or the whole page)
function googleTranslateUrl(textOrUrl, wholePage) {
  const tl = cfg.translateTo || 'fa';
  if (wholePage) return `https://translate.google.com/translate?sl=auto&tl=${tl}&u=${encodeURIComponent(textOrUrl)}`;
  return `https://translate.google.com/?sl=auto&tl=${tl}&op=translate&text=${encodeURIComponent(String(textOrUrl).slice(0, 4500))}`;
}
function menuTranslateWith(fn, t) {
  return Array.isArray(t) ? t.map((i) => ({ ...i, ...(i.label ? { label: fn(i.label) } : {}), ...(i.submenu ? { submenu: menuTranslateWith(fn, i.submenu) } : {}) })) : t;
}

function openLocalPage(url, alias) {
  for (const id of spaceTabIds(activeSpace)) {
    if (tabs.get(id).view.webContents.getURL().startsWith(url)) return activateTab(id);
  }
  createTab(alias);
}

function reloadActive() {
  const wc = activeWC();
  if (wc && /^https?:/i.test(wc.getURL())) wc.reload();
}

// toolbar button: quick switch between V2rayN / saved proxy servers, and the routing mode
function showUpstreamMenu() {
  if (!win) return;
  const choose = (fn) => () => {
    fn();
    writeCfg();
    applyProxy().then(() => {
      broadcast();
      reloadActive();
    });
  };
  const servers = [
    { id: 'v2rayn', name: 'V2rayN (برنامهٔ محلی)' },
    { id: 'system', name: 'پروکسی سیستم ویندوز (مثل Chrome؛ پروکسی شرکت)' },
    ...cfg.upstreams.map((u) => ({ id: u.id, name: u.name }))
  ];
  const active = servers.some((x) => x.id === cfg.proxy.active) ? cfg.proxy.active : 'v2rayn';
  const modes = [
    ['rules', 'بر اساس لیست سایت‌ها'],
    ['all-proxy', 'همه با VPN'],
    ['all-direct', 'همه مستقیم (قطع VPN)']
  ];
  Menu.buildFromTemplate([
    { label: 'پروکسی فعال', enabled: false },
    ...servers.map((x) => ({ label: x.name, type: 'radio', checked: active === x.id, click: choose(() => { cfg.proxy.active = x.id; }) })),
    { type: 'separator' },
    { label: 'حالت', enabled: false },
    ...modes.map(([m, label]) => ({ label, type: 'radio', checked: cfg.proxy.mode === m, click: choose(() => { cfg.proxy.mode = m; }) })),
    { type: 'separator' },
    { label: 'تنظیمات VPN…', click: () => openSettings() }
  ]).popup({ window: win });
}

// ---- v18.2: the VPN / direct chip lives in the address bar all the time
let pendingRoute = null; // 'proxy' | 'direct' | null: chosen before the address is typed; used by the next address typed
const routeHostOf = (url) => {
  if (!/^https?:/i.test(String(url))) return '';
  return hostOf(url).replace(/^www\./, '');
};
function setHostRoute(host, route) {
  const p = cfg.proxy;
  const from = route === 'proxy' ? 'directSites' : 'proxySites';
  const to = route === 'proxy' ? 'proxySites' : 'directSites';
  p[from] = p[from].filter((x) => x !== host);
  if (proxyLib.routeFor(p, host) !== route && !p[to].includes(host)) p[to].push(host); // explicit rule when no wildcard already gives this route
  writeCfg();
  return applyProxy();
}
// what the address bar's chip shows for the text that is typed (or the page that is open)
function probeRoute(text) {
  const t = String(text || '').trim();
  let url = '';
  if (t) {
    try {
      url = resolveInput(t);
    } catch {
      url = '';
    }
  } else {
    const wc = activeWC();
    url = wc ? wc.getURL() : '';
  }
  const host = routeHostOf(url);
  if (!host) return { host: '', route: 'local', pending: pendingRoute };
  let route = proxyLib.routeFor(cfg.proxy, host);
  if (route !== 'local' && cfg.proxy.active === 'system' && cfg.proxy.mode !== 'all-direct') route = 'system';
  return { host, route, pending: pendingRoute };
}
function showRouteMenu(text) {
  if (!win) return;
  const info = probeRoute(text);
  const rules = cfg.proxy.mode === 'rules';
  const wc = activeWC();
  const t = String(text || '').trim();
  const loadedHost = wc ? routeHostOf(wc.getURL()) : '';
  const apply = (route) => async () => {
    if (info.host && info.route !== 'local') {
      pendingRoute = null;
      await setHostRoute(info.host, route);
      if (!t && wc && loadedHost === info.host) wc.reload();
    } else {
      pendingRoute = route; // no site yet: applies to the next address typed
    }
    broadcast();
    if (win) win.webContents.send('route-changed');
  };
  const cur = info.host && info.route !== 'local' ? info.route : pendingRoute;
  const items = [];
  if (!rules) {
    items.push(
      { label: 'حالت پروکسی روی «' + (cfg.proxy.mode === 'all-proxy' ? 'همه با VPN' : 'همه مستقیم') + '» است', enabled: false },
      { label: 'فعال کردن انتخاب جدا برای هر سایت', click: () => { cfg.proxy.mode = 'rules'; writeCfg(); applyProxy().then(() => { broadcast(); reloadActive(); }); } }
    );
  } else if (cfg.proxy.active === 'system') {
    items.push({ label: 'با پروکسی سیستم ویندوز باز می‌شود', enabled: false });
  } else {
    items.push(
      { label: info.host ? 'مسیر «' + info.host + '»' : 'مسیر سایتی که بعداً باز می‌کنی', enabled: false },
      { label: 'خودکار (طبق لیست سایت‌ها)', type: 'radio', checked: !info.host && !pendingRoute, enabled: !info.host, click: () => { pendingRoute = null; broadcast(); if (win) win.webContents.send('route-changed'); } },
      { label: 'مستقیم', type: 'radio', checked: cur === 'direct', click: apply('direct') },
      { label: 'با VPN', type: 'radio', checked: cur === 'proxy', click: apply('proxy') }
    );
  }
  Menu.buildFromTemplate(items).popup({ window: win });
}
ipcMain.handle('ui:routeProbe', (e, text) => (fromUI(e) ? probeRoute(text) : null));
ipcMain.on('ui:routeMenu', (e, text) => fromUI(e) && showRouteMenu(text));

function toggleSite() {
  const wc = activeWC();
  const p = cfg.proxy;
  if (!wc || p.mode !== 'rules') return;
  const host = hostOf(wc.getURL()).replace(/^www\./, '');
  const route = proxyLib.routeFor(p, host);
  if (!host || route === 'local') return;
  const from = route === 'proxy' ? 'proxySites' : 'directSites';
  const to = route === 'proxy' ? 'directSites' : 'proxySites';
  p[from] = p[from].filter((x) => x !== host);
  // still the same route (e.g. matched by a wildcard like "ir")? then add an explicit opposite rule
  if (proxyLib.routeFor(p, host) === route && !p[to].includes(host)) p[to].push(host);
  writeCfg();
  applyProxy().then(() => wc.reload());
  broadcast();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 640,
    minHeight: 420,
    backgroundColor: themeColors().color,
    titleBarStyle: 'hidden', // tabs live in the title bar; min/max/close are drawn by the system overlay
    titleBarOverlay: { color: themeColors().color, symbolColor: themeColors().symbolColor, height: 38 },
    title: 'HadiBrowser',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'ui-preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });
  win.maximize(); // v25.1: the browser always starts full screen (maximized)
  win.setMenuBarVisibility(false);
  win.on('resize', () => hideSuggest()); // no menu bar (shortcuts still work through the hidden menu)
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.webContents.on('did-finish-load', () => {
    broadcast();
    // v26: the suggestion list is created in the background now, so the very first typed character does not make it
    // load and steal the keyboard focus from the address bar
    try {
      ensureSuggestView();
    } catch {
      /* created later */
    }
  });
  win.on('resize', layout);
  win.on('maximize', layout);
  win.on('unmaximize', layout);
  win.on('enter-full-screen', layout);
  win.on('leave-full-screen', () => {
    // the window left full screen by itself (Esc, Win+arrow): tell pages that are still in HTML full screen
    fsByPage = false;
    for (const t of tabs.values()) {
      if (!t.htmlFs) continue;
      t.htmlFs = false;
      t.view.webContents.executeJavaScript('document.fullscreenElement && document.exitFullscreen()').catch(() => {});
    }
    layout();
  });
  win.on('close', (e) => {
    // v47: something is downloading: do not quit, go on in the background (tray icon)
    if (!quitting && !forceQuit && !bgMode && win && !win.isDestroyed() && activeDownloads() > 0) {
      e.preventDefault();
      askCloseWithDownloads();
      return;
    }
    saveSession();
    flushAll();
  });
  // v52: the empty part of the tab bar is a window-drag area: Windows shows its own system menu there, so it is replaced by ours
  win.on('system-context-menu', (e) => {
    e.preventDefault();
    showStripMenu();
  });
  win.on('session-end', () => {
    // Windows is shutting down: get everything onto the disk right now
    saveSession();
    flushAll();
  });
  win.on('closed', () => {
    win = null;
  });
}

const normEntry = (en) =>
  typeof en === 'string'
    ? { url: en, profile: null }
    : { url: String((en && en.url) || ''), profile: profileById(en && en.profile) ? en.profile : null, pinned: !!(en && en.pinned) };

// startup behaviour: reopen the previous tabs, or just the start page
function restoreTabs(forceRestore) {
  if (!win) return;
  const restore = (forceRestore || cfg.startup !== 'newtab') && Array.isArray(cfg.session) && cfg.session.length;
  const entries = restore ? cfg.session.map(normEntry) : [{ url: '', profile: null }];
  entries.forEach((en) => {
    const id = createTab(en.url, false, { profile: en.profile, direct: !!en.profile });
    if (en.pinned) tabs.get(id).pinned = true;
  });
  activateTab(order[Math.min(restore ? cfg.activeIndex || 0 : 0, order.length - 1)]);
}

// ---------------------------------------------------------------- IPC (browser chrome UI)
const fromUI = (e) => win && !win.isDestroyed() && e.sender === win.webContents;

// ================================================================ v14: Spaces, top-bar apps, password manager
const spaceName = (sp) => (profileById(sp) ? profileById(sp).name : 'عمومی');
function spaceAudible(sp) {
  return spaceTabIds(sp).some((id) => {
    const wc = tabs.get(id).view.webContents;
    return !wc.isDestroyed() && wc.isCurrentlyAudible();
  });
}

// show a Space: its last used tab, any tab it has, or (empty Space) its start sites / the start page
function switchSpace(sp) {
  sp = profileById(sp) ? sp : null;
  const last = lastTabOf.get(skey(sp));
  if (last && tabs.has(last) && spaceOf(tabs.get(last)) === sp) return activateTab(last);
  const ids = spaceTabIds(sp);
  if (ids.length) return activateTab(ids[0]);
  const p = profileById(sp);
  const urls = p && Array.isArray(p.startUrls) ? p.startUrls.filter(Boolean) : [];
  if (!urls.length) return createTab('', true, { profile: sp });
  urls.forEach((u, i) => createTab(u, i === 0, { profile: sp, direct: true }));
}
function cycleSpace(dir) {
  const keys = [null].concat(cfg.profiles.map((p) => p.id));
  const i = Math.max(0, keys.indexOf(activeSpace));
  switchSpace(keys[(i + dir + keys.length) % keys.length]);
}
function openStartSites(sp) {
  const p = profileById(sp);
  const urls = p && Array.isArray(p.startUrls) ? p.startUrls.filter(Boolean) : [];
  if (!urls.length) return;
  urls.forEach((u, i) => createTab(u, i === 0, { profile: sp, direct: true }));
}
function closeSpaceTabs(sp) {
  const ids = spaceTabIds(sp);
  // the Space on screen keeps one fresh start page; closing the last tab creates it
  for (const id of ids) closeTab(id);
}
async function removeSpaceFully(id) {
  if (!profileById(id)) return { ok: false, error: 'پروفایل پیدا نشد' };
  if (activeSpace === id) switchSpace(null);
  for (const tid of spaceTabIds(id)) closeTab(tid);
  return deleteProfileData(id);
}

function spaceMenuFor(key) {
  if (!win) return;
  const sp = fromKey(key);
  const p = profileById(sp);
  const T = [
    { label: 'تب جدید در این فضا', click: () => { switchSpace(sp); newBlankTab(sp); } },
    { label: 'باز کردن سایت‌های شروع این فضا', enabled: !!(p && p.startUrls && p.startUrls.length), click: () => { switchSpace(sp); openStartSites(sp); } },
    { label: 'ویرایش فضا (نام، عکس)…', click: () => openSettingsAt('#spaces') },
    { label: 'رمزهای این فضا…', click: () => openSettingsAt('#passwords') },
    { type: 'separator' },
    { label: 'بستن همهٔ تب‌های این فضا', click: () => closeSpaceTabs(sp) }
  ];
  if (p) {
    T.push({ type: 'separator' }, {
      label: 'حذف این فضا…',
      click: async () => {
        const r = await dialog.showMessageBox(win, {
          type: 'warning', title: 'حذف فضا', message: `فضای «${p.name}» حذف شود؟`,
          detail: 'همهٔ تب‌ها، لاگین‌ها و داده‌های این فضا (کوکی و Storage) پاک می‌شود و برنمی‌گردد.',
          buttons: ['حذف', 'انصراف'], defaultId: 1, cancelId: 1, noLink: true
        });
        if (r.response === 0) {
          const res = await removeSpaceFully(p.id);
          if (res && !res.ok) dialog.showMessageBox(win, { type: 'error', message: res.error || 'حذف نشد', buttons: ['باشه'] });
        }
      }
    });
  }
  Menu.buildFromTemplate(T).popup({ window: win });
}

// ---- apps in the top bar
const appKey = (u) => normalizeAppUrl(u).replace(/\/+$/, '').toLowerCase();
const appTabOf = (a) => [...tabs.values()].find((t) => t.app && t.appKey === appKey(a.url));
const isPlayer = (a) => !!a && a.id === 'player';
const isBuiltinApp = (a) => !!a && (a.id === 'player' || a.id === 'downloader' || a.id === 'drive' || a.id === 'jsonparser' || a.id === 'note'); // v46: built into the browser: cannot be hidden, renamed, moved or removed
const playerApp = () => cfg.topApps.find(isPlayer);

// A popup app (HadiPlayer, Telegram ...) lives in a panel inside the main window (like a Chrome extension popup).
// Closing the panel only hides it: the page keeps running, so the music goes on and messages still arrive.
const PLAYER_W = 405;
const PLAYER_H = 645;
const LARGE_W = 1000;
const LARGE_H = 780;
const minis = new Map(); // appKey -> { view, app, visible, timer, focusedOnce, hiddenAt, unread, notif, favUnread }
const miniOf = (a) => {
  const m = a && minis.get(appKey(a.url));
  return m && !m.view.webContents.isDestroyed() ? m : null;
};
const visibleMini = () => [...minis.values()].find((m) => m.visible && !m.view.webContents.isDestroyed()) || null;

// "(3) Telegram Web" / "• Telegram": how many unread, 0 when none
function unreadFromTitle(t) {
  t = String(t || '').trim().replace(/[\u06F0-\u06F9]/g, (d) => d.charCodeAt(0) - 0x06F0).replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 0x0660); // v38: Persian / Arabic digits too
  const x = /^\((\d{1,5})\)/.exec(t) || /\((\d{1,5})\)\s*$/.exec(t);
  if (x) return Number(x[1]);
  return /^[\u2022\u25CF\u{1F534}\u{1F535}]/u.test(t) ? 1 : 0;
}
// runs inside the page: tells the browser when the page shows a desktop notification
const NOTIF_HOOK = `(function(){try{var N=window.Notification;if(N&&!N.__hb){
function W(t,o){var n=new N(t,o);try{console.debug('__HB_NOTIF__')}catch(e){}return n}
W.prototype=N.prototype;W.__hb=1;Object.defineProperty(W,'permission',{get:function(){return N.permission}});
W.requestPermission=function(){return N.requestPermission.apply(N,arguments)};window.Notification=W}}catch(e){}
try{var R=window.ServiceWorkerRegistration&&ServiceWorkerRegistration.prototype;if(R&&!R.__hbShow){var S=R.showNotification;
R.showNotification=function(){try{console.debug('__HB_NOTIF__')}catch(e){}return S.apply(this,arguments)};R.__hbShow=1}}catch(e){}})()`;
// v38: Eitaa / Bale and other messengers do not always put a number in the page title: also look for a visible unread badge (a small number in an element whose class says unread / badge / counter)
const DOM_UNREAD_JS = '(' + function () {
  try {
    const dig = (s) => String(s).replace(/[\u06F0-\u06F9]/g, (d) => d.charCodeAt(0) - 0x06F0).replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 0x0660).trim();
    let total = 0;
    const els = document.querySelectorAll('[class*="unread" i],[class*="badge" i],[class*="counter" i]');
    for (let i = 0; i < els.length && i < 300; i++) {
      const e = els[i];
      if (e.children.length > 0 && (e.textContent || '').length > 6) continue;
      const s = dig(e.textContent || '');
      if (!/^\d{1,4}$/.test(s)) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) total += Number(s);
    }
    return total;
  } catch (err) {
    return 0;
  }
}.toString() + ')()';

function ensureMini(a) {
  const ex = miniOf(a);
  if (ex) return ex;
  const view = makeView(null, { noThrottle: true, player: isPlayer(a) }); // general space
  const wc = view.webContents;
  const m = { view, app: a, visible: false, timer: null, focusedOnce: false, hiddenAt: 0, unread: 0, unreadAck: 0, notif: false, favUnread: false };
  minis.set(appKey(a.url), m);
  if (a.id === 'note') wc.on('will-navigate', (e, url) => { if (routeNoteLink(wc, url)) e.preventDefault(); });
  wc.setWindowOpenHandler(({ url }) => {
    if (a.id === 'note' && routeNoteLink(wc, url, true)) return { action: 'deny' };
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('audio-state-changed', () => broadcast());
  // v21.2: a thin frame around the pop-up app, so a white page does not melt into the white page below it
  wc.on('dom-ready', () => {
    wc.insertCSS('html::after{content:"";position:fixed;inset:0;border:2px solid rgba(110,115,125,.75);border-radius:10px;pointer-events:none;z-index:2147483647;box-sizing:border-box}').catch(() => {});
  });
  wc.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape' && m.visible && !m.app.pinned) hideMini(m);
  });
  if (a.notify) {
    m.tUnread = 0; // count from the page title
    m.dUnread = 0; // count from the badges inside the page
    const recount = () => {
      const n = Math.max(m.tUnread, m.dUnread);
      if (n < m.unreadAck) m.unreadAck = n; // v35: read in the app = the count went down, so the dot is gone
      if (n !== m.unread) {
        m.unread = n;
        broadcast();
      }
    };
    wc.on('page-title-updated', (_e, title) => {
      m.tUnread = unreadFromTitle(title);
      recount();
    });
    const poll = setInterval(() => {
      if (wc.isDestroyed()) { clearInterval(poll); return; }
      if (m.visible || wc.isLoading()) return;
      wc.executeJavaScript(DOM_UNREAD_JS, true).then((v) => {
        m.dUnread = Number(v) || 0;
        recount();
      }).catch(() => {});
    }, 3000);
    wc.on('page-favicon-updated', (_e, icons) => {
      const f = (icons || []).some((u) => /unread|badge|notif|new[-_]?message/i.test(String(u)));
      if (f !== m.favUnread) {
        m.favUnread = f;
        broadcast();
      }
    });
    wc.on('dom-ready', () => wc.executeJavaScript(NOTIF_HOOK, true).catch(() => {}));
    wc.on('console-message', (e, level, message) => {
      const text = typeof message === 'string' ? message : e && e.message;
      if (text === '__HB_NOTIF__' && !m.visible && !m.notif) {
        m.notif = true;
        broadcast();
      }
    });
  }
  wc.loadURL(normalizeAppUrl(a.url));
  return m;
}
function hideMini(m, byBlur) {
  if (!m || m.view.webContents.isDestroyed()) return;
  // v35: the user looked at the app: the red dot comes back only for something NEW after this moment
  if (m.visible) {
    m.unreadAck = m.unread;
    m.notif = false;
    m.favUnread = false;
  }
  clearInterval(m.timer);
  if (m.visible && win && !win.isDestroyed()) {
    try {
      win.contentView.removeChildView(m.view);
    } catch {
      /* already removed */
    }
    const wc = activeWC();
    if (wc && !wc.isDestroyed() && !byBlur) wc.focus();
  }
  m.visible = false;
  if (byBlur) m.hiddenAt = Date.now();
  broadcast();
}
// where the popup sits (v25): right beside the sidebar, its bottom edge level with its icon, always fully inside the window
function placeMini(m) {
  if (!win || win.isDestroyed()) return;
  const large = m.app.size === 'large';
  const rect = m.rect;
  const [w, h] = win.getContentSize();
  const x = SIDEBAR_W + 8;
  const width = Math.max(240, Math.min(large ? LARGE_W : PLAYER_W, w - x - 8));
  const top = 44;
  const height = Math.max(200, Math.min(large ? LARGE_H : PLAYER_H, h - top - 8));
  const iconBottom = Math.round((rect && rect.bottom) || h - 8);
  const y = Math.max(top, Math.min(iconBottom + 4 - height, h - height - 8));
  m.view.setBounds({ x, y, width, height });
}
function showMini(a, rect) {
  if (!win || win.isDestroyed()) return;
  const m = ensureMini(a);
  for (const o of minis.values()) if (o !== m && o.visible) hideMini(o); // one popup at a time
  if (rect) m.rect = rect;
  hideSuggest();
  hideBookmarkPopup();
  placeMini(m);
  win.contentView.addChildView(m.view); // adding again moves it on top
  m.visible = true;
  m.notif = false; // the user is looking now
  m.focusedOnce = false;
  m.view.webContents.focus();
  clearInterval(m.timer);
  m.timer = setInterval(() => {
    if (!m.visible || m.view.webContents.isDestroyed()) return hideMini(m);
    // v34: a system dialog (the folder chooser of the player, a file picker ...) takes the focus away from the whole window. That is not
    // a click somewhere else, so the popup must stay; when the dialog is closed the focus goes back to the popup.
    const winFocused = !!(win && !win.isDestroyed() && win.isFocused());
    if (!winFocused) { m.winBlurred = true; return; }
    if (m.winBlurred) { m.winBlurred = false; m.graceUntil = Date.now() + 800; m.view.webContents.focus(); return; }
    if (m.view.webContents.isFocused()) m.focusedOnce = true;
    else if (m.focusedOnce && !m.app.pinned && Date.now() > (m.graceUntil || 0)) hideMini(m, true); // clicked somewhere else: close like an extension popup (a pinned one stays)
  }, 200);
  broadcast();
}
function toggleMini(a, rect) {
  const m = miniOf(a);
  if (m && m.visible) return hideMini(m);
  if (m && Date.now() - m.hiddenAt < 350) return; // the same click that just closed it by losing focus
  showMini(a, rect);
}
function closeMini(a) {
  const m = miniOf(a);
  if (!m) return;
  hideMini(m);
  try {
    m.view.webContents.close();
  } catch {
    /* gone */
  }
  minis.delete(appKey(a.url));
  broadcast();
}

const TOGGLE_APPS = ['jsonparser', 'drive', 'note']; // built-in apps that can be switched off per computer
const appHidden = (a) => !!a.hidden || (TOGGLE_APPS.includes(a.id) && Array.isArray(cfg.hiddenApps) && cfg.hiddenApps.includes(a.id));
function topAppsState() {
  const out = [];
  cfg.topApps.forEach((a, i) => {
    if (appHidden(a)) return;
    const t = appTabOf(a);
    const mi = a.mini ? miniOf(a) : null;
    const wc = mi ? mi.view.webContents : t ? t.view.webContents : null;
    let playing = false;
    let muted = false;
    try {
      if (wc && !wc.isDestroyed()) {
        playing = wc.isCurrentlyAudible();
        muted = wc.isAudioMuted();
      }
    } catch {
      /* closing */
    }
    out.push({
      i, name: a.name, icon: a.icon || '', player: isPlayer(a), notify: !!a.notify, kind: cfg.servers.some((x) => x.appId === a.id) ? 'local' : 'page', mini: !!a.mini, pinned: !!a.pinned, custom: !isPlayer(a) && !a.private && a.id !== 'jsonparser', added: !isBuiltinApp(a) && !a.private, // v86.1.2: Json Parser has no blue "open" dot // v26: only added apps get the "open" dot
      // v51: the blue dot of the Downloader icon means "a file is downloading" (for the other apps it still means "open")
      open: a.id === 'downloader' ? !!(hdl && hdl.busyCount() > 0) : a.id === 'drive' ? driveMgr.current() === 'running' : !!(t || mi), // v56: the dot of Hadi Drive = the engine is running
      active: mi ? mi.visible : !!(t && t.id === activeId),
      downloader: a.id === 'downloader',
      progress: a.id === 'downloader' ? hdlProgress() : -1, // v47: a bar under the Downloader icon while something downloads
      playing: isPlayer(a) && playing, muted: isPlayer(a) && muted, // only HadiPlayer shows the speaker
      unread: !!(a.notify && mi && !mi.visible && (mi.unread > mi.unreadAck || mi.notif || mi.favUnread)), unreadCount: mi ? mi.unread : 0
    });
  });
  return out;
}

function openApp(i, asTab, rect) {
  const a = cfg.topApps[i];
  if (!a) return;
  if (a.mini && !a.private && !asTab) return toggleMini(a, rect);
  const ex = appTabOf(a);
  if (ex) return activateTab(ex.id);
  createTab(normalizeAppUrl(a.url), true, { profile: null, direct: true, app: appKey(a.url) });
}
function appMenu(i) {
  const a = cfg.topApps[i];
  if (!a || !win) return;
  const t = appTabOf(a);
  const T2 = [{ label: 'باز کردن در تب (فضای عمومی)', click: () => openApp(i, true) }];
  if (a.mini) T2.push({ label: 'سنجاق کردن (نمایش همیشگی، بسته نشدن با کلیک بیرون)', type: 'checkbox', checked: !!a.pinned, click: () => { a.pinned = !a.pinned; writeCfg(); broadcast(); if (a.pinned && !(miniOf(a) && miniOf(a).visible)) toggleMini(a, null); } });
  if (a.mini && miniOf(a)) T2.push({ label: isPlayer(a) ? 'بستن پلیر (موسیقی قطع می‌شود)' : `بستن ${a.name} (دیگر اعلان نمی‌آید)`, click: () => closeMini(a) });
  if (t) T2.push({ label: 'بستن این برنامه', click: () => closeTab(t.id) });
  if (!isBuiltinApp(a)) T2.push({ type: 'separator' }, { label: 'مخفی کردن از نوار (در تنظیمات > برنامه‌ها دوباره نشان بده)', click: () => { a.hidden = true; writeCfg(); broadcast(); } });
  Menu.buildFromTemplate(T2).popup({ window: win });
}

// ---- keyboard media keys -> HadiPlayer (works even when the browser is in the background)
const MEDIA_SCRIPT = `(function(cmd){
  const ms = window.__hadiMS;
  const media = [].slice.call(document.querySelectorAll('audio,video'));
  const playing = media.find(function(m){ return !m.paused && !m.ended; });
  const click = function(re){
    const els = [].slice.call(document.querySelectorAll('button,[role=button],a'));
    const b = els.find(function(e){ return re.test((e.id||'')+' '+(typeof e.className==='string'?e.className:'')+' '+(e.getAttribute('aria-label')||'')+' '+(e.title||'')); });
    if (b) { b.click(); return true; } return false;
  };
  if (cmd === 'toggle' || cmd === 'play' || cmd === 'pause') {
    const want = cmd === 'toggle' ? (playing ? 'pause' : 'play') : cmd;
    if (ms && ms(want)) return;
    if (want === 'pause') media.forEach(function(m){ if (!m.paused) m.pause(); });
    else { const m = media.find(function(x){ return x.currentSrc || x.src; }) || media[0]; if (m) m.play(); }
    return;
  }
  if (cmd === 'next') { if (ms && ms('nexttrack')) return; click(/next|بعد/i); }
  if (cmd === 'prev') { if (ms && ms('previoustrack')) return; click(/prev|قبل/i); }
})`;
function mediaCommand(cmd) {
  const a = playerApp();
  let wc = null;
  const pm = a && miniOf(a);
  if (pm) wc = pm.view.webContents;
  else {
    const t = [...tabs.values()].find((x) => !x.view.webContents.isDestroyed() && x.view.webContents.isCurrentlyAudible());
    if (t) wc = t.view.webContents;
    else if (a) {
      // the player was not loaded yet: load it in the background, then send the key
      const m = ensureMini(a);
      m.view.webContents.once('did-finish-load', () => setTimeout(() => mediaCommand(cmd), 900));
      return;
    }
  }
  if (!wc || wc.isDestroyed()) return;
  wc.executeJavaScript(MEDIA_SCRIPT + '(' + JSON.stringify(cmd) + ')', true).catch(() => {});
}
function registerMediaKeys() {
  try {
    globalShortcut.unregisterAll();
  } catch {
    /* nothing registered */
  }
  if (!cfg.mediaKeys) return;
  const map = { MediaPlayPause: 'toggle', MediaNextTrack: 'next', MediaPreviousTrack: 'prev', MediaStop: 'pause' };
  for (const k of Object.keys(map)) {
    try {
      globalShortcut.register(k, () => mediaCommand(map[k]));
    } catch {
      /* another program owns this key */
    }
  }
}
app.on('will-quit', () => {
  hdOpenWipe();
  hdSpawnCleaner(); // v84: what a player still holds is deleted by a helper after the browser is gone
  try {
    globalShortcut.unregisterAll();
  } catch {
    /* ignore */
  }
});

// ---- password manager: the bar under the toolbar, and what the pages may ask
let pwView = null;
const PW_W = 360;
let pwH = 200;
function ensurePwView() {
  if (!pwView) {
    pwView = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, 'pwpop-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
    });
    pwView.webContents.loadFile(path.join(__dirname, 'pwpop', 'pwpop.html'));
    pwView.setBackgroundColor('#00000000');
  }
  return pwView;
}
function pwPlace() {
  if (!pwView || !win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const width = Math.min(PW_W, w - 16);
  pwView.setBounds({ x: Math.max(8, w - width - 14), y: CHROME_H + 2, width, height: Math.min(pwH, h - CHROME_H - 10) });
}
// a small popup under the toolbar, like the "Save login" popup of a password manager extension
function pwShow(d) {
  if (!win || win.isDestroyed()) return;
  Object.assign(pwBar, { open: true, mode: d.mode, tabId: d.tabId, cred: d.cred || null, space: d.space || null, origin: d.origin });
  const v = ensurePwView();
  pwPlace();
  win.contentView.addChildView(v); // on top of the page views
  const data = { mode: d.mode, host: d.origin.replace(/^https?:\/\//, ''), user: d.cred ? d.cred.user : '', pass: d.cred ? d.cred.pass : '', space: spaceName(d.space || null), avatar: (() => { const p = d.space ? profileById(d.space) : null; const a = p && p.avatar; return !a ? '../icon.png' : String(a).startsWith('data:') ? a : '../avatars/' + a + '.svg'; })(), hasCred: !!d.cred, logins: d.logins || [], manual: !!d.manual };
  const send = () => v.webContents.send('pwpop-show', data);
  if (v.webContents.isLoading()) v.webContents.once('did-finish-load', send);
  else send();
}
function pwHide() {
  if (!pwBar.open) return;
  pwBar.open = false;
  pwBar.cred = null;
  if (pwView && win && !win.isDestroyed()) {
    const had = !pwView.webContents.isDestroyed() && pwView.webContents.isFocused();
    try {
      win.contentView.removeChildView(pwView);
    } catch {
      /* already removed */
    }
    const wc = activeWC();
    if (had && wc && !wc.isDestroyed()) wc.focus();
  }
}
const pwAsked = new Set(); // sites for which the "locked" bar was already shown in this run
// the settings of one Space: does a bare site address get /admin added, and which saved login is the usual one there
// (not set yet: the General Space = administrator; a Space named مدیر / manager = manager; the others = off)
function workSpaceCfg(spaceId) {
  const id = skey(spaceId);
  const saved = cfg.work.spaces[id];
  if (saved) return saved;
  if (id === 'general') return { admin: true, user: 'administrator' };
  const p = profileById(id);
  if (p && /مدیر|manager|admin/i.test(p.name || '')) return { admin: true, user: 'manager' };
  return { admin: false, user: '' };
}
const isWorkOrigin = (o) => {
  const k = workHostKey(o);
  return !!k && cfg.work.sites.some((s) => workHostKey(s.origin) === k);
};
// a bare address of a work site typed into the address bar gets /admin (only in Spaces where that is switched on)
function workAdminUrl(tab, url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || !isWorkOrigin(u.origin)) return url;
    if (!workSpaceCfg(spaceOf(tab)).admin) return url;
    if (u.pathname !== '/' || u.search || u.hash) return url; // the user typed a real page: leave it
    u.pathname = cfg.work.adminPath;
    return u.toString();
  } catch {
    return url;
  }
}
function openWorkTasks() {
  if (!cfg.work.sites.length) return openSettingsAt('#work');
  let first = true;
  for (const s of cfg.work.sites) {
    createTab(s.origin + cfg.work.taskPath, first, { direct: true });
    first = false;
  }
}
// logins of work sites are filled with the usual user of the Space and the form is sent once a minute at most
// (a wrong password must never loop)
const workSubmitAt = new Map();
function workPick(c, list) {
  if (!isWorkOrigin(c.origin)) return null;
  const want = String(workSpaceCfg(c.space).user || '').toLowerCase();
  if (!want) return null;
  return list.find((x) => String(x.user || '').toLowerCase() === want) || null;
}
const pwChoseAsked = new Set(); // v20: sites for which the "which login?" list was already shown in this run
// how many logins the open site has in the Space of the tab (shown next to the vault icon); only known while the vault is unlocked
function pwCountFor(t) {
  try {
    if (!t || !pwlib.isUnlocked()) return 0;
    const u = new URL(t.view.webContents.getURL());
    if (!/^https?:$/.test(u.protocol)) return 0;
    return pwlib.forSite(spaceOf(t), u.origin).length;
  } catch {
    return 0;
  }
}
// v20: a site with more than one saved login: the user picks which one (like Bitwarden)
function pwShowChoose(t, origin, manual) {
  const logins = pwlib.forSite(spaceOf(t), origin).map((x) => ({ id: x.id, user: x.user }));
  if (!logins.length) return false;
  pwShow({ mode: 'choose', origin, tabId: t.id, space: spaceOf(t), cred: null, logins, manual: !!manual });
  return true;
}
// v21: briefcase next to the star: this site is one of my work sites
ipcMain.on('ui:workToggle', (e) => {
  if (!fromUI(e)) return;
  const t = tabs.get(activeId);
  if (!t) return;
  let u = t.view.webContents.getURL();
  if (isNetErrUrl(u)) u = netErrTarget(u);
  const o = workOrigin(u);
  if (!o) return;
  const k = workHostKey(o);
  const had = cfg.work.sites.length;
  cfg.work.sites = cfg.work.sites.filter((s) => workHostKey(s.origin) !== k);
  if (cfg.work.sites.length === had) cfg.work.sites.push({ origin: o, added: Date.now() });
  writeCfg();
  broadcast();
});
ipcMain.on('ui:workMenu', (e) => {
  if (!fromUI(e)) return;
  Menu.buildFromTemplate([
    { label: `باز کردن وظایف همهٔ سایت‌های کاری (${cfg.work.sites.length})`, enabled: cfg.work.sites.length > 0, click: openWorkTasks },
    { label: 'مدیریت پروژه در تنظیمات…', click: () => openSettingsAt('#work') }
  ]).popup({ window: win });
});
const workSpaces = () => [
  { id: 'general', name: 'عمومی (Global)' },
  ...cfg.profiles.map((p) => ({ id: p.id, name: p.name }))
].map((s) => ({ ...s, ...workSpaceCfg(s.id === 'general' ? null : s.id) }));
ipcMain.handle('work:get', (e) => {
  if (!fromSettings(e)) return null;
  return { sites: cfg.work.sites, spaces: workSpaces(), adminPath: cfg.work.adminPath, taskPath: cfg.work.taskPath, autoSubmit: cfg.work.autoSubmit };
});
ipcMain.handle('work:save', (e, d) => {
  if (!fromSettings(e) || !d || typeof d !== 'object') return false;
  const spaces = {};
  for (const s of Array.isArray(d.spaces) ? d.spaces : []) {
    if (s && (s.id === 'general' || profileById(s.id))) spaces[s.id] = { admin: s.admin === true, user: String(s.user || '').slice(0, 100) };
  }
  cfg.work = sanitizeWork({ ...cfg.work, adminPath: d.adminPath, taskPath: d.taskPath, autoSubmit: d.autoSubmit, spaces: { ...cfg.work.spaces, ...spaces } });
  writeCfg();
  broadcast();
  return true;
});
ipcMain.handle('work:add', (e, text) => {
  if (!fromSettings(e)) return false;
  const o = workOrigin(text);
  if (!o) return false;
  if (!isWorkOrigin(o)) cfg.work.sites.push({ origin: o, added: Date.now() });
  writeCfg();
  broadcast();
  return true;
});
ipcMain.handle('work:remove', (e, origin) => {
  if (!fromSettings(e)) return false;
  const k = workHostKey(String(origin));
  cfg.work.sites = cfg.work.sites.filter((s) => workHostKey(s.origin) !== k);
  writeCfg();
  broadcast();
  return true;
});
ipcMain.handle('work:openTasks', (e) => {
  if (!fromSettings(e)) return false;
  openWorkTasks();
  return true;
});
ipcMain.handle('work:openSite', (e, origin, which) => {
  if (!fromSettings(e)) return false;
  const o = workOrigin(origin);
  if (!o) return false;
  createTab(o + (which === 'tasks' ? cfg.work.taskPath : cfg.work.adminPath), true, { direct: true });
  return true;
});

// v32: export / import of the project-management list (sites, paths, per-Space admin + user name). No passwords are inside.
ipcMain.handle('work:export', async (e) => {
  if (!fromSettings(e)) return null;
  const stamp = new Date().toISOString().slice(0, 10);
  const r = await dialog.showSaveDialog(win, {
    title: 'ذخیرهٔ فهرست مدیریت پروژه',
    defaultPath: path.join(app.getPath('documents'), `HadiBrowser-work-${stamp}.json`),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (r.canceled || !r.filePath) return { canceled: true };
  const w = cfg.work;
  const payload = {
    app: 'HadiBrowser',
    kind: 'work-sites',
    version: app.getVersion(),
    date: new Date().toISOString(),
    adminPath: w.adminPath,
    taskPath: w.taskPath,
    autoSubmit: w.autoSubmit,
    sites: w.sites.map((s) => s.origin),
    spaces: workSpaces().map((s) => ({ id: s.id, name: s.name, admin: !!s.admin, user: s.user || '' }))
  };
  try {
    fs.writeFileSync(r.filePath, JSON.stringify(payload, null, 2), 'utf8');
  } catch (err) {
    return { error: String(err.message) };
  }
  return { ok: true, path: r.filePath, count: w.sites.length };
});
ipcMain.handle('work:import', async (e) => {
  if (!fromSettings(e)) return null;
  const r = await dialog.showOpenDialog(win, {
    title: 'انتخاب فایل فهرست مدیریت پروژه',
    properties: ['openFile'],
    filters: [{ name: 'JSON / TXT', extensions: ['json', 'txt'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  let text;
  try {
    text = fs.readFileSync(r.filePaths[0], 'utf8').replace(/^\uFEFF/, '');
  } catch (err) {
    return { error: String(err.message) };
  }
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { sites: text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) }; // a plain list: one address per line
  }
  if (Array.isArray(data)) data = { sites: data };
  if (!data || typeof data !== 'object') return { error: 'فایل خوانده نشد' };
  const before = cfg.work.sites.length;
  const list = (Array.isArray(data.sites) ? data.sites : []).map((x) => (x && typeof x === 'object' ? x.origin : x));
  for (const x of list) {
    const o = workOrigin(x);
    if (o && !isWorkOrigin(o)) cfg.work.sites.push({ origin: o, added: Date.now() });
  }
  const spaces = { ...cfg.work.spaces };
  for (const s of Array.isArray(data.spaces) ? data.spaces : []) {
    if (!s || typeof s !== 'object') continue;
    // same id when it exists here; otherwise the Space with the same name (the ids differ from computer to computer)
    const all = workSpaces();
    const t = all.find((x) => x.id === s.id) || all.find((x) => x.name === s.name);
    if (t) spaces[t.id] = { admin: s.admin === true, user: String(s.user || '').slice(0, 100) };
  }
  cfg.work = sanitizeWork({
    ...cfg.work,
    adminPath: data.adminPath || cfg.work.adminPath,
    taskPath: data.taskPath || cfg.work.taskPath,
    autoSubmit: typeof data.autoSubmit === 'boolean' ? data.autoSubmit : cfg.work.autoSubmit,
    spaces
  });
  writeCfg();
  broadcast();
  return { ok: true, added: cfg.work.sites.length - before, total: cfg.work.sites.length };
});

// the vault icon: this site's logins when there are some, otherwise the password manager in Settings
function vaultClick() {
  const t = tabs.get(activeId);
  let origin = '';
  try {
    const u = t && new URL(t.view.webContents.getURL());
    if (u && /^https?:$/.test(u.protocol)) origin = u.origin;
  } catch {
    /* not a web page */
  }
  if (pwBar.open) return pwHide();
  if (!origin || !pwlib.exists()) return openSettingsAt('#passwords');
  if (!pwlib.isUnlocked()) return pwShow({ mode: 'locked', origin, tabId: t.id, space: spaceOf(t), cred: null });
  if (!pwShowChoose(t, origin, true)) openSettingsAt('#passwords');
}
// who is asking? only the top frame of a normal tab on an http(s) page counts
function pwCaller(e) {
  const t = tabOfWC(e.sender);
  if (!t || !e.senderFrame || e.senderFrame !== e.sender.mainFrame) return null;
  let origin = '';
  try {
    const u = new URL(e.senderFrame.url);
    if (!/^https?:$/.test(u.protocol)) return null;
    origin = u.origin;
  } catch {
    return null;
  }
  return { tab: t, origin, space: spaceOf(t) };
}
ipcMain.handle('pw:probe', (e) => {
  const c = pwCaller(e);
  if (!c || !pwlib.exists()) return { state: 'none' };
  if (!pwlib.isUnlocked()) {
    if (c.tab.id === activeId && !pwAsked.has(c.origin) && !pwBar.open) {
      pwAsked.add(c.origin);
      pwShow({ mode: 'locked', origin: c.origin, tabId: c.tab.id, space: c.space, cred: null });
    }
    return { state: 'locked' };
  }
  const l = pwlib.forSite(c.space, c.origin);
  {
    const w = l.length ? workPick(c, l) : null;
    if (w) {
      const k = c.tab.id + '|' + c.origin;
      const okSubmit = cfg.work.autoSubmit && Date.now() - (workSubmitAt.get(k) || 0) > 60000;
      if (okSubmit) workSubmitAt.set(k, Date.now());
      return { state: 'ready', users: [{ id: w.id, user: w.user }], submit: okSubmit };
    }
  }
  if (l.length > 1) {
    // v20: more than one login for this site: nothing is filled by itself; a small list asks which one
    const k = skey(c.space) + '|' + c.origin;
    if (c.tab.id === activeId && !pwChoseAsked.has(k) && !pwBar.open) {
      pwChoseAsked.add(k);
      pwShowChoose(c.tab, c.origin, false);
    }
    return { state: 'choose', users: l.map((x) => ({ id: x.id, user: x.user })) };
  }
  return { state: l.length ? 'ready' : 'none', users: l.map((x) => ({ id: x.id, user: x.user })) };
});
ipcMain.handle('pw:fill', (e, id) => {
  const c = pwCaller(e);
  if (!c || !pwlib.isUnlocked()) return null;
  const en = pwlib.get(String(id));
  if (!en || en.origin !== c.origin || en.space !== pwlib.spaceKey(c.space)) return null; // only this site, only this Space
  pwlib.touch(en.id);
  return { user: en.user, pass: en.pass };
});
ipcMain.on('pw:captured', (e, d) => {
  const c = pwCaller(e);
  if (!c || !d || !cfg.pwOffer || c.tab.id !== activeId) return;
  const user = String(d.user || '').slice(0, 300);
  const pass = String(d.pass || '').slice(0, 600);
  if (!pass) return;
  if (cfg.pwNever.includes(skey(c.space) + '|' + c.origin)) return;
  const base = { origin: c.origin, tabId: c.tab.id, space: c.space, cred: { user, pass } };
  if (!pwlib.exists()) return pwShow({ ...base, mode: 'setup' });
  if (!pwlib.isUnlocked()) return pwShow({ ...base, mode: 'locked' });
  const ex = pwlib.find(c.space, c.origin, user);
  if (ex && ex.pass === pass) return;
  pwShow({ ...base, mode: ex ? 'update' : 'save' });
});
const fromPwPop = (e) => pwView && !pwView.webContents.isDestroyed() && e.sender === pwView.webContents;
ipcMain.on('pwpop:resize', (e, h) => {
  if (!fromPwPop(e)) return;
  pwH = Math.max(120, Math.min(420, parseInt(h, 10) || 200));
  pwPlace();
});
ipcMain.handle('pwpop:act', (e, act, a, b) => {
  if (!fromPwPop(e) || !pwBar.open) return { ok: false };
  const { cred, space, origin, tabId } = pwBar;
  const store = (edit) => {
    if (!cred) return;
    const user = edit && typeof edit.user === 'string' ? edit.user.slice(0, 300) : cred.user;
    const pass = edit && typeof edit.pass === 'string' && edit.pass ? edit.pass.slice(0, 600) : cred.pass;
    pwlib.save({ space, origin, user, pass });
    broadcast();
  };
  if (act === 'dismiss') {
    pwHide();
    return { ok: true };
  }
  if (act === 'manage') {
    pwHide();
    openSettingsAt('#passwords');
    return { ok: true };
  }
  if (act === 'pick') {
    const t = tabs.get(tabId);
    const en = pwlib.isUnlocked() ? pwlib.get(String(a)) : null;
    pwHide();
    if (t && en && en.origin === origin && en.space === pwlib.spaceKey(space)) t.view.webContents.send('pw-fill-id', en.id);
    return { ok: true };
  }
  if (act === 'never') {
    const k = skey(space) + '|' + origin;
    if (!cfg.pwNever.includes(k)) cfg.pwNever.push(k);
    writeCfg();
    pwHide();
    return { ok: true };
  }
  if (act === 'save') {
    if (!pwlib.isUnlocked()) return { ok: false, error: 'قفل رمزها بسته است' };
    store(a);
    pwHide();
    return { ok: true };
  }
  if (act === 'unlock' || act === 'setup') {
    let r;
    if (act === 'setup') r = String(a) === String(b) ? pwlib.setup(String(a)) : { ok: false, error: 'دو رمز یکسان نیستند' };
    else r = pwlib.unlock(String(a));
    if (!r.ok) return r;
    store();
    broadcast();
    const t = tabs.get(tabId);
    if (t && !cred) t.view.webContents.send('pw-retry'); // fill the login form that was waiting
    pwHide();
    return { ok: true };
  }
  return { ok: false };
});

ipcMain.on('ui:space', (e, key) => fromUI(e) && switchSpace(fromKey(key)));

ipcMain.on('ui:addSpace', (e) => fromUI(e) && openSettingsAt('#spaces-new'));
ipcMain.on('ui:spaceMenu', (e, key) => fromUI(e) && spaceMenuFor(key));
ipcMain.on('ui:app', (e, i, asTab, rect) => fromUI(e) && Number.isInteger(i) && openApp(i, !!asTab, rect && typeof rect === 'object' ? { right: +rect.right || 0, bottom: +rect.bottom || 0 } : null));
ipcMain.on('ui:appMute', (e, i) => {
  if (!fromUI(e) || !Number.isInteger(i)) return;
  const a = cfg.topApps[i];
  const pmi = isPlayer(a) ? miniOf(a) : null;
  const wc = pmi ? pmi.view.webContents : null;
  if (wc) {
    wc.setAudioMuted(!wc.isAudioMuted());
    broadcast();
  }
});
ipcMain.on('ui:openPasswords', (e) => fromUI(e) && vaultClick());
ipcMain.on('ui:appMenu', (e, i) => fromUI(e) && Number.isInteger(i) && appMenu(i));

ipcMain.on('ui:newTab', (e) => fromUI(e) && newBlankTab());
ipcMain.on('ui:close', (e, id) => fromUI(e) && closeTab(id));
ipcMain.on('ui:activate', (e, id) => fromUI(e) && activateTab(id));
ipcMain.on('ui:go', async (e, text) => {
  if (!fromUI(e)) return;
  const tab = tabs.get(activeId);
  if (tab) {
    const url = workAdminUrl(tab, resolveInput(text));
    if (pendingRoute) {
      // v18.2: the way (VPN / direct) was chosen before typing: save it for this site, then open it
      const host = routeHostOf(url);
      const r = pendingRoute;
      pendingRoute = null;
      if (host && cfg.proxy.mode === 'rules' && cfg.proxy.active !== 'system' && proxyLib.routeFor(cfg.proxy, host) !== 'local') {
        try {
          await setHostRoute(host, r);
        } catch {
          /* open it anyway */
        }
      }
      broadcast();
    }
    if (!tabs.has(tab.id)) return;
    navigateTab(tab, url, 'address');
    tab.view.webContents.focus();
  }
});
ipcMain.on('ui:back', (e) => {
  if (!fromUI(e)) return;
  const wc = activeWC();
  if (wc && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
});
ipcMain.on('ui:forward', (e) => {
  if (!fromUI(e)) return;
  const wc = activeWC();
  if (wc && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
});
ipcMain.on('ui:reload', (e) => {
  if (!fromUI(e)) return;
  const wc = activeWC();
  if (!wc) return;
  if (wc.isLoading()) wc.stop();
  else wc.reload();
});
// v32: «پاک‌سازی کامل کش و بارگذاری دوباره» (Ctrl+F5 / Ctrl+Shift+R; no toolbar button) — for people who change CSS / JS all day: the HTTP cache, the compiled-code
// cache and the Service Worker + Cache Storage of the site are thrown away and the page is loaded again from the
// network. Logins (cookies), localStorage, IndexedDB and passwords stay untouched.
let deepBusy = false;
async function deepRefresh(tab) {
  tab = tab || tabs.get(activeId);
  if (!tab || deepBusy) return;
  const wc = tab.view.webContents;
  if (wc.isDestroyed()) return;
  deepBusy = true;
  try {
    const ses = wc.session;
    let origin = '';
    try {
      const u = new URL(wc.getURL());
      if (/^https?:$/.test(u.protocol)) origin = u.origin;
    } catch {
      /* not a web page */
    }
    const run = async (fn) => {
      try {
        await fn();
      } catch (err) {
        logger.log('warn', 'deep refresh step failed', err && err.message);
      }
    };
    await run(() => ses.clearCache()); // HTTP cache (CSS, JS, images of every site of this Space)
    await run(() => ses.clearCodeCaches({})); // compiled JavaScript
    if (origin) await run(() => ses.clearStorageData({ origin, storages: ['serviceworkers', 'cachestorage', 'shadercache'] }));
    await run(() => ses.clearHostResolverCache());
    if (!wc.isDestroyed()) {
      if (origin) wc.reloadIgnoringCache();
      else wc.reload();
    }
  } finally {
    deepBusy = false;
  }
}
ipcMain.on('ui:reorder', (e, fromId, toId) => {
  if (!fromUI(e)) return;
  const a = order.indexOf(fromId);
  const b = order.indexOf(toId);
  if (a < 0 || b < 0 || a === b) return;
  order.splice(a, 1);
  order.splice(b, 0, fromId);
  normalizePinned();
  broadcast();
});

// Typing while no text field has focus: the character goes to the address bar (tab-preload.js sends it).
// Start page: it has its own search box. Websites only when the setting says "all" (it can clash with a site's own keys).
let lastTypeKeyAt = 0;
ipcMain.on('ui:refocus', (e) => {
  if (fromUI(e) && win && !win.isDestroyed()) win.webContents.focus();
});
ipcMain.on('tab:key', (e, key) => {
  if (typeof key !== 'string' || Array.from(key).length !== 1 || !win || win.isDestroyed()) return;
  const tab = tabOfWC(e.sender);
  if (!tab || tab.id !== activeId || tab.htmlFs) return;
  const url = e.sender.getURL();
  if (cfg.typeToSearch === 'off') return; // v18.2: the start page has no search box, so typing there goes to the address bar
  if (/^https?:/i.test(url) && cfg.typeToSearch !== 'all') return;
  hideBookmarkPopup();
  win.webContents.focus();
  win.webContents.send('type-to-addr', key);
  // v21.1: whatever grabs the focus in the next moments (page load, the list view), the toolbar keeps the keyboard
  for (const ms of [40, 150, 400]) {
    setTimeout(() => {
      if (win && !win.isDestroyed() && Date.now() - lastTypeKeyAt < 700 && tabs.get(activeId) && !win.webContents.isFocused()) win.webContents.focus();
    }, ms);
  }
  lastTypeKeyAt = Date.now();
});

// selected text -> Persian date (null when it is not a date or the feature is switched off)
ipcMain.handle('tab:dateConvert', (_e, text) => (cfg.dateConvert && typeof text === 'string' && text.length <= 120 ? datejalali.convert(text) : null));
ipcMain.on('tab:copyText', (_e, text) => {
  if (typeof text === 'string' && text.length > 0 && text.length <= 100) clipboard.writeText(text);
});

// v24: Instagram download button (tab-preload.js): direct files first, otherwise the link goes to a Telegram bot.
let tgPending = null; // { bot, link, at }: the link Telegram Web should send (tab-preload.js asks once)
ipcMain.handle('tg:pending', (e) => {
  const j = tgPending;
  tgPending = null;
  if (!j || Date.now() - j.at > 180000 || !/^https:\/\/web\.telegram\.org\//.test(e.sender.getURL())) return null;
  return { bot: j.bot, link: j.link };
});
const igCfg = () => Object.assign({ enabled: true, mode: 'auto', bot: 'instasavejnbot', open: 'web' }, cfg.instaDl || {});
const igHostOk = (u) => {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i.test(x.hostname);
  } catch {
    return false;
  }
};
ipcMain.handle('ig:state', (e) => {
  if (!tabOfWC(e.sender)) return null;
  const c = igCfg();
  return { enabled: c.enabled, mode: c.mode, lang: cfg.language };
});
ipcMain.handle('ig:save', (e, data) => {
  const tab = tabOfWC(e.sender);
  if (!tab || !data || !Array.isArray(data.urls) || !/^https:\/\/www\.instagram\.com\//.test(e.sender.getURL())) return 0;
  let n = 0;
  for (const u of data.urls.slice(0, 20)) {
    if (typeof u !== 'string' || !igHostOk(u)) continue;
    try {
      e.sender.downloadURL(u); // goes through the normal download list
      n++;
    } catch (err) {
      logger.log('warn', 'instagram download failed', err && err.message);
    }
  }
  return n;
});
ipcMain.handle('ig:bot', async (e, post) => {
  if (!tabOfWC(e.sender) || typeof post !== 'string' || !/^https:\/\/www\.instagram\.com\/(p|reel|tv)\/[A-Za-z0-9_-]+\/$/.test(post)) return false;
  const c = igCfg();
  clipboard.writeText(post);
  const bot = c.bot;
  if (c.open === 'web') {
    tgPending = { bot, link: post, at: Date.now() };
    createTab('https://web.telegram.org/k/#@' + bot, true);
    return true;
  }
  try {
    await shell.openExternal('tg://resolve?domain=' + bot);
  } catch {
    try {
      await shell.openExternal('https://t.me/' + bot); // Telegram app not registered: the web link still offers to open it
    } catch {
      return false;
    }
  }
  return true;
});

// v86: Pinterest download button (tab-preload.js): the picture / video straight from Pinterest first, otherwise the pin link goes to a Telegram bot.
const pinCfg = () => Object.assign({ enabled: true, mode: 'auto', bot: 'PinterestDownloaderDevsBot' }, cfg.pinDl || {});
const PIN_PAGE_RE = /^https:\/\/([a-z0-9-]+\.)?pinterest\.[a-z.]{2,}\//i;
const pinHostOk = (u) => {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && /(^|\.)pinimg\.com$/i.test(x.hostname);
  } catch {
    return false;
  }
};
ipcMain.handle('pin:state', (e) => {
  if (!tabOfWC(e.sender)) return null;
  const c = pinCfg();
  return { enabled: c.enabled, mode: c.mode, lang: cfg.language };
});
ipcMain.handle('pin:save', (e, data) => {
  const tab = tabOfWC(e.sender);
  if (!tab || !data || !Array.isArray(data.urls) || !PIN_PAGE_RE.test(e.sender.getURL())) return 0;
  let n = 0;
  for (const u of data.urls.slice(0, 30)) {
    if (typeof u !== 'string' || !pinHostOk(u)) continue;
    try {
      e.sender.downloadURL(u); // goes through the normal download list
      n++;
    } catch (err) {
      logger.log('warn', 'pinterest download failed', err && err.message);
    }
  }
  return n;
});
// v87: the mp4 next to a video pin's HLS playlist: the first address that answers like a video
ipcMain.handle('pin:probe', async (e, urls) => {
  if (!tabOfWC(e.sender) || !Array.isArray(urls) || !PIN_PAGE_RE.test(e.sender.getURL())) return '';
  for (const u of urls.slice(0, 12)) {
    if (typeof u !== 'string' || !pinHostOk(u)) continue;
    try {
      const r = await electronNet.fetch(u, { method: 'HEAD', signal: AbortSignal.timeout(6000) });
      const ct = String(r.headers.get('content-type') || '');
      if (r.ok && /video|octet-stream/i.test(ct)) return u;
    } catch {
      /* try the next one */
    }
  }
  return '';
});
ipcMain.handle('pin:bot', async (e, pinId) => {
  if (!tabOfWC(e.sender) || typeof pinId !== 'string' || !/^\d{5,25}$/.test(pinId) || !PIN_PAGE_RE.test(e.sender.getURL())) return false;
  const link = 'https://www.pinterest.com/pin/' + pinId + '/';
  const bot = pinCfg().bot;
  clipboard.writeText(link);
  if (igCfg().open === 'web') {
    tgPending = { bot, link, at: Date.now() };
    createTab('https://web.telegram.org/k/#@' + bot, true);
    return true;
  }
  try {
    await shell.openExternal('tg://resolve?domain=' + bot);
  } catch {
    try {
      await shell.openExternal('https://t.me/' + bot);
    } catch {
      return false;
    }
  }
  return true;
});

ipcMain.on('ui:settings', (e) => fromUI(e) && openSettings());
ipcMain.on('ui:history', (e) => fromUI(e) && openLocalPage(HISTORY, HISTORY_ALIAS));
ipcMain.on('ui:downloads', (e) => fromUI(e) && hdlOpenApp());
// ---- v75: Network check (icon next to the work bag): my IP with / without the VPN, the country of the exit and of the open site, IP / DNS / WebRTC
// leaks, the country that some sites need (US) and why Google may know the connection is from Iran. The logic is in netcheck.js.
let netLast = null; // { at, level } of the last finished check
let netPrep = {};
async function netProbeSession(kind) {
  if (!netPrep[kind]) {
    netPrep[kind] = (async () => {
      const ses = session.fromPartition('netcheck-' + kind); // in memory: no cookies of the browser are used or kept
      let conf = { mode: 'direct' };
      if (kind === 'proxy' && cfg.proxy.mode !== 'all-direct') {
        if (cfg.proxy.active === 'system') conf = { mode: 'system' };
        else {
          const p = effectiveProxy();
          conf = { mode: 'fixed_servers', proxyRules: (p.type === 'http' ? 'http' : p.type === 'https' ? 'https' : 'socks5') + '://' + p.host + ':' + p.port };
        }
      }
      await ses.setProxy(conf);
      await ses.closeAllConnections();
      await ses.clearHostResolverCache();
      return ses;
    })();
  }
  return netPrep[kind];
}
async function netFetchVia(route, url, opt) {
  const ses = await netProbeSession(route === 'direct' ? 'direct' : 'proxy');
  const res = await ses.fetch(url, {
    signal: AbortSignal.timeout((opt && opt.timeout) || 9000),
    credentials: 'omit',
    cache: 'no-store',
    headers: { Accept: 'application/dns-json, application/json, text/plain, */*' }
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text: text.slice(0, 200000) };
}
// a page that is never shown: WebRTC addresses (UDP does not follow the proxy), the language and the time zone that sites can read
const NET_PAGE_PROBE = `(async () => {
  const out = { cands: [], langs: [], tz: '', off: 0, err: '' };
  try { out.langs = Array.from(navigator.languages || [navigator.language]); out.tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; out.off = -new Date().getTimezoneOffset(); } catch (e) {}
  try {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] });
    pc.createDataChannel('x');
    const done = new Promise((res) => { pc.onicecandidate = (e) => { if (!e.candidate) res(); else out.cands.push(e.candidate.candidate); }; setTimeout(res, 6000); });
    await pc.setLocalDescription(await pc.createOffer());
    await done;
    pc.close();
  } catch (e) { out.err = String((e && e.message) || e); }
  return out;
})()`;
async function netPageProbe() {
  const v = new WebContentsView({ webPreferences: { session: sessionOf(activeSpace), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const wc = v.webContents;
  try {
    await wc.loadURL('about:blank');
    return await Promise.race([wc.executeJavaScript(NET_PAGE_PROBE, true), new Promise((_r, rej) => setTimeout(() => rej(new Error('timeout')), 12000))]);
  } finally {
    try { wc.close(); } catch { /* already gone */ }
  }
}
const netWithTimeout = (p, ms) => Promise.race([p, new Promise((_r, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
async function netResolverInfo() {
  const out = { servers: dns.getServers(), ip: '', ecs: '' };
  try {
    // Google's own name server answers with the address of the resolver that asked (and the client subnet it was given)
    const txt = await netWithTimeout(new dns.promises.Resolver().resolveTxt('o-o.myaddr.l.google.com'), 6000);
    for (const chunks of txt) {
      const t = chunks.join('');
      if (/^edns0-client-subnet /.test(t)) out.ecs = t;
      else if (/^[0-9a-f:.]+$/i.test(t)) out.ip = t;
    }
  } catch { /* no answer */ }
  return out;
}
async function netResolveSystem(host) {
  try {
    const r = await netWithTimeout(dns.promises.lookup(host, { all: true, family: 4 }), 6000);
    return { addrs: r.map((x) => x.address) };
  } catch (e) {
    return { addrs: [], error: String((e && e.code) || (e && e.message) || e) };
  }
}
function netActiveHost() {
  const a = tabs.get(activeId);
  if (!a) return '';
  const u0 = a.view.webContents.getURL();
  const u = isNetErrUrl(u0) ? netErrTarget(u0) : u0;
  if (!/^https?:/i.test(u) || isNewtabUrl(u) || localPage(u)) return '';
  return hostOf(u);
}
const hostMatches = (host, list) => list.some((p) => host === p || host.endsWith('.' + p));
function netContext() {
  netPrep = {}; // the proxy of the probe sessions is set again at the start of every check
  const host = netActiveHost();
  const up = activeUpstream();
  return {
    host,
    siteRoute: host ? proxyLib.routeFor(cfg.proxy, host) : '',
    vpnOn: cfg.proxy.mode !== 'all-direct',
    upstream: cfg.proxy.active === 'system' ? 'سیستم ویندوز' : up ? up.name : 'V2rayN',
    requiredCountry: cfg.netcheck.requiredCountry,
    needsRequired: !!host && hostMatches(host, cfg.netcheck.needSites),
    googleRoutes: netcheck.GOOGLE_PROBE_HOSTS.map((h) => ({ host: h, route: cfg.proxy.mode === 'all-direct' ? 'direct' : cfg.proxy.active === 'system' ? 'proxy' : proxyLib.routeFor(cfg.proxy, h) }))
  };
}
const NET_HISTORY_MAX = 100;
const netHistoryFile = () => path.join(app.getPath('userData'), 'logs', 'network-check.jsonl');
function netHistory(n) {
  try {
    return fs.readFileSync(netHistoryFile(), 'utf8').split('\n').filter(Boolean).slice(-n).map((l) => JSON.parse(l)).reverse();
  } catch {
    return [];
  }
}
function netHistoryAdd(s) {
  const rec = {
    t: Date.now(), host: s.host, level: s.level, vpn: s.vpnOn,
    exitIp: s.exit && s.exit.ok ? s.exit.ip : '', exitCc: s.exit && s.exit.ok ? s.exit.countryCode : '',
    directIp: s.direct && s.direct.ok ? s.direct.ip : '', directCc: s.direct && s.direct.ok ? s.direct.countryCode : '',
    us: s.us ? s.us.ok : null, need: s.us ? s.us.required : '',
    ip: s.leaks.ip && s.leaks.ip.status, dns: s.leaks.dns && s.leaks.dns.status, webrtc: s.leaks.webrtc && s.leaks.webrtc.status,
    findings: s.google.filter((g) => g.level !== 'info').map((g) => g.title), summary: s.summary
  };
  try {
    fs.mkdirSync(path.dirname(netHistoryFile()), { recursive: true });
    fs.appendFileSync(netHistoryFile(), JSON.stringify(rec) + '\n');
    const all = fs.readFileSync(netHistoryFile(), 'utf8').split('\n').filter(Boolean);
    if (all.length > NET_HISTORY_MAX * 2) fs.writeFileSync(netHistoryFile(), all.slice(-NET_HISTORY_MAX).join('\n') + '\n');
  } catch { /* the log is only a help */ }
}
const netChecker = netcheck.createChecker({
  fetchVia: netFetchVia,
  getContext: netContext,
  pageProbe: netPageProbe,
  resolverInfo: netResolverInfo,
  resolveSystem: netResolveSystem,
  log: (level, msg, extra) => logger.log(level, msg, extra),
  onUpdate: (st) => {
    if (netView && !netView.webContents.isDestroyed()) netView.webContents.send('netpop-update', st);
  },
  onDone: (st) => {
    netLast = { at: Date.now(), level: st.level };
    netHistoryAdd(st);
    broadcast();
  }
});

// the popup under the toolbar
let netView = null;
let netOpen = false;
let netH = 460;
let netAnchor = null;
let netClosedAt = 0;
const NET_W = 420;
function ensureNetView() {
  if (!netView || netView.webContents.isDestroyed()) {
    netView = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, 'netpop-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
    });
    netView.webContents.loadFile(path.join(__dirname, 'netpop', 'netpop.html'));
    netView.setBackgroundColor('#00000000');
    netView.webContents.on('blur', () => setTimeout(() => { if (netOpen && netView && !netView.webContents.isDestroyed() && !netView.webContents.isFocused()) netHide(); }, 120));
  }
  return netView;
}
function netPlace() {
  if (!netView || !win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const width = Math.min(NET_W, w - 16);
  const right = netAnchor && typeof netAnchor.right === 'number' ? netAnchor.right : w - 14;
  netView.setBounds({ x: Math.round(Math.max(8, Math.min(right - width + 8, w - width - 8))), y: CHROME_H + 2, width, height: Math.min(netH, h - CHROME_H - 10) });
}
function netHide() {
  if (!netOpen) return;
  netOpen = false;
  netClosedAt = Date.now();
  if (netView && win && !win.isDestroyed()) {
    try { win.contentView.removeChildView(netView); } catch { /* already removed */ }
    const wc = activeWC();
    if (wc && !wc.isDestroyed()) wc.focus();
  }
}
function netShow(rect) {
  if (!win || win.isDestroyed()) return;
  if (netOpen) return netHide();
  if (Date.now() - netClosedAt < 300) return; // the click that closed it by moving the focus away must not open it again
  netAnchor = rect && typeof rect.right === 'number' ? { right: rect.right } : null;
  const v = ensureNetView();
  netPlace();
  win.contentView.addChildView(v);
  netOpen = true;
  v.webContents.focus();
  const send = () => {
    const cur = netChecker.getState();
    const fresh = cur && !cur.running && Date.now() - (cur.finishedAt || 0) < 20000 && cur.host === netActiveHost();
    v.webContents.send('netpop-update', cur || { running: true, host: netActiveHost(), vpnOn: cfg.proxy.mode !== 'all-direct' });
    if (!fresh && !netChecker.isRunning()) netChecker.run().catch((e) => logger.log('error', 'netcheck failed', String((e && e.message) || e)));
  };
  if (v.webContents.isLoading()) v.webContents.once('did-finish-load', send);
  else send();
}
const fromNetPop = (e) => netView && !netView.webContents.isDestroyed() && e.sender === netView.webContents;
ipcMain.on('ui:netOpen', (e, rect) => fromUI(e) && netShow(rect));
ipcMain.on('netpop:resize', (e, h) => {
  if (!fromNetPop(e)) return;
  netH = Math.max(160, Math.min(720, parseInt(h, 10) || 460));
  netPlace();
});
ipcMain.handle('netpop:act', (e, act) => {
  if (!fromNetPop(e)) return { ok: false };
  if (act === 'close') { netHide(); return { ok: true }; }
  if (act === 'rerun') {
    if (!netChecker.isRunning()) netChecker.run().catch((err) => logger.log('error', 'netcheck failed', String((err && err.message) || err)));
    return { ok: true };
  }
  if (act === 'settings') { netHide(); openSettingsAt('#vpn'); return { ok: true }; }
  return { ok: false };
});
ipcMain.handle('net:cfgGet', (e) => (fromSettings(e) ? { ...cfg.netcheck } : null));
ipcMain.handle('net:cfgSet', (e, d) => {
  if (!fromSettings(e) || !d) return { ok: false };
  cfg.netcheck = cleanNetcheck({ requiredCountry: d.requiredCountry, needSites: String(d.needSites || '').split(/[\s,;]+/) });
  writeCfg();
  return { ok: true, cfg: { ...cfg.netcheck } };
});
ipcMain.handle('net:history', (e) => (fromSettings(e) ? netHistory(30) : []));
ipcMain.handle('net:historyClear', (e) => {
  if (!fromSettings(e)) return { ok: false };
  try { fs.rmSync(netHistoryFile(), { force: true }); } catch { /* nothing to remove */ }
  netLast = null;
  broadcast();
  return { ok: true };
});

// ---------------------------------------------------------------- v91.1: the broom (next to the star)
// A popup with what the open site keeps in this browser (history, cookies - names only, Storage, session) and one button that removes all of it.
// Saved passwords are NOT shown and NOT touched.
let sweepView = null;
let sweepOpen = false;
let sweepH = 420;
let sweepAnchor = null;
let sweepClosedAt = 0;
const SWEEP_W = 400;
function ensureSweepView() {
  if (!sweepView || sweepView.webContents.isDestroyed()) {
    sweepView = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, 'sweep-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
    });
    sweepView.webContents.loadFile(path.join(__dirname, 'sweep', 'sweep.html'));
    sweepView.setBackgroundColor('#00000000');
    sweepView.webContents.on('blur', () => setTimeout(() => { if (sweepOpen && sweepView && !sweepView.webContents.isDestroyed() && !sweepView.webContents.isFocused()) sweepHide(); }, 120));
  }
  return sweepView;
}
function sweepPlace() {
  if (!sweepView || !win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const width = Math.min(SWEEP_W, w - 16);
  const right = sweepAnchor && typeof sweepAnchor.right === 'number' ? sweepAnchor.right : w - 14;
  sweepView.setBounds({ x: Math.round(Math.max(8, Math.min(right - width + 8, w - width - 8))), y: CHROME_H + 2, width, height: Math.min(sweepH, h - CHROME_H - 10) });
}
function sweepHide() {
  if (!sweepOpen) return;
  sweepOpen = false;
  sweepClosedAt = Date.now();
  if (sweepView && win && !win.isDestroyed()) {
    try { win.contentView.removeChildView(sweepView); } catch { /* already removed */ }
    const wc = activeWC();
    if (wc && !wc.isDestroyed()) wc.focus();
  }
}
// the site of the active tab: { tab, wc, ses, url, host, profile } or null
function sweepSite() {
  const t = tabs.get(activeId);
  if (!t) return null;
  const wc = t.view.webContents;
  let u = wc.getURL();
  if (isNetErrUrl(u)) u = netErrTarget(u);
  if (!/^https?:/i.test(u) || isNewtabUrl(u) || localPage(u)) return null;
  const host = hostOf(u);
  if (!host) return null;
  return { tab: t, wc, ses: wc.session, url: u, host, profile: t.profile || null };
}
// a cookie belongs to the site when the host is the cookie's domain (a ".domain" cookie also matches the sub-domains)
const sweepCookieHit = (c, host) => {
  const d = cookieDomain(c);
  return host === d || (String(c.domain || '').startsWith('.') && host.endsWith('.' + d));
};
const SWEEP_PAGE_SCRIPT = `(async () => {
  const o = {};
  const cut = (x) => String(x).slice(0, 60);
  try { o.lsCount = localStorage.length; o.lsKeys = Object.keys(localStorage).slice(0, 40).map(cut); } catch (e) { /* blocked */ }
  try { o.ssCount = sessionStorage.length; o.ssKeys = Object.keys(sessionStorage).slice(0, 40).map(cut); } catch (e) { /* blocked */ }
  try { if (indexedDB.databases) o.idb = (await indexedDB.databases()).map((d) => cut(d.name)).slice(0, 40); } catch (e) { /* none */ }
  try { o.caches = (await caches.keys()).slice(0, 40).map(cut); } catch (e) { /* none */ }
  try { o.sw = (await navigator.serviceWorker.getRegistrations()).length; } catch (e) { /* none */ }
  try { const q = await navigator.storage.estimate(); o.usage = q.usage || 0; } catch (e) { /* none */ }
  return o;
})()`;
async function sweepInfo() {
  const site = sweepSite();
  if (!site) return { ok: false, reason: 'nosite' };
  const { host, ses, profile } = site;
  const out = { ok: true, host, url: site.url, space: spaceName(profile) };
  // history of this site in this Space
  const rows = history.forHost(history.hostKey(site.url), profile);
  out.history = { count: rows.length, last: rows.slice(0, 5).map((r) => ({ title: r.title || '', url: r.url, time: r.time })) };
  // cookies: names and flags only, never the values
  const cookies = (await ses.cookies.get({})).filter((c) => sweepCookieHit(c, host));
  out.cookies = {
    count: cookies.length,
    session: cookies.filter((c) => c.session).length,
    list: cookies.slice(0, 80).map((c) => ({ name: String(c.name).slice(0, 60), domain: c.domain, session: !!c.session, secure: !!c.secure, httpOnly: !!c.httpOnly, expires: c.expirationDate ? Math.round(c.expirationDate * 1000) : 0 }))
  };
  // the page's own Storage (names and counts, no values)
  try {
    out.storage = await Promise.race([site.wc.executeJavaScript(SWEEP_PAGE_SCRIPT, true), new Promise((_r, rej) => setTimeout(() => rej(new Error('timeout')), 2500))]);
  } catch {
    out.storage = null;
  }
  return out;
}
async function sweepShow(rect) {
  if (!win || win.isDestroyed()) return;
  if (sweepOpen) return sweepHide();
  if (Date.now() - sweepClosedAt < 300) return;
  sweepAnchor = rect && typeof rect.right === 'number' ? { right: rect.right } : null;
  const v = ensureSweepView();
  sweepPlace();
  win.contentView.addChildView(v);
  sweepOpen = true;
  v.webContents.focus();
  const send = async () => {
    const info = await sweepInfo().catch((err) => ({ ok: false, reason: 'error', error: String((err && err.message) || err) }));
    if (sweepOpen && v && !v.webContents.isDestroyed()) v.webContents.send('sweep-info', info);
  };
  if (v.webContents.isLoading()) v.webContents.once('did-finish-load', send);
  else send();
}
const fromSweepPop = (e) => sweepView && !sweepView.webContents.isDestroyed() && e.sender === sweepView.webContents;
ipcMain.on('ui:sweepOpen', (e, rect) => fromUI(e) && sweepShow(rect));
ipcMain.on('sweep:close', (e) => fromSweepPop(e) && sweepHide());
ipcMain.on('sweep:resize', (e, h) => {
  if (!fromSweepPop(e)) return;
  sweepH = Math.max(160, Math.min(720, parseInt(h, 10) || 420));
  sweepPlace();
});
ipcMain.handle('sweep:info', (e) => (fromSweepPop(e) ? sweepInfo() : null));
// remove everything of the site: its history rows (this Space), cookies, Storage (Local / Session / IndexedDB / Service Workers / Cache Storage) and its files in the browser cache
ipcMain.handle('sweep:clear', async (e) => {
  if (!fromSweepPop(e)) return { ok: false };
  const site = sweepSite();
  if (!site) return { ok: false, error: 'سایتی باز نیست' };
  const { host, ses, wc } = site;
  const res = { ok: true, history: 0, cookies: 0 };
  try {
    for (const c of await ses.cookies.get({})) {
      if (!sweepCookieHit(c, host)) continue;
      try { await ses.cookies.remove((c.secure ? 'https://' : 'http://') + cookieDomain(c) + (c.path || '/'), c.name); res.cookies++; } catch { /* already gone */ }
    }
    const origins = [...new Set([new URL(site.url).origin, 'https://' + host, 'http://' + host])];
    try { await wc.executeJavaScript('try{sessionStorage.clear()}catch(e){}', true); } catch { /* page closed */ }
    let done = false;
    if (typeof ses.clearData === 'function') {
      try { await ses.clearData({ origins, dataTypes: ['cookies', 'cache', 'indexedDB', 'localStorage', 'serviceWorkers', 'fileSystems', 'webSQL', 'backgroundFetch'] }); done = true; } catch (err) { logger.log('warn', 'sweep: clearData failed, using clearStorageData', String((err && err.message) || err)); }
    }
    if (!done) for (const origin of origins) await ses.clearStorageData({ origin, storages: ['localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage', 'filesystem'] });
    res.history = history.removeHost(history.hostKey(site.url), site.profile);
    notePurge({ t: Date.now(), host: history.hostKey(site.url), ps: histPs(site.profile), pid: site.profile || '' });
    broadcast();
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
  logger.log('info', 'sweep: site data removed', { host, cookies: res.cookies, history: res.history });
  setTimeout(() => { try { if (!wc.isDestroyed()) wc.reloadIgnoringCache(); } catch { /* tab closed */ } }, 150);
  return res;
});

ipcMain.on('ui:upstreamMenu', (e) => fromUI(e) && showUpstreamMenu());
// v18: the page search is case-insensitive (Chromium's default) and highlights every match; when nothing is found the
// same word is tried with the other spelling of ی/ي, ک/ك, Persian/Arabic/Latin digits and the half-space
const FIND_MAPS = [
  (s) => s.replace(/\u064A|\u0649/g, '\u06CC').replace(/\u0643/g, '\u06A9'), // Arabic -> Persian letters
  (s) => s.replace(/\u06CC/g, '\u064A').replace(/\u06A9/g, '\u0643'), // Persian -> Arabic letters
  (s) => s.replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x6f0)).replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x660)),
  (s) => s.replace(/\d/g, (c) => String.fromCharCode(0x6f0 + Number(c))),
  (s) => s.replace(/\u200c/g, ''),
  (s) => s.replace(/\u200c/g, ' ')
];
const findState = { text: '', variants: [], idx: 0 };
function findVariants(text) {
  const out = [text];
  for (const f of FIND_MAPS) {
    const v = f(text);
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 6);
}
function onFindResult(tab, r) {
  if (!win || tab.id !== activeId) return;
  if (r.finalUpdate === false) return;
  if (!r.matches && findState.idx < findState.variants.length - 1) {
    findState.idx++;
    tab.view.webContents.findInPage(findState.variants[findState.idx]); // next spelling
    return;
  }
  win.webContents.send('find-result', { active: r.activeMatchOrdinal, total: r.matches });
}
ipcMain.on('ui:find', (e, text, forward, next) => {
  if (!fromUI(e)) return;
  const wc = activeWC();
  if (!wc) return;
  text = String(text || '');
  if (!text) {
    wc.stopFindInPage('clearSelection');
    if (win) win.webContents.send('find-result', { active: 0, total: 0 });
    return;
  }
  // Electron quirk: passing findNext:false explicitly makes the search silently return nothing,
  // so only the options that differ from the defaults are passed.
  const opts = {};
  if (forward === false) opts.forward = false;
  if (next) opts.findNext = true;
  if (!next || findState.text !== text) {
    findState.text = text;
    findState.variants = findVariants(text);
    findState.idx = 0;
  }
  wc.findInPage(findState.variants[findState.idx] || text, opts);
});
ipcMain.on('ui:findClose', (e) => fromUI(e) && closeFind());
ipcMain.on('ui:toggleSite', (e) => fromUI(e) && toggleSite());

// ---------------------------------------------------------------- IPC (settings page)
// v49: the history page now also holds history / cookie / session / storage settings and the backup, so it may use the same calls
const fromSettings = (e) => isSettingsUrl(e.sender.getURL()) || isHistoryUrl(e.sender.getURL());
const hex = (n) => crypto.randomBytes(n).toString('hex');
const cleanName = (x, fallback) => String(x || '').trim().slice(0, 30) || fallback;
const sesArg = (profileId) => sessionOf(profileId);
const partDir = (profileId) =>
  profileById(profileId)
    ? path.join(app.getPath('userData'), 'Partitions', 'profile-' + profileId)
    : app.getPath('userData');

ipcMain.on('i18n:lang', (e) => {
  e.returnValue = uiLang;
});
// the language changed: rebuild the menu and reload every page that belongs to the browser itself
function applyLanguage() {
  writeCfg();
  try {
    buildMenu();
  } catch {
    /* menu not ready */
  }
  if (win && !win.isDestroyed()) win.webContents.reload();
  for (const t of tabs.values()) {
    const wc = t.view.webContents;
    if (!wc.isDestroyed() && /^file:/i.test(wc.getURL())) wc.reload();
  }
  if (pwView && !pwView.webContents.isDestroyed()) pwView.webContents.reload();
  setTimeout(broadcast, 400);
}
ipcMain.handle('s:get', (e) => {
  if (!fromSettings(e)) return null;
  return {
    theme: cfg.theme,
    language: cfg.language,
    mediaKeys: cfg.mediaKeys,
    devDock: cfg.devDock,
    accent: cfg.accent,
    accentCustom: cfg.accentCustom,
    tabDensity: cfg.tabDensity,
    contextMenuLang: cfg.contextMenuLang,
    translateTo: cfg.translateTo,
    settingsColor: cfg.settingsColor,
    proxy: cfg.proxy,
    instaDl: cfg.instaDl, pinDl: cfg.pinDl,
    general: { startup: cfg.startup, identity: cfg.identity, googleLogin: cfg.googleLogin, typeToSearch: cfg.typeToSearch, dateConvert: cfg.dateConvert },
    popup: { width: cfg.popup.width, height: cfg.popup.height },
    bg: { mode: cfg.newtabBg.mode, hasCustom: !!bgFilePath() },
    v2ray: cfg.v2ray,
    downloads: cfg.downloads,
    history: { enabled: cfg.history.enabled, count: history.count() },
    permPolicy: cfg.permPolicy,
    suggest: cfg.suggest,
    bookmarkBar: cfg.bookmarkBar,
    showNetBtn: cfg.showNetBtn !== false,
    blocker: { enabled: cfg.blocker.enabled }
  };
});
ipcMain.handle('s:save', async (e, data) => {
  if (!fromSettings(e) || !data || typeof data !== 'object') return false;
  if (['dark', 'light', 'system'].includes(data.theme)) cfg.theme = data.theme;
  if (typeof data.mediaKeys === 'boolean') {
    cfg.mediaKeys = data.mediaKeys;
    registerMediaKeys();
  }
  if (['right', 'bottom', 'left', 'undocked'].includes(data.devDock) && data.devDock !== cfg.devDock) setDevDock(data.devDock);
  if (['compact', 'normal', 'comfortable'].includes(data.tabDensity)) cfg.tabDensity = data.tabDensity;
  if (['follow', 'fa', 'en'].includes(data.contextMenuLang)) cfg.contextMenuLang = data.contextMenuLang;
  if (['fa', 'en', 'ar', 'tr', 'ru', 'de', 'fr', 'es'].includes(data.translateTo)) cfg.translateTo = data.translateTo;
  if (['default', 'day'].includes(data.settingsColor)) cfg.settingsColor = data.settingsColor;
  let accentChanged = false;
  if (['default', 'custom', ...Object.keys(ACCENT_PRESETS)].includes(data.accent)) {
    cfg.accent = data.accent;
    accentChanged = true;
  }
  if (/^#[0-9a-f]{6}$/i.test(String(data.accentCustom || ''))) {
    cfg.accentCustom = String(data.accentCustom).toLowerCase();
    accentChanged = true;
  }
  if (['fa', 'en'].includes(data.language) && data.language !== cfg.language) {
    cfg.language = data.language;
    uiLang = data.language;
    setTimeout(applyLanguage, 50); // after this reply has been sent
  }
  if (data.general && typeof data.general === 'object') {
    const g = data.general;
    if (['restore', 'newtab'].includes(g.startup)) cfg.startup = g.startup;
    if (['genuine', 'chrome-header', 'chrome-ua'].includes(g.identity)) cfg.identity = g.identity;
    if (['inapp', 'chrome'].includes(g.googleLogin)) cfg.googleLogin = g.googleLogin;
    if (['off', 'internal', 'all'].includes(g.typeToSearch)) cfg.typeToSearch = g.typeToSearch;
    if (typeof g.dateConvert === 'boolean') cfg.dateConvert = g.dateConvert;
  }
  if (data.instaDl && typeof data.instaDl === 'object') {
    const d = data.instaDl;
    const bot = String(d.bot || '').trim().replace(/^https?:\/\/t\.me\//i, '').replace(/^@/, '');
    cfg.instaDl = {
      enabled: d.enabled !== false,
      mode: d.mode === 'bot' ? 'bot' : 'auto',
      bot: /^[A-Za-z0-9_]{4,64}$/.test(bot) ? bot : DEFAULTS.instaDl.bot,
      open: d.open === 'web' ? 'web' : 'app'
    };
  }
  if (data.pinDl && typeof data.pinDl === 'object') {
    const d = data.pinDl;
    const bot = String(d.bot || '').trim().replace(/^https?:\/\/t\.me\//i, '').replace(/^@/, '');
    cfg.pinDl = {
      enabled: d.enabled !== false,
      mode: d.mode === 'bot' ? 'bot' : 'auto',
      bot: /^[A-Za-z0-9_]{4,64}$/.test(bot) ? bot : DEFAULTS.pinDl.bot
    };
  }
  if (data.popup && typeof data.popup === 'object') {
    cfg.popup = { width: clampInt(data.popup.width, 320, 4000, 520), height: clampInt(data.popup.height, 240, 3000, 760) };
  }
  if (data.v2ray && typeof data.v2ray === 'object') {
    cfg.v2ray = { path: String(data.v2ray.path || '').trim().slice(0, 600), autostart: !!data.v2ray.autostart };
  }
  if (data.downloads && typeof data.downloads === 'object') {
    cfg.downloads = { dir: String(data.downloads.dir || '').trim().slice(0, 600), ask: !!data.downloads.ask };
  }
  if (data.history && typeof data.history === 'object') cfg.history.enabled = !!data.history.enabled;
  if (typeof data.bookmarkBar === 'boolean') {
    cfg.bookmarkBar = data.bookmarkBar;
    layout();
  }
  if (typeof data.showNetBtn === 'boolean') cfg.showNetBtn = data.showNetBtn;
  if (data.blocker && typeof data.blocker === 'object') cfg.blocker.enabled = !!data.blocker.enabled;
  if (data.suggest && typeof data.suggest === 'object') {
    cfg.suggest = { history: !!data.suggest.history, google: !!data.suggest.google };
  }
  if (data.permPolicy && typeof data.permPolicy === 'object') {
    for (const k of permissions.KINDS) {
      if (['ask', 'block', 'allow'].includes(data.permPolicy[k])) cfg.permPolicy[k] = data.permPolicy[k];
    }
  }
  const proxyChanged = !!(data.proxy && typeof data.proxy === 'object');
  if (proxyChanged) {
    const p = data.proxy;
    const port = parseInt(p.port, 10);
    const activeOk = p.active === 'v2rayn' || p.active === 'system' || cfg.upstreams.some((u) => u.id === p.active);
    cfg.proxy = {
      mode: ['rules', 'all-proxy', 'all-direct'].includes(p.mode) ? p.mode : 'rules',
      type: p.type === 'http' ? 'http' : 'socks5',
      active: activeOk ? p.active : cfg.proxy.active,
      host: /^[\w.\-]+$/.test(String(p.host || '')) ? String(p.host) : DEFAULT_PROXY.host,
      port: port > 0 && port < 65536 ? port : DEFAULT_PROXY.port,
      fallback: p.fallback === 'proxy' ? 'proxy' : 'direct',
      proxySites: proxyLib.cleanList(p.proxySites),
      directSites: proxyLib.cleanList(p.directSites)
    };
  }
  writeCfg();
  applyTheme();
  if (accentChanged) repaintAccent();
  if (proxyChanged) await applyProxy();
  broadcast();
  return true;
});
// v42: updates: the About page shows the state and has a "check now" button
function broadcastUpdate() {
  for (const wc of allWebContents.getAllWebContents()) {
    try {
      if (!wc.isDestroyed() && /settings\.html/.test(wc.getURL())) wc.send('upd:state', updater.getState());
    } catch { /* closed */ }
  }
}
ipcMain.handle('upd:state', (e) => (fromSettings(e) ? updater.getState() : null));
ipcMain.handle('upd:check', (e) => {
  if (!fromSettings(e)) return null;
  updater.check(true);
  return updater.getState();
});
ipcMain.handle('s:about', (e) => {
  if (!fromSettings(e)) return null;
  let info = {};
  try {
    info = JSON.parse(fs.readFileSync(path.join(__dirname, 'buildinfo.json'), 'utf8'));
  } catch {
    /* no build info file */
  }
  return {
    version: String(app.getVersion()).replace(/(\.0)+$/, ''), // 11.0.0 -> 11
    buildDate: String(info.buildDate || ''),
    chrome: process.versions.chrome,
    electron: process.versions.electron
  };
});
ipcMain.handle('s:test', (e, host, port) => {
  if (!fromSettings(e)) return false;
  return new Promise((resolve) => {
    const sock = net.connect({ host: String(host), port: parseInt(port, 10), timeout: 1500 });
    sock.once('connect', () => { sock.destroy(); resolve(true); });
    sock.once('timeout', () => { sock.destroy(); resolve(false); });
    sock.once('error', () => resolve(false));
  });
});

// ---- V2rayN launcher
ipcMain.handle('v2:pick', async (e) => {
  if (!fromSettings(e)) return null;
  const r = await dialog.showOpenDialog(win, {
    title: 'انتخاب فایل v2rayN.exe',
    properties: ['openFile'],
    filters: [{ name: 'Programs', extensions: ['exe', 'bat', 'cmd', 'lnk'] }, { name: 'All', extensions: ['*'] }]
  });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});
ipcMain.handle('v2:run', async (e) => {
  if (!fromSettings(e)) return null;
  const r = await v2ray.ensure(cfg.v2ray.path);
  if (!r.ok) return r;
  const portOpen = await v2ray.waitPort(cfg.proxy.host, cfg.proxy.port, r.started ? 20000 : 2000);
  return { ok: true, started: r.started, portOpen };
});

// ---- session / cookie / storage viewer (per profile)
async function dirSize(dir) {
  let total = 0;
  let entries;
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const en of entries) {
    const p = path.join(dir, en.name);
    try {
      if (en.isDirectory()) total += await dirSize(p);
      else total += (await fs.promises.stat(p)).size;
    } catch {
      /* file vanished */
    }
  }
  return total;
}

ipcMain.handle('d:overview', async (e, profileId) => {
  if (!fromSettings(e)) return null;
  const all = await sesArg(profileId).cookies.get({});
  const map = new Map();
  for (const c of all) {
    const d = cookieDomain(c);
    let g = map.get(d);
    if (!g) map.set(d, (g = { domain: d, count: 0, session: 0, names: [] }));
    g.count++;
    if (c.session) g.session++;
    if (g.names.length < 80) g.names.push(c.name);
  }
  const base = partDir(profileId);
  const sizes = {};
  for (const [key, dir] of [
    ['localStorage', 'Local Storage'],
    ['sessionStorage', 'Session Storage'],
    ['indexedDB', 'IndexedDB'],
    ['serviceWorkers', 'Service Worker'],
    ['cache', 'Cache']
  ]) sizes[key] = await dirSize(path.join(base, dir));
  const sessionCookies = all.filter((c) => c.session).length;
  return {
    total: all.length,
    session: sessionCookies,
    persistent: all.length - sessionCookies,
    domains: [...map.values()].sort((a, b) => b.count - a.count),
    sizes,
    profileDir: base
  };
});
ipcMain.handle('d:deleteDomain', async (e, domain, profileId) => {
  if (!fromSettings(e) || typeof domain !== 'string') return 0;
  const ses = sesArg(profileId);
  let n = 0;
  for (const c of await ses.cookies.get({})) {
    if (cookieDomain(c) !== domain) continue;
    const url = (c.secure ? 'https://' : 'http://') + domain + (c.path || '/');
    try {
      await ses.cookies.remove(url, c.name);
      n++;
    } catch {
      /* ignore */
    }
  }
  return n;
});
ipcMain.handle('d:clear', async (e, kind, profileId) => {
  if (!fromSettings(e)) return false;
  const ses = sesArg(profileId);
  if (kind === 'cookies') await ses.clearStorageData({ storages: ['cookies'] });
  else if (kind === 'cache') await ses.clearCache();
  else if (kind === 'storage')
    await ses.clearStorageData({
      storages: ['localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage', 'filesystem']
    });
  else return false;
  return true;
});

// ---- profiles (settings page)
const cleanStartUrls = (v) =>
  (Array.isArray(v) ? v : String(v || '').split(/\r?\n/))
    .map((x) => normalizeAppUrl(String(x || '').trim()))
    .filter((x) => /^https?:\/\/[^\s]+$/i.test(x))
    .slice(0, 8);

// a Space picture is one of the built-in avatars, or a small picture the user chose (PNG data URL, made by ap:pickIcon)
const CUSTOM_AVATAR_RE = /^data:image\/png;base64,[A-Za-z0-9+\/=]{20,90000}$/;
const avatarOk = (a) => AVATARS.includes(a) || CUSTOM_AVATAR_RE.test(String(a || ''));

async function addProfile(name, avatar, startUrls) {
  const p = {
    id: 'p' + hex(4),
    sk: spaceKeys.newSk(), // v91.9: never reused, so a deleted Space's key can not come back
    name: cleanName(name, 'پروفایل ' + (cfg.profiles.length + 1)),
    avatar: avatarOk(avatar) ? avatar : AVATARS[cfg.profiles.length % AVATARS.length],
    startUrls: cleanStartUrls(startUrls),
    fkey: FKEYS.find((k) => k !== cfg.generalFkey && !cfg.profiles.some((x) => x.fkey === k)) || ''
  };
  cfg.profiles.push(p);
  writeCfg();
  await ensureSession(p.id);
  return p;
}
const tabsUsing = (profileId) => [...tabs.values()].filter((t) => t.profile === profileId).length;

ipcMain.handle('pf:list', (e) => {
  if (!fromSettings(e)) return null;
  return {
    profiles: cfg.profiles.map((p) => ({ ...p, tabs: tabsUsing(p.id) })),
    sites: cfg.profileSites,
    avatars: AVATARS,
    generalFkey: cfg.generalFkey,
    fkeys: FKEYS
  };
});
// give a function key to the general space (id 'general') or to a profile; the old owner of that key loses it
function setFkey(id, key) {
  key = FKEYS.includes(key) ? key : '';
  if (key) {
    if (cfg.generalFkey === key) cfg.generalFkey = '';
    for (const p of cfg.profiles) if (p.fkey === key) p.fkey = '';
  }
  if (id === 'general') cfg.generalFkey = key;
  else {
    const p = profileById(id);
    if (p) p.fkey = key;
  }
  writeCfg();
  buildMenu();
  broadcast();
}
ipcMain.handle('pf:saveProfile', async (e, d) => {
  if (!fromSettings(e) || !d) return null;
  if (d.id === 'general') {
    if (d.fkey !== undefined) setFkey('general', d.fkey);
    return { id: 'general', fkey: cfg.generalFkey };
  }
  const existing = profileById(d.id);
  if (existing) {
    existing.name = cleanName(d.name, existing.name);
    if (avatarOk(d.avatar)) existing.avatar = d.avatar;
    if (d.startUrls !== undefined) existing.startUrls = cleanStartUrls(d.startUrls);
    if (d.fkey !== undefined) setFkey(existing.id, d.fkey);
    writeCfg();
    broadcast();
    return existing;
  }
  const np = await addProfile(d.name, d.avatar, d.startUrls);
  buildMenu();
  broadcast();
  return np;
});
ipcMain.handle('pf:deleteProfile', async (e, id) => {
  if (!fromSettings(e) || !profileById(id)) return { ok: false, error: 'پروفایل پیدا نشد' };
  if (tabsUsing(id)) return { ok: false, error: 'در این فضا تب باز است؛ اول تب‌ها را ببند (یا از منوی راست‌کلیک فضا حذفش کن)' };
  return deleteProfileData(id);
});
async function deleteProfileData(id) {
  const gone = profileById(id);
  if (gone) cfg.deletedSpaces = spaceKeys.mergeDeleted(cfg.deletedSpaces, [{ sk: spaceKeys.skOf(gone), t: Date.now() }]); // v91.9: synced, so the other computers delete it too
  const ses = sessionOf(id);
  try {
    await ses.clearStorageData();
    await ses.clearCache();
  } catch {
    /* ignore */
  }
  prepared.delete(ses);
  cfg.profiles = cfg.profiles.filter((p) => p.id !== id);
  for (const r of cfg.profileSites) {
    r.profiles = r.profiles.filter((x) => x !== id);
    if (r.last === id) r.last = null;
  }
  lastTabOf.delete(id);
  cfg.bookmarks = cfg.bookmarks.filter((i) => bm.spaceOf(i) !== id);
  if (cfg.bookmarkShared === id) cfg.bookmarkShared = 'general';
  setTimeout(() => buildMenu(), 0); // its function key is free again
  try {
    pwlib.removeSpace(id);
  } catch {
    /* locked: the logins of this Space stay in the file, unused */
  }
  writeCfg();
  broadcast();
  return { ok: true };
}
ipcMain.handle('pf:saveSite', (e, d) => {
  if (!fromSettings(e) || !d) return null;
  const domain = proxyLib.normPattern(d.domain);
  if (!domain || !/^[a-z0-9.\-]+$/.test(domain)) return null;
  let r = cfg.profileSites.find((x) => x.domain === domain);
  if (!r) cfg.profileSites.push((r = { domain, mode: 'ask', profiles: [], last: null }));
  if (d.mode === 'ask' || d.mode === 'last') r.mode = d.mode;
  if (Array.isArray(d.profiles)) r.profiles = [...new Set(d.profiles)].filter((id) => profileById(id));
  if (r.last && !r.profiles.includes(r.last)) r.last = null;
  writeCfg();
  return r;
});
ipcMain.handle('pf:deleteSite', (e, domain) => {
  if (!fromSettings(e)) return false;
  cfg.profileSites = cfg.profileSites.filter((x) => x.domain !== domain);
  writeCfg();
  return true;
});
ipcMain.handle('pf:open', (e, domain, profileId) => {
  if (!fromSettings(e) || !profileById(profileId)) return false;
  const r = cfg.profileSites.find((x) => x.domain === domain);
  if (!r) return false;
  r.last = profileId;
  writeCfg();
  createTab('https://' + domain, true, { profile: profileId, direct: true });
  return true;
});

// ---- profile picker page (shown in the tab before a profile site opens)
const fromPicker = (e) => isPickerUrl(e.sender.getURL());
const httpUrl = (u) => (/^https?:\/\//i.test(String(u)) ? String(u) : null);

ipcMain.handle('pk:info', (e, url) => {
  if (!fromPicker(e)) return null;
  const u = httpUrl(url);
  if (!u) return null;
  const rule = ruleFor(u);
  const inRule = new Set(rule ? rule.profiles : []);
  return {
    url: u,
    host: new URL(u).hostname,
    rule: rule ? { domain: rule.domain, mode: rule.mode, last: rule.last } : null,
    profiles: cfg.profiles.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, inRule: inRule.has(p.id) })),
    avatars: AVATARS
  };
});
ipcMain.handle('pk:create', async (e, d) => {
  if (!fromPicker(e) || !d) return null;
  return addProfile(d.name, d.avatar);
});
ipcMain.handle('pk:choose', (e, url, profileId, remember) => {
  if (!fromPicker(e)) return false;
  const u = httpUrl(url);
  const tab = tabOfWC(e.sender);
  if (!u || !tab) return false;
  const pid = profileById(profileId) ? profileId : null;
  const rule = ruleFor(u);
  if (rule && pid) {
    if (!rule.profiles.includes(pid)) rule.profiles.push(pid);
    rule.last = pid;
    if (remember) rule.mode = 'last';
  }
  writeCfg();
  setImmediate(() => switchTabProfile(tab, pid, u)); // after this reply, because the picker page is about to be replaced
  return true;
});

// ---- built-in local web servers (static folders) and app commands (start.bat / node server.js)
const svView = (s) => ({
  ...s,
  type: s.type === 'command' ? 'command' : 'static',
  running: localServers.isRunning(s.id),
  error: localServers.errorOf(s.id)
});
const svUrl = (s) => `http://${s.host === '0.0.0.0' ? '127.0.0.1' : s.host}:${s.port}/`;

ipcMain.handle('sv:list', async (e) => {
  if (!fromSettings(e)) return [];
  const out = [];
  for (const sv of cfg.servers) {
    const v = svView(sv);
    v.ready = v.running || (v.type === 'command' && sv.port ? await localServers.portOpen(sv.host, sv.port) : false);
    out.push(v);
  }
  return out;
});
ipcMain.handle('sv:save', async (e, d) => {
  if (!fromSettings(e) || !d) return { ok: false, error: 'نامعتبر' };
  const existing = cfg.servers.find((x) => x.id === d.id);
  if (existing && existing.builtin) {
    d = { ...d, type: 'static', root: existing.root, command: '', name: existing.name };
  }
  const type = d.type === 'command' ? 'command' : 'static';
  const host = String(d.host || '127.0.0.1').trim();
  const port = parseInt(d.port, 10);
  const root = String(d.root || '').trim();
  const command = String(d.command || '').trim();
  if (!/^[\w.\-]+$/.test(host)) return { ok: false, error: 'آدرس IP معتبر نیست' };
  if (!(port > 0 && port < 65536)) return { ok: false, error: 'پورت معتبر نیست' };
  if (type === 'command' && (!command || command.length > 500 || /[\r\n]/.test(command))) {
    return { ok: false, error: 'دستور اجرا معتبر نیست (مثلاً start.bat یا node server.js)' };
  }
  try {
    if (!fs.statSync(root).isDirectory()) throw new Error();
  } catch {
    return { ok: false, error: type === 'command' ? 'پوشهٔ برنامه پیدا نشد' : 'پوشهٔ سایت پیدا نشد' };
  }
  let sv = cfg.servers.find((x) => x.id === d.id);
  if (cfg.servers.some((x) => x !== sv && x.port === port && x.host === host)) {
    return { ok: false, error: 'این آدرس و پورت برای سرور دیگری تعریف شده' };
  }
  if (!sv) cfg.servers.push((sv = { id: 'sv' + hex(4) }));
  const wasRunning = localServers.isRunning(sv.id);
  if (wasRunning) await localServers.stop(sv.id);
  Object.assign(sv, { type, name: cleanName(d.name, 'سرور'), host, port, root, command: type === 'command' ? command : '', autostart: !!d.autostart });
  writeCfg();
  if (wasRunning) await localServers.start(sv);
  return { ok: true, server: svView(sv) };
});
ipcMain.handle('sv:toggle', async (e, id, on) => {
  const sv = cfg.servers.find((x) => x.id === id);
  if (!fromSettings(e) || !sv) return null;
  if (on) await localServers.start(sv);
  else await localServers.stop(id);
  return svView(sv);
});
ipcMain.handle('sv:openFolder', (e, id) => {
  const sv = cfg.servers.find((x) => x.id === id);
  if (!fromSettings(e) || !sv || !sv.root) return false;
  shell.openPath(sv.builtin && sv.overlay ? sv.overlay : sv.root);
  return true;
});
ipcMain.handle('sv:delete', async (e, id) => {
  if (!fromSettings(e)) return false;
  const target = cfg.servers.find((x) => x.id === id);
  if (target && target.builtin) return false; // built-in apps can be stopped but not removed
  await localServers.stop(id);
  cfg.servers = cfg.servers.filter((x) => x.id !== id);
  writeCfg();
  return true;
});
ipcMain.handle('sv:log', (e, id) => (fromSettings(e) ? localServers.logOf(id) : ''));
ipcMain.handle('sv:pickFolder', async (e) => {
  if (!fromSettings(e)) return null;
  const r = await dialog.showOpenDialog(win, { title: 'انتخاب پوشه', properties: ['openDirectory'] });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});
ipcMain.handle('sv:open', async (e, id) => {
  const sv = cfg.servers.find((x) => x.id === id);
  if (!fromSettings(e) || !sv) return false;
  if (!localServers.isRunning(id)) {
    await localServers.start(sv);
    if (sv.type === 'command') await v2ray.waitPort(sv.host === '0.0.0.0' ? '127.0.0.1' : sv.host, sv.port, 12000);
  }
  createTab(svUrl(sv), true, { direct: true });
  return true;
});

// ---- v17: the apps in the top bar (Settings > Apps): show / hide, popup, add a page or a local folder
const appView = (a) => {
  const sv = cfg.servers.find((s) => s.appId === a.id);
  return {
    id: a.id, name: a.name, url: a.url, icon: a.icon || '', mini: !!a.mini, size: a.size === 'large' ? 'large' : 'normal',
    hidden: appHidden(a), toggle: TOGGLE_APPS.includes(a.id), notify: !!a.notify, pinned: !!a.pinned, kind: sv ? 'local' : 'page', folder: sv ? sv.root : '', fixed: isBuiltinApp(a) || !!a.private, player: isBuiltinApp(a), builtinId: isBuiltinApp(a) ? a.id : '', private: !!a.private
  };
};
const goodIcon = (s) => typeof s === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length < 120000;
const freeAppPort = () => {
  for (let p = 8200; p < 8400; p++) if (!cfg.servers.some((s) => s.port === p)) return p;
  return 0;
};
ipcMain.handle('ap:list', (e) => (fromSettings(e) ? { apps: cfg.topApps.map(appView), edition: EDITION } : null));
ipcMain.handle('ap:pickIcon', async (e) => {
  if (!fromSettings(e)) return null;
  const r = await dialog.showOpenDialog(win, { title: 'عکس آیکن', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'ico', 'bmp'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  try {
    const img = nativeImage.createFromPath(r.filePaths[0]);
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize();
    const side = Math.min(width, height);
    return img.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side }).resize({ width: 64, height: 64, quality: 'best' }).toDataURL();
  } catch {
    return null;
  }
});
ipcMain.handle('ap:save', async (e, d) => {
  if (!fromSettings(e) || !d) return { ok: false, error: 'نامعتبر' };
  let a = cfg.topApps.find((x) => x.id === d.id);
  const fixedName = !!a && (isBuiltinApp(a) || !!a.private); // v28: built-in apps keep their title
  const name = fixedName ? a.name : cleanName(d.name, a ? a.name : '');
  if (!name) return { ok: false, error: 'یک نام بنویس' };
  if (!a) {
    // a new app: a web page, or a local folder that the built-in server shows
    const id = 'a' + hex(4);
    let url = '';
    if (d.kind === 'local' && d.folder) {
      try {
        if (!fs.statSync(String(d.folder)).isDirectory()) throw new Error();
      } catch {
        return { ok: false, error: 'پوشه پیدا نشد' };
      }
      const port = freeAppPort();
      if (!port) return { ok: false, error: 'پورت آزاد پیدا نشد' };
      const sv = { id: 'sv-app-' + id, appId: id, type: 'static', name, host: '127.0.0.1', port, root: String(d.folder), command: '', autostart: true };
      cfg.servers.push(sv);
      await localServers.start(sv);
      url = svUrl(sv);
    } else {
      url = normalizeAppUrl(String(d.url || '').trim());
      if (!/^https?:\/\/[^\s/]+/i.test(url)) return { ok: false, error: 'آدرس معتبر نیست (مثلاً https://example.com یا 127.0.0.1:3000)' };
    }
    a = { id, name, url };
    cfg.topApps.push(a);
  } else {
    a.name = name;
    if (!isBuiltinApp(a) && !a.private && typeof d.url === 'string' && d.url.trim() && !cfg.servers.some((s) => s.appId === a.id)) {
      const url = normalizeAppUrl(d.url.trim());
      if (/^https?:\/\/[^\s/]+/i.test(url)) a.url = url;
    }
  }
  if (d.hidden !== undefined && !isBuiltinApp(a)) a.hidden = !!d.hidden; // v26: the player cannot be hidden
  if (isBuiltinApp(a)) {
    a.hidden = false;
    if (TOGGLE_APPS.includes(a.id) && d.hidden !== undefined) {
      // v87: shown / hidden on THIS computer only (the home computer can hide Json Parser, the work one shows it)
      const set = new Set(Array.isArray(cfg.hiddenApps) ? cfg.hiddenApps : []);
      if (d.hidden) set.add(a.id); else set.delete(a.id);
      cfg.hiddenApps = [...set];
    }
  }
  if (a.private) {
    // v26: the author's own apps only have "show in the bar"; they always open as a web page in a tab
    a.mini = false;
    a.size = 'normal';
    a.notify = false;
    a.pinned = false;
  } else {
    if (!isBuiltinApp(a) && d.mini !== undefined) a.mini = !!d.mini;
    if (d.size !== undefined) a.size = d.size === 'large' ? 'large' : 'normal';
    if (d.notify !== undefined) a.notify = !!d.notify;
    if (d.pinned !== undefined) a.pinned = !!d.pinned;
  }
  if (d.clearIcon) a.icon = '';
  else if (goodIcon(d.icon)) a.icon = d.icon;
  writeCfg();
  broadcast();
  return { ok: true, app: appView(a) };
});
ipcMain.handle('ap:delete', async (e, id) => {
  if (!fromSettings(e)) return false;
  const a = cfg.topApps.find((x) => x.id === id);
  if (!a || isBuiltinApp(a)) return false; // the player and the Downloader are part of the browser
  closeMini(a);
  const t = appTabOf(a);
  if (t) closeTab(t.id);
  const sv = cfg.servers.find((s) => s.appId === id);
  if (sv) {
    await localServers.stop(sv.id);
    cfg.servers = cfg.servers.filter((s) => s !== sv);
  }
  cfg.topApps = cfg.topApps.filter((x) => x !== a);
  writeCfg();
  broadcast();
  return true;
});
ipcMain.handle('ap:move', (e, id, dir) => {
  if (!fromSettings(e)) return false;
  const i = cfg.topApps.findIndex((x) => x.id === id);
  const j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= cfg.topApps.length) return false;
  [cfg.topApps[i], cfg.topApps[j]] = [cfg.topApps[j], cfg.topApps[i]];
  writeCfg();
  broadcast();
  return true;
});

// ---- proxy servers (company proxy, or any proxy with / without username and password)
const upView = (u) => ({ id: u.id, name: u.name, type: u.type, host: u.host, port: u.port, user: u.user || '', hasPass: !!u.passEnc });

ipcMain.handle('up:list', (e) => {
  if (!fromSettings(e)) return null;
  return { active: cfg.proxy.active, servers: cfg.upstreams.map(upView) };
});
ipcMain.handle('up:save', async (e, d) => {
  if (!fromSettings(e) || !d) return { ok: false, error: 'نامعتبر' };
  const host = String(d.host || '').trim();
  const port = parseInt(d.port, 10);
  if (!/^[\w.\-]+$/.test(host)) return { ok: false, error: 'آدرس سرور معتبر نیست' };
  if (!(port > 0 && port < 65536)) return { ok: false, error: 'پورت معتبر نیست' };
  let u = cfg.upstreams.find((x) => x.id === d.id);
  if (!u) cfg.upstreams.push((u = { id: 'up' + hex(4) }));
  Object.assign(u, {
    name: cleanName(d.name, host),
    type: ['http', 'https', 'socks5'].includes(d.type) ? d.type : 'http',
    host,
    port,
    user: String(d.user || '').trim().slice(0, 200)
  });
  if (d.password) {
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'ذخیرهٔ امن رمز روی این سیستم ممکن نیست' };
    u.passEnc = safeStorage.encryptString(String(d.password)).toString('base64');
  }
  if (!u.user) delete u.passEnc;
  writeCfg();
  if (cfg.proxy.active === u.id) await applyProxy();
  broadcast();
  return { ok: true, server: upView(u) };
});
ipcMain.handle('up:delete', async (e, id) => {
  if (!fromSettings(e)) return false;
  cfg.upstreams = cfg.upstreams.filter((x) => x.id !== id);
  if (cfg.proxy.active === id) {
    cfg.proxy.active = 'v2rayn';
    await applyProxy();
  }
  writeCfg();
  broadcast();
  return true;
});
ipcMain.handle('up:setActive', async (e, id) => {
  if (!fromSettings(e)) return false;
  if (id !== 'v2rayn' && id !== 'system' && !cfg.upstreams.some((x) => x.id === id)) return false;
  cfg.proxy.active = id;
  writeCfg();
  await applyProxy();
  broadcast();
  return true;
});

// proxy password prompt (HTTP / HTTPS proxies): answer it with the saved credentials
const authTries = new Map();
app.on('login', (event, _wc, _request, authInfo, callback) => {
  if (!authInfo.isProxy) return;
  const u = activeUpstream();
  if (!u || !u.user || authInfo.host !== u.host || authInfo.port !== u.port) return;
  const n = (authTries.get(u.id) || 0) + 1;
  authTries.set(u.id, n);
  setTimeout(() => authTries.delete(u.id), 60000);
  event.preventDefault();
  if (n > 4) return callback(); // wrong password: stop retrying
  callback(u.user, upSecret(u));
});

ipcMain.handle('pg:open', (e, name) => {
  if (!fromSettings(e)) return false;
  if (name === 'history') openLocalPage(HISTORY, HISTORY_ALIAS);
  else if (name === 'downloads') hdlOpenApp();
  else if (name === 'bookmarks') openLocalPage(BOOKMARKS, BOOKMARKS_ALIAS);
  else if (name === 'settings-data') openSettingsAt('#data');
  else return false;
  return true;
});

// ---- site permissions
ipcMain.handle('pm:list', (e) => {
  if (!fromSettings(e)) return null;
  return cfg.permissions.map((p) => ({ ...p, profileName: profileById(p.profile) ? profileById(p.profile).name : '', label: permissions.LABEL[p.kind] || p.kind }));
});
ipcMain.handle('pm:delete', (e, entry) => {
  if (!fromSettings(e) || !entry) return false;
  cfg.permissions = cfg.permissions.filter((p) => !(p.profile === (entry.profile || null) && p.origin === entry.origin && p.kind === entry.kind));
  writeCfg();
  return true;
});
ipcMain.handle('pm:clear', (e) => {
  if (!fromSettings(e)) return false;
  cfg.permissions = [];
  writeCfg();
  return true;
});

// v91.2: export / import of the remembered site answers. A Space id is random on every computer, so the file carries the Space NAME
// ("" = general); on import a name that does not exist here goes to the general Space.
ipcMain.handle('pm:export', async (e) => {
  if (!fromSettings(e)) return null;
  const stamp = new Date().toISOString().slice(0, 10);
  const r = await dialog.showSaveDialog(win, {
    title: 'ذخیرهٔ مجوز سایت‌ها',
    defaultPath: path.join(app.getPath('documents'), `HadiBrowser-permissions-${stamp}.json`),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (r.canceled || !r.filePath) return { canceled: true };
  const payload = {
    app: 'HadiBrowser',
    kind: 'site-permissions',
    version: app.getVersion(),
    date: new Date().toISOString(),
    policy: { ...cfg.permPolicy },
    permissions: cfg.permissions.map((p) => ({ space: profileById(p.profile) ? profileById(p.profile).name : '', origin: p.origin, kind: p.kind, decision: p.decision }))
  };
  try {
    fs.writeFileSync(r.filePath, JSON.stringify(payload, null, 2), 'utf8');
  } catch (err) {
    return { error: String(err.message) };
  }
  return { ok: true, path: r.filePath, count: payload.permissions.length };
});
ipcMain.handle('pm:import', async (e) => {
  if (!fromSettings(e)) return null;
  const r = await dialog.showOpenDialog(win, { title: 'انتخاب فایل مجوز سایت‌ها', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    return { error: 'فایل خوانده نشد' };
  }
  if (!data || typeof data !== 'object' || data.kind !== 'site-permissions' || !Array.isArray(data.permissions)) return { error: 'این فایل مجوز سایت‌ها نیست' };
  let added = 0, updated = 0, general = 0, skipped = 0;
  for (const x of data.permissions.slice(0, 5000)) {
    if (!x || typeof x.origin !== 'string' || !permissions.KINDS.includes(x.kind) || !['allow', 'deny'].includes(x.decision) || !/^(https?:\/\/[^\s/]+|file:\/\/)$/.test(x.origin)) { skipped++; continue; }
    const name = typeof x.space === 'string' ? x.space.trim() : '';
    const prof = name ? cfg.profiles.find((p) => p.name === name) : null;
    if (name && !prof) general++;
    const profile = prof ? prof.id : null;
    const ex = cfg.permissions.find((p) => p.profile === profile && p.origin === x.origin && p.kind === x.kind);
    if (ex) { if (ex.decision !== x.decision) { ex.decision = x.decision; updated++; } } else { cfg.permissions.push({ profile, origin: x.origin, kind: x.kind, decision: x.decision }); added++; }
  }
  if (data.policy && typeof data.policy === 'object') {
    for (const k of permissions.KINDS) if (['ask', 'block', 'allow'].includes(data.policy[k])) cfg.permPolicy[k] = data.policy[k];
  }
  writeCfg();
  return { ok: true, added, updated, general, skipped };
});

// ---- history (history page + settings)
const fromHistory = (e) => isHistoryUrl(e.sender.getURL()) || isSettingsUrl(e.sender.getURL());
const profileBrief = (id) => {
  const p = profileById(id);
  return p ? { id: p.id, name: p.name, avatar: p.avatar } : null;
};

// v88: the computer that made a history row: its name (this computer: marked "me"), or an id that is not in the computers list any more
ipcMain.handle('hs:days', (e, from, to) => {
  if (!fromHistory(e)) return null;
  return history.dayCounts(Number(from) || 0, Number(to) || Date.now());
});
ipcMain.handle('hs:list', (e, q) => {
  if (!fromHistory(e)) return null;
  q = q || {};
  const r = history.list({ q: q.q, profile: q.profile === undefined ? '*' : q.profile, from: Number(q.from) || 0, to: Number(q.to) || 0, limit: 300, offset: parseInt(q.offset, 10) || 0 });
  return {
    total: r.total,
    items: r.items.map((i) => ({ id: i.id, url: i.url, title: i.title, time: i.time, profile: i.profile, profileInfo: profileBrief(i.profile) })),
    profiles: cfg.profiles.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar }))
  };
});
// v91.10: every deletion of history is also written down as a "purge" and travels with the history part (see history.js), so the
// other computers delete the same rows (a visit made after the purge is kept)
const histPs = (profile) => (profile ? (profileById(profile) ? spaceKeys.skOf(profileById(profile)) : undefined) : '');
function notePurge(p) {
  const o = history.cleanPurge(p);
  if (!o) return;
  cfg.historyPurges = history.mergePurges(cfg.historyPurges, [o]);
  writeCfg();
}
ipcMain.handle('hs:delete', (e, id) => {
  if (!fromHistory(e)) return false;
  const row = history.byId(id);
  history.remove(id);
  if (row) notePurge({ t: row.time, from: row.time, url: row.url, ps: histPs(row.profile), pid: row.profile || '' });
  return true;
});
ipcMain.handle('hs:clear', (e, range) => {
  if (!fromHistory(e)) return false;
  const r = ['today', 'week'].includes(range) ? range : 'all';
  const now = Date.now();
  const d = new Date(now);
  history.clear(r);
  notePurge({ t: now, from: r === 'today' ? new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() : r === 'week' ? now - 7 * 86400000 : undefined });
  return history.count();
});
ipcMain.handle('hs:open', (e, url, profile) => {
  if (!fromHistory(e) || !/^https?:\/\//i.test(String(url))) return false;
  createTab(url, true, { profile: profileById(profile) ? profile : null, direct: true });
  return true;
});

// ---- downloads (downloads page + settings)
const fromDownloads = (e) => isDownloadsUrl(e.sender.getURL()) || isSettingsUrl(e.sender.getURL());
ipcMain.handle('dl:list', (e, visible) => {
  if (!fromDownloads(e)) return null;
  if (visible && isDownloadsUrl(e.sender.getURL())) downloads.markSeen(); // the user is looking at the list now
  return downloads.list();
});
ipcMain.handle('dl:cancel', (e, id) => fromDownloads(e) && (downloads.cancel(id), true));
ipcMain.handle('dl:pause', (e, id) => fromDownloads(e) && (downloads.pause(id), true));
ipcMain.handle('dl:resume', (e, id) => fromDownloads(e) && (downloads.resume(id), true));
ipcMain.handle('dl:remove', (e, id) => fromDownloads(e) && (downloads.remove(id), true));
ipcMain.handle('dl:clear', (e) => fromDownloads(e) && (downloads.clearFinished(), true));
ipcMain.handle('dl:open', (e, id) => (fromDownloads(e) ? downloads.open(id) : false));
ipcMain.handle('dl:show', (e, id) => fromDownloads(e) && (downloads.show(id), true));
ipcMain.handle('dl:openDir', (e) => fromDownloads(e) && (downloads.openDir(), true));
ipcMain.handle('dl:pickDir', async (e) => {
  if (!fromSettings(e)) return null;
  const r = await dialog.showOpenDialog(win, { title: 'پوشهٔ دانلودها', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});

// ---- v46: Downloader (built-in app of the browser): fast multi-connection downloads with resume.
// The page lives at hadidl://app/ and talks to this engine; browser downloads of big files are taken over (see downloads.js).
let hdl = null;
const hdlFile = () => path.join(app.getPath('userData'), 'downloader.json');
const DOWNLOADER_RE = /^hadidl:\/\/app\//;
const fromDownloader = (e) => {
  try {
    return DOWNLOADER_RE.test(e.senderFrame ? e.senderFrame.url : e.sender.getURL());
  } catch {
    return false;
  }
};
const hdlDir = () => {
  const d = cfg.downloader.dir;
  if (d) {
    try {
      fs.mkdirSync(d, { recursive: true });
      return d;
    } catch {
      /* fall through */
    }
  }
  return cfg.downloads.dir && fs.existsSync(cfg.downloads.dir) ? cfg.downloads.dir : app.getPath('downloads');
};
// one HTTP request with the cookies / proxy / VPN rules of a space (Electron's own network stack, so it behaves like a tab)
function hdlOpen(url, headers, profile) {
  const ses = sessionOf(profile);
  const em = new EventEmitter();
  let dead = false;
  let cur = url;
  const req = electronNet.request({ url, session: ses, useSessionCookies: true, redirect: 'manual' });
  for (const [k, v] of Object.entries(headers || {})) {
    try {
      req.setHeader(k, v);
    } catch {
      /* a header the network stack does not allow */
    }
  }
  if (!headers || !headers['User-Agent']) {
    try {
      req.setHeader('User-Agent', ses.getUserAgent());
    } catch {
      /* default */
    }
  }
  req.on('redirect', (_status, _method, redirectUrl) => {
    cur = redirectUrl;
    try {
      req.followRedirect();
    } catch (e) {
      if (!dead) em.emit('error', e);
    }
  });
  req.on('login', (authInfo, callback) => {
    const u = authInfo.isProxy ? activeUpstream() : null;
    if (u && u.user && authInfo.host === u.host && authInfo.port === u.port) return callback(u.user, upSecret(u));
    callback();
  });
  req.on('response', (res) => {
    if (dead) return;
    const h = {};
    for (const k of Object.keys(res.headers || {})) {
      const v = res.headers[k];
      h[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
    }
    const w = new EventEmitter();
    w.statusCode = res.statusCode;
    w.headers = h;
    w.url = cur;
    res.on('data', (b) => w.emit('data', b));
    res.on('end', () => w.emit('end'));
    res.on('error', (e) => w.emit('error', e));
    res.on('aborted', () => w.emit('error', new Error('aborted')));
    em.emit('response', w);
  });
  req.on('error', (e) => {
    if (!dead) em.emit('error', e);
  });
  em.abort = () => {
    dead = true;
    try {
      req.abort();
    } catch {
      /* finished */
    }
  };
  em.end = () => {};
  req.end();
  return em;
}
// v88: the Downloader's own jobs + the browser's own downloads (blob: links, a link given back to the browser ...), newest first
const hdlAllJobs = () => [...hdl.list(), ...downloads.jobViews()].sort((a, b) => (b.added || 0) - (a.added || 0));
const nativeId = (id) => (typeof id === 'string' && /^n\d+$/.test(id) ? parseInt(id.slice(1), 10) : 0);
const hdlBypass = new Map(); // url -> until: a link the Downloader could not open goes back to the browser's own download once
let hdlTimer = null;
function hdlChanged() {
  if (hdlTimer) return;
  hdlTimer = setTimeout(() => {
    hdlTimer = null;
    if (!hdl) return;
    const data = hdlAllJobs();
    for (const wc of allWebContents.getAllWebContents()) {
      try {
        if (!wc.isDestroyed() && DOWNLOADER_RE.test(wc.getURL())) wc.send('hdl:update', data);
      } catch {
        /* closed */
      }
    }
    onDownloadsChange();
  }, 300);
}
function hdlOpenApp() {
  const a = cfg.topApps.find((x) => x.id === 'downloader');
  if (a) showMini(a, null);
}
function hdlStart() {
  hdl = new HdlEngine({
    open: hdlOpen,
    defaultDir: hdlDir,
    settings: () => cfg.downloader,
    load: () => {
      try {
        const j = JSON.parse(vault.readText(hdlFile()).text);
        return Array.isArray(j) ? j : [];
      } catch {
        return [];
      }
    },
    save: (jobs) => {
      try {
        vault.writeText(hdlFile(), JSON.stringify(jobs));
      } catch {
        /* ignore */
      }
    },
    onChange: hdlChanged,
    onDone: (j) => {
      try {
        const n = new Notification({ title: 'Downloader', body: path.basename(j.path) + ' ✓' });
        n.on('click', () => hdlOpenApp());
        n.show();
      } catch {
        /* notifications off */
      }
    },
    onFallback: (j) => {
      hdlBypass.set(j.url, Date.now() + 30000);
      try {
        sessionOf(j.profile).downloadURL(j.url);
        return true;
      } catch {
        return false;
      }
    }
  });
}
// called by downloads.js for every download the browser starts: true = the Downloader took it
function hdlTakeOver(o) {
  const d = cfg.downloader;
  if (!hdl || !/^https?:\/\//i.test(o.url)) return false; // v87: every http(s) download of the browser is done by the Downloader
  const until = hdlBypass.get(o.url);
  if (until) {
    hdlBypass.delete(o.url);
    if (until > Date.now()) return false;
  }
  let host = '';
  try {
    host = new URL(o.url).hostname.toLowerCase();
  } catch {
    return false;
  }
  if ((d.excludeSites || []).some((x) => host === x || host.endsWith('.' + x))) return false;
  hdl.add({ url: o.url, name: o.name, referer: o.referer, profile: o.profile || null, ua: sessionOf(o.profile || null).getUserAgent(), fromBrowser: true });
  if (d.autoOpen) hdlOpenApp();
  return true;
}
// ---- v47: tray icon while downloading, and downloads that go on in the background when the window is closed
let tray = null;
let bgMode = false; // the window was closed while downloads run: the app stays alive (tray icon) until they are finished
let forceQuit = false;
const activeDownloads = () => (hdl ? hdl.busyCount() : 0) + downloads.activeCount();
// 0..1 over every running Downloader file (unknown sizes count as a little), -1 = nothing running
function hdlProgress() {
  if (!hdl) return -1;
  let got = 0;
  let total = 0;
  let n = 0;
  for (const j of hdl.jobs) {
    if (j.state !== 'downloading' && j.state !== 'probing' && j.state !== 'queued') continue;
    n++;
    if (j.size > 0) {
      total += j.size;
      got += hdl.received(j);
    }
  }
  if (!n) return -1;
  return total > 0 ? Math.max(0.02, Math.min(1, got / total)) : 0.02;
}
function trayMenu() {
  return Menu.buildFromTemplate([
    { label: T('نمایش HadiBrowser'), click: () => showFromBackground() },
    { label: T('باز کردن Downloader'), click: () => { showFromBackground(); hdlOpenApp(); } },
    { type: 'separator' },
    { label: T('توقف همهٔ دانلودها'), click: () => { if (hdl) for (const j of hdl.jobs) hdl.pause(j.id); } },
    { label: T('خروج کامل (دانلودها متوقف می‌شوند)'), click: () => { forceQuit = true; app.quit(); } }
  ]);
}
function trayUpdate() {
  const n = activeDownloads();
  if (n === 0 && !bgMode) {
    if (tray) {
      tray.destroy();
      tray = null;
    }
    return;
  }
  if (!tray) {
    try {
      tray = new Tray(path.join(__dirname, 'icon.ico'));
    } catch {
      tray = null;
      return;
    }
    tray.on('click', () => showFromBackground());
    tray.setContextMenu(trayMenu());
  }
  const p = hdlProgress();
  let sp = 0;
  if (hdl) for (const j of hdl.jobs) if (j.state === 'downloading') sp += j.speed || 0;
  const mb = sp / 1048576;
  const txt = 'HadiBrowser — ' + n + ' ' + T('دانلود') + (p >= 0 ? ' · ' + Math.round(p * 100) + '%' : '') + (sp > 1 ? ' · ' + (mb >= 1 ? mb.toFixed(1) + ' MB/s' : Math.round(sp / 1024) + ' KB/s') : '');
  try {
    tray.setToolTip(txt.slice(0, 120));
  } catch {
    /* gone */
  }
}
function showFromBackground() {
  bgMode = false;
  if (win && !win.isDestroyed()) {
    win.show();
    if (win.isMinimized()) win.restore();
    win.focus();
  }
  trayUpdate();
}
const PAUSE_MEDIA_JS = "document.querySelectorAll('video,audio').forEach(function(m){try{m.pause()}catch(e){}})";
// v88: closing the window while something downloads: tell the user first (keep going in the background / stop and close / stay)
let closeAsking = false;
async function askCloseWithDownloads() {
  if (closeAsking || !win || win.isDestroyed()) return;
  closeAsking = true;
  try {
    const n = activeDownloads();
    const r = await dialog.showMessageBox(win, {
      type: 'warning', title: 'HadiBrowser', noLink: true, defaultId: 0, cancelId: 2,
      message: T(n === 1 ? 'یک دانلود فعال داری' : 'دانلودهای فعال داری') + (n > 1 ? ' (' + n + ')' : ''),
      detail: T('اگر مرورگر را کامل ببندی دانلودها متوقف می‌شوند.'),
      buttons: [T('ادامهٔ دانلود در پس‌زمینه'), T('بستن و توقف دانلودها'), T('انصراف')]
    });
    if (!win || win.isDestroyed()) return;
    if (r.response === 0) goBackground();
    else if (r.response === 1) {
      forceQuit = true;
      win.close();
    }
  } finally {
    closeAsking = false;
  }
}
// the user closed the window while something is downloading: hide everything, keep downloading, show the tray icon
function goBackground() {
  if (!win || win.isDestroyed()) return;
  bgMode = true;
  saveSession();
  flushAll();
  for (const t of tabs.values()) {
    try {
      t.view.webContents.executeJavaScript(PAUSE_MEDIA_JS).catch(() => {});
    } catch {
      /* closing */
    }
  }
  for (const m of minis.values()) {
    try {
      if (m.visible) hideMini(m);
      const u = m.view.webContents.getURL();
      if (!DOWNLOADER_RE.test(u)) m.view.webContents.executeJavaScript(PAUSE_MEDIA_JS).catch(() => {});
    } catch {
      /* closing */
    }
  }
  win.hide();
  trayUpdate();
  try {
    new Notification({ title: 'HadiBrowser', body: T('دانلودها در پس‌زمینه ادامه دارد. آیکن کنار ساعت را ببین.') }).show();
  } catch {
    /* notifications off */
  }
}
// everything finished while the window was closed: the app closes itself
function bgCheck() {
  if (!bgMode || activeDownloads() > 0) return;
  bgMode = false;
  try {
    new Notification({ title: 'HadiBrowser', body: T('دانلودها تمام شد') }).show();
  } catch {
    /* notifications off */
  }
  setTimeout(() => app.quit(), 1500);
}
const onDownloadsChange = () => {
  broadcast();
  trayUpdate();
  bgCheck();
  if (win && !win.isDestroyed() && win.isVisible()) {
    const p = hdlProgress();
    try {
      win.setProgressBar(p); // the taskbar button shows the same progress
    } catch {
      /* ignore */
    }
  }
};

// right-click > "Download with Downloader": the link / picture / video of a page goes to the Downloader with that tab's cookies and space
function hdlAddFromTab(tab, url) {
  if (!hdl || !/^https?:\/\//i.test(String(url || ''))) return;
  let ref = '';
  try {
    ref = tab.view.webContents.getURL();
  } catch {
    /* none */
  }
  const profile = tab.profile || null;
  hdl.add({ url: String(url), referer: ref, profile, ua: sessionOf(profile).getUserAgent(), fromBrowser: true });
  if (cfg.downloader.autoOpen) hdlOpenApp();
}
const hdlGuard = (e) => fromDownloader(e) && !!hdl;
ipcMain.handle('hdl:list', (e) => (hdlGuard(e) ? { jobs: hdlAllJobs(), settings: { ...cfg.downloader, askNative: !!cfg.downloads.ask }, dir: hdlDir() } : null));
ipcMain.handle('hdl:add', (e, o) => {
  if (!hdlGuard(e) || !o) return { ok: false };
  const urls = (Array.isArray(o.urls) ? o.urls : []).map((u) => String(u || '').trim()).filter(Boolean);
  const good = urls.filter((u) => /^https?:\/\/[^\s/]+/i.test(u));
  const dir = typeof o.dir === 'string' && o.dir.trim() ? o.dir.trim() : '';
  for (const u of good) {
    hdl.add({ url: u, name: good.length === 1 ? String(o.name || '').trim() : '', dir, conns: parseInt(o.conns, 10) || 0, profile: null, ua: sessionOf(null).getUserAgent() });
  }
  return { ok: good.length > 0, added: good.length, bad: urls.length - good.length };
});
ipcMain.handle('hdl:pause', (e, id) => {
  if (!hdlGuard(e)) return;
  if (nativeId(id)) downloads.pause(nativeId(id));
  else hdl.pause(id);
});
ipcMain.handle('hdl:resume', (e, id) => {
  if (!hdlGuard(e)) return;
  const n = nativeId(id);
  if (!n) return hdl.resume(id);
  const r = downloads.find(n);
  if (!r) return;
  if (r.state === 'paused') return downloads.resume(n);
  // a cancelled / broken browser download of a normal link is tried again by the Downloader
  if (['cancelled', 'interrupted'].includes(r.state) && /^https?:\/\//i.test(r.url)) {
    downloads.remove(n);
    hdl.add({ url: r.url, name: r.filename, profile: r.profile || null, ua: sessionOf(r.profile || null).getUserAgent(), fromBrowser: true });
  } else downloads.resume(n);
});
ipcMain.handle('hdl:remove', (e, id, delFile) => {
  if (!hdlGuard(e)) return;
  if (nativeId(id)) downloads.remove(nativeId(id), !!delFile);
  else hdl.remove(id, !!delFile);
});
ipcMain.handle('hdl:clear', (e) => {
  if (!hdlGuard(e)) return;
  downloads.clearFinished();
  hdl.clearFinished();
});
ipcMain.handle('hdl:open', (e, id) => {
  if (!hdlGuard(e)) return false;
  if (nativeId(id)) return downloads.open(nativeId(id));
  const j = hdl.find(id);
  if (!j || j.state !== 'completed' || !j.path || !fs.existsSync(j.path)) return false;
  shell.openPath(j.path);
  return true;
});
ipcMain.handle('hdl:show', (e, id) => {
  if (!hdlGuard(e)) return false;
  if (nativeId(id)) {
    const r = downloads.find(nativeId(id));
    if (r && r.path && fs.existsSync(r.path)) shell.showItemInFolder(r.path);
    else downloads.openDir();
    return true;
  }
  const j = hdl.find(id);
  if (!j) return false;
  const f = j.state === 'completed' ? j.path : j.part || j.path;
  if (f && fs.existsSync(f)) shell.showItemInFolder(f);
  else if (j.dir && fs.existsSync(j.dir)) shell.openPath(j.dir);
  return true;
});
ipcMain.handle('hdl:copy', (e, id) => {
  if (!hdlGuard(e)) return false;
  if (nativeId(id)) {
    const r = downloads.find(nativeId(id));
    if (r) clipboard.writeText(r.url);
    return !!r;
  }
  const j = hdl.find(id);
  if (j) clipboard.writeText(j.url);
  return !!j;
});
ipcMain.handle('hdl:pickDir', async (e) => {
  if (!hdlGuard(e)) return null;
  const r = await dialog.showOpenDialog(win, { title: T('پوشهٔ ذخیره'), defaultPath: hdlDir(), properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});
ipcMain.handle('hdl:setSettings', (e, d) => {
  if (!hdlGuard(e) || !d || typeof d !== 'object') return null;
  const c = cfg.downloader;
  if (d.autoOpen !== undefined) c.autoOpen = !!d.autoOpen;
  if (d.connections !== undefined) c.connections = Math.max(1, Math.min(16, parseInt(d.connections, 10) || 8));
  if (d.maxActive !== undefined) c.maxActive = Math.max(1, Math.min(8, parseInt(d.maxActive, 10) || 3));
  if (d.minMB !== undefined) c.minMB = Math.max(0, Math.min(100000, parseInt(d.minMB, 10) || 0));
  if (d.dir !== undefined) c.dir = String(d.dir || '').trim().slice(0, 600);
  if (d.askNative !== undefined) cfg.downloads.ask = !!d.askNative; // the browser's own (small) downloads: ask where to save
  if (d.excludeSites !== undefined) c.excludeSites = proxyLib.cleanList(d.excludeSites);
  writeCfg();
  hdl.schedule();
  return { settings: { ...c, askNative: !!cfg.downloads.ask }, dir: hdlDir() };
});
// the settings page / downloads page can open the Downloader
ipcMain.handle('hdl:openApp', (e) => {
  if (!(fromSettings(e) || fromDownloader(e) || isDownloadsUrl(e.sender.getURL()))) return false;
  hdlOpenApp();
  return true;
});


// ---- export / import (settings + logins) so home and work computers stay in sync
// Cookies are encrypted by Windows per user account, so copying the raw AppData folder to another PC
// loses the logins. The backup therefore stores the cookies decrypted (and can be password protected).
async function collectCookies() {
  const raw = {};
  for (const id of [null, ...cfg.profiles.map((p) => p.id)]) {
    const list = await sessionOf(id).cookies.get({});
    raw[id || 'default'] = list.map((c) => ({
      name: c.name, value: c.value, domain: c.domain, hostOnly: c.hostOnly, path: c.path,
      secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, session: c.session, expirationDate: c.expirationDate
    }));
  }
  return spaceKeys.canonCookies(raw, cfg.profiles); // v89: keyed by Space NAME, not by this computer's random Space id
}

// ---------------------------------------------------------------- v81: HadiPlayer listening statistics (per Persian month)
// (v1 files, still read: { v:1, songs: { <id>: { n, a, m: { 'YYYY-MM' | 'old': { <writer>: count } } } } })
// Counts are kept PER COMPUTER, so two computers merge by taking the larger number for each computer (nothing is added twice).
const PLAYER_RE = /^hadiplayer:\/\/app\//;
const fromPlayerPage = (e) => {
  try { return PLAYER_RE.test(e.senderFrame ? e.senderFrame.url : e.sender.getURL()); } catch { return false; }
};
const playsFile = () => path.join(app.getPath('userData'), 'player-plays.json');
let playsData = null;
let playsTimer = null;
// v92: plays are kept as EVENTS, not as per-computer counters: { v:2, s: { <song id>: { n, a, e: { 'YYYY-MM'|'old': [ <event id>, ... ] } } } }.
// An event id is unique (time + random for a new play); two computers merge by UNION, so nothing is counted twice or lost and no computer is
// named in the data. Old files ({songs:{id:{m:{ym:{<computer>:count}}}}}) are read and turned into events (`<computer>.<i>`), same result on every computer.
const PLAY_EV_RE = /^[\w.:-]{1,60}$/;
function normPlays(d) {
  const out = { v: 2, s: {} };
  const add = (id, n, a, ym, list) => {
    if (!list.length) return;
    const t = out.s[id] || (out.s[id] = { n: '', a: '', e: {} });
    if (!t.n && n) t.n = n;
    if (!t.a && a) t.a = a;
    const set = new Set(t.e[ym] || []);
    for (const x of list) set.add(x);
    t.e[ym] = [...set];
  };
  const src = d && typeof d === 'object' ? d : {};
  const S = src.s && typeof src.s === 'object' ? src.s : null;
  const old = !S && src.songs && typeof src.songs === 'object' ? src.songs : null;
  for (const id of Object.keys(S || old || {})) {
    const s = (S || old)[id];
    if (!s || typeof s !== 'object' || id.length > 600) continue;
    const n = String(s.n || '').slice(0, 300), a = String(s.a || '').slice(0, 300);
    if (S) {
      for (const ym of Object.keys(s.e && typeof s.e === 'object' ? s.e : {})) {
        if (!/^(\d{4}-\d{2}|old)$/.test(ym) || !Array.isArray(s.e[ym])) continue;
        add(id, n, a, ym, s.e[ym].slice(0, 100000).filter((x) => typeof x === 'string' && PLAY_EV_RE.test(x)));
      }
    } else {
      for (const ym of Object.keys(s.m && typeof s.m === 'object' ? s.m : {})) {
        if (!/^(\d{4}-\d{2}|old)$/.test(ym)) continue;
        const list = [];
        for (const dev of Object.keys(s.m[ym] || {})) {
          const c = Math.floor(Number(s.m[ym][dev]));
          if (/^[\w-]{1,40}$/.test(dev) && c > 0 && c < 100000) for (let i = 0; i < c; i++) list.push(dev + '.' + i);
        }
        add(id, n, a, ym, list);
      }
    }
  }
  for (const id of Object.keys(out.s)) for (const ym of Object.keys(out.s[id].e)) out.s[id].e[ym].sort();
  return out;
}
// what the player page reads: the same shape as before ({songs:{id:{n,a,m:{ym:{all:count}}}}}), one count per month
function playsView(d) {
  const out = { v: 1, songs: {} };
  for (const id of Object.keys(d.s)) {
    const t = d.s[id], m = {};
    for (const ym of Object.keys(t.e)) m[ym] = { all: t.e[ym].length };
    out.songs[id] = { n: t.n, a: t.a, m };
  }
  return out;
}
function loadPlays() {
  if (playsData) return playsData;
  try { playsData = normPlays(JSON.parse(fs.readFileSync(playsFile(), 'utf8'))); } catch { playsData = normPlays(null); }
  return playsData;
}
function savePlaysNow() {
  clearTimeout(playsTimer);
  playsTimer = null;
  try { fs.writeFileSync(playsFile(), JSON.stringify(loadPlays())); } catch (err) { logger.log('error', 'player-plays save', String(err)); }
}
const savePlaysSoon = () => { if (!playsTimer) playsTimer = setTimeout(savePlaysNow, 1500); };
function mergePlays(l, r) {
  const a = normPlays(l), b = normPlays(r);
  for (const id of Object.keys(b.s)) {
    const s = b.s[id], t = a.s[id];
    if (!t) { a.s[id] = s; continue; }
    if (!t.n && s.n) t.n = s.n;
    if (!t.a && s.a) t.a = s.a;
    for (const ym of Object.keys(s.e)) t.e[ym] = [...new Set([...(t.e[ym] || []), ...s.e[ym]])].sort();
  }
  return a;
}
function addPlay(p) {
  if (!p || typeof p.id !== 'string' || !p.id || p.id.length > 600 || !/^(\d{4}-\d{2}|old)$/.test(String(p.ym))) return false;
  const d = loadPlays();
  const t = d.s[p.id] || (d.s[p.id] = { n: '', a: '', e: {} });
  if (p.name) t.n = String(p.name).slice(0, 300);
  if (p.artist) t.a = String(p.artist).slice(0, 300);
  const list = t.e[p.ym] || (t.e[p.ym] = []);
  if (p.ym === 'old') {
    // counts from before v81 (no date): fixed ids (the same on every computer: the larger count wins), so doing it again changes nothing
    const c = Math.min(100000, Math.floor(Number(p.count)) || 0);
    const have = new Set(list);
    for (let i = 0; i < c; i++) if (!have.has('o.' + i)) list.push('o.' + i);
  } else {
    list.push(Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  }
  savePlaysSoon();
  return true;
}
ipcMain.handle('plays:get', (e) => (fromPlayerPage(e) ? playsView(loadPlays()) : null));
ipcMain.handle('plays:add', (e, p) => (fromPlayerPage(e) ? addPlay(p) : false));
ipcMain.handle('plays:addOld', (e, list) => {
  if (!fromPlayerPage(e) || !Array.isArray(list)) return false;
  for (const x of list.slice(0, 20000)) if (x && Number(x.count) > 0) addPlay({ id: x.id, name: x.name, artist: x.artist, ym: 'old', count: x.count });
  return true;
});
app.on('before-quit', () => { if (playsTimer) savePlaysNow(); });

// ---------------------------------------------------------------- v90: HadiPlayer likes / dislikes + player settings (synced between computers)
// { v:1, songs: { <id>: { r: 1 like | -1 dislike | 0 removed, t: time of the last change, n: name, a: artist } }, set: { every, order, t } }
// "r:0" is kept (a removed like/dislike must reach the other computers too); the newest change (t) of a song wins when two computers meet.
// set.every = after how many songs one of the liked songs is played (0 = off); set.order = the order of the music list when shuffle is off.
const PREFS_ORDERS = ['folder', 'new', 'title', 'search', 'artist'];
const TAG_ID = /^[A-Za-z0-9_-]{1,40}$/;
const tagName = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 40);
const prefsFile = () => path.join(app.getPath('userData'), 'player-prefs.json');
let prefsData = null;
let prefsTimer = null;
function normPrefs(d) {
  const out = { v: 1, songs: {}, set: { every: 10, order: 'folder', t: 0 }, tags: {} };
  const songs = d && typeof d === 'object' && d.songs && typeof d.songs === 'object' ? d.songs : {};
  const tsOf = (v) => Math.max(0, Math.floor(Number(v)) || 0);
  let n = 0;
  for (const id of Object.keys(songs)) {
    const x = songs[id];
    if (!x || typeof x !== 'object' || !id || id.length > 600) continue;
    out.songs[id] = { r: x.r === 1 ? 1 : x.r === -1 ? -1 : 0, t: tsOf(x.t), n: String(x.n || '').slice(0, 300), a: String(x.a || '').slice(0, 300) };
    // v92.6: the tags of a song (ids of the tags) and the time of their last change (`gt`); the likes (`r`, `t`) are merged on their own
    if (Array.isArray(x.g)) { out.songs[id].g = [...new Set(x.g.filter((g) => typeof g === 'string' && TAG_ID.test(g)))].slice(0, 50); out.songs[id].gt = tsOf(x.gt); }
    if (++n >= 50000) break;
  }
  // v92.6: the tags themselves: id -> { n: name, t: time of the last change, x: 1 = removed (kept so that the removal reaches the other computers) }
  const tg = d && typeof d === 'object' && d.tags && typeof d.tags === 'object' ? d.tags : {};
  let nt = 0;
  for (const id of Object.keys(tg)) {
    const x = tg[id];
    if (!x || typeof x !== 'object' || !TAG_ID.test(id)) continue;
    const name = tagName(x.n);
    if (!name) continue;
    out.tags[id] = { n: name, t: tsOf(x.t), x: x.x ? 1 : 0 };
    if (++nt >= 500) break;
  }
  const st = d && typeof d === 'object' && d.set && typeof d.set === 'object' ? d.set : {};
  const every = Math.floor(Number(st.every));
  out.set = { every: every >= 0 && every <= 100 ? every : 10, order: PREFS_ORDERS.includes(st.order) ? st.order : 'folder', t: Math.max(0, Math.floor(Number(st.t)) || 0) };
  return out;
}
function loadPrefs() {
  if (prefsData) return prefsData;
  try { prefsData = normPrefs(JSON.parse(fs.readFileSync(prefsFile(), 'utf8'))); } catch { prefsData = normPrefs(null); }
  return prefsData;
}
function savePrefsNow() {
  clearTimeout(prefsTimer);
  prefsTimer = null;
  try { fs.writeFileSync(prefsFile(), JSON.stringify(loadPrefs())); } catch (err) { logger.log('error', 'player-prefs save', String(err)); }
}
const savePrefsSoon = () => { if (!prefsTimer) prefsTimer = setTimeout(savePrefsNow, 800); };
function mergePrefs(l, r) {
  const a = normPrefs(l), b = normPrefs(r);
  for (const id of Object.keys(b.songs)) {
    const s = b.songs[id], t = a.songs[id];
    if (!t) { a.songs[id] = s; continue; }
    // the like and the tags of a song are two separate things: the newer change of each one wins
    const w = s.t > t.t || (s.t === t.t && s.r > t.r) ? s : t;
    const m = { r: w.r, t: w.t, n: w.n || s.n || t.n || '', a: w.a || s.a || t.a || '' };
    const gs = s.g ? s : null, gt = t.g ? t : null;
    const g = gs && gt ? ((s.gt || 0) > (t.gt || 0) ? gs : gt) : gs || gt;
    if (g) { m.g = g.g; m.gt = g.gt || 0; }
    a.songs[id] = m;
  }
  for (const id of Object.keys(b.tags)) {
    const x = b.tags[id], y = a.tags[id];
    if (!y || x.t > y.t || (x.t === y.t && x.x > y.x)) a.tags[id] = x;
  }
  if (b.set.t > a.set.t) a.set = b.set;
  return a;
}
// the player pages (this computer) read the new data again after a sync brought something
function notifyPlayerPrefs() {
  for (const wc of allWebContents.getAllWebContents()) {
    try { if (!wc.isDestroyed() && PLAYER_RE.test(wc.getURL())) wc.send('prefs:changed'); } catch { /* a page that is closing */ }
  }
}
ipcMain.handle('prefs:get', (e) => (fromPlayerPage(e) ? loadPrefs() : null));
ipcMain.handle('prefs:song', (e, p) => {
  if (!fromPlayerPage(e) || !p || typeof p.id !== 'string' || !p.id || p.id.length > 600 || ![1, -1, 0].includes(p.r)) return null;
  const d = loadPrefs();
  const s = d.songs[p.id] || (d.songs[p.id] = { r: 0, t: 0, n: '', a: '' });
  s.r = p.r;
  s.t = Math.max(Date.now(), s.t + 1);
  if (p.name) s.n = String(p.name).slice(0, 300);
  if (p.artist) s.a = String(p.artist).slice(0, 300);
  savePrefsSoon();
  return d;
});
// v92.6: tags. op: add | ren | del (a removed tag is kept with x:1 so the removal reaches the other computers)
ipcMain.handle('prefs:tag', (e, p) => {
  if (!fromPlayerPage(e) || !p || typeof p !== 'object' || typeof p.id !== 'string' || !TAG_ID.test(p.id)) return null;
  const d = loadPrefs();
  const cur = d.tags[p.id];
  const now = Math.max(Date.now(), ((cur && cur.t) || 0) + 1);
  if (p.op === 'add' || p.op === 'ren') {
    const name = tagName(p.name);
    if (!name) return null;
    if (p.op === 'add' && !cur && Object.keys(d.tags).length >= 500) return null;
    d.tags[p.id] = { n: name, t: now, x: 0 };
  } else if (p.op === 'del') {
    if (!cur) return d;
    d.tags[p.id] = { n: cur.n, t: now, x: 1 };
  } else return null;
  savePrefsSoon();
  return d;
});
// the tags of one song (the full list of tag ids it has now)
ipcMain.handle('prefs:songTags', (e, p) => {
  if (!fromPlayerPage(e) || !p || typeof p.id !== 'string' || !p.id || p.id.length > 600 || !Array.isArray(p.tags)) return null;
  const d = loadPrefs();
  const s = d.songs[p.id] || (d.songs[p.id] = { r: 0, t: 0, n: '', a: '' });
  s.g = [...new Set(p.tags.filter((g) => typeof g === 'string' && TAG_ID.test(g)))].slice(0, 50);
  s.gt = Math.max(Date.now(), (s.gt || 0) + 1);
  if (p.name && !s.n) s.n = String(p.name).slice(0, 300);
  if (p.artist && !s.a) s.a = String(p.artist).slice(0, 300);
  savePrefsSoon();
  return d;
});
ipcMain.handle('prefs:set', (e, p) => {
  if (!fromPlayerPage(e) || !p || typeof p !== 'object') return null;
  const d = loadPrefs();
  if (p.every !== undefined) { const n = Math.floor(Number(p.every)); if (n >= 0 && n <= 100) d.set.every = n; }
  if (p.order !== undefined && PREFS_ORDERS.includes(p.order)) d.set.order = p.order;
  d.set.t = Math.max(Date.now(), d.set.t + 1);
  savePrefsSoon();
  return d;
});
app.on('before-quit', () => { if (prefsTimer) savePrefsNow(); });

// ---------------------------------------------------------------- v52: sync between computers (see sync.js)
// Every part is described by: get() (what is sent), apply(data) (what is taken), merge(local, remote) (when both computers changed it).
const SYNC_GENERAL_KEYS = [
  'startup', 'keepSessionCookies', 'identity', 'googleLogin', 'miniOnTop', 'pwOffer', 'pwNever', 'engines', 'defaultEngine', 'history', 'suggest', 'dateConvert',
  'instaDl', 'pinDl', 'typeToSearch', 'popup', 'zoom', 'mediaKeys', 'devDock', 'devSize', 'accent', 'accentCustom', 'tabDensity', 'theme', 'language',
  'contextMenuLang', 'translateTo', 'settingsColor'
];
const sArr = (v) => (Array.isArray(v) ? v : []);
const sObj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const sUnion = (a, b, keyOf) => {
  const seen = new Set(sArr(a).map(keyOf));
  return [...sArr(a), ...sArr(b).filter((x) => !seen.has(keyOf(x)))];
};
// after something was taken from the other computer: clean the settings, save, and make the running browser follow
async function syncAfterCfg(proxyToo) {
  cfg = mergeCfg(cfg);
  writeCfg();
  for (const p of cfg.profiles) await ensureSession(p.id);
  uiLang = cfg.language === 'fa' ? 'fa' : 'en';
  applyTheme();
  if (proxyToo) await applyProxy();
  broadcast();
  // v92: an open Settings page keeps showing the old lists (and would save them back over what sync just took): tell it
  for (const wc of allWebContents.getAllWebContents()) {
    try {
      if (!wc.isDestroyed() && /settings\.html/.test(wc.getURL())) wc.send('cfg:synced');
    } catch { /* closed */ }
  }
}

// ================================================================ v54: speed dials per COMPUTER, pictures shared by all computers
// - the list of tiles (cfg.apps) belongs to this computer; the lists of the other computers are copies (removed in v92)
// - the picture of a site (96 px) is one for all computers: a change on one computer reaches the others (newer wins)
let sdPics = {}; // tile address (see picKey) -> { d: data URL ('' = picture removed), t: when }  (older versions: site name)
const sdPicsFile = () => path.join(app.getPath('userData'), 'sd-pics.json');
function loadSdPics() {
  try {
    const j = JSON.parse(fs.readFileSync(sdPicsFile(), 'utf8'));
    if (j && typeof j === 'object' && !Array.isArray(j)) sdPics = j;
  } catch {
    /* none yet */
  }
}
let sdSaveTimer = null;
function saveSdPics() {
  clearTimeout(sdSaveTimer);
  sdSaveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(sdPicsFile(), JSON.stringify(sdPics));
    } catch {
      /* ignore */
    }
  }, 400);
}
// v56: a picture belongs to ONE tile (its whole address). Before, it belonged to the whole site, so two tiles of the same site
// (two Telegram bots, two pages of one site...) shared a picture and the newer one replaced the older one.
const picKey = (u) => {
  try {
    const x = new URL(normalizeAppUrl(u));
    return (x.protocol + '//' + x.host.replace(/^www\./i, '') + x.pathname.replace(/\/+$/, '') + x.search).toLowerCase();
  } catch {
    return '';
  }
};
const picHost = (u) => {
  try {
    return new URL(normalizeAppUrl(u)).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};
const sdPicOf = (u) => {
  const e = sdPics[picKey(u)];
  if (e) return e.d || ''; // '' = the picture was removed on purpose
  // a picture saved by an older version (one per site) still shows when this is the only tile of that site
  const h = picHost(u);
  const old = h ? sdPics[h] : null;
  if (old && old.d && ((cfg && cfg.apps) || []).filter((a) => picHost(a.url) === h).length <= 1) return old.d;
  return '';
};
// old per-site pictures: every tile of that site keeps what it showed, from now on each can be changed alone
function sdMigrateSiteKeys() {
  let n = 0;
  for (const [k, e] of Object.entries(sdPics)) {
    if (k.includes('://') || !e || !e.d) continue;
    const tiles = cfg.apps.filter((a) => picHost(a.url) === k);
    if (tiles.length < 2) continue;
    for (const a of tiles) {
      const pk = picKey(a.url);
      if (pk && !sdPics[pk]) { sdPics[pk] = { d: e.d, t: e.t || Date.now() }; n++; }
    }
  }
  if (n) saveSdPics();
}
function sdSetPic(u, data) {
  const k = picKey(u);
  if (!k || (data && !goodIcon(data))) return false;
  if (((sdPics[k] && sdPics[k].d) || '') === (data || '')) return false;
  sdPics[k] = { d: data || '', t: Date.now() };
  saveSdPics();
  if (syncReady) syncLib.schedule();
  return true;
}
// a tile list that came from a file / another computer / the manager: only the fields we know
const sdCleanApps = (list) =>
  sArr(list)
    .filter((a) => a && typeof a.name === 'string' && typeof a.url === 'string')
    .map((a) => ({ name: a.name.trim().slice(0, 40), url: normalizeAppUrl(a.url), ...(typeof a.icon === 'string' && /^App\/[\w.\-]+$/.test(a.icon) ? { icon: a.icon } : {}) }))
    .filter((a) => a.name && a.url)
    .slice(0, 200);
const sdHash = (apps) => crypto.createHash('sha1').update(JSON.stringify(sArr(apps).map((a) => [a.name, a.url, a.icon || '']))).digest('hex');
// this computer's own list and when it last changed (found out the first time it is looked at after the change)
function sdOwnEntry() {
  const h = sdHash(cfg.apps);
  if (cfg.sdOwn.hash !== h) cfg.sdOwn = { hash: h, t: Date.now() };
  return { t: cfg.sdOwn.t, apps: clone(cfg.apps) };
}
const withPics = (apps) => sArr(apps).map((a) => ({ name: a.name, url: a.url, icon: a.icon || '', pic: sdPicOf(a.url) }));

// v78/v91.6: these parts are not synced (open tabs; the list of computers does not exist any more)
const SYNC_REMOVED = ['session', 'computers']; // v91.6: settings, apps, VPN sites and servers are synced again; the computer list is gone
// v91.10: history rows travel with the fixed key of their Space (`ps`), because Space ids are different on every computer
const histNorm = (i) => {
  if (!i || typeof i !== 'object' || i.ps !== undefined) return i;
  if (!i.profile) return { ...i, ps: '' };
  const p = profileById(i.profile);
  return p ? { ...i, ps: spaceKeys.skOf(p) } : i;
};
const histKey = (i) => (i.ps !== undefined ? i.ps : i.profile || '') + '|' + i.time + '|' + i.url;
function histRowsLocal(list) { // rows of any computer -> this computer's Space ids
  return sArr(list).filter((i) => i && typeof i === 'object').map(histNorm).map((i) => {
    if (typeof i.ps !== 'string') return i;
    if (i.ps === '') return { ...i, profile: null };
    const p = cfg.profiles.find((x) => spaceKeys.skOf(x) === i.ps);
    return p ? { ...i, profile: p.id } : i;
  });
}
function syncCats() {
  const all = syncCatsAll();
  all.plays = {
    label: 'آمار پخش پلیر',
    hint: 'هر آهنگ در هر ماه شمسی چند بار پخش شده (برای صفحهٔ «آمار» پلیر)؛ هر پخش یک رویداد یکتاست و کامپیوترها اجتماع می‌گیرند',
    get: () => normPlays(loadPlays()),
    apply: async (d) => { playsData = normPlays(d); savePlaysNow(); },
    merge: (l, r) => mergePlays(l, r),
    // v92: the new file has no `songs`, so a program older than v92 calls it invalid and leaves it alone (it would drop the events)
    valid: (d) => !!d && typeof d === 'object' && ((!!d.s && typeof d.s === 'object') || (!!d.songs && typeof d.songs === 'object')),
    count: (d) => Object.keys((d && (d.s || d.songs)) || {}).length
  };
  all.playerprefs = {
    label: 'لایک، دیسلایک و تگ‌های پلیر',
    hint: 'آهنگ‌های لایک و دیسلایک‌شده، تگ‌ها و تگ هر آهنگ و تنظیمات پلیر (هر چند آهنگ یک لایک، ترتیب پخش)',
    get: () => clone(loadPrefs()),
    apply: async (d) => { prefsData = normPrefs(d); savePrefsNow(); notifyPlayerPrefs(); },
    merge: (l, r) => mergePrefs(l, r),
    valid: (d) => !!d && typeof d === 'object' && !!d.songs && typeof d.songs === 'object',
    count: (d) => Object.values((d && d.songs) || {}).filter((x) => x && x.r).length
  };
  for (const id of SYNC_REMOVED) delete all[id];
  return all;
}
function syncCatsAll() {
  return {
    general: {
      label: 'تنظیمات عمومی',
      hint: 'ظاهر، موتورهای جستجو، زبان، کلیدها، زوم سایت‌ها و ...',
      get: () => {
        const g = {};
        for (const k of SYNC_GENERAL_KEYS) g[k] = clone(cfg[k]);
        g.downloadsAsk = !!cfg.downloads.ask;
        const { dir, ...dl } = cfg.downloader;
        g.downloader = dl;
        return g;
      },
      apply: async (d) => {
        for (const k of SYNC_GENERAL_KEYS) if (d[k] !== undefined) cfg[k] = clone(d[k]);
        cfg.downloads.ask = !!d.downloadsAsk;
        cfg.downloader = { ...cfg.downloader, ...sObj(d.downloader), dir: cfg.downloader.dir };
        await syncAfterCfg(false);
      },
      merge3: (b, l, r) => M3.map3(b, l, r),
      valid: (d) => d && typeof d === 'object'
    },
    speeddial: {
      label: 'اسپید دیال‌ها',
      hint: 'یک فهرست برای همهٔ کامپیوترها (عکس هر سایت جدا و برای همه یکی است)',
      keepCopy: false,
      get: () => { sdOwnEntry(); return { apps: clone(cfg.apps) }; },
      view: (d) => sArr(d && d.apps).map((a) => [a.name, a.url, a.icon || '']),
      apply: async (d) => {
        const apps = sdSync.appsOf(d, sdCleanApps, sdKey);
        cfg.apps = apps;
        cfg.sdOwn = { hash: sdHash(apps), t: Date.now() };
        await syncAfterCfg(false);
        notifyNewtabs();
      },
      merge: (l, r) => sdSync.merge(l, r, sdCleanApps, sdKey),
      merge3: (b, l, r) => sdSync.merge3(b, l, r, sdCleanApps, sdKey),
      valid: (d) => sdSync.valid(d),
      count: (d) => sdSync.appsOf(d, sdCleanApps, sdKey).length
    },
    sdpics: {
      label: 'عکس اسپید دیال‌ها (برای همهٔ کامپیوترها یکی)',
      hint: 'اگر عکس یک سایت را در یک کامپیوتر عوض کنی، در بقیه هم عوض می‌شود',
      keepCopy: false,
      get: () => ({ pics: clone(sdPics) }),
      apply: async (d) => {
        for (const [k, e] of Object.entries(sObj(d.pics))) {
          if (!/^[a-z0-9.\-]{1,100}$/.test(k) || !e || typeof e !== 'object') continue;
          const cur = sdPics[k];
          if ((e.t || 0) > ((cur && cur.t) || 0) && (e.d === '' || goodIcon(e.d))) sdPics[k] = { d: e.d || '', t: e.t };
        }
        saveSdPics();
        notifyNewtabs();
      },
      merge: (l, r) => {
        const pics = { ...sObj(l.pics) };
        for (const [k, e] of Object.entries(sObj(r.pics))) if (!pics[k] || (e.t || 0) > (pics[k].t || 0)) pics[k] = e;
        return { pics };
      },
      valid: (d) => d && typeof d.pics === 'object' && !Array.isArray(d.pics),
      count: (d) => Object.values(sObj(d.pics)).filter((e) => e && e.d).length
    },
    apps: {
      label: 'برنامه‌ها',
      hint: 'برنامه‌های نوار چپ و ترتیب آن‌ها',
      get: () => ({ topApps: clone(cfg.topApps), miniOnTop: !!cfg.miniOnTop }),
      apply: async (d) => {
        cfg.topApps = clone(d.topApps);
        if (d.miniOnTop !== undefined) cfg.miniOnTop = !!d.miniOnTop;
        await syncAfterCfg(false);
      },
      merge: (l, r) => ({ ...l, topApps: sUnion(l.topApps, r.topApps, (a) => a.id) }),
      merge3: (b, l, r) => ({ ...M3.map3(b, l, r), topApps: M3.list3(b && b.topApps, l.topApps, r.topApps, (a) => a && a.id) }),
      valid: (d) => d && Array.isArray(d.topApps) && d.topApps.length > 0,
      count: (d) => sArr(d.topApps).length
    },
    spaces: {
      label: 'فضاها',
      hint: 'فضاها و قاعده‌های «این سایت در کدام فضا باز شود». عنوان فضا را می‌شود عوض کرد؛ حذف یک فضا روی کامپیوترهای دیگر هم حذفش می‌کند.',
      keepCopy: true,
      get: () => ({ profiles: clone(cfg.profiles), profileSites: clone(cfg.profileSites), generalFkey: cfg.generalFkey, deleted: clone(cfg.deletedSpaces) }),
      apply: async (d0) => {
        // v91.9: a Space deleted anywhere is deleted here too (its key is kept for ever, so it can not come back)
        cfg.deletedSpaces = spaceKeys.mergeDeleted(cfg.deletedSpaces, d0 && d0.deleted);
        const dead = new Set(cfg.deletedSpaces.map((x) => x.sk));
        for (const p of [...cfg.profiles]) {
          if (!dead.has(spaceKeys.skOf(p))) continue;
          closeSpaceTabs(p.id);
          await deleteProfileData(p.id);
        }
        const d = spaceKeys.reidSpaces(d0, cfg.profiles); // v89: a Space with another id but the same name is the same Space
        const rem = sArr(d.profiles).filter((p) => p && /^[\w-]{1,40}$/.test(String(p.id)) && typeof p.name === 'string' && !dead.has(spaceKeys.skOf(p)));
        for (const rp of rem) {
          const c2 = { ...clone(rp), avatar: avatarOk(rp.avatar) ? rp.avatar : AVATARS[0] };
          const i = cfg.profiles.findIndex((x) => x.id === rp.id);
          if (i >= 0) cfg.profiles[i] = { ...cfg.profiles[i], ...c2 };
          else cfg.profiles.push(c2);
        }
        const pos = new Map(rem.map((p, i) => [p.id, i]));
        cfg.profiles.sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 999) - (pos.has(b.id) ? pos.get(b.id) : 999));
        const ids = new Set(cfg.profiles.map((p) => p.id));
        cfg.profileSites = clone(sArr(d.profileSites)).map((r) => ({ ...r, profiles: sArr(r.profiles).filter((x) => ids.has(x)), last: ids.has(r.last) ? r.last : null }));
        if (typeof d.generalFkey === 'string') cfg.generalFkey = d.generalFkey;
        await syncAfterCfg(false);
      },
      merge: (l, r0) => {
        const r = spaceKeys.reidSpaces(r0, cfg.profiles);
        const deleted = spaceKeys.mergeDeleted(l.deleted, r.deleted);
        const dead = new Set(deleted.map((x) => x.sk));
        const profiles = sUnion(l.profiles, r.profiles, (p) => p.id).filter((p) => !dead.has(spaceKeys.skOf(p)));
        const ids = new Set(profiles.map((p) => p.id));
        return { ...l, profiles, deleted, profileSites: sUnion(l.profileSites, r.profileSites, (x) => x.domain).map((x) => ({ ...x, profiles: sArr(x.profiles).filter((i) => ids.has(i)) })) };
      },
      valid: (d) => d && Array.isArray(d.profiles),
      count: (d) => sArr(d.profiles).length
    },
    passwords: {
      label: 'رمزها',
      hint: 'رمزهای ذخیره‌شده (در فایل ابری رمز می‌شوند)',
      keepCopy: true,
      // v91.2: a Space id is random on every computer, so a login also travels with the Space NAME; here the name finds the local Space
      // (same name = same Space), and a Space that does not exist on this computer -> the general Space
      get: () => { const l = pwlib.snapshot(); return l && l.map((e) => { const p = e.space === 'general' ? null : profileById(e.space); return { ...e, spaceName: p ? p.name : '', spaceSk: p ? spaceKeys.skOf(p) : '' }; }); }, // v91.9: matched by the Space's fixed key; the name is only for old files
      apply: (list) => {
        const local = (e) => {
          if (!e || !e.space || e.space === 'general') return 'general';
          const bySk = typeof e.spaceSk === 'string' && e.spaceSk ? cfg.profiles.find((p) => spaceKeys.skOf(p) === e.spaceSk) : null;
          if (bySk) return bySk.id;
          const byN = typeof e.spaceName === 'string' && e.spaceName ? cfg.profiles.find((p) => p.name === e.spaceName) : null;
          if (byN) return byN.id;
          return profileById(e.space) ? e.space : 'general';
        };
        pwlib.replaceAll(sArr(list).map((e) => ({ ...e, space: local(e) })));
      },
      merge: (l, r) => {
        const map = new Map();
        const sk = (e) => (e.spaceSk || (e.spaceName ? spaceKeys.keyOfName(e.spaceName) : pwlib.spaceKey(e.space)));
        for (const e of [...sArr(l), ...sArr(r)]) {
          const k = sk(e) + '|' + e.origin + '|' + e.user;
          const o = map.get(k);
          if (!o || (e.updated || 0) > (o.updated || 0)) map.set(k, e);
        }
        return [...map.values()];
      },
      merge3: (b, l, r) => {
        const sk = (e) => (e.spaceSk || (e.spaceName ? spaceKeys.keyOfName(e.spaceName) : pwlib.spaceKey(e.space)));
        return M3.list3(b, l, r, (e) => sk(e) + '|' + e.origin + '|' + e.user, (x, y) => ((y.updated || 0) > (x.updated || 0) ? y : x));
      },
      valid: (d) => Array.isArray(d),
      count: (d) => sArr(d).length
    },
    work: {
      label: 'مدیریت پروژه‌ها',
      hint: 'سایت‌های کاری و مسیرها',
      get: () => clone(cfg.work),
      apply: async (d) => {
        cfg.work = clone(d);
        await syncAfterCfg(false);
      },
      merge: (l, r) => ({ ...r, ...l, sites: sUnion(l.sites, r.sites, (x) => stableKey(x)), spaces: { ...sObj(r.spaces), ...sObj(l.spaces) } }),
      merge3: (b, l, r) => ({ ...M3.map3(b, l, r), sites: M3.list3(b && b.sites, l.sites, r.sites, (x) => stableKey(x)), spaces: M3.map3(b && b.spaces, l.spaces, r.spaces) }),
      valid: (d) => d && typeof d === 'object',
      count: (d) => sArr(d.sites).length
    },
    bookmarks: {
      label: 'بوکمارک‌ها',
      get: () => ({ bookmarks: clone(cfg.bookmarks), bookmarkBar: !!cfg.bookmarkBar, bookmarkMode: cfg.bookmarkMode, bookmarkShared: cfg.bookmarkShared }),
      apply: async (d) => {
        cfg.bookmarks = clone(d.bookmarks);
        cfg.bookmarkBar = !!d.bookmarkBar;
        if (['perProfile', 'shared'].includes(d.bookmarkMode)) cfg.bookmarkMode = d.bookmarkMode;
        if (d.bookmarkShared) cfg.bookmarkShared = d.bookmarkShared;
        await syncAfterCfg(false);
        notifyBookmarks();
      },
      merge: (l, r) => {
        const sameAs = (a, b) => a.id === b.id || (a.type === b.type && (a.space || 'general') === (b.space || 'general') && a.parent === b.parent && a.title === b.title && (a.url || '') === (b.url || ''));
        const extra = sArr(r.bookmarks).filter((b) => !sArr(l.bookmarks).some((a) => sameAs(a, b)));
        return { ...l, bookmarks: [...sArr(l.bookmarks), ...extra] };
      },
      merge3: (b, l, r) => {
        const sameAs = (a, c) => a.type === c.type && (a.space || 'general') === (c.space || 'general') && a.parent === c.parent && a.title === c.title && (a.url || '') === (c.url || '');
        const list = M3.list3(b && b.bookmarks, l.bookmarks, r.bookmarks, (x) => x && x.id);
        const out = [];
        for (const x of list) if (!out.some((y) => y.id !== x.id && sameAs(y, x))) out.push(x); // the same bookmark made on both computers has two ids
        return { ...M3.map3(b, l, r), bookmarks: out };
      },
      valid: (d) => d && Array.isArray(d.bookmarks),
      count: (d) => sArr(d.bookmarks).filter((b) => b.type === 'bookmark').length
    },
    permissions: {
      label: 'مجوز سایت‌ها',
      get: () => ({ permPolicy: clone(cfg.permPolicy), permissions: clone(cfg.permissions) }),
      apply: async (d) => {
        cfg.permPolicy = { ...cfg.permPolicy, ...sObj(d.permPolicy) };
        cfg.permissions = clone(sArr(d.permissions));
        await syncAfterCfg(false);
      },
      merge: (l, r) => ({ ...l, permissions: sUnion(l.permissions, r.permissions, (x) => [x.profile, x.origin, x.kind].join('|')) }),
      merge3: (b, l, r) => ({ ...M3.map3(b, l, r), permissions: M3.list3(b && b.permissions, l.permissions, r.permissions, (x) => [x.profile, x.origin, x.kind].join('|')) }),
      valid: (d) => d && Array.isArray(d.permissions),
      count: (d) => sArr(d.permissions).length
    },
    blocker: {
      label: 'مسدودسازی عناصر',
      get: () => clone(cfg.blocker),
      apply: async (d) => {
        cfg.blocker = { ...cfg.blocker, ...clone(d), rules: clone(sObj(d.rules)) };
        await syncAfterCfg(false);
      },
      merge: (l, r) => {
        const rules = { ...sObj(r.rules) };
        for (const [host, list] of Object.entries(sObj(l.rules))) rules[host] = sUnion(list, rules[host], (x) => x.sel);
        return { ...l, rules };
      },
      merge3: (b, l, r) => {
        const br = b && b.rules && typeof b.rules === 'object' ? b.rules : null;
        const rules = {};
        for (const host of new Set([...Object.keys(sObj(l.rules)), ...Object.keys(sObj(r.rules))])) {
          const list = M3.list3(br ? sArr(br[host]) : null, sObj(l.rules)[host], sObj(r.rules)[host], (x) => x && x.sel);
          if (list.length) rules[host] = list;
        }
        return { ...M3.map3(b, l, r), rules };
      },
      valid: (d) => d && typeof d === 'object',
      count: (d) => Object.values(sObj(d.rules)).reduce((n, l) => n + sArr(l).length, 0)
    },
    vpn: {
      label: 'سایت‌هایی که با VPN باز می‌شوند',
      hint: 'فقط دو فهرست سایت‌ها (VPN و مستقیم)؛ رمز و آدرس پروکسی‌ها همگام نمی‌شود',
      get: () => ({ proxySites: clone(sArr(cfg.proxy.proxySites)), directSites: clone(sArr(cfg.proxy.directSites)) }),
      apply: async (d) => {
        cfg.proxy.proxySites = proxyLib.cleanList(d.proxySites);
        cfg.proxy.directSites = proxyLib.cleanList(d.directSites);
        await syncAfterCfg(true);
      },
      merge: (l, r) => ({ proxySites: sUnion(l.proxySites, r.proxySites, (x) => x), directSites: sUnion(l.directSites, r.directSites, (x) => x) }),
      merge3: (b, l, r) => ({ proxySites: M3.list3(b && b.proxySites, l.proxySites, r.proxySites, (x) => x), directSites: M3.list3(b && b.directSites, l.directSites, r.directSites, (x) => x) }),
      valid: (d) => d && Array.isArray(d.proxySites) && Array.isArray(d.directSites),
      count: (d) => sArr(d.proxySites).length + sArr(d.directSites).length
    },
    servers: {
      label: 'سرورهای محلی',
      hint: 'فهرست سرورها؛ پوشهٔ هر سرور در هر کامپیوتر جدا می‌ماند و سرور تازه خودکار شروع نمی‌شود',
      get: () => clone(cfg.servers.filter((x) => !x.builtin)),
      apply: async (list) => {
        for (const rs of sArr(list)) {
          if (!rs || rs.builtin || !/^[\w-]{1,40}$/.test(String(rs.id)) || !/^[\w.\-]+$/.test(String(rs.host || '')) || !Number.isInteger(+rs.port)) continue;
          const i = cfg.servers.findIndex((x) => x.id === rs.id);
          if (i >= 0) {
            const l = cfg.servers[i];
            if (l.builtin) continue;
            cfg.servers[i] = { ...clone(rs), root: l.root, command: l.command, autostart: l.autostart };
          } else {
            cfg.servers.push({ ...clone(rs), autostart: false });
          }
        }
        await syncAfterCfg(false);
      },
      merge: (l, r) => sUnion(l, r, (x) => x.id),
      merge3: (b, l, r) => M3.list3(b, l, r, (x) => x && x.id),
      valid: (d) => Array.isArray(d),
      count: (d) => sArr(d).length
    },
    cookies: {
      label: 'کوکی‌ها و ورودها',
      hint: 'ورود به سایت‌ها (گوگل و ...) در هر فضا',
      keepCopy: false,
      get: () => collectCookies(),
      // what counts as "changed": the cookie itself, not a prolonged expiry date
      view: (d) => {
        const m = spaceKeys.canonCookies(d, cfg.profiles);
        return Object.keys(m).sort().map((k) => [k, sArr(m[k]).map((c) => [c.name, c.domain, c.path, c.value].join('|')).sort()]);
      },
      apply: async (d) => {
        // v89: a key is 'default', 'n:<Space name>' (every local Space with that name) or an old-style Space id
        for (const [key, list] of Object.entries(spaceKeys.canonCookies(d, cfg.profiles))) {
          for (const pid of spaceKeys.targets(key, cfg.profiles)) {
            const ses = await ensureSession(pid);
            const want = new Set();
            for (const c of sArr(list)) {
              want.add([c.name, cookieDomain(c), c.path || '/'].join('|'));
              try {
                await ses.cookies.set(cookieSetDetails(c, true));
              } catch {
                /* skip cookies the engine rejects */
              }
            }
            for (const c of await ses.cookies.get({})) {
              if (want.has([c.name, cookieDomain(c), c.path || '/'].join('|'))) continue;
              try {
                await ses.cookies.remove((c.secure ? 'https://' : 'http://') + cookieDomain(c) + (c.path || '/'), c.name);
              } catch {
                /* ignore */
              }
            }
          }
        }
        await flushAll();
      },
      merge: (l, r) => {
        const a = spaceKeys.canonCookies(l, cfg.profiles);
        const b = spaceKeys.canonCookies(r, cfg.profiles);
        const out = {};
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) out[key] = spaceKeys.mergeLists(b[key], a[key]);
        return out;
      },
      merge3: (b, l, r) => {
        const cb = b ? spaceKeys.canonCookies(b, cfg.profiles) : null;
        const a = spaceKeys.canonCookies(l, cfg.profiles);
        const c2 = spaceKeys.canonCookies(r, cfg.profiles);
        const ck = (c) => [c.name, String(c.domain || '').replace(/^\./, ''), c.path || '/'].join('|');
        const out = {};
        for (const key of new Set([...Object.keys(a), ...Object.keys(c2)])) {
          out[key] = M3.list3(cb ? sArr(cb[key]) : null, a[key], c2[key], ck, (x, y) => ((y.expirationDate || 0) > (x.expirationDate || 0) ? y : x));
        }
        return out;
      },
      valid: (d) => d && typeof d === 'object' && !Array.isArray(d),
      count: (d) => Object.values(sObj(d)).reduce((n, l) => n + sArr(l).length, 0)
    },
    history: {
      label: 'تاریخچه',
      hint: 'پاک‌کردن تاریخچه (همه / امروز / هفته / یک ردیف / یک سایت با جارو) روی کامپیوترهای دیگر هم اعمال می‌شود؛ بازدیدهای بعد از پاک‌کردن می‌مانند.',
      keepCopy: false,
      // v91.10: a row also carries the fixed key of its Space (`ps`; '' = general) because Space ids differ between computers; `purges` = synced deletions
      get: () => ({ items: history.snapshot().map((i) => ({ ...i, ps: histPs(i.profile) })), purges: clone(cfg.historyPurges) }),
      view: (d) => [sArr(d.purges).map((p) => history.cleanPurge(p)).filter(Boolean).map((p) => [p.t, p.from || '', p.host || '', p.url || '', p.ps === undefined ? '-' : p.ps].join('|')).join(','), ...sArr(d.items).map((i) => (i.ps !== undefined ? i.ps : i.profile || '') + '|' + i.time + '|' + i.url)],
      apply: (d) => {
        cfg.historyPurges = history.mergePurges(cfg.historyPurges, d.purges);
        writeCfg();
        history.replaceAll(history.applyPurges(histRowsLocal(d.items), cfg.historyPurges), cfg.history.max);
      },
      merge: (l, r) => {
        const purges = history.mergePurges(l.purges, r.purges);
        const map = new Map();
        for (const i of [...histRowsLocal(r.items), ...histRowsLocal(l.items)]) {
          const k = histKey(i);
          map.set(k, i);
        }
        return { items: history.applyPurges([...map.values()], purges), purges };
      },
      merge3: (b, l, r) => {
        const purges = history.mergePurges(l.purges, r.purges);
        const items = M3.list3(b && histRowsLocal(b.items), histRowsLocal(l.items), histRowsLocal(r.items), histKey);
        return { items: history.applyPurges(items, purges), purges };
      },
      valid: (d) => d && Array.isArray(d.items),
      count: (d) => sArr(d.items).length
    },
    session: {
      label: 'تب‌های باز',
      hint: 'فقط هنگام باز شدن مرورگر گرفته می‌شود: تب‌های کامپیوتری که آخر استفاده شده',
      startOnly: true,
      keepCopy: false,
      get: () => ({ session: clone(sArr(cfg.session)), activeIndex: cfg.activeIndex || 0 }),
      view: (d) => d.session,
      apply: (d) => {
        cfg.session = clone(sArr(d.session));
        cfg.activeIndex = Math.max(0, parseInt(d.activeIndex, 10) || 0);
        writeCfg();
      },
      valid: (d) => d && Array.isArray(d.session),
      count: (d) => sArr(d.session).length
    }
  };
}
const stableKey = (x) => JSON.stringify(x);

// v58: folders where pCloud keeps its files (found only if they exist on this computer)
function syncCandidates() {
  return cloudApps.pcloudFolders(app.getPath('home')).map((p) => ({ provider: 'pcloud', path: p }));
}

// ---- ONE password per computer (no Secret Key). Typed once in Settings -> Sync, kept here (encrypted by Windows, this user, this computer only)
// and used for everything: the sync files and Hadi Drive (the drive opens by itself when this password is set).
const masterFile = () => path.join(app.getPath('userData'), 'master-cred.bin');
function masterLoad() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const j = JSON.parse(safeStorage.decryptString(fs.readFileSync(masterFile())));
    return j && typeof j.pw === 'string' && j.pw ? { pw: j.pw } : null;
  } catch { return null; }
}
function masterSave(pw) {
  try {
    if (!safeStorage.isEncryptionAvailable()) { logger.log('warn', 'master password: Windows encryption is not available, not saved'); return false; }
    fs.writeFileSync(masterFile(), safeStorage.encryptString(JSON.stringify({ pw: String(pw) })));
    return true;
  } catch (e) { logger.log('warn', 'master password not saved: ' + e.message); return false; }
}
const syncMirrorDir = () => path.join(app.getPath('userData'), 'server-mirror');
function serverToken() {
  try { return cfg.sync.server.tokenEnc && safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(cfg.sync.server.tokenEnc, 'base64')) : ''; } catch { return ''; }
}
let serverObj = null;
const theServer = () => serverObj || (serverObj = serverSync.create({ mirrorDir: syncMirrorDir(), getServer: () => ({ url: cfg.sync.server.url, token: serverToken() }) }));
function masterClear() { try { fs.rmSync(masterFile(), { force: true }); } catch { /* gone */ } }

// v55: the cloud program (pCloud): state, settings, start now
ipcMain.handle('ca:state', async (e) => {
  if (!fromSettings(e)) return null;
  const out = {};
  for (const k of ['pcloud']) out[k] = { ...(await cloudApps.status(k, cfg.cloudApps[k].exe)), auto: cfg.cloudApps[k].auto, chosen: cfg.cloudApps[k].exe };
  return out;
});
ipcMain.handle('ca:save', (e, kind, d) => {
  if (!fromSettings(e) || !cfg.cloudApps[kind] || !d || typeof d !== 'object') return false;
  if (d.auto !== undefined) cfg.cloudApps[kind].auto = !!d.auto;
  if (d.exe !== undefined) cfg.cloudApps[kind].exe = String(d.exe || '').trim().slice(0, 500);
  writeCfg();
  return true;
});
ipcMain.handle('ca:pickExe', async (e, kind) => {
  if (!fromSettings(e) || !cloudApps.KINDS[kind]) return null;
  const r = await dialog.showOpenDialog(win, { title: T('برنامهٔ ') + cloudApps.KINDS[kind].label, properties: ['openFile'], filters: [{ name: 'EXE', extensions: ['exe'] }] });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});
ipcMain.handle('ca:launch', async (e, kind) => {
  if (!fromSettings(e) || !cloudApps.KINDS[kind]) return { ok: false };
  const r = await cloudApps.ensure(kind, cfg.cloudApps[kind].exe);
  if (!r.found) return { ok: false, error: 'برنامه روی این کامپیوتر پیدا نشد؛ مسیر برنامه را خودت انتخاب کن' };
  return { ok: true, already: r.running && !r.launched };
});

// ---- v56: Hadi Drive. The page (hadidrive://app/) shows the files; HadiDrive.exe does the work. This is the bridge between them.
const DRIVE_RE = /^hadidrive:\/\/app\//;
const fromDrive = (e) => {
  try {
    return DRIVE_RE.test(e.senderFrame ? e.senderFrame.url : e.sender.getURL());
  } catch {
    return false;
  }
};
let driveReal = null;
const driveMgr = new Proxy({}, {
  get: (_t, k) => {
    if (!driveReal) {
      driveReal = driveMgrLib.create({
        app,
        getCfg: () => cfg,
        dataDir: app.getPath('userData'),
        log: (lvl, msg) => logger.log(lvl, msg),
        notify: (st) => { for (const wc of allWebContents.getAllWebContents()) { try { if (!wc.isDestroyed() && DRIVE_RE.test(wc.getURL())) wc.send('hdrive:engine', st); } catch { /* closing */ } } },
        credentials: () => masterLoad() // the sync password opens the drive
      });
    }
    return driveReal[k];
  }
});
ipcMain.handle('hdrive:info', async (e) => {
  if (!fromDrive(e)) return { ok: false, error: 'not allowed' };
  const r = await driveMgr.ensure();
  return r.ok ? { ok: true, port: r.port, token: r.token } : { ok: false, error: r.error, hint: r.hint };
});
const drivePick = async (e, title, props, filters) => {
  if (!fromDrive(e)) return null;
  const r = await dialog.showOpenDialog(win, { title: T(title), properties: props, filters, defaultPath: app.getPath('downloads') });
  return r.canceled ? [] : r.filePaths;
};
ipcMain.handle('hdrive:pickFiles', (e) => drivePick(e, 'آپلود فایل', ['openFile', 'multiSelections']));
ipcMain.handle('hdrive:pickFolder', (e) => drivePick(e, 'آپلود پوشه', ['openDirectory', 'multiSelections']));
ipcMain.handle('hdrive:pickKey', async (e) => { // v68: the key file of a locked topic
  const r = await drivePick(e, 'فایل کلید تاپیک قفل‌دار', ['openFile'], [{ name: 'Hadi Drive key', extensions: ['hdlock'] }, { name: 'All', extensions: ['*'] }]);
  return r && r[0] ? r[0] : null;
});
// v71: "open with the Windows program": the file is saved in a private temporary folder under the user data folder and opened with shell.openPath
const hdOpenRoot = () => path.join(app.getPath('userData'), 'hd-open');
function hdOpenWipe() { try { fs.rmSync(hdOpenRoot(), { recursive: true, force: true }); } catch { /* a player still holds a file: it is wiped at the next start */ } }
// v84: a file opened with a Windows program is a decrypted copy. It stays while the player holds it (a paused film is fine, the drive / key may be
// open or closed); as soon as the player lets go of it (stopped, closed) it is deleted in the background. If the browser is closed first, a tiny
// detached helper keeps trying (up to ~4 hours) so the copy never stays on the disk.
const hdOpened = new Map(); // temp folder -> { at } (only folders that were really handed to a program)
let hdSweepTimer = null;
function hdTryRm(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* still in use by the player */ } return !fs.existsSync(dir); }
function hdSweep() {
  const now = Date.now();
  for (const [dir, o] of hdOpened) if (now - o.at >= 90000 && hdTryRm(dir)) hdOpened.delete(dir); // 90 s: the player needs time to open it
  if (!hdOpened.size && hdSweepTimer) { clearInterval(hdSweepTimer); hdSweepTimer = null; }
}
function hdSpawnCleaner() {
  try {
    const root = hdOpenRoot();
    const left = fs.existsSync(root) ? fs.readdirSync(root).map((n) => path.join(root, n)) : [];
    if (!left.length) return;
    const code = "const fs=require('fs');const l=JSON.parse(process.argv[1]);let n=0;(function t(){l.forEach(function(d){try{fs.rmSync(d,{recursive:true,force:true})}catch(e){}});if(l.every(function(d){return !fs.existsSync(d)})||++n>2880)process.exit(0);setTimeout(t,5000)})()";
    const c = require('child_process').spawn(process.execPath, ['-e', code, JSON.stringify(left)], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    c.unref();
  } catch { /* the next start wipes the folder anyway */ }
}
// a file without an extension (like «Afghan») has no program in Windows: the extension is guessed from the first bytes
function hdGuessExt(p) {
  try {
    const fd = fs.openSync(p, 'r'); const b = Buffer.alloc(16); fs.readSync(fd, b, 0, 16, 0); fs.closeSync(fd);
    const h = b.toString('latin1');
    if (h.slice(4, 8) === 'ftyp') return '.mp4';
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return '.mkv';
    if (h.startsWith('RIFF') && h.slice(8, 11) === 'AVI') return '.avi';
    if (h.startsWith('RIFF') && h.slice(8, 12) === 'WAVE') return '.wav';
    if (h.startsWith('ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return '.mp3';
    if (h.startsWith('%PDF')) return '.pdf';
    if (b[0] === 0xff && b[1] === 0xd8) return '.jpg';
    if (h.startsWith('\x89PNG')) return '.png';
    if (h.startsWith('GIF8')) return '.gif';
    if (h.startsWith('RIFF') && h.slice(8, 12) === 'WEBP') return '.webp';
    if (h.startsWith('PK\x03\x04')) return '.zip';
  } catch { /* unreadable */ }
  return '';
}
ipcMain.handle('hdrive:tempDir', (e) => {
  if (!fromDrive(e)) return null;
  fs.mkdirSync(hdOpenRoot(), { recursive: true });
  return fs.mkdtempSync(path.join(hdOpenRoot(), 'f-'));
});
const hdInRoot = (dir) => { const root = path.resolve(hdOpenRoot()) + path.sep; const d = path.resolve(String(dir || '')); return d.startsWith(root) ? d : null; };
ipcMain.handle('hdrive:openFile', async (e, dir, name) => {
  if (!fromDrive(e)) return 'not allowed';
  const d = hdInRoot(dir);
  let p = d ? path.join(d, path.basename(String(name || ''))) : '';
  if (!d || !fs.existsSync(p)) return 'فایل پیدا نشد';
  if (!path.extname(p)) { const x = hdGuessExt(p); if (x) { try { fs.renameSync(p, p + x); p += x; } catch { /* opened as it is */ } } }
  hdOpened.set(d, { at: Date.now() });
  if (!hdSweepTimer) hdSweepTimer = setInterval(hdSweep, 10000);
  const err = await shell.openPath(p);
  if (err) { hdOpened.delete(d); hdTryRm(d); }
  return err || ''; // '' = opened
});
ipcMain.handle('hdrive:tempDiscard', (e, dir) => { // the copy failed or was cancelled: nothing may stay behind
  if (!fromDrive(e)) return false;
  const d = hdInRoot(dir);
  if (d) { hdOpened.delete(d); hdTryRm(d); }
  return true;
});
ipcMain.handle('hdrive:pickSaveDir', async (e) => { const r = await drivePick(e, 'ذخیره در پوشهٔ…', ['openDirectory', 'createDirectory']); return r && r[0] ? r[0] : null; });
ipcMain.handle('hdrive:pickExe', async (e) => {
  const r = await drivePick(e, 'برنامهٔ Hadi Drive', ['openFile'], [{ name: 'EXE', extensions: ['exe'] }]);
  if (!r || !r[0]) return null;
  cfg.drive.exe = r[0];
  writeCfg();
  return r[0];
});
// the sync password of this computer. The drive page uses it to make or re-key a drive; it goes no further than the local engine.
ipcMain.handle('hdrive:master', (e) => { if (!fromDrive(e)) return null; return masterLoad(); });
ipcMain.handle('hdrive:hasSaved', (e) => fromDrive(e) && !!masterLoad());
ipcMain.handle('hdrive:unlockSaved', async (e, code) => (fromDrive(e) ? driveMgr.unlockSaved(String(code || '')) : { error: 'not allowed' }));
ipcMain.handle('hdrive:engine', async (e, action) => {
  if (!fromDrive(e)) return false;
  if (action === 'restart') return driveMgr.restart();
  if (action === 'log') return shell.openPath(driveMgr.logFile());
  return false;
});
// settings page
ipcMain.handle('dr:state', async (e) => {
  if (!fromSettings(e)) return null;
  return { cfg: { auto: !!cfg.drive.auto, exe: cfg.drive.exe, proxy: cfg.drive.proxy, master: !!masterLoad() }, status: await driveMgr.status() };
});
ipcMain.handle('dr:save', (e, d) => {
  if (!fromSettings(e) || !d || typeof d !== 'object') return false;
  if (d.auto !== undefined) cfg.drive.auto = !!d.auto;
  if (d.exe !== undefined) cfg.drive.exe = String(d.exe || '').trim().slice(0, 500);
  if (d.proxy !== undefined) cfg.drive.proxy = String(d.proxy || 'auto').trim().slice(0, 200) || 'auto';
  writeCfg();
  return true;
});
ipcMain.handle('dr:pickExe', async (e) => {
  if (!fromSettings(e)) return null;
  const r = await dialog.showOpenDialog(win, { title: T('برنامهٔ Hadi Drive'), properties: ['openFile'], filters: [{ name: 'EXE', extensions: ['exe'] }] });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});
ipcMain.handle('dr:cache', async (e, action, arg) => {
  if (!fromSettings(e)) return { ok: false };
  if (action === 'open') {
    const d = path.join(driveMgr.dataDir(), 'cache');
    try { fs.mkdirSync(d, { recursive: true }); } catch { /* shown by openPath */ }
    const err = await shell.openPath(d);
    return { ok: !err, error: err || '', dir: d };
  }
  const a = arg && typeof arg === 'object' ? arg : {};
  let r;
  if (action === 'info') r = await driveMgr.request('GET', '/api/cache/breakdown');
  else if (action === 'clear') r = await driveMgr.request('POST', '/api/cache/clear', { cats: Array.isArray(a.cats) ? a.cats.map(String).slice(0, 8) : [] });
  else if (action === 'limit') r = await driveMgr.request('POST', '/api/cache/limit', { max: Number(a.max) });
  else if (action === 'keep') r = await driveMgr.request('POST', '/api/cache/keep', { days: Number(a.days) });
  else return { ok: false };
  const b = r.body || {};
  if (!r.ok) return { ok: false, locked: b.error === 'locked' || r.status === 409 || r.status === 423, error: b.message || b.error || 'پاسخی نیامد' };
  return { ok: true, info: b.cats ? b : (action === 'info' ? b : null) };
});
ipcMain.handle('dr:action', async (e, action) => {
  if (!fromSettings(e)) return { ok: false };
  if (action === 'start') { const r = await driveMgr.ensure(); return { ok: !!r.ok, error: r.error, hint: r.hint }; }
  if (action === 'stop') { await driveMgr.stop(); return { ok: true }; }
  if (action === 'restart') { const r = await driveMgr.restart(); return { ok: !!r.ok, error: r.error, hint: r.hint }; }
  if (action === 'log') { await shell.openPath(driveMgr.logFile()); return { ok: true }; }
  return { ok: false };
});

ipcMain.handle('sy:state', async (e) => {
  if (!fromSettings(e)) return null;
  try { await syncLib.autoUnlock(); } catch { /* shown as locked */ }
  return { cfg: { ...cfg.sync, server: { url: cfg.sync.server.url, hasToken: !!cfg.sync.server.tokenEnc } }, view: syncLib.view(), candidates: syncCandidates(), master: !!masterLoad(), now: Date.now() };
});
ipcMain.handle('sy:pickDir', async (e) => {
  if (!fromSettings(e)) return null;
  const r = await dialog.showOpenDialog(win, { title: T('پوشهٔ pCloud'), properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});
ipcMain.handle('sy:save', (e, d) => {
  if (!fromSettings(e) || !d || typeof d !== 'object') return { ok: false, error: 'نامعتبر' };
  const s = cfg.sync;
  if (d.dir !== undefined) { s.dir = String(d.dir || '').trim().slice(0, 500); if (s.dir) delete s.moved; }
  if (d.server && typeof d.server === 'object') {
    if (d.server.url !== undefined) s.server.url = String(d.server.url || '').trim().slice(0, 300);
    if (d.server.token) {
      if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'ذخیرهٔ امن توکن روی این سیستم ممکن نیست' };
      s.server.tokenEnc = safeStorage.encryptString(String(d.server.token).trim().slice(0, 300)).toString('base64');
    }
  }
  if (d.interval !== undefined) s.interval = Math.max(1, Math.min(240, parseInt(d.interval, 10) || 10));
  if (d.cats && typeof d.cats === 'object') {
    for (const id of Object.keys(syncCats())) if (d.cats[id] !== undefined) s.cats[id] = !!d.cats[id];
  }
  if (d.enabled !== undefined) {
    const on = !!d.enabled;
    if (on && (!s.dir || !fs.existsSync(s.dir))) return { ok: false, error: 'اول پوشهٔ pCloud را انتخاب کن (پوشه باید روی این کامپیوتر وجود داشته باشد)' };
    s.enabled = on;
    if (on) delete s.moved;
  }
  writeCfg();
  syncLib.restartTimer();
  if (s.enabled) syncLib.schedule(d.enabled !== undefined ? 1500 : 8000);
  return { ok: true };
});
// v70: try the server (address + token) without saving anything
ipcMain.handle('sy:serverTest', async (e, d) => {
  if (!fromSettings(e) || !d) return { ok: false, error: 'نامعتبر' };
  try {
    const url = String(d.url || cfg.sync.server.url || '').trim();
    const token = d.token ? String(d.token).trim() : serverToken();
    const t = serverSync.create({ mirrorDir: syncMirrorDir(), getServer: () => ({ url, token }), timeoutMs: 8000 });
    await t.ping();
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message || String(err) }; }
});
ipcMain.handle('sy:resetSeen', (e) => {
  if (!fromSettings(e)) return false;
  syncLib.resetSeen();
  syncLib.schedule(500);
  return true;
});
ipcMain.handle('sy:run', async (e) => {
  if (!fromSettings(e)) return null;
  const r = await syncLib.run('manual');
  return { result: r, view: syncLib.view() };
});
// v57: the password of the sync (what protects passwords / cookies in the cloud folder)
ipcMain.handle('sy:protSet', async (e, d) => {
  if (!fromSettings(e) || !d) return { ok: false, error: 'نامعتبر' };
  try {
    await syncLib.setPassword(String(d.password || ''));
    masterSave(String(d.password || ''));
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message || String(err) }; }
});
ipcMain.handle('sy:protJoin', async (e, d) => {
  if (!fromSettings(e) || !d) return { ok: false, error: 'نامعتبر' };
  try {
    await syncLib.joinPassword(String(d.password || ''));
    masterSave(String(d.password || ''));
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message || String(err) }; }
});
ipcMain.handle('sy:protForget', (e) => {
  if (!fromSettings(e)) return false;
  syncLib.forgetKey();
  masterClear();
  return true;
});
// v74: the reset of this computer from the cloud needs the newest program (the one on GitHub is the reference): old code is exactly what makes a
// computer wrong. Nothing is reset when GitHub can not be asked.
// v91.2: «reset this computer from the cloud» was removed (UI and IPC)
// v91: the sync report (to send to whoever looks into a problem), saved as a file, and the clean-up of leftovers in the cloud folder
function syncReportExtra() {
  let host = '';
  try { host = new URL(/^https?:/i.test(cfg.sync.server.url) ? cfg.sync.server.url : 'https://' + cfg.sync.server.url).host; } catch { /* none */ }
  return {
    system: [
      'os: ' + os.type() + ' ' + os.release() + ' ' + os.arch() + ', locale ' + app.getLocale(),
      'electron ' + process.versions.electron + ', chrome ' + process.versions.chrome + ', node ' + process.versions.node + ', packaged ' + app.isPackaged,
      'userData: ' + app.getPath('userData') + ', running for ' + Math.round(process.uptime() / 60) + ' min',
      'server host: ' + (host || '-')
    ],
    mainLog: logger.tail(60)
  };
}
ipcMain.handle('sy:report', async (e) => {
  if (!fromSettings(e)) return null;
  try { return { ok: true, text: await syncLib.report(syncReportExtra()) }; } catch (err) { return { ok: false, error: err.message || String(err) }; }
});
ipcMain.handle('sy:reportSave', async (e, text) => {
  if (!fromSettings(e) || typeof text !== 'string' || text.length > 4e6) return { ok: false, error: 'نامعتبر' };
  const d = new Date();
  const stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + '_' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
  const r = await dialog.showSaveDialog(win, { title: T('ذخیرهٔ گزارش همگام‌سازی'), defaultPath: path.join(app.getPath('documents'), 'HadiBrowser-sync-log-' + stamp + '.txt'), filters: [{ name: 'Text', extensions: ['txt'] }] });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  try { fs.writeFileSync(r.filePath, '\ufeff' + text); return { ok: true, path: r.filePath }; } catch (err) { return { ok: false, error: err.message || String(err) }; }
});
ipcMain.handle('sy:clearLog', (e) => {
  if (!fromSettings(e)) return false;
  syncLib.clearLog();
  return true;
});

ipcMain.handle('s:dataDir', (e) => (fromSettings(e) ? app.getPath('userData') : ''));
// v91.1: how much space the whole data folder takes, and which items take most of it
ipcMain.handle('s:dataSize', async (e) => {
  if (!fromSettings(e)) return null;
  const root = app.getPath('userData');
  let list = [];
  try { list = await fs.promises.readdir(root, { withFileTypes: true }); } catch { /* the folder is not readable */ }
  let total = 0;
  const parts = [];
  for (const en of list) {
    const p = path.join(root, en.name);
    let size = 0;
    try { size = en.isDirectory() ? await dirSize(p) : (await fs.promises.stat(p)).size; } catch { /* vanished */ }
    total += size;
    parts.push({ name: en.name, size, dir: en.isDirectory() });
  }
  parts.sort((a, b) => b.size - a.size);
  return { total, parts: parts.slice(0, 8) };
});
ipcMain.handle('bk:openFolder', (e) => {
  if (!fromSettings(e)) return false;
  shell.openPath(app.getPath('userData'));
  return true;
});


// ---- passwords (settings page)
const spaceChoices = () => [{ id: 'general', name: 'عمومی' }].concat(cfg.profiles.map((p) => ({ id: p.id, name: p.name })));
ipcMain.handle('pw:status', (e) => {
  if (!fromSettings(e)) return null;
  return { exists: pwlib.exists(), unlocked: pwlib.isUnlocked(), legacy: pwlib.needsMaster(), offer: !!cfg.pwOffer, spaces: spaceChoices(), never: cfg.pwNever };
});
ipcMain.handle('pw:setup', (e, a, b) => (fromSettings(e) ? (String(a) === String(b) ? pwlib.setup(String(a)) : { ok: false, error: 'دو رمز یکسان نیستند' }) : { ok: false }));
ipcMain.handle('pw:unlock', (e, a) => {
  if (!fromSettings(e)) return { ok: false };
  const r = pwlib.unlock(String(a));
  if (r.ok) for (const t of tabs.values()) t.view.webContents.send('pw-retry');
  broadcast();
  return r;
});
// v27: there is no lock and no master password any more (the passwords are open as soon as the browser starts)
ipcMain.handle('pw:lock', () => false);
ipcMain.handle('pw:changeMaster', () => ({ ok: false, error: 'رمز اصلی دیگر وجود ندارد' }));
ipcMain.handle('pw:list', (e, space) => (fromSettings(e) && pwlib.isUnlocked() ? pwlib.list(space && space !== 'all' ? String(space) : '') : null));
ipcMain.handle('pw:reveal', (e, id) => {
  if (!fromSettings(e) || !pwlib.isUnlocked()) return null;
  const en = pwlib.get(String(id));
  return en ? en.pass : null;
});
let clipTimer = null;
ipcMain.handle('pw:copy', (e, id) => {
  if (!fromSettings(e) || !pwlib.isUnlocked()) return false;
  const en = pwlib.get(String(id));
  if (!en) return false;
  clipboard.writeText(en.pass);
  clearTimeout(clipTimer);
  clipTimer = setTimeout(() => {
    if (clipboard.readText() === en.pass) clipboard.clear(); // do not leave a password on the clipboard
  }, 30000);
  return true;
});
ipcMain.handle('pw:delete', (e, id) => {
  if (!fromSettings(e)) return false;
  const r = pwlib.remove(String(id));
  broadcast();
  return r;
});
ipcMain.handle('pw:move', (e, id, space) => { // v91.2: move a login to another Space
  if (!fromSettings(e) || !pwlib.isUnlocked()) return { ok: false, error: 'قفل رمزها بسته است' };
  if (space !== 'general' && !profileById(space)) return { ok: false, error: 'فضا پیدا نشد' };
  const r = pwlib.move(String(id), space);
  broadcast();
  return r;
});
ipcMain.handle('pw:add', (e, d) => {
  if (!fromSettings(e) || !d || !pwlib.isUnlocked()) return { ok: false, error: 'قفل رمزها بسته است' };
  let origin = '';
  try {
    origin = new URL(normalizeAppUrl(String(d.url || ''))).origin;
  } catch {
    return { ok: false, error: 'آدرس سایت درست نیست' };
  }
  if (!/^https?:/i.test(origin)) return { ok: false, error: 'آدرس سایت درست نیست' };
  const sp = d.space === 'general' || profileById(d.space) ? d.space : 'general';
  const r = pwlib.save({ space: sp, origin, user: d.user, pass: d.pass });
  broadcast();
  return r;
});
// v16: get the password file (to move it to another computer) / bring one in
ipcMain.handle('pw:exportFile', async (e) => {
  if (!fromSettings(e)) return { ok: false };
  if (!pwlib.isUnlocked()) return { ok: false, error: 'هنوز رمزی ذخیره نشده است' };
  const stamp = new Date().toISOString().slice(0, 10);
  const r = await dialog.showSaveDialog(win, {
    title: 'دریافت فایل رمزها',
    defaultPath: path.join(app.getPath('documents'), `HadiBrowser-passwords-${stamp}.hbpw`),
    filters: [{ name: 'HadiBrowser passwords', extensions: ['hbpw'] }]
  });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  const x = pwlib.exportCopy(r.filePath, (id) => (profileById(id) ? profileById(id).name : '')); // v28: no password; the file is AES-256 encrypted
  return x.ok ? { ok: true, path: r.filePath } : x;
});
ipcMain.handle('pw:pickImport', async (e) => {
  if (!fromSettings(e)) return null;
  const r = await dialog.showOpenDialog(win, {
    title: 'انتخاب فایل رمزها',
    properties: ['openFile'],
    filters: [
      { name: 'HadiBrowser / Bitwarden / CSV', extensions: ['hbpw', 'csv', 'json'] },
      { name: 'HadiBrowser passwords', extensions: ['hbpw'] },
      { name: 'Bitwarden / CSV / JSON', extensions: ['csv', 'json'] }
    ]
  });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});
// v21: what an import would do (nothing is changed): how many logins are new and how many are already there
// v28: also files from other password managers (Bitwarden .json / .csv, Chrome / Edge / Firefox / LastPass .csv)
const isForeignPw = (p) => /\.(csv|json)$/i.test(String(p));
const byName = (n) => { const p = cfg.profiles.find((x) => x.name === n); return p ? p.id : null; }; // v91.2: a Space of that name on this computer
ipcMain.handle('pw:importPreview', (e, p, master, space) => {
  if (!fromSettings(e) || typeof p !== 'string') return { ok: false };
  const ok = (id) => id === 'general' || !!profileById(id);
  if (!pwlib.isUnlocked()) return { ok: false, error: 'رمزها هنوز باز نشده‌اند' };
  if (isForeignPw(p)) return pwlib.importForeign(p, ok(space) ? space : 'general', true);
  return pwlib.importFrom(p, String(master || ''), ok, true, byName);
});
ipcMain.handle('pw:importFile', (e, p, master, space) => {
  if (!fromSettings(e) || typeof p !== 'string') return { ok: false };
  const ok = (id) => id === 'general' || !!profileById(id);
  const r = isForeignPw(p) ? pwlib.importForeign(p, ok(space) ? space : 'general', false) : pwlib.importFrom(p, String(master || ''), ok, false, byName);
  if (r.ok) for (const t of tabs.values()) t.view.webContents.send('pw-retry');
  broadcast();
  return r;
});
ipcMain.handle('pw:setOffer', (e, on) => {
  if (!fromSettings(e)) return false;
  cfg.pwOffer = !!on;
  writeCfg();
  return true;
});
ipcMain.handle('pw:clearNever', (e) => {
  if (!fromSettings(e)) return false;
  cfg.pwNever = [];
  writeCfg();
  return true;
});

// ---------------------------------------------------------------- site icons for the speed dial
const iconDir = () => path.join(app.getPath('userData'), 'icons');
const iconMiss = new Map(); // origin -> time of the last failed attempt (do not retry for a few hours)
const ICON_MAX_AGE = 14 * 86400000;

async function fetchLimited(url, ms = 4500, maxBytes = 400000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await electronNet.fetch(url, { signal: ctrl.signal, redirect: 'follow' });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > maxBytes) return null;
    return { buf, type: String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// the icon links a page declares, best (largest) first
function iconCandidates(html, origin) {
  const found = [];
  for (const tag of String(html).match(/<link\b[^>]*>/gi) || []) {
    const rel = (/\brel\s*=\s*["']([^"']+)["']/i.exec(tag) || [])[1] || '';
    const href = (/\bhref\s*=\s*["']([^"']+)["']/i.exec(tag) || [])[1];
    if (!href || !/\bicon\b/i.test(rel) || /mask-icon/i.test(rel)) continue;
    const sizes = (/\bsizes\s*=\s*["']([^"']+)["']/i.exec(tag) || [])[1] || '';
    const n = Math.max(0, ...(sizes.match(/\d+/g) || []).map(Number));
    const apple = /apple-touch-icon/i.test(rel);
    let url;
    try {
      url = new URL(href.replace(/&amp;/g, '&'), origin + '/').href;
    } catch {
      continue;
    }
    if (!/^https?:/i.test(url)) continue;
    found.push({ url, score: (apple ? 180 : n || (/\.ico(\?|$)/i.test(href) ? 16 : 32)) + (/\.svg(\?|$)/i.test(href) ? 400 : 0) });
  }
  return found.sort((a, b) => b.score - a.score).map((x) => x.url);
}

async function siteIcon(pageUrl) {
  let origin;
  try {
    const u = new URL(pageUrl);
    if (!/^https?:$/.test(u.protocol)) return '';
    origin = u.origin;
  } catch {
    return '';
  }
  const key = crypto.createHash('sha1').update(origin).digest('hex').slice(0, 16);
  const fileBin = path.join(iconDir(), key + '.bin');
  const fileMeta = path.join(iconDir(), key + '.json');
  try {
    const meta = JSON.parse(fs.readFileSync(fileMeta, 'utf8'));
    if (Date.now() - meta.time < ICON_MAX_AGE) return `data:${meta.mime};base64,${fs.readFileSync(fileBin).toString('base64')}`;
  } catch {
    /* not cached yet */
  }
  if (Date.now() - (iconMiss.get(origin) || 0) < 6 * 3600000) return '';

  const urls = [];
  const page = await fetchLimited(origin + '/', 4500, 600000);
  if (page && /html/.test(page.type || 'text/html')) urls.push(...iconCandidates(page.buf.toString('utf8', 0, 200000), origin));
  urls.push(origin + '/favicon.ico');
  for (const url of [...new Set(urls)].slice(0, 5)) {
    const r = await fetchLimited(url);
    if (!r || r.buf.length < 60) continue;
    let mime = r.type;
    if (!/^image\//.test(mime)) {
      if (!/\.ico(\?|$)/i.test(url)) continue;
      mime = 'image/x-icon';
    }
    try {
      fs.mkdirSync(iconDir(), { recursive: true });
      fs.writeFileSync(fileBin, r.buf);
      fs.writeFileSync(fileMeta, JSON.stringify({ origin, mime, time: Date.now(), from: url }));
    } catch {
      /* cache is optional */
    }
    return `data:${mime};base64,${r.buf.toString('base64')}`;
  }
  iconMiss.set(origin, Date.now());
  return '';
}

// ---------------------------------------------------------------- start-page background
// A picture picked in the settings is COPIED into <userData>/backgrounds, so deleting or moving the original does not
// change the start page. Only one custom picture is kept: choosing a new one replaces the old copy.
const bgDir = () => path.join(app.getPath('userData'), 'backgrounds');
const BG_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif' };
const BG_MAX = 25 * 1024 * 1024;
function bgFilePath() {
  const f = cfg.newtabBg && cfg.newtabBg.file;
  if (!f || !BG_FILE_RE.test(f)) return '';
  const p = path.join(bgDir(), f);
  return fs.existsSync(p) ? p : '';
}
function bgDataUrl() {
  const p = bgFilePath();
  if (!p) return '';
  try {
    return `data:${BG_MIME[path.extname(p).slice(1).toLowerCase()] || 'image/jpeg'};base64,${fs.readFileSync(p).toString('base64')}`;
  } catch {
    return '';
  }
}
function notifyBackground() {
  for (const t of tabs.values()) {
    if (isNewtabUrl(t.view.webContents.getURL())) t.view.webContents.send('nt-bg-changed');
  }
}
ipcMain.handle('bg:preview', (e) => (fromSettings(e) ? bgDataUrl() : ''));
ipcMain.handle('bg:mode', (e, mode) => {
  if (!fromSettings(e) || !['default', 'custom', 'none'].includes(mode)) return false;
  if (mode === 'custom' && !bgFilePath()) return false; // no picture of the user's own yet
  cfg.newtabBg.mode = mode;
  writeCfg();
  notifyBackground();
  return true;
});
ipcMain.handle('bg:pick', async (e) => {
  if (!fromSettings(e)) return { error: 'DENIED' };
  const r = await dialog.showOpenDialog(win, {
    title: 'انتخاب تصویر پس‌زمینهٔ صفحهٔ شروع',
    properties: ['openFile'],
    filters: [{ name: 'تصویر', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  const src = r.filePaths[0];
  const ext = path.extname(src).slice(1).toLowerCase();
  if (!BG_MIME[ext]) return { error: 'TYPE' };
  try {
    if (fs.statSync(src).size > BG_MAX) return { error: 'SIZE' };
    fs.mkdirSync(bgDir(), { recursive: true });
    const name = `bg-${Date.now()}.${ext}`;
    fs.copyFileSync(src, path.join(bgDir(), name));
    const old = bgFilePath();
    cfg.newtabBg = { mode: 'custom', file: name };
    writeCfg();
    if (old && path.basename(old) !== name) fs.rmSync(old, { force: true }); // the previous copy is no longer needed
    notifyBackground();
    return { ok: true, preview: bgDataUrl() };
  } catch (err) {
    logger.log('error', 'background copy failed', { message: String(err && err.message) });
    return { error: 'COPY' };
  }
});

// ---------------------------------------------------------------- IPC (new-tab page)
ipcMain.handle('nt:background', (e) => (fromNewtab(e) ? { mode: cfg.newtabBg.mode === 'custom' && !bgFilePath() ? 'default' : cfg.newtabBg.mode, url: cfg.newtabBg.mode === 'custom' ? bgDataUrl() : '' } : null));
// same suggestions as the address bar (history first; Google's too when remote = true)
ipcMain.handle('nt:suggest', async (e, text, remote) => {
  if (!fromNewtab(e)) return [];
  text = String(text || '').trim().slice(0, 200);
  if (!text) return [];
  const local = cfg.suggest.history ? suggest.fromHistory(history.list({ q: text.replace(/^https?:\/\//i, '').replace(/^www\./i, ''), limit: 1500 }).items, text) : [];
  if (!remote || !cfg.suggest.google || text.length < 2 || /^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return local;
  const g = await suggest.google(text);
  const seen = new Set(local.map((i) => i.text.toLowerCase()));
  const room = Math.max(3, 9 - local.length);
  return [...local, ...g.filter((x) => !seen.has(x.toLowerCase())).slice(0, room).map((x) => ({ type: 'search', text: x }))].slice(0, 9);
});
// v46: the user picks his own picture for a speed dial (the site's own logo is sometimes missing or wrong)
ipcMain.handle('nt:pickIcon', async (e) => {
  if (!isNewtabUrl(e.sender.getURL())) return null;
  const r = await dialog.showOpenDialog(win, { title: T('عکس سایت'), properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'ico', 'bmp', 'gif'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  try {
    const img = nativeImage.createFromPath(r.filePaths[0]);
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize();
    const side = Math.min(width, height);
    // square, centred, 96 px: sharp on a high-DPI screen and small enough to keep in the settings
    const out = img.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side }).resize({ width: 96, height: 96, quality: 'best' }).toDataURL();
    return goodIcon(out) ? out : null;
  } catch {
    return null;
  }
});
// ---- v54/v92: manager of the speed dials (Settings > Bookmarks): the one list and the shared pictures
ipcMain.handle('sd:get', (e) => {
  if (!fromSettings(e)) return null;
  return { syncOn: !!cfg.sync.enabled, apps: withPics(cfg.apps) };
});
ipcMain.handle('sd:save', (e, apps) => {
  if (!fromSettings(e)) return false;
  cfg.apps = sdCleanApps(apps);
  writeCfg();
  notifyNewtabs();
  return true;
});
ipcMain.handle('sd:pickPic', async (e, url) => {
  if (!fromSettings(e) || typeof url !== 'string') return null;
  const r = await dialog.showOpenDialog(win, { title: T('عکس سایت'), properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'ico', 'bmp', 'gif'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  try {
    const img = nativeImage.createFromPath(r.filePaths[0]);
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize();
    const side = Math.min(width, height);
    const out = img.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side }).resize({ width: 96, height: 96, quality: 'best' }).toDataURL();
    if (!goodIcon(out)) return null;
    sdSetPic(url, out);
    notifyNewtabs();
    return out;
  } catch {
    return null;
  }
});
ipcMain.handle('sd:clearPic', (e, url) => {
  if (!fromSettings(e) || typeof url !== 'string') return false;
  const ok = sdSetPic(url, '');
  notifyNewtabs();
  return ok;
});
ipcMain.handle('nt:siteIcon', (e, url) => (fromNewtab(e) ? siteIcon(url) : ''));
const fromNewtab = (e) => isNewtabUrl(e.sender.getURL());

ipcMain.handle('nt:getConfig', (e) => {
  if (!fromNewtab(e)) return null;
  return { apps: cfg.apps.map((a) => ({ ...a, icon: sdPicOf(a.url) || a.icon || '' })), engines: Object.keys(cfg.engines), defaultEngine: cfg.defaultEngine, typeToSearch: cfg.typeToSearch };
});
ipcMain.handle('nt:saveApps', (e, apps) => {
  if (!fromNewtab(e) || !Array.isArray(apps)) return false;
  const clean = [];
  for (const a of apps) {
    if (!a || typeof a.name !== 'string' || typeof a.url !== 'string') continue;
    const name = a.name.trim().slice(0, 40);
    const url = normalizeAppUrl(a.url);
    if (!name || !url) continue;
    // v54: a picture he chose goes to the store shared by all computers; "clearPic" removes it; the tile keeps only our own App/ pictures
    if (typeof a.icon === 'string' && goodIcon(a.icon)) {
      if (a.icon !== sdPicOf(url)) sdSetPic(url, a.icon);
    } else if (a.clearPic) {
      sdSetPic(url, '');
    }
    clean.push({ name, url, ...(typeof a.icon === 'string' && /^App\/[\w.\-]+$/.test(a.icon) ? { icon: a.icon } : {}) });
  }
  cfg.apps = clean;
  writeCfg();
  return true;
});
ipcMain.on('nt:open', (e, text) => {
  if (!fromNewtab(e)) return;
  createTab(resolveInput(text), true, { source: 'address' });
});
ipcMain.on('nt:go', (e, text) => {
  if (!fromNewtab(e)) return;
  const tab = tabOfWC(e.sender);
  if (tab) navigateTab(tab, resolveInput(text), 'address');
});

// ---------------------------------------------------------------- address-bar suggestions
// The list is its own small view that sits on top of the page views (the toolbar page is underneath them).
const SUG_ROW = 34;
let suggestView = null;
const sg = { items: [], query: '', index: -1, seq: 0, visible: false, rect: null, timer: null };

function ensureSuggestView() {
  if (!suggestView) {
    suggestView = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, 'suggest-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
    });
    suggestView.webContents.loadFile(path.join(__dirname, 'suggest', 'suggest.html'));
    suggestView.setBackgroundColor('#00000000');
    // v21.1: the list is only for the mouse; if it ever gets the keyboard focus (first time it is created / loaded) give it back
    // to the toolbar at once, otherwise the address bar loses focus after the first typed character and the list closes
    suggestView.webContents.on('focus', () => {
      if (sg.visible && win && !win.isDestroyed()) win.webContents.focus();
    });
  }
  return suggestView;
}
function pushSuggest() {
  if (!suggestView) return;
  const wc = suggestView.webContents;
  const send = () => wc.send('suggest-data', { items: sg.items, index: sg.index });
  if (wc.isLoading()) wc.once('did-finish-load', send);
  else send();
}
function hideSuggest() {
  sg.seq++; // also cancels a Google request that is still on its way
  clearTimeout(sg.timer);
  hideSuggestView();
}
function hideSuggestView() {
  if (suggestView && sg.visible && win && !win.isDestroyed()) {
    try {
      win.contentView.removeChildView(suggestView);
    } catch {
      /* already removed */
    }
  }
  sg.visible = false;
  sg.items = [];
  sg.index = -1;
}
function showSuggest() {
  if (!win || win.isDestroyed() || !sg.items.length || !sg.rect) return hideSuggestView();
  const v = ensureSuggestView();
  const [w] = win.getContentSize();
  const left = Math.max(0, Math.round(sg.rect.left));
  const width = Math.max(120, Math.min(Math.round(sg.rect.width), w - left));
  v.setBounds({ x: left, y: Math.round(sg.rect.bottom) + 2, width, height: sg.items.length * SUG_ROW + 10 });
  win.contentView.addChildView(v); // adding again moves it above every page view
  sg.visible = true;
  pushSuggest();
}

ipcMain.on('ui:suggest', (e, text, rect) => {
  if (!fromUI(e)) return;
  text = String(text || '').trim().slice(0, 200);
  if (!text || !rect) return hideSuggest();
  sg.rect = { left: +rect.left || 0, bottom: +rect.bottom || 0, width: +rect.width || 300 };
  sg.query = text;
  sg.index = -1;
  const seq = ++sg.seq;
  const local = cfg.suggest.history ? suggest.fromHistory(history.list({ q: text.replace(/^https?:\/\//i, '').replace(/^www\./i, ''), limit: 1500 }).items, text) : [];
  sg.items = local;
  // v26: like Chrome, the bar is completed with the best matching site from the history (the user sees the full address)
  if (win && !win.isDestroyed()) {
    const top = local[0];
    const n = text.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
    let full = '';
    if (top && top.type === 'site' && /^[\w.-]+$/.test(n)) {
      const host = String(top.sub || '').replace(/^https?:\/\//, '').replace(/^www\./, '').toLowerCase();
      if (host.startsWith(n) && host.length > n.length) full = text.replace(/^(https?:\/\/)?(www\.)?.*$/i, (_m, a1, a2) => (a1 || '') + (a2 || '')) + host;
    }
    win.webContents.send('inline-complete', { query: text, full });
  }
  showSuggest();
  // v21: showing the list must not take the keyboard away from the address bar (the 2nd typed character was lost)
  if (win && !win.isDestroyed() && !win.webContents.isFocused()) win.webContents.focus();
  clearTimeout(sg.timer);
  if (cfg.suggest.google && text.length >= 2 && !/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    sg.timer = setTimeout(async () => {
      const g = await suggest.google(text);
      if (seq !== sg.seq || !g.length) return; // the user kept typing, or nothing came back
      const seen = new Set(local.map((i) => i.text.toLowerCase()));
      const room = Math.max(3, 9 - local.length);
      const extra = g.filter((x) => !seen.has(x.toLowerCase())).slice(0, room).map((x) => ({ type: 'search', text: x }));
      sg.items = [...local, ...extra].slice(0, 9);
      showSuggest();
    }, 180);
  }
});
ipcMain.handle('ui:suggestNav', (e, delta) => {
  if (!fromUI(e) || !sg.visible || !sg.items.length) return null;
  let i = sg.index + (delta > 0 ? 1 : -1);
  if (i < -1) i = sg.items.length - 1;
  if (i >= sg.items.length) i = -1;
  sg.index = i;
  pushSuggest();
  return { text: i >= 0 ? sg.items[i].text : sg.query };
});
ipcMain.on('ui:suggestHide', (e) => fromUI(e) && hideSuggest());
ipcMain.on('sg:pick', (e, index) => {
  if (!suggestView || e.sender !== suggestView.webContents) return;
  const it = sg.items[index];
  const tab = tabs.get(activeId);
  hideSuggest();
  if (it && tab) {
    navigateTab(tab, workAdminUrl(tab, resolveInput(it.text)), 'address');
    tab.view.webContents.focus();
  }
});

// ---------------------------------------------------------------- speed dial (the tiles of the start page)
const sdKey = (u) => normalizeAppUrl(u).replace(/\/+$/, '').toLowerCase();
const speedDialIndex = (url) => {
  const k = sdKey(url);
  return k ? cfg.apps.findIndex((a) => sdKey(a.url) === k) : -1;
};
function notifyNewtabs() {
  for (const t of tabs.values()) {
    if (isNewtabUrl(t.view.webContents.getURL())) t.view.webContents.send('nt-apps-changed');
  }
}
// add (want = true), update or remove a tile; oldUrl is the address the tile had before an edit
function setSpeedDial(url, title, want, oldUrl) {
  const i = speedDialIndex(oldUrl || url);
  const name = String(title || hostOf(url).replace(/^www\./, '') || url).trim().slice(0, 40);
  if (want) {
    const entry = { name, url: normalizeAppUrl(url) };
    if (i >= 0) cfg.apps[i] = { ...cfg.apps[i], url: entry.url, name: cfg.apps[i].name || name };
    else cfg.apps.push(entry); // no picture of its own: the start page takes the icon of the site
  } else if (i >= 0) {
    cfg.apps.splice(i, 1);
  } else {
    return;
  }
  writeCfg();
  notifyNewtabs();
}

// ---------------------------------------------------------------- bookmarks
const profileOk = (id) => !!profileById(id);

function notifyBookmarks() {
  if (win && !win.isDestroyed()) win.webContents.send('bm-changed');
  broadcast();
}
function saveBookmark(d) {
  if (!d.id && d.space === undefined) d = { ...d, space: bmKey() };
  const r = bm.upsert(cfg.bookmarks, d, profileOk);
  if (r.item) {
    writeCfg();
    notifyBookmarks();
  }
  return r;
}
function deleteBookmark(id) {
  cfg.bookmarks = bm.removeDeep(cfg.bookmarks, id);
  writeCfg();
  notifyBookmarks();
}
function quickBookmark(tab) {
  const wc = tab.view.webContents;
  const url = wc.getURL();
  if (!/^https?:/i.test(url)) return;
  const ex = bm.findByUrl(cfg.bookmarks, url, bmKey());
  if (ex) deleteBookmark(ex.id);
  else saveBookmark({ type: 'bookmark', url, title: wc.getTitle(), parent: 'bar', profile: tab.profile });
}
function openBookmark(b, newTab) {
  const tab = tabs.get(activeId);
  if (b.profile && profileById(b.profile)) {
    // saved inside a profile: open it with that profile (its own logins)
    if (!newTab && tab && tab.profile === b.profile) tab.view.webContents.loadURL(b.url);
    else createTab(b.url, true, { profile: b.profile, direct: true });
  } else if (newTab || !tab) {
    createTab(b.url, true, { source: 'address' });
  } else {
    navigateTab(tab, b.url, 'address');
  }
}
function bookmarkMenuTemplate(parent) {
  const kids = bm.children(cfg.bookmarks, parent, ROOT_IDS.includes(parent) ? bmKey() : undefined);
  if (!kids.length) return [{ label: '(خالی)', enabled: false }];
  return kids.map((k) =>
    k.type === 'folder'
      ? { label: k.title, submenu: bookmarkMenuTemplate(k.id) }
      : { label: k.title.length > 60 ? k.title.slice(0, 60) + '…' : k.title, click: () => openBookmark(k, false) }
  );
}
function toggleBookmarkBar() {
  cfg.bookmarkBar = !cfg.bookmarkBar;
  writeCfg();
  layout();
  broadcast();
}

// small editor that drops down from the star / a bookmark-bar item (its own view above the page views)
let bpView = null;
const bp = { id: null, visible: false, timer: null, focusedOnce: false };

function ensureBpView() {
  if (!bpView) {
    bpView = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, 'popup-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
    });
    bpView.webContents.loadFile(path.join(__dirname, 'bmpop', 'bmpop.html'));
    bpView.setBackgroundColor('#00000000');
  }
  return bpView;
}
function hideBookmarkPopup() {
  clearInterval(bp.timer);
  bp.timer = null;
  if (bpView && bp.visible && win && !win.isDestroyed()) {
    try {
      win.contentView.removeChildView(bpView);
    } catch {
      /* already removed */
    }
    const wc = activeWC();
    if (wc && !wc.isDestroyed()) wc.focus();
  }
  bp.visible = false;
  bp.id = null;
}
function showBookmarkPopup(id, rect) {
  const it = cfg.bookmarks.find((i) => i.id === id);
  if (!it || !win) return;
  const v = ensureBpView();
  const [w] = win.getContentSize();
  const width = 340;
  const height = it.type === 'folder' ? 250 : 462;
  const r = rect || { right: w - 20, bottom: 80 };
  const x = Math.max(8, Math.min(Math.round((r.right || w - 20) - width), w - width - 8));
  v.setBounds({ x, y: Math.round(r.bottom || 80) + 6, width, height });
  bp.id = id;
  bp.focusedOnce = false;
  win.contentView.addChildView(v);
  bp.visible = true;
  v.webContents.send('bp-refresh');
  v.webContents.focus();
  clearInterval(bp.timer);
  // close when the user clicks somewhere else (the page / the toolbar)
  bp.timer = setInterval(() => {
    if (!bp.visible || v.webContents.isDestroyed()) return hideBookmarkPopup();
    if (v.webContents.isFocused()) bp.focusedOnce = true;
    else if (bp.focusedOnce) hideBookmarkPopup();
  }, 250);
}

ipcMain.handle('ui:bmBar', (e) => {
  if (!fromUI(e)) return [];
  const items = bm.children(cfg.bookmarks, 'bar', bmKey()).map((i) => ({ id: i.id, type: i.type, title: i.title, url: i.url || '' }));
  if (bm.children(cfg.bookmarks, 'other', bmKey()).length) items.push({ id: 'other', type: 'folder', title: 'سایر بوکمارک‌ها', url: '' });
  return items;
});
ipcMain.on('ui:bmClick', (e, id, newTab, rect) => {
  if (!fromUI(e)) return;
  const it = cfg.bookmarks.find((i) => i.id === id);
  if (id === 'other' || (it && it.type === 'folder')) {
    Menu.buildFromTemplate(bookmarkMenuTemplate(id)).popup({ window: win, x: Math.round((rect && rect.left) || 0), y: Math.round((rect && rect.bottom) || 0) });
  } else if (it) {
    openBookmark(it, !!newTab);
  }
});
ipcMain.on('ui:bmContext', (e, id, rect) => {
  if (!fromUI(e)) return;
  const it = cfg.bookmarks.find((i) => i.id === id);
  if (!it || !win) return;
  const T = [];
  if (it.type === 'bookmark') {
    T.push({ label: 'باز کردن', click: () => openBookmark(it, false) }, { label: 'باز کردن در تب جدید', click: () => openBookmark(it, true) });
  }
  T.push(
    { label: it.type === 'folder' ? 'تغییر نام پوشه…' : 'ویرایش…', click: () => showBookmarkPopup(it.id, rect) },
    { label: it.type === 'folder' ? 'حذف پوشه و محتوایش' : 'حذف', click: () => deleteBookmark(it.id) },
    { type: 'separator' },
    { label: 'مدیریت بوکمارک‌ها', click: () => openLocalPage(BOOKMARKS, BOOKMARKS_ALIAS) },
    { label: 'پنهان کردن نوار بوکمارک', click: () => toggleBookmarkBar() }
  );
  Menu.buildFromTemplate(T).popup({ window: win });
});
ipcMain.on('ui:starClick', (e, rect) => {
  if (!fromUI(e)) return;
  const tab = tabs.get(activeId);
  if (!tab) return;
  const url = tab.view.webContents.getURL();
  if (!/^https?:/i.test(url)) return;
  let it = bm.findByUrl(cfg.bookmarks, url, bmKey());
  if (!it) {
    const r = saveBookmark({ type: 'bookmark', url, title: tab.view.webContents.getTitle(), parent: 'bar', profile: tab.profile });
    it = r.item;
  }
  if (it) showBookmarkPopup(it.id, rect);
});
ipcMain.on('ui:tabMenu', (e, id) => fromUI(e) && showTabMenu(id));
ipcMain.on('ui:stripMenu', (e) => fromUI(e) && showStripMenu());
ipcMain.on('ui:toggleMute', (e, id) => fromUI(e) && toggleMute(id));
ipcMain.on('ui:zoomReset', (e) => fromUI(e) && stepZoom(0));

// editor popup <-> main
const fromBp = (e) => bpView && e.sender === bpView.webContents;
ipcMain.handle('bp:get', (e) => {
  if (!fromBp(e) || !bp.id) return null;
  const it = cfg.bookmarks.find((i) => i.id === bp.id);
  if (!it) return null;
  const rest = it.type === 'folder' ? bm.removeDeep(cfg.bookmarks, it.id) : cfg.bookmarks;
  return {
    item: { id: it.id, type: it.type, title: it.title, url: it.url || '', parent: it.parent, profile: it.profile || null, speedDial: it.type === 'bookmark' && speedDialIndex(it.url) >= 0 },
    folders: bm.folderChoices(rest, bm.spaceOf(it)),
    profiles: cfg.profiles.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar }))
  };
});
ipcMain.handle('bp:save', (e, d) => {
  if (!fromBp(e) || !bp.id || !d) return { error: 'denied' };
  const it = cfg.bookmarks.find((i) => i.id === bp.id);
  if (!it) return { error: 'missing' };
  const oldUrl = it.url;
  const r = saveBookmark({ id: it.id, type: it.type, title: d.title, url: d.url, parent: d.parent, profile: d.profile });
  if (!r.error && it.type === 'bookmark' && typeof d.speedDial === 'boolean') {
    setSpeedDial(r.item.url, r.item.title, d.speedDial, oldUrl);
  }
  if (!r.error) hideBookmarkPopup();
  return r.error ? { error: r.error } : { ok: true };
});
ipcMain.handle('bp:remove', (e) => {
  if (!fromBp(e) || !bp.id) return false;
  deleteBookmark(bp.id);
  hideBookmarkPopup();
  return true;
});
ipcMain.handle('bp:close', (e) => {
  if (fromBp(e)) hideBookmarkPopup();
  return true;
});

// bookmark manager (bookmarks page + settings tab)
const fromBm = (e) => isBookmarksUrl(e.sender.getURL()) || isSettingsUrl(e.sender.getURL());
ipcMain.handle('bm:list', (e, want) => {
  if (!fromBm(e)) return null;
  const shared = cfg.bookmarkMode === 'shared';
  // the list that is shown: shared mode = the chosen one; otherwise the one asked for (default: the Space on screen)
  let space = shared ? cfg.bookmarkShared : want === 'general' || profileById(want) ? want : skey(activeSpace);
  if (space !== 'general' && !profileById(space)) space = 'general';
  return {
    mode: cfg.bookmarkMode,
    shared: cfg.bookmarkShared,
    space,
    lists: spaceChoices().map((x) => ({ ...x, count: cfg.bookmarks.filter((i) => bm.spaceOf(i) === x.id).length, avatar: (profileById(x.id) || {}).avatar || '' })),
    items: cfg.bookmarks.filter((i) => bm.spaceOf(i) === space),
    folders: bm.folderChoices(cfg.bookmarks, space),
    profiles: cfg.profiles.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar })),
    bar: cfg.bookmarkBar
  };
});
// v17: export / import bookmarks (JSON = every list of HadiBrowser, HTML = the list on screen, readable by Chrome / Edge / Firefox)
ipcMain.handle('bm:export', async (e, kind, space) => {
  if (!fromBm(e)) return { ok: false };
  const stamp = new Date().toISOString().slice(0, 10);
  const html = kind === 'html';
  const sp = space === 'general' || profileById(space) ? space : skey(activeSpace);
  const r = await dialog.showSaveDialog(win, {
    title: 'خروجی بوکمارک‌ها',
    defaultPath: path.join(app.getPath('documents'), html ? `HadiBrowser-bookmarks-${stamp}.html` : `HadiBrowser-bookmarks-${stamp}.json`),
    filters: html ? [{ name: 'HTML', extensions: ['html'] }] : [{ name: 'HadiBrowser bookmarks', extensions: ['json'] }]
  });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  try {
    fs.writeFileSync(r.filePath, html ? bm.exportHtml(cfg.bookmarks, sp) : bm.exportJson(cfg.bookmarks, spaceChoices()), 'utf8');
  } catch (err) {
    return { ok: false, error: 'نوشتن فایل ممکن نشد: ' + err.message };
  }
  return { ok: true, path: r.filePath };
});
ipcMain.handle('bm:import', async (e, space) => {
  if (!fromBm(e)) return { ok: false };
  const sp = space === 'general' || profileById(space) ? space : skey(activeSpace);
  const r = await dialog.showOpenDialog(win, {
    title: 'وارد کردن بوکمارک‌ها',
    properties: ['openFile'],
    filters: [{ name: 'Bookmarks (.json / .html)', extensions: ['json', 'html', 'htm'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  let text;
  try {
    if (fs.statSync(r.filePaths[0]).size > 30 * 1024 * 1024) return { ok: false, error: 'فایل بیش از حد بزرگ است' };
    text = fs.readFileSync(r.filePaths[0], 'utf8');
  } catch (err) {
    return { ok: false, error: 'خواندن فایل ممکن نشد' };
  }
  // a list of the file goes to the profile with the same id, else the same name, else to the general list
  const resolve = (l) => {
    if (l.id === 'general') return 'general';
    const p = profileById(l.id) || cfg.profiles.find((x) => x.name === l.name);
    return p ? p.id : 'general';
  };
  const res = bm.importFile(cfg.bookmarks, text, resolve, sp);
  if (res.error) return { ok: false, error: res.error };
  writeCfg();
  notifyBookmarks();
  return res;
});
// one list for every profile, or one list per profile; in shared mode the user picks which list everybody uses
ipcMain.handle('bm:setMode', (e, mode, sharedFrom) => {
  if (!fromBm(e)) return { error: 'denied' };
  if (mode === 'shared') {
    if (sharedFrom !== 'general' && !profileById(sharedFrom)) return { error: 'یک دسته (پروفایل) برای لیست مشترک انتخاب کن' };
    cfg.bookmarkMode = 'shared';
    cfg.bookmarkShared = sharedFrom;
  } else {
    cfg.bookmarkMode = 'perProfile';
  }
  writeCfg();
  notifyBookmarks();
  return { ok: true };
});
ipcMain.handle('bm:save', (e, d) => {
  if (!fromBm(e) || !d) return { error: 'denied' };
  if (!d.id) d = { ...d, space: d.space === 'general' || profileById(d.space) ? d.space : bmKey() };
  const r = saveBookmark(d);
  return r.error ? { error: r.error } : { ok: true, id: r.item.id };
});
ipcMain.handle('bm:delete', (e, id) => {
  if (!fromBm(e)) return false;
  deleteBookmark(id);
  return true;
});
ipcMain.handle('bm:move', (e, id, delta) => {
  if (!fromBm(e)) return false;
  const ok = bm.move(cfg.bookmarks, id, delta);
  if (ok) {
    writeCfg();
    notifyBookmarks();
  }
  return ok;
});
ipcMain.handle('bm:open', (e, id, newTab) => {
  const it = cfg.bookmarks.find((i) => i.id === id && i.type === 'bookmark');
  if (!fromBm(e) || !it) return false;
  openBookmark(it, true); // from a settings / manager tab it always opens a new tab
  return true;
});

// ---------------------------------------------------------------- element blocker / log / crash page IPC
ipcMain.on('blk:css', (e) => {
  let css = '';
  try {
    if (cfg.blocker.enabled) {
      const url = e.senderFrame ? e.senderFrame.url : e.sender.getURL();
      const rules = cfg.blocker.rules[blockKey(url)];
      if (rules && rules.length) css = blocker.cssFor(rules);
    }
  } catch {
    css = '';
  }
  e.returnValue = css;
});
ipcMain.handle('blk:list', (e) => {
  if (!fromSettings(e)) return null;
  return Object.entries(cfg.blocker.rules).filter(([, r]) => r.length).map(([host, rules]) => ({ host, rules }));
});
ipcMain.handle('blk:delete', (e, host, sel) => {
  if (!fromSettings(e) || !cfg.blocker.rules[host]) return false;
  cfg.blocker.rules[host] = cfg.blocker.rules[host].filter((r) => r.sel !== sel);
  if (!cfg.blocker.rules[host].length) delete cfg.blocker.rules[host];
  writeCfg();
  return true;
});
ipcMain.handle('blk:clear', (e, host) => {
  if (!fromSettings(e)) return false;
  if (host) delete cfg.blocker.rules[host];
  else cfg.blocker.rules = {};
  writeCfg();
  return true;
});
ipcMain.handle('log:tail', (e) => (fromSettings(e) ? logger.tail(150) : ''));
ipcMain.handle('log:openDir', (e) => fromSettings(e) && (shell.openPath(logger.folder()), true));
ipcMain.handle('log:info', (e) => (fromSettings(e) ? { dir: logger.folder(), lastUnclean: cfg.crash.lastUnclean, count: cfg.crash.count } : null));
ipcMain.handle('cr:reload', (e, url) => {
  if (!isCrashUrl(e.sender.getURL()) || !/^https?:\/\//i.test(String(url))) return false;
  const tab = tabOfWC(e.sender);
  if (!tab) return false;
  tab.view.webContents.loadURL(url); // stays in the same profile
  return true;
});

// ---------------------------------------------------------------- menu / shortcuts
function buildMenu() {
  const template = [
    {
      label: 'مرورگر',
      submenu: [
        { label: 'تب جدید', accelerator: 'CmdOrCtrl+T', click: () => newBlankTab() },
        { label: 'مشاهدهٔ سورس صفحه', accelerator: 'CmdOrCtrl+U', click: () => viewSource() },
        { label: 'ذخیرهٔ صفحه…', accelerator: 'CmdOrCtrl+S', click: () => savePage() },
        { label: 'بازگرداندن تب بسته‌شده', accelerator: 'CmdOrCtrl+Shift+T', click: () => reopenClosedTab() },
        { label: 'افزودن به بوکمارک‌ها', accelerator: 'CmdOrCtrl+D', click: () => win && win.webContents.send('open-star') },
        { label: 'مدیریت بوکمارک‌ها', accelerator: 'CmdOrCtrl+Shift+O', click: () => openLocalPage(BOOKMARKS, BOOKMARKS_ALIAS) },
        { label: 'نمایش / پنهان کردن نوار بوکمارک', accelerator: 'CmdOrCtrl+Shift+B', click: () => toggleBookmarkBar() },
        { label: 'چاپ…', accelerator: 'CmdOrCtrl+P', click: () => printPage() },
        { label: 'تنظیمات', accelerator: 'CmdOrCtrl+,', click: () => openSettings() },
        { label: 'تاریخچه', accelerator: 'CmdOrCtrl+H', click: () => openLocalPage(HISTORY, HISTORY_ALIAS) },
        { label: 'دانلودها', accelerator: 'CmdOrCtrl+J', click: () => hdlOpenApp() },
        { label: 'جستجو در صفحه', accelerator: 'CmdOrCtrl+F', click: () => openFind() },
        { label: 'بستن تب', accelerator: 'CmdOrCtrl+W', click: () => closeTab(activeId) },
        { label: 'تب بعدی', accelerator: 'Ctrl+Tab', click: () => cycleTab(1) },
        { label: 'تب قبلی', accelerator: 'Ctrl+Shift+Tab', click: () => cycleTab(-1) },
        { label: 'فضای بعدی', accelerator: 'Ctrl+Alt+Down', click: () => cycleSpace(1) },
        { label: 'فضای قبلی', accelerator: 'Ctrl+Alt+Up', click: () => cycleSpace(-1) },
        // v16.2: every space can have its own function key (Settings > Spaces); only assigned keys are registered
        ...[{ id: null, key: cfg.generalFkey }, ...cfg.profiles.map((p) => ({ id: p.id, key: p.fkey }))]
          .filter((x) => FKEYS.includes(x.key))
          .map((x) => ({ label: 'فضا (' + x.key + ')', accelerator: x.key, visible: false, click: () => switchSpace(x.id) })),
        ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
          label: 'فضای ' + n,
          accelerator: 'Ctrl+Alt+' + n,
          visible: false,
          click: () => {
            const k = [null].concat(cfg.profiles.map((p) => p.id))[n - 1];
            if (k !== undefined) switchSpace(k);
          }
        })),
        {
          label: 'نوار آدرس',
          accelerator: 'CmdOrCtrl+L',
          click: () => win && win.webContents.send('focus-addr')
        },
        { label: 'بارگذاری مجدد', accelerator: 'F5', click: () => activeWC() && activeWC().reload() },
        { label: 'پاک‌سازی کامل کش + بارگذاری دوباره (Ctrl+F5)', accelerator: 'CmdOrCtrl+F5', click: () => deepRefresh() },
        { label: 'پاک‌سازی کامل کش + بارگذاری دوباره (Ctrl+Shift+R)', accelerator: 'CmdOrCtrl+Shift+R', visible: false, click: () => deepRefresh() },
        {
          label: 'بارگذاری مجدد (Ctrl+R)',
          accelerator: 'CmdOrCtrl+R',
          click: () => activeWC() && activeWC().reload()
        },
        {
          label: 'عقب',
          accelerator: 'Alt+Left',
          click: () => activeWC() && activeWC().navigationHistory.goBack()
        },
        {
          label: 'جلو',
          accelerator: 'Alt+Right',
          click: () => activeWC() && activeWC().navigationHistory.goForward()
        },
        { label: 'بزرگ‌نمایی', accelerator: 'CmdOrCtrl+=', click: () => stepZoom(1) },
        { label: 'بزرگ‌نمایی (Plus)', accelerator: 'CmdOrCtrl+Plus', visible: false, click: () => stepZoom(1) },
        { label: 'کوچک‌نمایی', accelerator: 'CmdOrCtrl+-', click: () => stepZoom(-1) },
        { label: 'اندازهٔ اصلی', accelerator: 'CmdOrCtrl+0', click: () => stepZoom(0) },
        {
          label: 'ابزار توسعه',
          accelerator: 'F12',
          click: () => toggleDevTools()
        },
        { label: 'ابزار توسعه (Ctrl+Shift+I)', accelerator: 'CmdOrCtrl+Shift+I', visible: false, click: () => toggleDevTools() },
        { label: 'جای ابزار توسعه: راست ← پایین ← چپ ← پنجرهٔ جدا', accelerator: 'CmdOrCtrl+Shift+D', click: () => cycleDevDock() },
        { label: 'جدا کردن تب در پنجرهٔ مستقل (مانیتور دیگر)', accelerator: 'CmdOrCtrl+Shift+E', click: () => detachTab() },
        { label: 'فهرست تب‌ها (جابه‌جایی سریع)', accelerator: 'CmdOrCtrl+Shift+A', click: () => showTabList() },
        { label: 'تب بعدی (PageDown)', accelerator: 'CmdOrCtrl+PageDown', visible: false, click: () => cycleTab(1) },
        { label: 'تب قبلی (PageUp)', accelerator: 'CmdOrCtrl+PageUp', visible: false, click: () => cycleTab(-1) },
        ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ label: 'تب ' + n, accelerator: 'CmdOrCtrl+' + n, visible: false, click: () => gotoTabNumber(n) })),
        { label: 'خروج', accelerator: 'CmdOrCtrl+Q', role: 'quit' }
      ]
    },
    { label: 'ویرایش', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------- lifecycle
loadCfg();
if (cfg.identity === 'chrome-ua') {
  // optional: hide the "Electron" / app-name tokens from the User-Agent (changes need a restart)
  app.userAgentFallback = app.userAgentFallback
    .replace(/\s*Electron\/\S+/i, '')
    .replace(/\s*(HadiBrowser|MyBrowser|my-browser)\/\S+/i, '');
} else if (cfg.identity === 'chrome-header') {
  // v65: every NEW web page (also the pop-up of "Sign in with Google", which is a window the tab code never touches) starts with the
  // Chrome User-Agent, so navigator.userAgent agrees with the header. Before, such a pop-up said "Electron" in JavaScript and
  // "Chrome" in the header, and Google answered "This browser or app may not be secure".
  app.userAgentFallback = CHROME_UA;
}

// v65: Client Hints / navigator.userAgentData at engine level (the same data Chrome has: brands incl. "Google Chrome", platform ...)
// for every tab and pop-up window. Google's sign-in compares them with the User-Agent.
const UA_PLATFORM = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';
const UA_METADATA = {
  brands: [{ brand: 'Chromium', version: CHROME_MAJOR }, { brand: 'Google Chrome', version: CHROME_MAJOR }, { brand: 'Not.A/Brand', version: '99' }],
  fullVersionList: [
    { brand: 'Chromium', version: CHROME_MAJOR + '.0.0.0' },
    { brand: 'Google Chrome', version: CHROME_MAJOR + '.0.0.0' },
    { brand: 'Not.A/Brand', version: '99.0.0.0' }
  ],
  fullVersion: CHROME_MAJOR + '.0.0.0',
  platform: UA_PLATFORM,
  platformVersion: UA_PLATFORM === 'Windows' ? '15.0.0' : '14.0.0',
  architecture: 'x86',
  model: '',
  mobile: false,
  bitness: '64',
  wow64: false
};
// v78: JavaScript side of the Firefox identity for the sign-in hosts: Firefox has no navigator.userAgentData and no window.chrome
const FF_HIDE_SRC = `(function(){try{if(!/^accounts\\.(google|youtube)\\.com$/i.test(location.hostname))return;
try{delete Navigator.prototype.userAgentData;}catch(e){}
try{Object.defineProperty(Navigator.prototype,'userAgentData',{get:undefined,configurable:true});delete Navigator.prototype.userAgentData;}catch(e){}
try{delete window.chrome;}catch(e){}
try{Object.defineProperty(Navigator.prototype,'vendor',{get:function(){return ''},configurable:true});}catch(e){}
try{Object.defineProperty(Navigator.prototype,'productSub',{get:function(){return '20100101'},configurable:true});}catch(e){}
}catch(e){}})();`;
function cdpIdentity(wc, url) {
  if (wc.isDestroyed() || !wc.debugger.isAttached()) return;
  const ff = isInAppGoogleLogin(url);
  if (wc.__cdpFF === ff) return;
  wc.__cdpFF = ff;
  const cmd = ff
    ? { userAgent: FIREFOX_UA, platform: UA_PLATFORM === 'Windows' ? 'Win32' : undefined }
    : { userAgent: CHROME_UA, platform: UA_PLATFORM === 'Windows' ? 'Win32' : undefined, userAgentMetadata: UA_METADATA };
  wc.debugger.sendCommand('Emulation.setUserAgentOverride', cmd).catch(() => {});
}
app.on('web-contents-created', (_e, wc) => {
  if (cfg.identity !== 'chrome-header' && cfg.identity !== 'chrome-ua' && cfg.googleLogin === 'chrome') return;
  try {
    const type = wc.getType();
    if (type !== 'window' && type !== 'browserView') return;
    wc.debugger.attach('1.3');
    if (cfg.googleLogin !== 'chrome') {
      wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: FF_HIDE_SRC }).catch(() => {});
      const onNav = (_ev, u, _a, _b) => { if (/^https?:/i.test(u)) cdpIdentity(wc, u); };
      wc.on('did-start-navigation', (ev, u, ip, isMain) => { if (isMain !== false) onNav(ev, u); });
      wc.on('will-redirect', (ev, u, ip, isMain) => { if (isMain !== false) onNav(ev, u); });
    }
    if (cfg.identity === 'chrome-header' || cfg.identity === 'chrome-ua') {
      wc.__cdpFF = false;
      wc.debugger.sendCommand('Emulation.setUserAgentOverride', { userAgent: CHROME_UA, platform: UA_PLATFORM === 'Windows' ? 'Win32' : undefined, userAgentMetadata: UA_METADATA }).catch(() => {});
    }
  } catch {
    /* identity is best effort: a page must open even if this fails */
  }
});

// errors in the main process end up in the log (and are shown once, so they can be reported)
let shownErrors = 0;
function reportFatal(kind, err) {
  const text = String((err && err.stack) || err);
  logger.log('error', kind, text);
  if (shownErrors < 3 && app.isReady()) {
    shownErrors++;
    dialog.showMessageBox(win || undefined, {
      type: 'error',
      title: 'خطای غیرمنتظره',
      message: 'یک خطای غیرمنتظره در HadiBrowser رخ داد.',
      detail: text.slice(0, 600) + '\n\nجزئیات در پوشهٔ گزارش‌ها ذخیره شد (تنظیمات > درباره ما).',
      buttons: ['باشه']
    }).catch(() => {});
  }
}
process.on('uncaughtException', (err) => reportFatal('uncaughtException', err));
process.on('unhandledRejection', (err) => reportFatal('unhandledRejection', err));
app.on('child-process-gone', (_e, d) => logger.log('error', 'child process gone', d));

const runFlag = () => path.join(app.getPath('userData'), 'running.flag');

// ================================================================ v54: default browser (Windows)
// Windows does not let a program make itself the default browser (that choice belongs to the user), but it must be registered as a browser:
// then it is listed in Settings > Default apps. We write the registry keys for the current user (no administrator needed) and open that page.
const DEF_PROGID_URL = 'HadiBrowserURL';
const DEF_PROGID_HTML = 'HadiBrowserHTML';
const regRun = (args) => new Promise((resolve) => execFile('reg', args, { windowsHide: true }, (err, out) => resolve(err ? null : String(out || ''))));
const regAdd = (key, name, value) => regRun(['add', key, ...(name ? ['/v', name] : ['/ve']), '/t', 'REG_SZ', '/d', value, '/f']);
async function registerAsBrowser() {
  if (process.platform !== 'win32') return false;
  const exe = process.execPath;
  const open = `"${exe}" "%1"`;
  const icon = `${exe},0`;
  const C = 'HKCU\\Software\\Classes\\';
  const SM = 'HKCU\\Software\\Clients\\StartMenuInternet\\HadiBrowser';
  const jobs = [
    [C + DEF_PROGID_URL, null, 'HadiBrowser URL'],
    [C + DEF_PROGID_URL, 'URL Protocol', ''],
    [C + DEF_PROGID_URL + '\\DefaultIcon', null, icon],
    [C + DEF_PROGID_URL + '\\shell\\open\\command', null, open],
    [C + DEF_PROGID_HTML, null, 'HadiBrowser HTML Document'],
    [C + DEF_PROGID_HTML + '\\DefaultIcon', null, icon],
    [C + DEF_PROGID_HTML + '\\shell\\open\\command', null, open],
    [SM, null, 'HadiBrowser'],
    [SM + '\\DefaultIcon', null, icon],
    [SM + '\\shell\\open\\command', null, `"${exe}"`],
    [SM + '\\Capabilities', 'ApplicationName', 'HadiBrowser'],
    [SM + '\\Capabilities', 'ApplicationDescription', 'HadiBrowser'],
    [SM + '\\Capabilities', 'ApplicationIcon', icon],
    [SM + '\\Capabilities\\URLAssociations', 'http', DEF_PROGID_URL],
    [SM + '\\Capabilities\\URLAssociations', 'https', DEF_PROGID_URL],
    [SM + '\\Capabilities\\FileAssociations', '.htm', DEF_PROGID_HTML],
    [SM + '\\Capabilities\\FileAssociations', '.html', DEF_PROGID_HTML],
    [SM + '\\Capabilities\\FileAssociations', '.xhtml', DEF_PROGID_HTML],
    ['HKCU\\Software\\RegisteredApplications', 'HadiBrowser', 'Software\\Clients\\StartMenuInternet\\HadiBrowser\\Capabilities']
  ];
  let ok = true;
  for (const [k, n, v] of jobs) if ((await regAdd(k, n, v)) === null) ok = false;
  if (ok) {
    cfg.defaultReg = exe;
    writeCfg();
  }
  return ok;
}
// is HadiBrowser the one Windows uses for http / https right now?
async function defaultBrowserStatus() {
  if (process.platform !== 'win32') return { supported: false };
  const q = async (proto) => {
    const out = await regRun(['query', `HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\${proto}\\UserChoice`, '/v', 'ProgId']);
    const m = out && /ProgId\s+REG_SZ\s+(\S+)/i.exec(out);
    return m ? m[1] : '';
  };
  const [http, https] = [await q('http'), await q('https')];
  return { supported: true, registered: cfg.defaultReg === process.execPath, packaged: app.isPackaged, http: http === DEF_PROGID_URL, https: https === DEF_PROGID_URL, current: http || '' };
}
ipcMain.handle('def:status', (e) => (fromSettings(e) ? defaultBrowserStatus() : null));
ipcMain.handle('def:register', async (e) => {
  if (!fromSettings(e)) return null;
  const ok = await registerAsBrowser();
  if (ok) shell.openExternal('ms-settings:defaultapps'); // the user chooses HadiBrowser there (Windows asks him on purpose)
  return { ok };
});
// a link / .html file given by Windows (another program opened it with the default browser)
function externalTargetFromArgs(args) {
  for (const a of (args || []).slice(1)) {
    const s = String(a || '').replace(/^"|"$/g, '');
    if (!s || s.startsWith('-')) continue;
    if (/^https?:\/\//i.test(s)) return s;
    if (/\.(html?|xhtml)$/i.test(s) && fs.existsSync(s)) return require('url').pathToFileURL(s).href;
  }
  return '';
}
function openExternalTarget(u) {
  if (!u || !win || win.isDestroyed()) return;
  createTab(u, true, { profile: null }); // v85: a link from another program (Telegram…) always opens in the main (general) space, not in the space that happens to be on screen
}
app.on('second-instance', (_e, argv) => {
  if (!win) return;
  showFromBackground(); // v47: also brings back a window that went to the background
  openExternalTarget(externalTargetFromArgs(argv)); // v54: a link opened from another program
});

app.whenReady().then(async () => {
  hdOpenWipe(); // v70: files opened with the Windows programs in an earlier session
  if (!gotLock) return;
  const profileName = (id) => (profileById(id) ? profileById(id).name : '');
  logger.init();
  vault.init(app.getPath('userData'), safeStorage);
  loadSecureSession(); // must come before the first writeCfg(), which would otherwise store an empty tab list
  // a flag file exists while the browser runs; if it is still there at the next start, the last run did not end normally
  let wasUnclean = false;
  try {
    wasUnclean = fs.existsSync(runFlag());
    fs.writeFileSync(runFlag(), String(process.pid));
  } catch {
    /* read-only profile: no crash detection */
  }
  logger.log('info', 'start', { version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, unclean: wasUnclean });
  if (wasUnclean) {
    cfg.crash.lastUnclean = Date.now();
    cfg.crash.count = (cfg.crash.count || 0) + 1;
    writeCfg();
    logger.log('warn', 'previous run did not exit normally (crash, power loss or shutdown)');
  }
  updater.init({ win: () => win, log: (lv, m2) => logger.log(lv, m2), lang: () => uiLang, onChange: () => broadcastUpdate() });
  installBuiltinApps();
  registerPlayerProtocol(session.defaultSession); // the Player runs in the general space
  noteMgr = noteLib.createManager({
    userData: app.getPath('userData'), version: app.getVersion(), documents: app.getPath('documents'),
    dialog, shell, window: () => win, openUpdates: () => openSettingsAt('#about'),
    openLink: url => createTab(url, true, { profile: null, source: 'link' })
  });
  noteMgr.registerIPC(ipcMain);
  session.defaultSession.protocol.handle('hadinote', request => noteMgr.handle(request));
  history.init(app.getPath('userData'));
  pwlib.init(app.getPath('userData'), safeStorage); // v27: no master password; the key is protected by Windows
  try { pwlib.adoptOrphans((id) => !!profileById(id)); } catch { /* the next start tries again */ } // v91.2
  fs.mkdirSync(syncMirrorDir(), { recursive: true });
  syncLib.init({
    userData: app.getPath('userData'),
    // v70: with a server the "folder" is the local mirror that serversync.js keeps in step with the server
    getCfg: () => (cfg.sync.provider === 'server' ? { ...cfg.sync, dir: syncMirrorDir() } : cfg.sync),
    pull: () => (cfg.sync.provider === 'server' ? theServer().pull() : undefined),
    push: () => (cfg.sync.provider === 'server' ? theServer().push() : []),
    cats: syncCats(),
    removedCats: SYNC_REMOVED, // v91: their files in the folder are leftovers
    onChange: () => {},
    // v73: the version + build date of this program go into every file header and every line of the sync history, so a difference between the computers is visible
    app: (() => {
      let b = '';
      try { b = String(JSON.parse(fs.readFileSync(path.join(__dirname, 'buildinfo.json'), 'utf8')).buildDate || ''); } catch { /* no build info */ }
      return { v: String(app.getVersion()).replace(/(\.0)+$/, ''), b };
    })(),
    // v57/v58: the key made from the sync password is kept here, encrypted by Windows for this user (the password itself is not in this file).
    // (v57 used safeStorage.encryptBuffer, which does not exist in Electron: nothing was saved and the password was asked again after every restart.)
    loadKey: () => {
      try {
        if (!safeStorage.isEncryptionAvailable()) return null;
        const k = Buffer.from(safeStorage.decryptString(fs.readFileSync(path.join(app.getPath('userData'), 'sync-key.bin'))), 'base64');
        return k.length === 32 ? k : null;
      } catch { return null; }
    },
    storeKey: (k) => {
      const f = path.join(app.getPath('userData'), 'sync-key.bin');
      try {
        if (!k) fs.rmSync(f, { force: true });
        else if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(f, safeStorage.encryptString(Buffer.from(k).toString('base64')));
      } catch (e) { logger.log('warn', 'sync key not saved: ' + e.message); }
    },
    loadCreds: () => { const m = masterLoad(); return m ? { password: m.pw } : null; },
    // v55: the sync folder is missing: start pCloud and wait for the folder (ms = how long to wait)
    ensureDir: async (dir, ms) => {
      if (cfg.sync.provider !== 'pcloud' || !cfg.cloudApps.pcloud.auto) return false; // v85: a flash drive has no program to start
      await cloudApps.ensure('pcloud', cfg.cloudApps.pcloud.exe);
      return cloudApps.waitFor(dir, ms);
    }
  }); // v52
  // v55: start the cloud program if it is installed but not running (pCloud)
  for (const k of ['pcloud']) {
    if (cfg.cloudApps[k].auto && cfg.sync.provider === 'pcloud') cloudApps.ensure(k, cfg.cloudApps[k].exe).then((r) => { if (r.launched) logger.log('info', 'cloud program started: ' + k); }).catch(() => {});
  }
  syncReady = true;
  uiLang = cfg.language === 'fa' ? 'fa' : 'en';
  registerMediaKeys();
  downloads.init({ cfg: () => cfg, win: () => win, onChange: () => (hdl ? hdlChanged() : onDownloadsChange()), profileName, takeOver: (o) => hdlTakeOver(o) });
  hdlStart(); // v46: the Downloader
  if (cfg.drive.auto) driveMgr.ensure().catch(() => {}); // v56: Hadi Drive engine together with the browser (if chosen)
  loadSdPics();
  sdMigrateSiteKeys(); // v56
  {
    // v54: pictures that older versions kept inside the tile move to the store shared by all computers
    let moved = false;
    for (const a of cfg.apps) {
      if (typeof a.icon === 'string' && a.icon.startsWith('data:')) {
        if (goodIcon(a.icon) && !sdPicOf(a.url)) sdSetPic(a.url, a.icon);
        delete a.icon;
        moved = true;
      }
    }
    if (moved) writeCfg();
  }
  permissions.init({ cfg: () => cfg, save: writeCfg, win: () => win, profileName });
  applyTheme();
  await ensureSession(null); // default profile
  for (const p of cfg.profiles) await ensureSession(p.id);
  buildMenu();
  createWindow();
  // v18: a pinned popup app ("always shown") opens again with the browser
  setTimeout(() => {
    const a = cfg.topApps.find((x) => x.pinned && x.mini && !appHidden(x));
    if (a && win && !win.isDestroyed()) showMini(a, null);
  }, 1800);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      restoreTabs();
    }
  });

  // 1) local web servers (so the start-page apps work), 2) VPN client, 3) tabs
  for (const sv of cfg.servers) if (sv.autostart) await localServers.start(sv);
  // apps that run their own command (start.bat ...) need a moment before their port answers
  await Promise.all(
    cfg.servers
      .filter((sv) => sv.autostart && sv.type === 'command' && sv.port)
      .map((sv) => v2ray.waitPort(sv.host === '0.0.0.0' ? '127.0.0.1' : sv.host, sv.port, 12000))
  );
  if (cfg.v2ray.autostart && cfg.v2ray.path && cfg.proxy.mode !== 'all-direct') {
    const r = await v2ray.ensure(cfg.v2ray.path);
    if (r.ok && r.started) await v2ray.waitPort(cfg.proxy.host, cfg.proxy.port, 20000);
  }
  let forceRestore = false;
  if (wasUnclean && cfg.startup === 'newtab' && Array.isArray(cfg.session) && cfg.session.some((x) => normEntry(x).url) && win) {
    const r = await dialog.showMessageBox(win, {
      type: 'question',
      title: 'بازیابی تب‌ها',
      message: 'دفعهٔ قبل HadiBrowser به‌صورت عادی بسته نشده بود (قطع برق، خطا یا خاموش شدن).',
      detail: 'تب‌هایی که باز بودند را برگردانم؟',
      buttons: ['بازیابی تب‌ها', 'شروع تازه'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    });
    forceRestore = r.response === 0;
  }
  restoreTabs(forceRestore);
  openExternalTarget(externalTargetFromArgs(process.argv)); // v54: the browser was started by a link (it is the default browser)
  // v54: after an install or an update the registered path may have changed: register again (quietly), so Windows keeps listing HadiBrowser
  if (process.platform === 'win32' && app.isPackaged && cfg.defaultReg && cfg.defaultReg !== process.execPath) registerAsBrowser().catch(() => {});
  if (cfg.sync.enabled) setTimeout(() => syncLib.run('startup').catch(() => {}), 20000);

  // cookies are written to disk in the background; force it regularly so a power-off / shutdown loses nothing
  setInterval(() => {
    for (const ses of prepared) ses.cookies.flushStore().catch(() => {});
  }, 20000);
});

// make sure cookies / localStorage reach the disk and servers stop before the app exits
let quitting = false;
app.on('before-quit', (e) => {
  if (quitting) return;
  e.preventDefault();
  quitting = true;
  if (hdl) hdl.shutdown(); // v46: running downloads are saved as paused
  driveMgr.detach(); // v56: the engine finishes its transfers and closes itself
  history.flush();
  Promise.allSettled([flushAll(), localServers.stopAll(), noteMgr ? noteMgr.shutdown() : null, syncReady ? syncLib.withTimeout(syncLib.run('quit'), 20000) : null]).finally(() => {
    try {
      fs.rmSync(runFlag(), { force: true }); // normal exit: remove the flag
    } catch {
      /* ignore */
    }
    logger.log('info', 'exit');
    app.quit();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
