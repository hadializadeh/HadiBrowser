const $ = (s) => document.querySelector(s);
let mode = '';
let cur = null;

function fit() {
  requestAnimationFrame(() => pwapi.resize($('#card').offsetHeight + 2));
}

pwapi.onShow((d) => {
  cur = d;
  mode = d.mode;
  $('#err').textContent = '';
  $('#editBox').hidden = true;
  $('#eUser').value = d.user || '';
  $('#ePass').value = '';
  $('#m1').value = '';
  $('#m2').value = '';
  const choose = d.mode === 'choose';
  $('#chooseBox').hidden = !choose;
  $('#btns').hidden = choose;
  if (choose) {
    const box = $('#logins');
    box.textContent = '';
    for (const l of d.logins || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'login';
      const av = document.createElement('span');
      av.className = 'av';
      av.textContent = ((l.user || '?')[0] || '?').toUpperCase();
      const nm = document.createElement('span');
      nm.className = 'nm';
      nm.dir = 'ltr';
      nm.textContent = l.user || '—';
      b.append(av, nm);
      b.addEventListener('click', () => pwapi.act('pick', l.id));
      box.appendChild(b);
    }
  }
  const needMaster = d.mode === 'locked' || d.mode === 'setup';
  const showInfo = !choose && (d.hasCred || d.mode === 'save' || d.mode === 'update');
  $('#info').hidden = !showInfo;
  $('#edit').hidden = needMaster || !d.hasCred;
  $('#masterBox').hidden = !needMaster;
  $('#m2').hidden = d.mode !== 'setup';
  $('#host').textContent = d.host;
  $('#user').textContent = d.user || '—';
  $('#sp').textContent = 'فضا: ' + d.space;
  $('#spav').src = d.avatar || '../icon-round.png';
  $('#av').textContent = (d.host.replace(/^www\./, '')[0] || '?').toUpperCase();
  $('#never').hidden = !d.hasCred;
  $('#title').textContent = d.mode === 'choose' ? 'کدام ورود؟' : d.mode === 'update' ? 'به‌روزرسانی ورود' : d.mode === 'locked' ? 'یک بار رمز قبلی را بزن' : d.mode === 'setup' ? 'ساخت رمز اصلی' : 'ذخیرهٔ ورود';
  $('#ok').textContent = d.mode === 'locked' ? 'باز کن و دیگر نپرس' : d.mode === 'setup' ? 'ساخت و ذخیره' : d.mode === 'update' ? 'به‌روزرسانی' : 'ذخیره';
  // the document is translated by i18n.js when it changes; keep the Space label readable in both languages
  fit();
});

$('#edit').addEventListener('click', () => {
  $('#editBox').hidden = !$('#editBox').hidden;
  if (!$('#editBox').hidden) $('#ePass').focus();
  fit();
});
async function submit() {
  let r;
  if (mode === 'setup') r = await pwapi.act('setup', $('#m1').value, $('#m2').value);
  else if (mode === 'locked') r = await pwapi.act('unlock', $('#m1').value);
  else r = await pwapi.act('save', { user: $('#eUser').value, pass: $('#ePass').value });
  if (r && !r.ok && r.error) {
    $('#err').textContent = r.error;
    fit();
  }
}
$('#ok').addEventListener('click', submit);
$('#manage').addEventListener('click', () => pwapi.act('manage'));
$('#never').addEventListener('click', () => pwapi.act('never'));
$('#close').addEventListener('click', () => pwapi.act('dismiss'));
for (const el of document.querySelectorAll('input')) {
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
    if (e.key === 'Escape') pwapi.act('dismiss');
  });
}
