// Läuft vor dem ersten Zeichnen (kein Flackern): gespeichertes Theme oder Systemeinstellung.
(function () {
  try {
    var s = localStorage.getItem('ops-theme');
    var dark = s ? s === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch (e) { document.documentElement.dataset.theme = 'light'; }
})();
