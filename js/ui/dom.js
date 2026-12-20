// Utilidades de UI: escape, toasts, modales, feedback (flash + beep + vibración), formato.

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESC_MAP[c]);
}

export function $(sel, root = document) { return root.querySelector(sel); }

/** "Remera básica · M / Negro" */
export function variantText(p) {
  return [p.size, p.color].filter(Boolean).join(' / ');
}

/** Normaliza texto para búsqueda: minúsculas y sin tildes. */
export function fold(s) {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Parsea un entero ingresado por el usuario. Acepta "1.234", "$ 500", "-3".
 * Devuelve null si está vacío, NaN si no es un entero válido.
 */
export function parseIntInput(raw) {
  const s = String(raw ?? '').trim().replace(/[$\s.]/g, '');
  if (s === '') return null;
  if (!/^[-+]?\d+$/.test(s)) return NaN;
  return parseInt(s, 10);
}

const dateFmt = new Intl.DateTimeFormat('es-UY', {
  day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit'
});
const timeFmt = new Intl.DateTimeFormat('es-UY', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export function fmtDate(ts) { return ts ? dateFmt.format(new Date(ts)) : ''; }
export function fmtTime(ts) { return ts ? timeFmt.format(new Date(ts)) : ''; }

export const MOVEMENT_LABEL = { in: 'Ingreso', sale: 'Venta', adjust: 'Ajuste' };
export function fmtQty(q) { return q > 0 ? `+${q}` : String(q); }

/** Listas largas: con más de 300 filas se muestran de a 200. */
export const LIST_THRESHOLD = 300;
export const LIST_PAGE = 200;
export function initialShown(total) { return total > LIST_THRESHOLD ? LIST_PAGE : total; }

// ---------------------------------------------------------------- Toasts
export function toast(message, { type = 'info', action = null, timeout } = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const span = document.createElement('span');
  span.textContent = message;
  el.append(span);
  let timer = 0;
  const close = () => { clearTimeout(timer); el.remove(); };
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast-action';
    b.textContent = action.label;
    b.addEventListener('click', () => { close(); action.onClick(); });
    el.append(b);
  }
  span.addEventListener('click', close);
  root.append(el);
  while (root.children.length > 3) root.firstElementChild.remove();
  timer = setTimeout(close, timeout ?? (action ? 6000 : type === 'error' ? 4500 : 3000));
  return close;
}

// ---------------------------------------------------------------- Modal
let openModals = 0;
export function isModalOpen() { return openModals > 0; }

/**
 * Modal propio (no usa alert/confirm/prompt).
 * - body: string HTML (el llamador escapa con esc()) o Node.
 * - actions: [{label, value, kind:'primary'|'danger'|'ghost'|'ok', submit?:true}]
 * - submit(root, value): si se define, se ejecuta al tocar una acción con submit:true (o Enter).
 *   Si lanza Error, se muestra el mensaje y el modal queda abierto. Su resultado resuelve la promesa.
 * Resuelve con el value de la acción (o el resultado de submit); null si se descarta.
 */
export function modal({ title, body = '', actions = [{ label: 'Cerrar', value: null }], submit = null, onOpen = null, dismissible = true }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const prevFocus = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    const box = document.createElement('form');
    box.className = 'modal';
    box.noValidate = true;
    box.autocomplete = 'off';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML = `<h2 class="modal-title">${esc(title)}</h2><div class="modal-body"></div><div class="modal-error" role="alert" hidden></div><div class="modal-actions"></div>`;
    const bodyEl = box.querySelector('.modal-body');
    if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.append(body);
    const errEl = box.querySelector('.modal-error');
    const actionsEl = box.querySelector('.modal-actions');
    actions.forEach((a, i) => {
      const b = document.createElement('button');
      b.type = a.submit ? 'submit' : 'button';
      b.className = `btn ${a.kind ? 'btn-' + a.kind : ''}`;
      b.textContent = a.label;
      b.dataset.idx = String(i);
      actionsEl.append(b);
    });
    overlay.append(box);
    root.append(overlay);
    openModals++;

    let done = false;
    let busy = false;
    const close = (result) => {
      if (done) return;
      done = true;
      openModals--;
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
        try { prevFocus.focus({ preventScroll: true }); } catch { /* noop */ }
      }
      resolve(result);
    };
    const run = async (action) => {
      if (busy || done) return;
      if (!action.submit || !submit) { close(action.value ?? null); return; }
      busy = true;
      errEl.hidden = true;
      actionsEl.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try {
        const result = await submit(box, action.value);
        close(result === undefined ? action.value : result);
      } catch (e) {
        errEl.textContent = (e && e.message) || 'Ocurrió un error';
        errEl.hidden = false;
      } finally {
        busy = false;
        actionsEl.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && dismissible) { e.preventDefault(); close(null); }
    };
    document.addEventListener('keydown', onKey, true);
    actionsEl.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-idx]');
      if (!b || b.type === 'submit') return;
      run(actions[Number(b.dataset.idx)]);
    });
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      const submitter = e.submitter && e.submitter.dataset.idx != null ? actions[Number(e.submitter.dataset.idx)] : actions.find((a) => a.submit);
      if (submitter) run(submitter);
    });
    overlay.addEventListener('click', (e) => { if (e.target === overlay && dismissible && !busy) close(null); });

    if (onOpen) onOpen(box);
    const focusTarget = box.querySelector('[autofocus], input:not([type=hidden]):not([type=radio]), select, textarea') ||
      actionsEl.querySelector('.btn-primary, .btn-danger-solid, .btn-ok') || actionsEl.lastElementChild;
    if (focusTarget) {
      focusTarget.focus();
      if (focusTarget.select) focusTarget.select();
    }
  });
}

