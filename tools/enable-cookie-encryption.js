'use strict';
// Runs before `npm start` (see "prestart" in package.json).
//
// Turns on Electron's "cookie encryption" fuse in the Electron program that `npm start` uses. With the fuse on,
// Chromium stores the cookie database encrypted (AES-256-GCM; the key is protected by Windows, bound to your
// Windows account). The packaged exe (npm run dist) gets the same fuse from electron-builder
// (package.json > build > electronFuses), so both ways of running HadiBrowser read the same cookies.
//
// IMPORTANT: do not switch the fuse off again later. Cookies written while it was on can not be read without it
// (you would just be logged out everywhere; nothing else is damaged).
//
// This script never stops the start of the browser: on any problem it only prints a warning.
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const root = path.join(__dirname, '..');
const electronDir = path.join(root, 'node_modules', 'electron');
const exeRel = { win32: 'electron.exe', darwin: path.join('Electron.app', 'Contents', 'MacOS', 'Electron') }[process.platform] || 'electron';
const exe = path.join(electronDir, 'dist', exeRel);

async function main() {
  if (!fs.existsSync(electronDir)) return console.warn('[fuse] node_modules/electron not found; run "npm install" first.');
  if (!fs.existsSync(exe)) {
    // Electron 42 and newer download their program on the first run instead of during "npm install"
    console.log('[fuse] downloading Electron...');
    cp.spawnSync(process.execPath, [path.join(electronDir, 'install.js')], { stdio: 'inherit' });
  }
  if (!fs.existsSync(exe)) return console.warn('[fuse] Electron program not found; cookie encryption was not switched on.');

  const { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options, FuseState } = await import('@electron/fuses');
  const wire = await getCurrentFuseWire(exe);
  if (wire[FuseV1Options.EnableCookieEncryption] === FuseState.ENABLE) return;
  await flipFuses(exe, { version: FuseVersion.V1, [FuseV1Options.EnableCookieEncryption]: true });
  console.log('[fuse] cookie encryption switched on for npm start.');
}

main().catch((e) => console.warn('[fuse] could not switch on cookie encryption:', e && e.message ? e.message : e));
