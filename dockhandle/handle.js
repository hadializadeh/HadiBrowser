// The thin splitter between the page and the docked DevTools: drag = resize, right click = where the DevTools sit
const h = document.getElementById('h');
window.dockApi.onMode((m) => { document.body.className = m; });
h.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  h.setPointerCapture(e.pointerId);
  h.classList.add('drag');
  window.dockApi.start();
});
const end = () => { h.classList.remove('drag'); window.dockApi.end(); };
h.addEventListener('pointerup', end);
h.addEventListener('lostpointercapture', end);
h.addEventListener('contextmenu', (e) => { e.preventDefault(); window.dockApi.menu(); });
h.addEventListener('dblclick', () => window.dockApi.reset());
