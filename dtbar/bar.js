// The small bar on top of the DevTools: where they sit (left / bottom / right / own window) and close
document.querySelectorAll('button[data-a]').forEach((b) => b.addEventListener('click', () => window.dtbarApi.act(b.dataset.a)));
window.dtbarApi.onMode((m) => {
  document.querySelectorAll('button[data-a]').forEach((b) => b.classList.toggle('on', b.dataset.a === m));
});
