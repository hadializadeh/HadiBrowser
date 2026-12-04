'use strict';
// Hadi Drive engine. Started by HadiBrowser (it gives the port and the token through environment variables).
//   HD_PORT   port on 127.0.0.1 (0 = any)        HD_TOKEN  secret every call must carry
//   HD_DATA   folder for config / vault / log     HD_PARENT_PID  the browser; when it is gone we finish the work and exit
//   HD_PROXY  socks5://host:port (optional)       HD_ALLOW_LOCAL=1  allow a plain folder as storage (tests)
const fs = require('fs');
const path = require('path');
const os = require('os');
const { Engine } = require('./engine');
const { createServer } = require('./server');

const dataDir = process.env.HD_DATA || path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'HadiDrive');
fs.mkdirSync(dataDir, { recursive: true });
const logFile = path.join(dataDir, 'engine.log');
try {
  if (fs.statSync(logFile).size > 1024 * 1024) fs.renameSync(logFile, logFile + '.old');
} catch { /* first run */ }
const log = (level, msg) => {
  const line = `${new Date().toISOString()} ${level} ${msg}\n`;
  try { fs.appendFileSync(logFile, line); } catch { /* ignore */ }
  if (process.env.HD_VERBOSE) process.stderr.write(line);
};

const token = process.env.HD_TOKEN;
if (!token || token.length < 16) {
  console.error('HD_TOKEN is missing');
  process.exit(3);
}
const engine = new Engine({
  dataDir,
  log,
  allowLocal: process.env.HD_ALLOW_LOCAL === '1',
  proxy: process.env.HD_PROXY || '',
  partMax: process.env.HD_PART_MAX ? Number(process.env.HD_PART_MAX) : undefined
});

const infoFile = path.join(dataDir, 'engine.json');
let exiting = false;
async function quit(code) {
  if (exiting) return;
  exiting = true;
  log('info', 'exit');
  try { fs.rmSync(infoFile, { force: true }); } catch { /* ignore */ }
  try { await engine.shutdown(); } catch { /* ignore */ }
  process.exit(code || 0);
}
let parent = Number(process.env.HD_PARENT_PID || 0);
let gone = false;
const server = createServer({ engine, token, port: 0, onQuit: () => quit(0), onParent: (pid) => { if (pid > 0) { parent = pid; gone = false; log('info', 'new owner pid ' + pid); } }, devOrigin: process.env.HD_DEV_ORIGIN });
server.on('error', (e) => {
  log('error', 'listen failed: ' + e.message);
  console.error(e.message);
  process.exit(2);
});
server.listen(Number(process.env.HD_PORT || 0), '127.0.0.1', () => {
  log('info', `listening on 127.0.0.1:${server.address().port} (pid ${process.pid})`);
  // so a second browser start can take this engine over instead of starting another one (same data, same Telegram session)
  try { fs.writeFileSync(infoFile, JSON.stringify({ pid: process.pid, port: server.address().port, token }), { mode: 0o600 }); } catch { /* not fatal */ }
  console.log(JSON.stringify({ ready: true, port: server.address().port, pid: process.pid }));
});

// the browser is gone: finish what is running (uploads), then exit
if (parent) {
  const alive = () => { try { process.kill(parent, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  setInterval(() => {
    if (!gone && !alive()) { gone = true; log('info', 'browser closed'); }
    if (gone && engine.busy() === 0) quit(0);
  }, 2000).unref();
}
process.on('SIGINT', () => quit(0));
process.on('SIGTERM', () => quit(0));
process.on('uncaughtException', (e) => log('error', 'uncaught: ' + (e.stack || e.message)));
process.on('unhandledRejection', (e) => log('error', 'unhandled: ' + ((e && e.stack) || e)));
