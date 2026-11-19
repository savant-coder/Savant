// Runs before first paint so the saved colour scheme is applied without a flash.
// Each scheme belongs to a mode: studio / paper / sage are light,
// midnight / graphite / plum are dark (see theme-customizer.js).
(function () {
  var modes = { studio: 'light', paper: 'light', sage: 'light', midnight: 'dark', graphite: 'dark', plum: 'dark' };
  var scheme = null;
  try {
    var settings = JSON.parse(localStorage.getItem('savant-theme-settings') || '{}');
    if (settings.scheme && modes[settings.scheme]) scheme = settings.scheme;
    if (!scheme) {
      var saved = localStorage.getItem('os-theme');
      var mode = saved ? JSON.parse(saved) : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      scheme = mode === 'dark' ? 'midnight' : 'studio';
    }
  } catch (e) { scheme = 'studio'; }
  document.documentElement.setAttribute('data-scheme', scheme);
  document.documentElement.setAttribute('data-theme', modes[scheme]);
})();
