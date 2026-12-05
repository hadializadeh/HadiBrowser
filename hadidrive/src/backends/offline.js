'use strict';
// A stand-in storage used while Telegram can not be reached (offline mode, v63).
// Every call that would need the network fails with the code "offline" and a Persian message, so the rest of the engine
// (need(), readPlain(), refresh() ...) keeps working unchanged: cached pieces are read from the disk, anything else says "offline".
const MSG = 'آفلاین است؛ این فایل روی کامپیوتر نیست';
const MSG_NET = 'آفلاین است؛ به تلگرام وصل نیستی';

function offlineError(msg) {
  const e = new Error(msg || MSG_NET);
  e.code = 'offline';
  return e;
}

class OfflineBackend {
  constructor() {
    this.kind = 'offline';
  }
  async connect() { throw offlineError(MSG_NET); }
  async close() { /* nothing is open */ }
  async getIndexRef() { throw offlineError(MSG_NET); }
  async getIndex() { throw offlineError(MSG_NET); }
  async putIndex() { throw offlineError(MSG_NET); }
  async putPart() { throw offlineError(MSG_NET); }
  async *getRange() { throw offlineError(MSG); }
  async deleteParts() { throw offlineError(MSG_NET); }
}

module.exports = { OfflineBackend, offlineError, MSG, MSG_NET };
