const $ = (s) => document.querySelector(s);
const target = new URLSearchParams(location.search).get('u') || '';
let info = null;
let selAvatar = null;

function go(profileId) {
  bapi.pkChoose(target, profileId, $('#remember').checked);
}

function card(p) {
  const d = document.createElement('div');
  d.className = 'pcard';
  const img = document.createElement('img');
  img.src = p.avatar.startsWith('data:') ? p.avatar : '../avatars/' + p.avatar + '.svg';
  img.alt = '';
  const n = document.createElement('div');
  n.className = 'n';
  n.textContent = p.name;
  const t = document.createElement('div');
  t.className = 't';
  t.textContent = info.rule && info.rule.last === p.id ? 'آخرین استفاده' : '';
  d.append(img, n, t);
  d.addEventListener('click', () => go(p.id));
  return d;
}

function render() {
  const site = info.rule ? info.rule.domain : info.host;
  $('#title').textContent = 'با کدام پروفایل وارد شوی؟';
  $('#sub').textContent = '';
  const b = document.createElement('bdi');
  b.textContent = site;
  $('#sub').append('برای باز کردن ', b, ' یک پروفایل انتخاب کن. کوکی و نشست هر پروفایل جدا نگه داشته می‌شود.');

  const grid = $('#grid');
  grid.textContent = '';
  // profiles that belong to this site first, then the others
  const mine = info.profiles.filter((p) => p.inRule);
  const others = info.profiles.filter((p) => !p.inRule);
  [...mine, ...others].forEach((p) => grid.appendChild(card(p)));

  const add = document.createElement('div');
  add.className = 'pcard add';
  add.innerHTML = '<div class="plus">+</div><div class="n">پروفایل جدید</div><div class="t"></div>';
  add.addEventListener('click', () => { $('#newBox').hidden = false; $('#newName').focus(); });
  grid.appendChild(add);

  const av = $('#avatars');
  av.textContent = '';
  info.avatars.forEach((a, i) => {
    const img = document.createElement('img');
    img.src = '../avatars/' + a + '.svg';
    img.alt = '';
    img.addEventListener('click', () => {
      selAvatar = a;
      av.querySelectorAll('img').forEach((x) => x.classList.toggle('sel', x === img));
    });
    if (i === info.profiles.length % info.avatars.length) { selAvatar = a; img.classList.add('sel'); }
    av.appendChild(img);
  });
}

$('#create').addEventListener('click', async () => {
  const p = await bapi.pkCreate({ name: $('#newName').value, avatar: selAvatar });
  if (p) go(p.id);
});
$('#cancelNew').addEventListener('click', () => { $('#newBox').hidden = true; });
$('#newName').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#create').click(); });
$('#nopf').addEventListener('click', (e) => { e.preventDefault(); go(null); });

(async () => {
  info = await bapi.pkInfo(target);
  if (!info) { $('#title').textContent = 'آدرس نامعتبر است'; return; }
  render();
  if (info.profiles.length === 0) { $('#newBox').hidden = false; }
})();
