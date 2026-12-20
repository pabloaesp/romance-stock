// Romance Stock — arranque, router por hash y manejo global del escáner.
import { normalizeBarcode, validateBarcode } from './logic.js';
import { openDb, getProductByBarcode } from './db.js';
import { isSupported, reconnect, isConnected, deviceName, onStatusChange } from './printer.js';
import { startScanner } from './scanner.js';
import { esc, toast, feedback, isModalOpen, unlockAudio } from './ui/dom.js';
import {
  getCart, onCartChange, pushRecentScan, setLastScan,
  setPrinterStatus, onPrinterStatus, getPrinterStatus
} from './ui/state.js';

import * as scanScreen from './ui/screens/scan.js';
import * as saleScreen from './ui/screens/sale.js';
import * as productsScreen from './ui/screens/products.js';
import * as productScreen from './ui/screens/product.js';
import * as productFormScreen from './ui/screens/product-form.js';
import * as stockScreen from './ui/screens/stock.js';
import * as movementsScreen from './ui/screens/movements.js';
import * as settingsScreen from './ui/screens/settings.js';

export { APP_VERSION } from './ui/state.js';

// [regex, módulo, nav activo, extractor de params]
const ROUTES = [
  [/^\/scan$/, scanScreen, 'scan', () => ({})],
  [/^\/sale$/, saleScreen, 'sale', () => ({})],
  [/^\/products$/, productsScreen, 'products', () => ({})],
  [/^\/product\/new$/, productFormScreen, 'products', () => ({ mode: 'new' })],
  [/^\/product\/([^/]+)\/edit$/, productFormScreen, 'products', (m) => ({ mode: 'edit', id: decodeURIComponent(m[1]) })],
  [/^\/product\/([^/]+)$/, productScreen, 'products', (m) => ({ id: decodeURIComponent(m[1]) })],
  [/^\/stock$/, stockScreen, 'stock', () => ({})],
  [/^\/movements$/, movementsScreen, 'movements', () => ({})],
  [/^\/settings$/, settingsScreen, 'settings', () => ({})]
];

const main = document.getElementById('main');
let renderSeq = 0;
let currentCleanup = null;
let currentScanHandler = null;
let currentPath = '';

export function navigate(hash, { replace = false } = {}) {
  if (replace) location.replace(hash);
  else if (location.hash === hash) route();
  else location.hash = hash;
}

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/scan';
  const qi = raw.indexOf('?');
  const path = qi >= 0 ? raw.slice(0, qi) : raw;
  const query = new URLSearchParams(qi >= 0 ? raw.slice(qi + 1) : '');
  return { path, query };
}

async function route() {
  const { path, query } = parseHash();
  let match = null;
  for (const [re, mod, nav, getParams] of ROUTES) {
    const m = path.match(re);
    if (m) { match = { mod, nav, params: getParams(m) }; break; }
  }
  if (!match) { navigate('#/scan', { replace: true }); return; }

  const seq = ++renderSeq;
  if (currentCleanup) { try { currentCleanup(); } catch (e) { console.error(e); } }
  currentCleanup = null;
  currentScanHandler = null;
  currentPath = path;
  updateScanbar(path);

  document.querySelectorAll('.nav-btn').forEach((a) => {
    a.classList.toggle('active', a.dataset.nav === match.nav);
    if (a.dataset.nav === match.nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });

  const ctx = {
    params: match.params,
    query,
    navigate,
    isActive: () => seq === renderSeq,
    setScanHandler: (fn) => { if (seq === renderSeq) currentScanHandler = fn; },
    scan: (raw, info) => handleScan(raw, info),
    rerender: () => { if (seq === renderSeq) route(); }
  };

  // Contenedor nuevo por pantalla: los listeners delegados mueren con él.
  const view = document.createElement('div');
  view.className = 'view';
  view.innerHTML = '<div class="loading">Cargando…</div>';
  main.replaceChildren(view);
  main.scrollTop = 0;
  try {
    const cleanup = await match.mod.render(view, ctx);
    if (seq !== renderSeq) { if (typeof cleanup === 'function') cleanup(); return; }
    currentCleanup = typeof cleanup === 'function' ? cleanup : null;
    // Si la pantalla no eligió otro campo (p. ej. Nombre en un alta con código), foco al código.
    if (!isEditing() || document.activeElement === scanbarInput) focusScanField();
  } catch (e) {
    console.error(e);
    if (seq === renderSeq) {
      view.innerHTML = `<div class="screen"><div class="card error-box">No se pudo mostrar la pantalla: ${esc(e && e.message)}</div></div>`;
    }
  }
}

// ---------------------------------------------------------------- Escaneo global
let scanBusy = Promise.resolve();
function handleScan(raw, info = {}) {
  // Serializa escaneos para que ráfagas rápidas no se pisen.
  scanBusy = scanBusy.then(() => processScan(raw, info)).catch((e) => {
    console.error(e);
    feedback('error');
    toast(`Error al procesar el escaneo: ${(e && e.message) || e}`, { type: 'error' });
  });
  return scanBusy;
}

async function processScan(raw, info) {
  const code = normalizeBarcode(raw);
  const v = validateBarcode(code);
  setLastScan({
    raw: String(raw ?? ''), code, terminator: info.terminator || 'none',
    durationMs: info.durationMs ?? null, at: Date.now(), ok: v.ok, error: v.error || null, warning: v.warning || null
  });

  if (!v.ok) {
    feedback('error');
    toast(v.error || 'Código inválido', { type: 'error' });
    return;
  }
  if (isModalOpen()) {
    feedback('warn');
    toast('Cerrá el diálogo abierto antes de escanear', { type: 'warn' });
    return;
  }

  const product = await getProductByBarcode(code);
  pushRecentScan({ code, at: Date.now(), productId: product ? product.id : null, name: product ? product.name : null });

  // La pantalla actual puede tomar el escaneo (venta, alta/edición, ajustes).
  if (currentScanHandler) {
    const handled = await currentScanHandler(code, product, v);
    if (handled) return;
  }

  if (product) {
    feedback('ok');
    navigate(`#/product/${encodeURIComponent(product.id)}`);
  } else {
    feedback('warn');
    toast('Producto nuevo: completá los datos', { type: 'warn' });
    navigate(`#/product/new?barcode=${encodeURIComponent(code)}`);
  }
}

export function currentRoute() { return currentPath; }

// ---------------------------------------------------------------- Barra de escaneo global
// Visible en todas las pantallas salvo Escanear (tiene su propio campo) y alta/edición
// (tiene el campo Código de barras del formulario).
const scanbar = document.getElementById('scanbar');
const scanbarInput = document.getElementById('scanbar-code');

function updateScanbar(path) {
  const hide = path === '/scan' || path === '/product/new' || /^\/product\/[^/]+\/edit$/.test(path);
  scanbar.hidden = hide;
  if (hide && document.activeElement === scanbarInput) scanbarInput.blur();
}

scanbar.addEventListener('submit', (e) => {
  e.preventDefault();
  const value = scanbarInput.value;
  scanbarInput.value = '';
  if (!value.trim()) { focusScanField(); return; }
  handleScan(value, { terminator: 'manual', durationMs: 0 });
});

// ---------------------------------------------------------------- Foco en el campo de código
// En la tablet el escáner (teclado Bluetooth) solo escribe de forma confiable en un campo
// enfocado. El foco vive en el campo de código de la pantalla (o en la barra global) con
// inputmode="none" para que no aparezca el teclado en pantalla; al tocarlo, se muestra.
const EDITABLE = 'input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable="true"]';

function scanTarget() {
  const own = main.querySelector('input[data-scan="true"]');
  if (own && own.offsetParent !== null) return own;
  if (!scanbar.hidden) return scanbarInput;
  return null;
}

function isEditing() {
  const a = document.activeElement;
  return !!(a && a !== document.body && a.matches && a.matches(EDITABLE));
}

export function focusScanField() {
  if (isModalOpen()) return;
  const el = scanTarget();
  if (!el || document.activeElement === el) return;
  el.setAttribute('inputmode', 'none');
  try { el.focus({ preventScroll: true }); } catch { /* noop */ }
}

// Tocar un campo de código = querer escribir a mano: mostrar el teclado.
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest && e.target.closest('input[data-scan="true"]');
  if (!el || el.getAttribute('inputmode') !== 'none') return;
  const wasFocused = document.activeElement === el;
  if (wasFocused) el.blur(); // antes de cambiar el modo: el focusout lo vuelve a 'none'
  el.setAttribute('inputmode', 'text');
  if (wasFocused) setTimeout(() => el.focus(), 0);
}, true);

