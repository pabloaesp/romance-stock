// Estado compartido de la UI en memoria (carrito, escaneos recientes, impresora, ajustes).

export const APP_VERSION = '0.2.3';
import { cartAdd } from '../logic.js';

function emitter() {
  const subs = new Set();
  return {
    on(cb) { subs.add(cb); return () => subs.delete(cb); },
    emit(v) { subs.forEach((cb) => { try { cb(v); } catch (e) { console.error(e); } }); }
  };
}

function readJSON(storage, key, fallback) {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function writeJSON(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(value)); } catch { /* storage lleno o bloqueado */ }
}

// ---------------------------------------------------------------- Carrito (localStorage)
// En localStorage para que sobreviva si Android cierra la app (p. ej. al ir a conectar la impresora).
const CART_KEY = 'romance.cart';
let cart = readJSON(localStorage, CART_KEY, null);
if (cart === null) cart = readJSON(sessionStorage, CART_KEY, []); // migración desde v0.2.x
if (!Array.isArray(cart)) cart = [];
const cartEvents = emitter();
export function getCart() { return cart; }
export function setCart(next) {
  cart = Array.isArray(next) ? next : [];
  writeJSON(localStorage, CART_KEY, cart);
  cartEvents.emit(cart);
}

// ---------------------------------------------------------------- Última venta (para reimprimir)
const LAST_SALE_KEY = 'romance.lastSale';
export function getLastSale() { return readJSON(localStorage, LAST_SALE_KEY, null); }
export function setLastSale(sale) { writeJSON(localStorage, LAST_SALE_KEY, sale); }
export function onCartChange(cb) { return cartEvents.on(cb); }
/** Agrega un producto y devuelve la cantidad resultante de esa línea. */
export function addToCart(product, qty = 1) {
  setCart(cartAdd(cart, product, qty));
  const line = cart.find((l) => l.productId === product.id);
  return line ? line.qty : qty;
}

// ---------------------------------------------------------------- Escaneos
const RECENT_KEY = 'romance.recentScans';
let recent = readJSON(sessionStorage, RECENT_KEY, []);
if (!Array.isArray(recent)) recent = [];
export function getRecentScans() { return recent; }
export function pushRecentScan(entry) {
  recent = [entry, ...recent].slice(0, 12);
  writeJSON(sessionStorage, RECENT_KEY, recent);
}

let lastScan = null;
const scanEvents = emitter();
export function getLastScan() { return lastScan; }
export function setLastScan(info) { lastScan = info; scanEvents.emit(info); }
export function onLastScan(cb) { return scanEvents.on(cb); }

// ---------------------------------------------------------------- Impresora
let printerStatus = { connected: false, name: '' };
const printerEvents = emitter();
export function getPrinterStatus() { return printerStatus; }
export function setPrinterStatus(s) {
  printerStatus = { connected: !!(s && s.connected), name: (s && s.name) || '' };
  printerEvents.emit(printerStatus);
}
export function onPrinterStatus(cb) { return printerEvents.on(cb); }

// ---------------------------------------------------------------- Ajustes (localStorage)
export function getPaperWidth() {
  try { return Number(localStorage.getItem('paperWidth')) === 80 ? 80 : 58; } catch { return 58; }
}
export function setPaperWidth(w) {
  try { localStorage.setItem('paperWidth', String(Number(w) === 80 ? 80 : 58)); } catch { /* noop */ }
}
