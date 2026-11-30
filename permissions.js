'use strict';
// Site permissions (camera, microphone, location, notifications, ...).
// Electron grants everything by default; this asks the user (native dialog), remembers the answer
// per profile + site, and lets the settings page review / revoke the answers.
//
// Anything not listed in ASK or DENY keeps Electron's old behaviour (allowed), so logins,
// third-party cookies / storage-access, passkeys, fullscreen, etc. are not affected.

const { dialog } = require('electron');

const ASK = new Set(['media', 'geolocation', 'notifications', 'clipboard-read', 'openExternal']);
const DENY = new Set(['midi', 'midiSysex', 'idle-detection', 'window-management', 'display-capture']);

const LABEL = {
  camera: 'دوربین',
  microphone: 'میکروفون',
  geolocation: 'موقعیت مکانی',
  notifications: 'نمایش اعلان',
  'clipboard-read': 'خواندن کلیپ‌بورد',
  openExternal: 'باز کردن یک برنامهٔ دیگر'
};
const KINDS = Object.keys(LABEL);

let ctx = null; // { cfg(), save(), win(), profileName(id) }
const temp = new Map(); // answers the user did not ask to remember (until the browser closes)
let queue = Promise.resolve(); // one dialog at a time

const originOf = (u) => {
  try {
    const x = new URL(u);
    return x.protocol === 'file:' ? 'file://' : x.origin;
  } catch {
    return '';
  }
};

function kindsOf(permission, details) {
  if (permission !== 'media') return [permission];
  const t = (details && (details.mediaTypes || (details.mediaType ? [details.mediaType] : []))) || [];
  const k = [];
  if (t.includes('video')) k.push('camera');
  if (t.includes('audio')) k.push('microphone');
  return k.length ? k : ['camera', 'microphone'];
}

function status(profile, origin, kind) {
  const cfg = ctx.cfg();
  const pol = (cfg.permPolicy || {})[kind] || 'ask';
  if (pol === 'block') return 'deny';
  if (pol === 'allow') return 'allow';
  const stored = cfg.permissions.find((p) => p.profile === (profile || null) && p.origin === origin && p.kind === kind);
  if (stored) return stored.decision;
  const key = `${profile || ''}|${origin}|${kind}`;
  if (temp.has(key)) return temp.get(key);
  return 'ask';
}

function decide(profile, origin, kinds, extra) {
  const anyDeny = () => kinds.some((k) => status(profile, origin, k) === 'deny');
  const needed = () => kinds.filter((k) => status(profile, origin, k) === 'ask');
  if (anyDeny()) return Promise.resolve(false);
  if (!needed().length) return Promise.resolve(true);

  return new Promise((resolve) => {
    queue = queue
      .then(async () => {
        // an earlier dialog may already have answered this
        if (anyDeny()) return resolve(false);
        const need = needed();
        if (!need.length) return resolve(true);
        const win = ctx.win();
        if (!win) return resolve(false);

        const host = origin === 'file://' ? 'صفحهٔ داخلی مرورگر' : origin.replace(/^https?:\/\//, '');
        const what = need.map((k) => LABEL[k]).join(' و ');
        const prof = ctx.profileName(profile);
        const r = await dialog.showMessageBox(win, {
          type: 'question',
          title: 'درخواست مجوز',
          message: `${host} می‌خواهد از «${what}» استفاده کند.`,
          detail: (prof ? `پروفایل: ${prof}\n` : '') + (extra ? `${extra}\n` : '') + origin,
          buttons: ['اجازه بده', 'مسدود کن'],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
          checkboxLabel: 'این انتخاب را برای این سایت به خاطر بسپار',
          checkboxChecked: true
        });
        const allow = r.response === 0;
        const decision = allow ? 'allow' : 'deny';
        const cfg = ctx.cfg();
        for (const k of need) {
          if (r.checkboxChecked) {
            const ex = cfg.permissions.find((p) => p.profile === (profile || null) && p.origin === origin && p.kind === k);
            if (ex) ex.decision = decision;
            else cfg.permissions.push({ profile: profile || null, origin, kind: k, decision });
          } else {
            temp.set(`${profile || ''}|${origin}|${k}`, decision);
          }
        }
        if (r.checkboxChecked) ctx.save();
        resolve(allow);
      })
      .catch(() => resolve(false));
  });
}

function attach(ses, profile) {
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (!ASK.has(permission)) return callback(!DENY.has(permission));
    let top = '';
    try {
      if (wc && !wc.isDestroyed()) top = originOf(wc.getURL());
    } catch {
      /* ignore */
    }
    const origin = top || originOf(details && details.requestingUrl);
    const extra = permission === 'openExternal' && details && details.externalURL ? String(details.externalURL).slice(0, 120) : '';
    decide(profile, origin, kindsOf(permission, details), extra).then(callback, () => callback(false));
  });

  // Permission *checks* (navigator.permissions.query, enumerateDevices ...). Answering "granted" for
  // things that are still undecided lets pages go on to ask, which then shows our dialog; only
  // answers the user already denied are reported as denied.
  ses.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => {
    if (!ASK.has(permission)) return !DENY.has(permission);
    let origin = '';
    try {
      if (wc && !wc.isDestroyed()) origin = originOf(wc.getURL());
    } catch {
      /* ignore */
    }
    origin = origin || originOf(requestingOrigin) || requestingOrigin || '';
    return !kindsOf(permission, details).some((k) => status(profile, origin, k) === 'deny');
  });
}

function init(c) {
  ctx = c;
}

module.exports = { init, attach, KINDS, LABEL };
