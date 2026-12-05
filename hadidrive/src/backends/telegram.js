'use strict';
// Telegram storage: every encrypted part is one document in a private channel of yours.
// The index is one more document with the caption "HDRIVE-INDEX <salt>".
// NOTE: this file needs the "telegram" package (GramJS): run "npm install" in this folder.
const crypto = require('crypto');
const bigInt = (...a) => require('big-integer')(...a); // loaded when Telegram is really used

const INDEX_TAG = 'HDRIVE-INDEX';
const REQ = 512 * 1024; // download request size: a multiple of 4096 and not above 1 MB (Telegram rule)

function gram() {
  const { TelegramClient, Api } = require('telegram');
  const { StringSession } = require('telegram/sessions');
  const { CustomFile } = require('telegram/client/uploads');
  return { TelegramClient, Api, StringSession, CustomFile };
}

// "socks5://127.0.0.1:10808" -> GramJS proxy object (HTTP proxies are not supported by Telegram's protocol layer)
function parseProxy(s) {
  const m = /^socks([45])?:\/\/(?:([^:@]+):([^@]*)@)?([^:/]+):(\d+)/i.exec(String(s || ''));
  if (!m) return null;
  const p = { ip: m[4], port: Number(m[5]), socksType: Number(m[1] || 5), timeout: 10 };
  if (m[2]) { p.username = decodeURIComponent(m[2]); p.password = decodeURIComponent(m[3] || ''); }
  return p;
}

function makeClient(session, apiId, apiHash, proxy) {
  const { TelegramClient, StringSession } = gram();
  const opts = { connectionRetries: 5, retryDelay: 1500, autoReconnect: true, deviceModel: 'Hadi Drive', appVersion: '1.0', floodSleepThreshold: 120 };
  const px = parseProxy(proxy);
  if (px) opts.proxy = px;
  const c = new TelegramClient(new StringSession(session || ''), Number(apiId), String(apiHash), opts);
  try {
    const { Logger } = require('telegram/extensions');
    c.setLogLevel('none');
    void Logger;
  } catch { /* logging stays on */ }
  return c;
}

// ---- the first login: phone -> code -> (2-step password) -> pick the channel
class TelegramLogin {
  constructor({ apiId, apiHash, phone, proxy, log }) {
    this.apiId = apiId;
    this.apiHash = apiHash;
    this.phone = phone;
    this.proxy = proxy;
    this.log = log || (() => {});
    this.step = 'starting'; // starting | code | password | done | error
    this.error = '';
    this.waiting = null;
    this.client = null;
  }
  status() {
    return { step: this.step, error: this.error, phone: this.phone };
  }
  wait(kind) {
    this.step = kind;
    return new Promise((resolve) => { this.waiting = { kind, resolve }; });
  }
  submit(kind, value) {
    if (!this.waiting || this.waiting.kind !== kind) return;
    const w = this.waiting;
    this.waiting = null;
    this.error = '';
    this.step = 'starting';
    w.resolve(value);
  }
  begin() {
    if (!this.apiId || !this.apiHash) {
      this.step = 'error';
      this.error = 'api_id و api_hash را وارد کن (از my.telegram.org)';
      return;
    }
    this.client = makeClient('', this.apiId, this.apiHash, this.proxy);
    this.client
      .start({
        phoneNumber: async () => this.phone,
        phoneCode: async () => this.wait('code'),
        password: async () => this.wait('password'),
        onError: async (e) => {
          this.error = e.errorMessage || e.message || String(e);
          this.log('warn', 'telegram login: ' + this.error);
          return !/PHONE_CODE_INVALID|PHONE_CODE_EMPTY|PASSWORD_HASH_INVALID/.test(this.error); // true = stop, false = ask again
        }
      })
      .then(() => { this.step = 'done'; this.error = ''; })
      .catch((e) => { this.step = 'error'; this.error = this.error || e.message || String(e); });
  }
  sessionString() {
    return this.client.session.save();
  }
  async channels() {
    const dialogs = await this.client.getDialogs({ limit: 400 });
    return dialogs
      .filter((d) => d.isChannel && d.entity && d.entity.broadcast && (d.entity.creator || d.entity.adminRights))
      .map((d) => ({ id: String(d.entity.id), accessHash: String(d.entity.accessHash), title: d.title }));
  }
  async createChannel(title) {
    const { Api } = gram();
    const r = await this.client.invoke(new Api.channels.CreateChannel({ broadcast: true, title, about: 'Hadi Drive: encrypted storage. Do not delete.' }));
    const ch = r.chats[0];
    return { id: String(ch.id), accessHash: String(ch.accessHash), title: ch.title };
  }
  async close() {
    // the client is handed over to the backend when the drive is created; only close it when the login is abandoned
    if (this.client && !this.handedOver) { try { await this.client.disconnect(); } catch { /* closed */ } }
  }
}

