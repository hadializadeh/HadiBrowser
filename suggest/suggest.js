const list = document.getElementById('list');
let items = [];

function render(d) {
  items = d.items || [];
  list.textContent = '';
  items.forEach((it, i) => {
    const row = document.createElement('div');
    row.className = 'row' + (i === d.index ? ' sel' : '');
    const ic = document.createElement('span');
    ic.className = 'ic';
    ic.textContent = it.type === 'search' ? '🔍' : '🕘';
    const t = document.createElement('span');
    t.className = 't';
    t.dir = 'auto';
    t.textContent = it.type === 'search' ? it.text : it.title || it.text;
    row.append(ic, t);
    if (it.type !== 'search' && it.sub) {
      const s = document.createElement('span');
      s.className = 's';
      s.textContent = it.sub.replace(/^https?:\/\//, '');
      row.appendChild(s);
    }
    // mousedown (not click): the address bar loses focus first, which would close this list
    row.addEventListener('mousedown', (e) => {
      e.preventDefault();
      sapi.pick(i);
    });
    list.appendChild(row);
  });
}
sapi.onData(render);
