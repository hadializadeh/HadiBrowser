const $ = (s) => document.querySelector(s);

pw.onState((s) => {
  $('#addr').textContent = s.url || '';
  $('#addr').title = s.url || '';
  $('#back').disabled = !s.canBack;
  $('#fwd').disabled = !s.canForward;
  $('#reload').textContent = s.loading ? '✕' : '⟳';
  $('#reload').classList.toggle('loading', !!s.loading);
  document.title = s.title || s.url || 'HadiBrowser';
});

$('#back').addEventListener('click', () => pw.back());
$('#fwd').addEventListener('click', () => pw.forward());
$('#reload').addEventListener('click', () => pw.reload());
$('#toTab').addEventListener('click', () => pw.toTab());
$('#close').addEventListener('click', () => pw.close());