class TelegramBackend {
  constructor({ apiId, apiHash, session, channel, proxy, client, log }) {
    this.kind = 'telegram';
    this.apiId = apiId;
    this.apiHash = apiHash;
    this.session = session;
    this.channel = channel;
    this.proxy = proxy;
    this.client = client || null;
    this.log = log || (() => {});
    this.media = new Map();
    this.hint = null;
  }
  async connect() {
    const { Api } = gram();
    if (!this.client) this.client = makeClient(this.session, this.apiId, this.apiHash, this.proxy);
    await this.client.connect();
    if (!(await this.client.checkAuthorization())) throw new Error('نشست تلگرام منقضی شده؛ دوباره وارد شو');
    this.peer = new Api.InputPeerChannel({ channelId: bigInt(this.channel.id), accessHash: bigInt(this.channel.accessHash) });
  }
  async close() {
    try { await this.client.disconnect(); } catch { /* closed */ }
    try { await this.client.destroy(); } catch { /* closed */ }
  }

  async indexMessages() {
    const isIndex = (m) => m && m.message && m.message.startsWith(INDEX_TAG + ' ') && m.media;
    // Telegram's text search is slow to learn about new or edited messages and can miss them completely, so it is not enough
    // alone (an old index could even be returned instead of the newest). The newest messages of the channel are read directly too.
    let found = [];
    try { found = await this.client.getMessages(this.peer, { search: INDEX_TAG, limit: 20 }); } catch { /* the recent messages below still work */ }
    let recent = [];
    try { recent = await this.client.getMessages(this.peer, { limit: 100 }); } catch { /* search result only */ }
    const seen = new Set();
    let list = [...found, ...recent].filter((m) => isIndex(m) && !seen.has(m.id) && seen.add(m.id)).sort((a, b) => b.id - a.id);
    if (!list.length && this.hint) {
      const [m] = await this.client.getMessages(this.peer, { ids: [this.hint] });
      if (m && m.media) list = [m];
    }
    return list;
  }
  async getIndexRef() {
    const l = await this.indexMessages();
    return l.length ? String(l[0].id) : null;
  }
  async getIndex() {
    const l = await this.indexMessages();
    if (!l.length) return null;
    const m = l[0];
    const salt = Buffer.from(m.message.split(' ')[1] || '', 'base64');
    const blob = await this.client.downloadMedia(m, {});
    if (!Buffer.isBuffer(blob)) throw new Error('index download failed');
    return { salt, blob, ref: String(m.id) };
  }
  async putIndex(salt, blob) {
    const { CustomFile } = gram();
    const old = await this.indexMessages().catch(() => []);
    const m = await this.client.sendFile(this.peer, { file: new CustomFile('hdindex.bin', blob.length, '', blob), forceDocument: true, silent: true, caption: `${INDEX_TAG} ${salt.toString('base64')}` });
    this.hint = m.id;
    const ids = old.map((x) => x.id).filter((id) => id !== m.id);
    if (ids.length) this.client.deleteMessages(this.peer, ids, { revoke: true }).catch(() => {});
    return String(m.id);
  }
  async putPart(localPath, size, onProgress) {
    const { CustomFile } = gram();
    const name = 'hd' + crypto.randomBytes(6).toString('hex') + '.bin';
    const m = await this.client.sendFile(this.peer, {
      file: new CustomFile(name, size, localPath),
      forceDocument: true,
      silent: true,
      workers: 4,
      progressCallback: (frac) => onProgress && onProgress(Math.round(Number(frac) * size))
    });
    return String(m.id);
  }
  async mediaOf(id) {
    let md = this.media.get(id);
    if (!md) {
      const [m] = await this.client.getMessages(this.peer, { ids: [Number(id)] });
      if (!m || !m.media) throw new Error('part-missing-' + id);
      md = m.media;
      this.media.set(id, md);
      if (this.media.size > 500) this.media.delete(this.media.keys().next().value);
    }
    return md;
  }
  // bytes [start, end] (inclusive) of one part
  async *getRange(id, start, end) {
    const media = await this.mediaOf(id);
    const total = media.document ? media.document.size : undefined;
    const alignedStart = Math.floor(start / REQ) * REQ;
    const chunks = Math.ceil((end + 1 - alignedStart) / REQ);
    let pos = alignedStart;
    const opts = { file: media, offset: bigInt(alignedStart), limit: chunks, requestSize: REQ };
    if (total !== undefined) opts.fileSize = bigInt(total);
    for await (const chunk of this.client.iterDownload(opts)) {
      const cs = pos;
      pos += chunk.length;
      const from = Math.max(start, cs) - cs;
      const to = Math.min(end, cs + chunk.length - 1) - cs;
      if (to >= from) yield chunk.subarray(from, to + 1);
      if (pos > end) break;
    }
  }
  async deleteParts(ids) {
    for (let i = 0; i < ids.length; i += 90) await this.client.deleteMessages(this.peer, ids.slice(i, i + 90).map(Number), { revoke: true });
    for (const id of ids) this.media.delete(id);
  }
}

module.exports = { TelegramBackend, TelegramLogin, parseProxy };
