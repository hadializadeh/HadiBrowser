const $ = (s) => document.querySelector(s);
const fmt = (n) => {
  if (!n) return '0 B';
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
};
const STATES = {
  progressing: ['در حال دانلود', ''], paused: ['متوقف شده', ''], completed: ['کامل شد', 'ok'],
  cancelled: ['لغو شد', 'bad'], interrupted: ['قطع شد', 'bad'], downloader: ['در Downloader', 'ok'], fdm: ['در Downloader', 'ok']
};
function btn(text, fn, cls) {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = text; if (cls) b.className = cls;
  b.addEventListener('click', fn);
  return b;
}

let structSig = '';
const refs = new Map(); // id -> { bar, st, base }
function statusText(d) {
  const [label] = STATES[d.state] || [d.state];
  let text = label;
  if (d.state === 'progressing' || d.state === 'paused') text += ` — ${fmt(d.received)}${d.total ? ' از ' + fmt(d.total) : ''}`;
  else if (d.state === 'completed') text += ` — ${fmt(d.received)}` + (d.exists ? '' : ' (فایل دیگر در مسیر نیست)');
  if (d.profileName) text += ` — پروفایل: ${d.profileName}`;
  return text;
}

async function render() {
  const items = await bapi.dlList(document.visibilityState === 'visible');
  if (!items) return;
  const sig = items.map((d) => `${d.id}:${d.state}:${d.exists}`).join(',');
  if (sig === structSig) {
    // same buttons as before: only refresh the progress numbers in place
    for (const d of items) {
      const r = refs.get(d.id);
      if (!r) continue;
      r.st.textContent = statusText(d);
      if (r.bar) r.bar.style.width = (d.total ? Math.min(100, (d.received / d.total) * 100) : 0) + '%';
    }
    return;
  }
  structSig = sig;
  refs.clear();
  const list = $('#list');
  list.textContent = '';
  $('#empty').hidden = items.length > 0;
  for (const d of items) {
    const card = document.createElement('div'); card.className = 'dl';
    const top = document.createElement('div'); top.className = 'top';
    const name = document.createElement('div'); name.className = 'name'; name.textContent = d.filename; name.title = d.path || d.url;
    top.appendChild(name);
    card.appendChild(top);
    const meta = document.createElement('div'); meta.className = 'meta'; meta.textContent = d.url; card.appendChild(meta);

    let barEl = null;
    if (d.state === 'progressing' || d.state === 'paused') {
      const bar = document.createElement('div'); bar.className = 'bar';
      const i = document.createElement('i'); i.style.width = (d.total ? Math.min(100, (d.received / d.total) * 100) : 0) + '%';
      bar.appendChild(i); card.appendChild(bar);
      barEl = i;
    }
    const [label, cls] = STATES[d.state] || [d.state, ''];
    const st = document.createElement('div'); st.className = 'state ' + cls;
    const text = statusText(d);
    st.textContent = text; card.appendChild(st);
    refs.set(d.id, { bar: barEl, st });

    const acts = document.createElement('div'); acts.className = 'acts';
    if (d.state === 'progressing') acts.append(btn('توقف', () => bapi.dlPause(d.id).then(render)), btn('لغو', () => bapi.dlCancel(d.id).then(render), 'danger'));
    else if (d.state === 'paused') acts.append(btn('ادامه', () => bapi.dlResume(d.id).then(render)), btn('لغو', () => bapi.dlCancel(d.id).then(render), 'danger'));
    else if (d.state === 'completed' && d.exists) acts.append(btn('باز کردن', () => bapi.dlOpen(d.id)), btn('نمایش در پوشه', () => bapi.dlShow(d.id)));
    acts.append(btn('حذف از فهرست', () => bapi.dlRemove(d.id).then(render)));
    card.appendChild(acts);
    list.appendChild(card);
  }
}
$('#openDir').addEventListener('click', () => bapi.dlOpenDir());
$('#clear').addEventListener('click', async () => { await bapi.dlClear(); render(); });
render();
setInterval(render, 1000);

// v50: the Downloader icon is only in the bar while something downloads: open it from here
document.getElementById('openDl').addEventListener('click', () => bapi.hdlOpenApp());
