const grid = document.getElementById('grid');
const editBtn = document.getElementById('editBtn');
const addForm = document.getElementById('addForm');
let apps = [];
let editing = false;
let dragFrom = -1; // v23: index of the speed dial being dragged
let editIndex = -1; // tile being edited (-1 = the form adds a new one)
let customIcon = ''; // v46: a picture the user chose from his computer (data URL) for the tile in the form

function colorFor(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) % 360;
  return `hsl(${h} 55% 45%)`;
}

function render() {
  grid.textContent = '';
  apps.forEach((app, i) => {
    const a = document.createElement('a');
    a.className = 'tile';
    a.href = '#';
    a.title = app.url;

    const ic = document.createElement('div');
    ic.className = 'ic';
    if (app.icon) {
      ic.className = 'ic img';
      const img = document.createElement('img');
      img.alt = '';
      img.src = app.icon.startsWith('data:') ? app.icon : new URL('../' + app.icon, location.href).href;
      img.onerror = () => {
        img.remove();
        ic.className = 'ic';
        ic.style.background = colorFor(app.name);
        ic.textContent = Array.from(app.name)[0] || '?';
      };
      ic.appendChild(img);
    } else {
      ic.style.background = colorFor(app.name);
      ic.textContent = Array.from(app.name)[0] || '?';
      // no picture of its own: take the icon of the site itself (cached by the browser)
      bapi.siteIcon(app.url).then((data) => {
        if (!data || !ic.isConnected) return;
        const img = document.createElement('img');
        img.alt = '';
        img.onload = () => {
          ic.textContent = '';
          ic.className = 'ic site';
          ic.style.background = '';
          ic.appendChild(img);
        };
        img.src = data; // stays the first letter if the picture can not be shown
      });
    }

    const nm = document.createElement('div');
    nm.className = 'nm';
    nm.textContent = app.name;

    a.append(ic, nm);

    if (editing) {
      const ed = document.createElement('button');
      ed.className = 'edit';
      ed.type = 'button';
      ed.textContent = '✎';
      ed.title = 'ویرایش';
      ed.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        startEdit(i);
      });
      a.appendChild(ed);
      if (i === editIndex) a.classList.add('editing');
      const del = document.createElement('button');
      del.className = 'del';
      del.type = 'button';
      del.textContent = '×';
      del.title = 'حذف';
      del.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        apps.splice(i, 1);
        if (editIndex === i) stopEdit();
        else if (editIndex > i) editIndex--;
        await bapi.saveApps(apps);
        render();
      });
      a.appendChild(del);
    }

    a.addEventListener('click', (e) => {
      e.preventDefault();
      if (editing) startEdit(i);
      else bapi.open(app.url); // speed dials open in a new tab
    });
    // v23: drag a speed dial onto another one to move it (works in and out of edit mode)
    a.draggable = true;
    a.addEventListener('dragstart', (e) => {
      dragFrom = i;
      a.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', String(i)); } catch {}
    });
    a.addEventListener('dragend', () => {
      dragFrom = -1;
      grid.querySelectorAll('.dragging,.dragover').forEach((n) => n.classList.remove('dragging', 'dragover'));
    });
    a.addEventListener('dragover', (e) => {
      if (dragFrom < 0) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      a.classList.add('dragover');
    });
    a.addEventListener('dragleave', () => a.classList.remove('dragover'));
    a.addEventListener('drop', async (e) => {
      e.preventDefault();
      const from = dragFrom;
      dragFrom = -1;
      if (from < 0 || from === i) return render();
      const [moved] = apps.splice(from, 1);
      apps.splice(i, 0, moved);
      if (editIndex === from) editIndex = i;
      else if (editIndex >= 0) {
        if (from < editIndex && i >= editIndex) editIndex--;
        else if (from > editIndex && i <= editIndex) editIndex++;
      }
      await bapi.saveApps(apps);
      render();
    });
    grid.appendChild(a);
  });
}

// ---- v46: a picture of his own for a speed dial
function setCustom(data) {
  customIcon = data || '';
  const pv = document.getElementById('addPreview');
  pv.hidden = !customIcon;
  if (customIcon) pv.src = customIcon;
  else pv.removeAttribute('src');
  document.getElementById('addPickClear').hidden = !customIcon;
  document.getElementById('addIcon').disabled = !!customIcon; // the list is for pictures we ship; his own picture wins
}
document.getElementById('addPick').addEventListener('click', async () => {
  const data = await bapi.pickIcon();
  if (data) setCustom(data);
});
document.getElementById('addPickClear').addEventListener('click', () => setCustom(''));

// ---- background picture (set in Settings > Appearance)
async function loadBackground() {
  const b = await bapi.getBackground();
  const mode = b && b.mode ? b.mode : 'default';
  document.body.dataset.bg = mode;
  if (mode === 'custom' && b.url) document.body.style.setProperty('--user-bg', `url("${b.url}")`);
  else document.body.style.removeProperty('--user-bg');
}
bapi.onBgChanged(loadBackground);
loadBackground();

editBtn.addEventListener('click', () => {
  editing = !editing;
  editBtn.textContent = editing ? 'پایان ویرایش' : 'ویرایش اپ‌ها';
  if (!editing) stopEdit();
  addForm.hidden = !editing;
  render();
});

function startEdit(i) {
  editIndex = i;
  document.getElementById('addName').value = apps[i].name;
  document.getElementById('addUrl').value = apps[i].url;
  const ic0 = apps[i].icon || '';
  setCustom(ic0.startsWith('data:') ? ic0 : '');
  document.getElementById('addIcon').value = ic0.startsWith('data:') ? '' : ic0;
  document.getElementById('addSubmit').textContent = 'ذخیرهٔ تغییرات';
  document.getElementById('addCancel').hidden = false;
  addForm.hidden = false;
  document.getElementById('addName').focus();
  render();
}
function stopEdit() {
  editIndex = -1;
  addForm.reset();
  setCustom('');
  document.getElementById('addSubmit').textContent = 'افزودن';
  document.getElementById('addCancel').hidden = true;
}
document.getElementById('addCancel').addEventListener('click', () => {
  stopEdit();
  render();
});

addForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('addName').value.trim();
  const url = document.getElementById('addUrl').value.trim();
  const icon = customIcon || document.getElementById('addIcon').value;
  if (!name || !url) return;
  const entry = { name, url, ...(icon ? { icon } : {}) };
  // v54: the shared picture of this site was removed / replaced by one of our own pictures
  if (editIndex >= 0 && apps[editIndex] && String(apps[editIndex].icon || '').startsWith('data:') && !customIcon) entry.clearPic = true;
  if (editIndex >= 0 && apps[editIndex]) apps[editIndex] = entry;
  else apps.push(entry);
  await bapi.saveApps(apps);
  const cfg = await bapi.getConfig(); // pick up normalized URLs
  apps = cfg.apps;
  stopEdit();
  render();
});

async function loadApps() {
  const cfg = await bapi.getConfig();
  apps = cfg ? cfg.apps : [];
  render();
}
// a site was added to the speed dial from the star button of another tab
bapi.onAppsChanged(() => {
  if (!editing) loadApps();
});
loadApps();
