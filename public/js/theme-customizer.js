/* Savant theme studio: personal appearance preferences applied at the root. */
(function () {
  var KEY = 'savant-theme-settings';
  var defaults = { accent: '#1a2ffb', font: 'inter', corners: 20 };
  var presets = [
    { name: 'Savant', color: '#1a2ffb' },
    { name: 'Ocean', color: '#087e8b' },
    { name: 'Orchid', color: '#8832f7' },
    { name: 'Forest', color: '#227a4b' },
    { name: 'Sunset', color: '#d74c26' }
  ];
  var fonts = {
    inter: '"Inter Tight", Inter, system-ui, sans-serif',
    system: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    serif: 'Georgia, "Times New Roman", serif'
  };
  var settings = defaults;
  try { settings = Object.assign({}, defaults, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
  function apply() {
    var root = document.documentElement;
    var color = /^#[0-9a-f]{6}$/i.test(settings.accent) ? settings.accent : defaults.accent;
    var corners = Math.max(8, Math.min(32, Number(settings.corners) || defaults.corners));
    root.style.setProperty('--accent', color);
    root.style.setProperty('--accent-hover', 'color-mix(in srgb, ' + color + ' 82%, black)');
    root.style.setProperty('--accent-soft', 'color-mix(in srgb, ' + color + ' 13%, var(--surface))');
    root.style.setProperty('--accent-text', color);
    root.style.setProperty('--radius-sm', Math.round(corners * .6) + 'px');
    root.style.setProperty('--radius', corners + 'px');
    root.style.setProperty('--radius-lg', Math.round(corners * 1.4) + 'px');
    root.style.setProperty('--font-body', fonts[settings.font] || fonts.inter);
    root.style.setProperty('--font-display', fonts[settings.font] || fonts.inter);
  }
  function save() {
    apply();
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {}
  }
  apply();

  var style = document.createElement('style');
  style.textContent = `
    .theme-studio-trigger{height:38px;min-width:38px;padding:0 10px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface);color:var(--text);font:600 12px var(--font-body)}
    .theme-studio-trigger:hover{background:var(--surface-2)}
    .theme-studio-backdrop{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:18px;background:rgba(10,12,24,.52)}
    .theme-studio{width:min(460px,100%);max-height:min(700px,90vh);overflow:auto;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:var(--radius-lg);padding:24px;box-shadow:var(--shadow-lg)}
    .theme-studio h2{font-size:20px;margin:0 0 5px}.theme-studio p{color:var(--muted);font-size:13px;margin:0 0 20px}
    .theme-studio-section{padding:16px 0;border-top:1px solid var(--border)}.theme-studio-label{font-size:13px;font-weight:650;margin-bottom:10px}
    .theme-studio-presets{display:flex;gap:9px;flex-wrap:wrap}.theme-studio-swatch{width:34px;height:34px;border-radius:50%;border:3px solid var(--surface);box-shadow:0 0 0 1px var(--border);cursor:pointer}
    .theme-studio-swatch[aria-pressed="true"]{box-shadow:0 0 0 2px var(--text)}
    .theme-studio-row{display:flex;align-items:center;gap:12px}.theme-studio select{height:38px;flex:1;padding:0 10px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--surface);color:var(--text)}
    .theme-studio input[type=color]{width:44px;height:38px;padding:3px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--surface)}
    .theme-studio input[type=range]{width:100%;accent-color:var(--accent)}
    .theme-studio-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}.theme-studio button{font:inherit}
    .theme-studio .theme-studio-close{height:36px;padding:0 14px;border:0;border-radius:var(--radius-sm);background:var(--accent);color:#fff;font-weight:600;cursor:pointer}
    @media(prefers-reduced-motion:reduce){.theme-studio-backdrop{scroll-behavior:auto}}
  `;
  document.head.append(style);

  function ensureTrigger() {
    var target = document.querySelector('.topbar-actions') || document.querySelector('.auth-panel');
    if (!target || target.querySelector('.theme-studio-trigger')) return;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-studio-trigger';
    button.textContent = 'Aa';
    button.title = 'Customize appearance';
    button.setAttribute('aria-label', 'Customize appearance');
    button.addEventListener('click', openStudio);
    target.append(button);
  }
  function openStudio() {
    if (document.querySelector('.theme-studio-backdrop')) return;
    var backdrop = document.createElement('div');
    backdrop.className = 'theme-studio-backdrop';
    backdrop.innerHTML = '<section class="theme-studio" role="dialog" aria-modal="true" aria-labelledby="theme-studio-title"><h2 id="theme-studio-title">Make Savant yours</h2><p>Choose an accent, type style and corner shape. Your choices apply across the website on this device.</p><div class="theme-studio-section"><div class="theme-studio-label">Accent palette</div><div class="theme-studio-presets">' +
      presets.map(function (p) { return '<button type="button" class="theme-studio-swatch" data-color="' + p.color + '" title="' + p.name + '" aria-label="' + p.name + ' accent" aria-pressed="' + (settings.accent === p.color) + '" style="background:' + p.color + '"></button>'; }).join('') +
      '</div><div class="theme-studio-row" style="margin-top:12px"><span class="small">Custom color</span><input type="color" id="theme-studio-color" value="' + settings.accent + '" aria-label="Custom accent color"></div></div><div class="theme-studio-section"><label class="theme-studio-label" for="theme-studio-font">Typography</label><div class="theme-studio-row"><select id="theme-studio-font"><option value="inter">Inter Tight</option><option value="system">System</option><option value="serif">Serif</option></select></div></div><div class="theme-studio-section"><label class="theme-studio-label" for="theme-studio-corners">Corner roundness <span id="theme-studio-corners-label">' + settings.corners + 'px</span></label><input type="range" id="theme-studio-corners" min="8" max="32" step="2" value="' + settings.corners + '"></div><div class="theme-studio-foot"><button type="button" class="theme-studio-close">Done</button></div></section>';
    document.body.append(backdrop);
    var dialog = backdrop.querySelector('.theme-studio');
    dialog.querySelector('#theme-studio-font').value = settings.font;
    backdrop.addEventListener('click', function (event) {
      var swatch = event.target.closest('[data-color]');
      if (swatch) { settings.accent = swatch.dataset.color; backdrop.querySelector('#theme-studio-color').value = settings.accent; save(); backdrop.querySelectorAll('.theme-studio-swatch').forEach(function (b) { b.setAttribute('aria-pressed', String(b === swatch)); }); }
      if (event.target === backdrop || event.target.closest('.theme-studio-close')) backdrop.remove();
    });
    backdrop.querySelector('#theme-studio-color').addEventListener('input', function (event) { settings.accent = event.target.value; save(); backdrop.querySelectorAll('.theme-studio-swatch').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.color === settings.accent)); }); });
    backdrop.querySelector('#theme-studio-font').addEventListener('change', function (event) { settings.font = event.target.value; save(); });
    backdrop.querySelector('#theme-studio-corners').addEventListener('input', function (event) { settings.corners = Number(event.target.value); backdrop.querySelector('#theme-studio-corners-label').textContent = settings.corners + 'px'; save(); });
    document.addEventListener('keydown', function onKey(event) { if (event.key === 'Escape') { backdrop.remove(); document.removeEventListener('keydown', onKey); } }, { once: true });
    dialog.querySelector('.theme-studio-close').focus();
  }
  new MutationObserver(ensureTrigger).observe(document.documentElement, { childList: true, subtree: true });
  ensureTrigger();
})();
