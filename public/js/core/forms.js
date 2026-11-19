/**
 * Form engine. Renders inputs from the shared field definitions and wires up
 * client-side validation:
 *   - errors appear once a field is "touched" (blurred) and update as you type
 *   - character counters, password strength meter, show/hide password, Caps Lock warning
 *   - on submit every field is validated; the first invalid one is focused
 *   - server-side errors ({ fields: {...} }) are mapped back onto the same inputs
 * The rules themselves live in /shared/validation.js (window.Validation), which
 * the server also uses, so client and server always agree.
 */
import { esc } from './dom.js';
import { icon } from './icons.js';
import { busy } from './ui.js';

const V = window.Validation;

function inputFor(field, value, mode) {
  const id = `f-${field.name}`;
  const common = `id="${id}" name="${field.name}" ${field.required ? 'required aria-required="true"' : ''} aria-describedby="${id}-err"`;
  const v = value ?? (mode === 'create' && field.default !== undefined ? field.default : '');
  switch (field.type) {
    case 'checkbox':
      return `<label class="switch"><input type="checkbox" id="${id}" name="${field.name}" ${v === true || v === 'true' ? 'checked' : ''}><span class="switch-ui" aria-hidden="true"></span><span>${esc(field.label)}</span></label>`;
    case 'textarea':
      return `<textarea ${common} ${field.maxLength ? `maxlength="${field.maxLength}"` : ''} placeholder="${esc(field.placeholder || '')}">${esc(v)}</textarea>`;
    case 'select': {
      const options = [...field.options];
      if (v && !options.includes(v)) options.unshift(v); // keep legacy values selectable when editing
      const labels = field.optionLabels || {};
      return `<select ${common}>${field.required && !v ? '<option value="">Select…</option>' : ''}${options.map(o => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(labels[o] || o)}</option>`).join('')}</select>`;
    }
    case 'password':
      return `<div class="input-wrap"><input ${common} type="password" autocomplete="${field.autocomplete || 'off'}" maxlength="128">
        <button type="button" class="reveal" data-reveal aria-label="Show password">${icon('eye', 'icon-sm')}</button></div>`;
    case 'number':
      return `<input ${common} type="number" inputmode="decimal" step="any" ${field.min !== undefined ? `min="${field.min}"` : ''} ${field.max !== undefined ? `max="${field.max}"` : ''} value="${esc(v)}" placeholder="${esc(field.placeholder || '')}">`;
    case 'date': {
      const limits = `${field.notPast && mode === 'create' ? `min="${V.todayISO()}"` : ''} ${field.notFuture ? `max="${V.todayISO()}"` : ''}`;
      return `<input ${common} type="date" ${limits} value="${esc(v)}">`;
    }
    default: {
      const list = field.list ? `list="${id}-list"` : '';
      const datalist = field.list ? `<datalist id="${id}-list">${field.list.map(o => `<option value="${esc(o)}">`).join('')}</datalist>` : '';
      return `<input ${common} type="${field.type === 'email' ? 'email' : 'text'}" ${list} ${field.maxLength ? `maxlength="${field.maxLength}"` : ''}
        autocomplete="${field.autocomplete || 'off'}" value="${esc(v)}" placeholder="${esc(field.placeholder || '')}">${datalist}`;
    }
  }
}

/** Render one field with label, error slot and optional helpers. */
export function renderField(field, value, mode = 'create', { full = false, help = '' } = {}) {
  if (field.editOnly && mode === 'create') return '';
  const wide = full || field.type === 'textarea';
  const counter = field.maxLength && (field.type === 'textarea') ? `<div class="counter" data-counter="${field.name}"></div>` : '';
  const strength = field.strong ? `<div class="strength" data-strength="${field.name}" data-score="0"><i></i><i></i><i></i><i></i></div>
      <ul class="checks" data-checks="${field.name}">${V.passwordChecks.map(c => `<li data-check="${c.id}">${icon('check', 'icon-sm')}${esc(c.label)}</li>`).join('')}</ul>` : '';
  const caps = field.type === 'password' ? `<div class="caps-warning hidden" data-caps="${field.name}">${icon('alert', 'icon-sm')}Caps Lock is on</div>` : '';
  if (field.type === 'checkbox') return `<div class="field full" data-field="${field.name}">${inputFor(field, value, mode)}<div class="field-error" id="f-${field.name}-err" role="alert"></div></div>`;
  return `<div class="field ${wide ? 'full' : ''}" data-field="${field.name}">
    <label for="f-${field.name}">${esc(field.label)}${field.required ? '' : ' <span class="hint">Optional</span>'}</label>
    ${inputFor(field, value, mode)}${strength}${caps}
    ${help ? `<div class="field-help">${esc(help)}</div>` : ''}
    <div class="field-error" id="f-${field.name}-err" role="alert"></div>${counter}
  </div>`;
}

export const renderFields = (fields, values = {}, mode = 'create', opts = {}) =>
  fields.map(f => renderField(f, values[f.name], mode, (opts.overrides || {})[f.name])).join('');

/** Read all named controls of a form into a plain object. */
export function collect(form) {
  const data = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    data[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return data;
}

function setError(form, name, message) {
  const wrap = form.querySelector(`[data-field="${name}"]`);
  if (!wrap) return;
  const input = wrap.querySelector('input, select, textarea');
  wrap.classList.toggle('invalid', Boolean(message));
  wrap.classList.toggle('valid', !message && input && input.value !== '' && input.type !== 'password' && input.tagName !== 'SELECT');
  if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
  const slot = wrap.querySelector('.field-error');
  if (slot) slot.innerHTML = message ? `${icon('alert', 'icon-sm')}${esc(message)}` : '';
}

/** Show errors returned by the server (or any { field: message } map). */
export function showErrors(form, errors = {}) {
  for (const [name, message] of Object.entries(errors)) setError(form, name, message);
  const first = Object.keys(errors).map(n => form.querySelector(`[name="${n}"]`)).find(Boolean);
  if (first) first.focus();
}

export function formError(form, message) {
  const slot = form.querySelector('.form-error');
  if (slot) slot.innerHTML = message ? `${icon('alert', 'icon-sm')}<span>${esc(message)}</span>` : '';
}

function updateStrength(form, name, value) {
  const meter = form.querySelector(`[data-strength="${name}"]`);
  if (!meter) return;
  const result = V.passwordStrength(value);
  meter.dataset.score = value ? String(Math.max(1, result.score)) : '0';
  meter.title = result.label;
  for (const check of result.checks) form.querySelector(`[data-checks="${name}"] [data-check="${check.id}"]`)?.classList.toggle('ok', check.ok);
}

function updateCounter(form, field, value) {
  const node = form.querySelector(`[data-counter="${field.name}"]`);
  if (!node) return;
  node.textContent = `${value.length} / ${field.maxLength}`;
  node.classList.toggle('over', value.length > field.maxLength);
}

/**
 * Attach validation to a rendered form.
 * options.onSubmit(values, { form, button }) may throw an ApiError; its
 * field errors and message are displayed automatically.
 */
export function bindForm(form, fields, { mode = 'create', onSubmit, original = null, busyLabel = 'Saving…' } = {}) {
  const byName = Object.fromEntries(fields.map(f => [f.name, f]));
  const touched = new Set();

  const validateOne = name => {
    const data = collect(form);
    if (original) data.__original = original;
    const message = V.validateField(byName[name], data[name], data, mode);
    setError(form, name, message);
    return message;
  };

  form.setAttribute('novalidate', ''); // we show our own, friendlier messages
  form.addEventListener('input', event => {
    const name = event.target.name;
    if (!byName[name]) return;
    if (byName[name].strong) updateStrength(form, name, event.target.value);
    if (byName[name].maxLength) updateCounter(form, byName[name], event.target.value);
    if (touched.has(name)) validateOne(name);
    // Re-check a confirmation field when the field it must match changes.
    for (const f of fields) if (f.matches === name && touched.has(f.name)) validateOne(f.name);
  });
  form.addEventListener('focusout', event => {
    const name = event.target.name;
    if (!byName[name] || (event.target.value === '' && !touched.has(name))) return;
    touched.add(name);
    validateOne(name);
  });
  form.addEventListener('change', event => {
    const name = event.target.name;
    if (byName[name] && (event.target.tagName === 'SELECT' || event.target.type === 'date')) { touched.add(name); validateOne(name); }
  });
  // Show / hide password and Caps Lock detection.
  form.addEventListener('click', event => {
    const toggle = event.target.closest('[data-reveal]');
    if (!toggle) return;
    const input = toggle.parentElement.querySelector('input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.innerHTML = icon(show ? 'eyeOff' : 'eye', 'icon-sm');
    toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });
  form.addEventListener('keyup', event => {
    if (event.target.type !== 'password' && !event.target.closest('.input-wrap')) return;
    const warn = form.querySelector(`[data-caps="${event.target.name}"]`);
    if (warn && event.getModifierState) warn.classList.toggle('hidden', !event.getModifierState('CapsLock'));
  });
  for (const f of fields) if (f.maxLength && f.type === 'textarea') updateCounter(form, f, form.elements[f.name]?.value || '');

  form.addEventListener('submit', async event => {
    event.preventDefault();
    formError(form, '');
    const data = collect(form);
    if (original) data.__original = original;
    const result = V.validateForm(fields, data, mode);
    fields.forEach(f => { touched.add(f.name); setError(form, f.name, result.errors[f.name] || ''); });
    if (!result.ok) {
      const first = fields.find(f => result.errors[f.name]);
      form.querySelector(`[name="${first.name}"]`)?.focus();
      formError(form, Object.keys(result.errors).length > 1 ? `Please fix the ${Object.keys(result.errors).length} highlighted fields.` : '');
      return;
    }
    const button = form.querySelector('[type="submit"]');
    const restore = busy(button, busyLabel);
    try {
      await onSubmit({ ...result.values, ...pickExtras(data, byName) }, { form, button });
    } catch (error) {
      if (error && error.fields && Object.keys(error.fields).length) showErrors(form, error.fields);
      formError(form, error.message || 'Something went wrong.');
    } finally {
      if (button.isConnected) restore();
    }
  });
  return { validateOne, setError: (n, m) => setError(form, n, m) };
}

/** Keep extra controls (checkboxes, hidden inputs) that are not part of the field list. */
function pickExtras(data, byName) {
  const out = {};
  for (const [k, v] of Object.entries(data)) if (!byName[k] && k !== '__original') out[k] = v;
  return out;
}
