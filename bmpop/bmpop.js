const $ = (s) => document.querySelector(s);
let data = null;
let parent = 'bar';
let profile = null;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function render() {
  const it = data.item;
  const folder = it.type === 'folder';
  parent = it.parent;
  profile = it.profile;
  $('#head').textContent = folder ? 'پوشه' : 'بوکمارک';
  $('#title').value = it.title;
  $('#url').value = it.url;
  $('#urlRow').hidden = folder;
  $('#profRow').hidden = folder;
  $('#sdRow').hidden = folder;
  $('#sd').checked = !!it.speedDial;
  $('#err').textContent = '';

  const box = $('#folders');
  box.textContent = '';
  for (const f of data.folders) {
    const row = el('div', 'f' + (f.id === parent ? ' sel' : ''), '\u00A0'.repeat(f.depth * 3) + (f.depth ? '↳ ' : '') + f.title);
    row.addEventListener('click', () => {
      parent = f.id;
      box.querySelectorAll('.f').forEach((x) => x.classList.toggle('sel', x === row));
    });
    box.appendChild(row);
  }

  const pr = $('#profiles');
  pr.textContent = '';
  const mk = (id, name, avatar) => {
    const c = el('span', 'chip' + (profile === id ? ' sel' : ''));
    if (avatar) {
      const i = document.createElement('img');
      i.src = avatar.startsWith('data:') ? avatar : '../avatars/' + avatar + '.svg';
      i.alt = '';
      c.appendChild(i);
    }
    c.appendChild(el('span', '', name));
    c.addEventListener('click', () => {
      profile = id;
      pr.querySelectorAll('.chip').forEach((x) => x.classList.toggle('sel', x === c));
    });
    pr.appendChild(c);
  };
  mk(null, 'پیش‌فرض');
  data.profiles.forEach((p) => mk(p.id, p.name, p.avatar));
  $('#title').focus();
  $('#title').select();
}

async function load() {
  data = await popapi.get();
  if (data) render();
}

async function save() {
  const r = await popapi.save({ title: $('#title').value, url: $('#url').value, parent, profile, speedDial: data.item.type === 'bookmark' ? $('#sd').checked : undefined });
  if (r && r.error) $('#err').textContent = r.error;
}

$('#save').addEventListener('click', save);
$('#remove').addEventListener('click', () => popapi.remove());
$('#cancel').addEventListener('click', () => popapi.close());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') popapi.close();
  else if (e.key === 'Enter') save();
});
popapi.onRefresh(load);
load();
