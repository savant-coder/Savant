/* Savant theme studio: personal appearance preferences applied at the root.
 *
 * Colour scheme (3 light + 3 dark), accent, typeface and corner roundness.
 * Choices are saved on this device. Each light scheme has a dark partner, so
 * the sun/moon button keeps the same family (Studio <-> Midnight,
 * Paper <-> Graphite, Sage <-> Plum). theme-init.js applies the saved scheme
 * before first paint so there is no flash.
 */
(function () {
  var KEY = 'savant-theme-settings';
  var defaults = { accent: null, font: 'geist', corners: 20, scheme: null, v: 2 };
  var schemes = [
    { id: 'studio', name: 'Studio', mode: 'light', pair: 'midnight', swatch: ['#f0f1fa', '#1a2ffb', '#c1ff00'] },
    { id: 'paper', name: 'Paper', mode: 'light', pair: 'graphite', swatch: ['#f3efe6', '#e0522d', '#f2c94c'] },
    { id: 'sage', name: 'Sage', mode: 'light', pair: 'plum', swatch: ['#ecf0ea', '#1d6b47', '#d4f06a'] },
    { id: 'midnight', name: 'Midnight', mode: 'dark', pair: 'studio', swatch: ['#0a0d1f', '#5b6cff', '#c1ff00'] },
    { id: 'graphite', name: 'Graphite', mode: 'dark', pair: 'paper', swatch: ['#121212', '#ff6b3d', '#ffd84d'] },
    { id: 'plum', name: 'Plum', mode: 'dark', pair: 'sage', swatch: ['#130f19', '#b07cff', '#6ff5c8'] }
  ];
  var presets = [
    { name: 'Scheme default', color: null },
    { name: 'Savant', color: '#1a2ffb' },
    { name: 'Ocean', color: '#087e8b' },
    { name: 'Orchid', color: '#8832f7' },
    { name: 'Forest', color: '#227a4b' },
    { name: 'Sunset', color: '#d74c26' }
  ];
  var fonts = {
    geist: '"Geist", "Inter Tight", system-ui, sans-serif',
    inter: '"Inter Tight", Inter, system-ui, sans-serif',
    system: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    serif: 'Georgia, "Times New Roman", serif'
  };
  var settings = Object.assign({}, defaults);
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    // Older saves stored the previous defaults explicitly; let them follow the new defaults.
    if (!saved.v) { if (saved.accent === '#1a2ffb') saved.accent = null; if (saved.font === 'inter') saved.font = 'geist'; saved.v = 2; }
    settings = Object.assign({}, defaults, saved);
  } catch (e) { /* storage blocked */ }

  function schemeById(id) { return schemes.filter(function (s) { return s.id === id; })[0]; }
  function currentScheme() { return schemeById(document.documentElement.dataset.scheme) || schemes[0]; }

  function apply() {
    var root = document.documentElement;
    var corners = Math.max(8, Math.min(32, Number(settings.corners) || defaults.corners));
    var accentProps = ['--accent', '--accent-hover', '--accent-soft', '--accent-text', '--blue'];
    if (settings.accent && /^#[0-9a-f]{6}$/i.test(settings.accent)) {
      var color = settings.accent;
      root.style.setProperty('--accent', color);
      root.style.setProperty('--blue', color);
      root.style.setProperty('--accent-hover', 'color-mix(in srgb, ' + color + ' 82%, black)');
      root.style.setProperty('--accent-soft', 'color-mix(in srgb, ' + color + ' 13%, var(--surface))');
      root.style.setProperty('--accent-text', 'color-mix(in srgb, ' + color + ' 80%, var(--text))');
    } else {
      accentProps.forEach(function (p) { root.style.removeProperty(p); }); // follow the scheme
    }
    root.style.setProperty('--radius-sm', Math.round(corners * .6) + 'px');
    root.style.setProperty('--radius', corners + 'px');
    root.style.setProperty('--radius-lg', Math.round(corners * 1.4) + 'px');
    root.style.setProperty('--font-body', fonts[settings.font] || fonts.geist);
    root.style.setProperty('--font-display', fonts[settings.font] || fonts.geist);
  }
  function save() {
    apply();
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }

  /** Switch scheme (also used by the sun/moon button via window.svSetScheme). */
  function setScheme(id) {
    var s = schemeById(id) || schemes[0];
    document.documentElement.dataset.scheme = s.id;
    document.documentElement.dataset.theme = s.mode;
    settings.scheme = s.id;
    try { localStorage.setItem('os-theme', JSON.stringify(s.mode)); } catch (e) { /* ignore */ }
    save();
    window.dispatchEvent(new CustomEvent('sv-scheme', { detail: s }));
  }
  window.svSetScheme = setScheme;
  window.svToggleMode = function () { setScheme(currentScheme().pair); };
  apply();

  var style = document.createElement('style');
  style.textContent = `
    .theme-studio-trigger{height:38px;min-width:38px;padding:0 10px;border:0;border-radius:999px;background:transparent;color:var(--text);font:600 13px var(--font-body);cursor:pointer}
    .theme-studio-trigger:hover{background:var(--surface-2)}
    .auth-panel .theme-studio-trigger{position:absolute;top:18px;right:64px;color:#fff}
    .auth-panel .theme-studio-trigger:hover{background:rgba(255,255,255,.14)}
    .theme-studio-backdrop{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:18px;background:rgba(10,12,24,.52);backdrop-filter:blur(6px)}
    .theme-studio{width:min(520px,100%);max-height:min(760px,92vh);overflow:auto;background:var(--surface);color:var(--text);border-radius:var(--radius-lg);padding:26px;box-shadow:var(--shadow-lg)}
    .theme-studio h2{font-size:22px;margin:0 0 5px}.theme-studio p{color:var(--muted);font-size:13px;margin:0 0 18px}
    .theme-studio-section{padding:16px 0;border-top:1px dashed var(--border-strong)}.theme-studio-label{font:500 11px var(--font-mono);text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:10px;display:flex;justify-content:space-between}
    .scheme-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
    .scheme-card{position:relative;border:0;border-radius:16px;padding:0;overflow:hidden;cursor:pointer;background:var(--surface-2);text-align:left;transition:transform .2s,box-shadow .2s;box-shadow:inset 0 0 0 1px var(--border)}
    .scheme-card:hover{transform:translateY(-2px)}.scheme-card[aria-pressed="true"]{box-shadow:0 0 0 2px var(--text)}
    .scheme-art{height:58px;position:relative}.scheme-art i{position:absolute;border-radius:50%}
    .scheme-art i:nth-child(1){width:34px;height:34px;left:12px;top:12px}.scheme-art i:nth-child(2){width:18px;height:18px;left:40px;top:28px}
    .scheme-art b{position:absolute;right:10px;bottom:10px;width:36px;height:10px;border-radius:5px}
    .scheme-name{display:block;padding:8px 10px;font:500 12.5px var(--font-body);color:var(--text)}
    .scheme-name small{display:block;font:400 10.5px var(--font-mono);color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
    .theme-studio-presets{display:flex;gap:9px;flex-wrap:wrap;align-items:center}.theme-studio-swatch{width:32px;height:32px;border-radius:50%;border:3px solid var(--surface);box-shadow:0 0 0 1px var(--border);cursor:pointer}
    .theme-studio-swatch.auto{background:conic-gradient(from 90deg,#1a2ffb,#e0522d,#1d6b47,#b07cff,#1a2ffb)}
    .theme-studio-swatch[aria-pressed="true"]{box-shadow:0 0 0 2px var(--text)}
    .theme-studio-row{display:flex;align-items:center;gap:12px}.theme-studio select{height:40px;flex:1;padding:0 12px;border:0;border-radius:12px;background:var(--surface-2);color:var(--text)}
    .theme-studio input[type=color]{width:44px;height:38px;padding:3px;border:0;border-radius:10px;background:var(--surface-2)}
    .theme-studio input[type=range]{width:100%;accent-color:var(--accent)}
    .theme-studio-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}.theme-studio button{font:inherit}
    .theme-studio .theme-studio-close{height:40px;padding:0 18px;border:0;border-radius:999px;background:var(--accent);color:#fff;font:500 11.5px var(--font-mono);text-transform:uppercase;letter-spacing:.05em;cursor:pointer}
    @media(max-width:520px){.scheme-grid{grid-template-columns:repeat(2,1fr)}}
  `;
  document.head.append(style);

  function ensureTrigger() {
    var target = document.querySelector('.topbar-actions') || document.querySelector('.auth-panel');
    if (!target || target.querySelector('.theme-studio-trigger')) return;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-studio-trigger';
    button.textContent = 'Aa';
    button.title = 'Colour scheme and appearance';
    button.setAttribute('aria-label', 'Colour scheme and appearance');
    button.addEventListener('click', openStudio);
    target.prepend(button);
  }

  function schemeCard(s) {
    var c = s.swatch;
    return '<button type="button" class="scheme-card" data-scheme="' + s.id + '" aria-pressed="' + (currentScheme().id === s.id) + '">' +
      '<span class="scheme-art" style="background:' + c[0] + '"><i style="background:' + c[1] + '"></i><i style="background:' + c[2] + '"></i><b style="background:' + (s.mode === 'dark' ? '#ffffff22' : '#00000014') + '"></b></span>' +
      '<span class="scheme-name">' + s.name + '<small>' + s.mode + '</small></span></button>';
  }

  function openStudio() {
    if (document.querySelector('.theme-studio-backdrop')) return;
    var backdrop = document.createElement('div');
    backdrop.className = 'theme-studio-backdrop';
    backdrop.innerHTML = '<section class="theme-studio" role="dialog" aria-modal="true" aria-labelledby="theme-studio-title"><h2 id="theme-studio-title">Make Savant yours</h2><p>Pick a colour scheme, accent, typeface and corner shape. Saved on this device.</p>' +
      '<div class="theme-studio-section"><div class="theme-studio-label"><span>Colour scheme</span><span>Light · Dark</span></div><div class="scheme-grid">' + schemes.map(schemeCard).join('') + '</div></div>' +
      '<div class="theme-studio-section"><div class="theme-studio-label">Accent</div><div class="theme-studio-presets">' +
      presets.map(function (p) { return '<button type="button" class="theme-studio-swatch ' + (p.color ? '' : 'auto') + '" data-color="' + (p.color || '') + '" title="' + p.name + '" aria-label="' + p.name + '" aria-pressed="' + ((settings.accent || '') === (p.color || '')) + '"' + (p.color ? ' style="background:' + p.color + '"' : '') + '></button>'; }).join('') +
      '<input type="color" id="theme-studio-color" value="' + (settings.accent || '#1a2ffb') + '" aria-label="Custom accent colour"></div></div>' +
      '<div class="theme-studio-section"><label class="theme-studio-label" for="theme-studio-font">Typeface</label><div class="theme-studio-row"><select id="theme-studio-font"><option value="geist">Geist (default)</option><option value="inter">Inter Tight</option><option value="system">System</option><option value="serif">Serif</option></select></div></div>' +
      '<div class="theme-studio-section"><label class="theme-studio-label" for="theme-studio-corners"><span>Corner roundness</span><span id="theme-studio-corners-label">' + settings.corners + 'px</span></label><input type="range" id="theme-studio-corners" min="8" max="32" step="2" value="' + settings.corners + '"></div>' +
      '<div class="theme-studio-foot"><button type="button" class="theme-studio-close">Done</button></div></section>';
    document.body.append(backdrop);
    var dialog = backdrop.querySelector('.theme-studio');
    dialog.querySelector('#theme-studio-font').value = settings.font;
    var markAccent = function () { backdrop.querySelectorAll('.theme-studio-swatch').forEach(function (b) { b.setAttribute('aria-pressed', String((b.dataset.color || '') === (settings.accent || ''))); }); };
    backdrop.addEventListener('click', function (event) {
      var card = event.target.closest('[data-scheme]');
      if (card) { setScheme(card.dataset.scheme); backdrop.querySelectorAll('.scheme-card').forEach(function (b) { b.setAttribute('aria-pressed', String(b === card)); }); }
      var swatch = event.target.closest('[data-color]');
      if (swatch) { settings.accent = swatch.dataset.color || null; if (settings.accent) backdrop.querySelector('#theme-studio-color').value = settings.accent; save(); markAccent(); window.dispatchEvent(new CustomEvent('sv-scheme')); }
      if (event.target === backdrop || event.target.closest('.theme-studio-close')) backdrop.remove();
    });
    backdrop.querySelector('#theme-studio-color').addEventListener('input', function (event) { settings.accent = event.target.value; save(); markAccent(); window.dispatchEvent(new CustomEvent('sv-scheme')); });
    backdrop.querySelector('#theme-studio-font').addEventListener('change', function (event) { settings.font = event.target.value; save(); });
    backdrop.querySelector('#theme-studio-corners').addEventListener('input', function (event) { settings.corners = Number(event.target.value); backdrop.querySelector('#theme-studio-corners-label').textContent = settings.corners + 'px'; save(); });
    document.addEventListener('keydown', function onKey(event) { if (event.key === 'Escape') { backdrop.remove(); document.removeEventListener('keydown', onKey); } });
    dialog.querySelector('.scheme-card[aria-pressed="true"]') ? dialog.querySelector('.scheme-card[aria-pressed="true"]').focus() : dialog.querySelector('.theme-studio-close').focus();
  }
  new MutationObserver(ensureTrigger).observe(document.documentElement, { childList: true, subtree: true });
  ensureTrigger();
})();
