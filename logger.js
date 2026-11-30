'use strict';
// Small log file (<userData>/logs/hadibrowser.log) for crashes and unexpected shutdowns.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

let dir = '';
let file = '';
const MAX = 1024 * 1024;

function init() {
  try {
    dir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, 'hadibrowser.log');
    if (fs.existsSync(file) && fs.statSync(file).size > MAX) {
      fs.renameSync(file, path.join(dir, 'hadibrowser.1.log')); // keep one older file
    }
  } catch {
    file = '';
  }
}

function log(level, message, extra) {
  if (!file) return;
  let line = `${new Date().toISOString()} [${level}] ${message}`;
  if (extra !== undefined) {
    try {
      line += ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra));
    } catch {
      /* not serialisable */
    }
  }
  try {
    fs.appendFileSync(file, line.slice(0, 4000) + '\n');
  } catch {
    /* disk problem: nothing sensible to do */
  }
}

function tail(n = 200) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-n).join('\n');
  } catch {
    return '';
  }
}

const folder = () => dir;
module.exports = { init, log, tail, folder };
