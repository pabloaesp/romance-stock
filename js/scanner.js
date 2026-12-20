// scanner.js — captura de escáner de códigos de barras Bluetooth en modo HID (teclado).
//
// Cómo distingue escáner de humano: el escáner "tipea" todos los caracteres con gaps
// muy cortos (< maxGapMs, típicamente 5–30 ms) y termina con Enter o Tab. Un humano
// tipea con gaps > 80 ms. Se acumulan caracteres mientras los gaps sean cortos; un gap
// largo reinicia el buffer.
//
// Manejo de inputs (startScanner):
//  - Foco en <input>/<textarea> con data-scan="true": el escáner NO interviene. Los
//    caracteres y el Enter llegan al input normalmente; la pantalla maneja el Enter.
//    No se emite onScan global.
//  - Foco en un input normal (sin data-scan): los caracteres se dejan entrar (no se
//    puede saber de antemano si el primer carácter es de escáner). Cuando la ráfaga se
//    clasifica como escaneo (Enter/Tab o timeout), se quita del valor del input el sufijo
//    escaneado (si está justo antes del cursor o al final), se dispara un evento 'input'
//    para que la pantalla se entere, y el Enter/Tab se cancela (preventDefault +
//    stopPropagation) para no enviar formularios ni mover el foco. El tipeo lento humano
//    nunca se toca.
//  - Foco fuera de inputs: el Enter/Tab terminador se cancela (para no "clickear" el
//    botón enfocado) y se llama onScan.

const MODIFIER_KEYS = new Set([
  'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock',
  'Fn', 'FnLock', 'Hyper', 'Super', 'OS', 'Symbol', 'SymbolLock', 'Dead', 'Unidentified', 'Process',
]);

/**
 * Máquina de estados pura (sin DOM). feed(key, timestamp) devuelve:
 *   {type:'char', buffering:boolean, burst:boolean}   carácter acumulado (burst: >=2 chars rápidos)
 *   {type:'scan', code, terminator, durationMs}       escaneo completo (también llama onScan)
 *   {type:'pass'}                                     terminador / tecla que no forma parte de un escaneo
 *   {type:'ignore'}                                   modificador (Shift, etc.) — no afecta gaps
 * tick(timestamp): si pasó timeoutMs desde el último char sin terminador y length >= minLength,
 *   emite escaneo con terminator 'none'; si no, descarta el buffer vencido. Devuelve el resultado o null.
 */
export function createScanBuffer({
  maxGapMs = 60,
  minLength = 3,
  timeoutMs = 120,
  onScan = () => {},
  now = () => Date.now(),
} = {}) {
  let chars = [];
  let firstTs = 0;
  let lastTs = 0;

  function reset() {
    chars = [];
    firstTs = 0;
    lastTs = 0;
  }

  function emit(terminator, endTs) {
    const code = chars.join('');
    const durationMs = Math.max(0, Math.round((endTs ?? lastTs) - firstTs));
    reset();
    const info = { terminator, durationMs };
    onScan(code, info);
    return { type: 'scan', code, ...info };
  }

  function feed(key, timestamp = now()) {
    if (typeof key !== 'string' || MODIFIER_KEYS.has(key)) return { type: 'ignore' };

    if (key === 'Enter' || key === 'Tab') {
      const terminator = key;
      const fresh = chars.length > 0 && timestamp - lastTs <= timeoutMs;
      if (fresh && chars.length >= minLength) return emit(terminator, timestamp);
      reset();
      return { type: 'pass' };
    }

    if (key.length === 1) {
      if (chars.length && timestamp - lastTs > maxGapMs) reset();
      if (!chars.length) firstTs = timestamp;
      chars.push(key);
      lastTs = timestamp;
      return { type: 'char', buffering: true, burst: chars.length >= 2 };
    }

    // Otra tecla no imprimible (Backspace, flechas, Escape…): rompe la ráfaga.
    reset();
    return { type: 'pass' };
  }

  function tick(timestamp = now()) {
    if (!chars.length) return null;
    if (timestamp - lastTs < timeoutMs) return null;
    if (chars.length >= minLength) return emit('none', lastTs);
    reset();
    return null;
  }

  return {
    feed,
    tick,
    reset,
    get length() { return chars.length; },
    get pending() { return chars.join(''); },
  };
}

function isEditable(el) {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const t = (el.type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color'].includes(t);
  }
  return !!el.isContentEditable;
}

function isScanInput(el) {
  return !!el && el.dataset && el.dataset.scan === 'true';
}

/** Quita `code` del valor del input si fue tipeado ahí (justo antes del cursor o al final). */
function removeScannedSuffix(el, code) {
  if (!el || !code || typeof el.value !== 'string') return;
  const v = el.value;
  let end = -1;
  try {
    const pos = el.selectionStart;
    if (typeof pos === 'number' && pos >= code.length && v.slice(pos - code.length, pos) === code) end = pos;
  } catch { /* type=number/email no soportan selection */ }
  if (end < 0 && v.endsWith(code)) end = v.length;
  if (end < 0) return;
  const start = end - code.length;
  el.value = v.slice(0, start) + v.slice(end);
  try { el.setSelectionRange(start, start); } catch { /* ignore */ }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Escucha keydown en document y llama onScan(code, {terminator, durationMs}) por cada escaneo.
 * Devuelve stop().
 */
export function startScanner({ onScan, maxGapMs = 60, minLength = 3, timeoutMs = 120 } = {}) {
  if (typeof document === 'undefined') return () => {};
  const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let typedInto = null; // input donde cayeron los chars del buffer actual
  let timer = null;

  const buffer = createScanBuffer({
    maxGapMs,
    minLength,
    timeoutMs,
    now: clock,
    onScan: (code, info) => {
      const el = typedInto;
      typedInto = null;
      if (el && isEditable(el) && !isScanInput(el)) removeScannedSuffix(el, code);
      try { onScan && onScan(code, info); } catch (err) { console.error('onScan', err); }
    },
  });

  function scheduleTick() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      buffer.tick(clock());
      if (!buffer.length) typedInto = null;
    }, timeoutMs + 5);
  }

  function onKeyDown(e) {
    if (e.isComposing || e.repeat) return;
    const target = e.target instanceof Element ? e.target : document.activeElement;

    if (isScanInput(target)) {
      // El input dedicado maneja el código y su Enter.
      buffer.reset();
      typedInto = null;
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) {
      buffer.reset();
      typedInto = null;
      return;
    }

    const wasEmpty = buffer.length === 0;
    const res = buffer.feed(e.key, clock());

    if (res.type === 'char') {
      if (wasEmpty || buffer.length === 1) typedInto = isEditable(target) ? target : null;
      scheduleTick();
    } else if (res.type === 'scan') {
      clearTimeout(timer);
      e.preventDefault();
      e.stopPropagation();
    } else if (res.type === 'pass') {
      typedInto = null;
    }
  }

  document.addEventListener('keydown', onKeyDown, true);
  return function stop() {
    clearTimeout(timer);
    document.removeEventListener('keydown', onKeyDown, true);
    buffer.reset();
  };
}

/** Para la pantalla de diagnóstico: cb({key, code, gapMs}). Devuelve unsubscribe. */
export function onRawKey(cb) {
  if (typeof document === 'undefined') return () => {};
  let last = 0;
  const handler = (e) => {
    const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const gapMs = last ? Math.round(t - last) : 0;
    last = t;
    try { cb({ key: e.key, code: e.code, gapMs }); } catch (err) { console.error('onRawKey', err); }
  };
  document.addEventListener('keydown', handler, true);
  return () => document.removeEventListener('keydown', handler, true);
}
