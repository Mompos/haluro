// Utilidades mínimas para construir la interfaz con plantillas de texto.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapa texto del usuario antes de meterlo en HTML. */
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Crea un fragmento a partir de HTML. */
export function html(str) {
  const t = document.createElement('template');
  t.innerHTML = str.trim();
  return t.content;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Selector segmentado: el seleccionado lleva aria-pressed="true" (relleno + subrayado en CSS). */
export function segment(name, value, options) {
  return `<div class="segment" role="group" data-segment="${esc(name)}">${options
    .map(
      ([v, label]) =>
        `<button type="button" data-value="${esc(v)}" aria-pressed="${v === value}">${esc(label ?? v)}</button>`,
    )
    .join('')}</div>`;
}

/** Marca como pulsado el botón elegido de un segmento. */
export function setSegment(el, value) {
  $$('button', el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === value)));
}

/** Interruptor con texto SÍ/NO además de la posición. */
export function toggle(name, checked, label, hint = '') {
  return `<button type="button" class="toggle" role="switch" data-toggle="${esc(name)}" aria-checked="${checked}">
    <span class="toggle-text"><span class="t-body" style="display:block">${esc(label)}</span>${
      hint ? `<span class="t-caption muted" style="display:block">${esc(hint)}</span>` : ''
    }</span>
    <span class="toggle-state hx-num t-data muted">${checked ? 'SÍ' : 'NO'}</span>
    <span class="toggle-track" aria-hidden="true"></span>
  </button>`;
}

export function setToggle(el, checked) {
  el.setAttribute('aria-checked', String(checked));
  $('.toggle-state', el).textContent = checked ? 'SÍ' : 'NO';
}