export async function confirmModal({ title, message, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false }) {
  const v = await modal({
    title,
    body: `<p>${esc(message)}</p>`,
    actions: [
      { label: cancelLabel, value: false, kind: 'ghost' },
      { label: confirmLabel, value: true, kind: danger ? 'danger-solid' : 'primary' }
    ]
  });
  return v === true;
}

// ---------------------------------------------------------------- Feedback
let flashTimer = 0;
export function flash(kind = 'ok') {
  const el = document.getElementById('flash');
  if (!el) return;
  clearTimeout(flashTimer);
  el.className = `flash flash-${kind} on`;
  flashTimer = setTimeout(() => { el.classList.remove('on'); }, 220);
}

let audioCtx = null;
function getAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { audioCtx = new AC(); } catch { return null; }
  }
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}
/** Desbloquea el audio en el primer gesto del usuario (política de autoplay). */
export function unlockAudio() {
  const handler = () => { getAudio(); };
  window.addEventListener('pointerdown', handler, { once: true, capture: true });
  window.addEventListener('keydown', handler, { once: true, capture: true });
}
function tone(freq, start, dur, vol = 0.12, type = 'square') {
  const ac = getAudio();
  if (!ac) return;
  const t0 = ac.currentTime + start;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ac.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}
export function beep(kind = 'ok') {
  try {
    if (kind === 'ok') tone(1760, 0, 0.09);
    else if (kind === 'warn') { tone(880, 0, 0.09); tone(880, 0.13, 0.09); }
    else { tone(260, 0, 0.15, 0.16); tone(220, 0.2, 0.18, 0.16); }
  } catch { /* sin audio */ }
}
export function vibrate(kind = 'ok') {
  if (!navigator.vibrate) return;
  try { navigator.vibrate(kind === 'ok' ? 40 : kind === 'warn' ? [50, 40, 50] : [90, 60, 90]); } catch { /* noop */ }
}
/** Flash + beep + vibración. kind: 'ok' | 'warn' | 'error' */
export function feedback(kind = 'ok') {
  flash(kind);
  beep(kind);
  vibrate(kind);
}
