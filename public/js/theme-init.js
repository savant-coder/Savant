// Runs before first paint so the saved theme is applied without a flash.
(function () {
  var theme = 'light';
  try {
    var saved = localStorage.getItem('os-theme');
    theme = saved ? JSON.parse(saved) : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  } catch (e) { /* storage blocked: use light */ }
  document.documentElement.setAttribute('data-theme', theme);
})();