// Al salir de un campo de código vuelve al modo sin teclado, para que cualquier
// re-enfoque posterior (cierre de un diálogo, cambio de pantalla) no abra el teclado.
document.addEventListener('focusout', (e) => {
  const el = e.target;
  if (el && el.matches && el.matches('input[data-scan="true"]')) el.setAttribute('inputmode', 'none');
}, true);

// Después de tocar algo que no es un campo (botón, fila, fondo), el foco vuelve al código.
document.addEventListener('pointerup', () => {
  setTimeout(() => { if (!isEditing()) focusScanField(); }, 0);
}, true);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !isEditing()) focusScanField();
});

// ---------------------------------------------------------------- Nav: carrito e impresora
function updateCartBadge(cart) {
  const badge = document.getElementById('cart-badge');
  if (!badge) return;
  const n = cart.reduce((s, l) => s + (l.qty || 0), 0);
  badge.textContent = String(n);
  badge.hidden = n === 0;
}

function updatePrinterNav(s) {
  const el = document.getElementById('printer-status');
  if (!el) return;
  el.querySelector('.dot').classList.toggle('on', s.connected);
  el.querySelector('.nav-status-label').textContent = s.connected ? (s.name || 'Impresora conectada') : 'Sin impresora';
}

// ---------------------------------------------------------------- Boot
async function boot() {
  unlockAudio();
  updateCartBadge(getCart());
  onCartChange(updateCartBadge);
  onPrinterStatus(updatePrinterNav);

  try {
    onStatusChange((s) => setPrinterStatus(s));
    setPrinterStatus({ connected: isConnected(), name: deviceName() || '' });
  } catch (e) { console.warn('printer status', e); }
  updatePrinterNav(getPrinterStatus());

  try {
    await openDb();
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="screen"><div class="card error-box">No se pudo abrir la base de datos: ${esc(e && e.message)}</div></div>`;
    return;
  }

  try {
    startScanner({ onScan: (code, info) => { handleScan(code, info); } });
  } catch (e) {
    console.error(e);
    toast('No se pudo iniciar el lector de códigos', { type: 'error' });
  }

  window.addEventListener('hashchange', route);
  if (!location.hash || location.hash === '#' || location.hash === '#/') navigate('#/scan', { replace: true });
  else route();

  // Reconexión silenciosa con la última impresora.
  try {
    if (isSupported()) reconnect().catch(() => {});
  } catch { /* noop */ }

  if ('serviceWorker' in navigator) {
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) { hadController = true; return; }
      toast('Hay una nueva versión de la app', { action: { label: 'Recargar', onClick: () => location.reload() }, timeout: 15000 });
    });
  }
}

boot();
