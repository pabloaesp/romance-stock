// printer.js — impresora térmica por Web Bluetooth (BLE) + ESC/POS.
// Probado para Urovo K329 (dual mode BT 2.1 + BLE 4.2). Solo BLE: Web Bluetooth no soporta SPP clásico.
//
// Estrategia de UUIDs: requestDevice({acceptAllDevices}) muestra todos los equipos cercanos, pero
// Chrome solo deja acceder a los servicios declarados en optionalServices. Declaramos los servicios
// "puerto serie" que usan las impresoras BLE chinas/genéricas más comunes; tras conectar recorremos
// todos los servicios accesibles y elegimos la primera característica escribible, priorizando los
// servicios conocidos (en el orden de la lista) y, dentro de cada servicio, writeWithoutResponse.

export const PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // 18F0 — la más común (char 2AF1)
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Peripage / impresoras genéricas
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip/ISSC "transparent UART"
  '0000ff00-0000-1000-8000-00805f9b34fb', // FF00 (char FF02)
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / CC254x (char FFE1)
  '0000fee7-0000-1000-8000-00805f9b34fb', // FEE7 (Tencent/varios)
  '0000ae30-0000-1000-8000-00805f9b34fb', // AE30 (mini impresoras "cat printer")
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service
  '0000ff12-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb', // FFF0 (char FFF2)
  '0000ffb0-0000-1000-8000-00805f9b34fb',
  '0000ae00-0000-1000-8000-00805f9b34fb',
  '0000af30-0000-1000-8000-00805f9b34fb',
  '0000ffc0-0000-1000-8000-00805f9b34fb',
  '0000fef0-0000-1000-8000-00805f9b34fb',
  '0000ff80-0000-1000-8000-00805f9b34fb',
  '0000e0ff-3c17-d293-8e48-14fe2e4da212',
  '0000ae3a-0000-1000-8000-00805f9b34fb',
  '00001101-0000-1000-8000-00805f9b34fb', // SPP UUID (algunos firmwares lo exponen por GATT)
  'd0611e78-bbb4-4591-a5f8-487910ae4366', // varios ESC/POS
  '38eb4a80-c570-11e3-9507-0002a5d5c51b',
];

const STORAGE_KEY = 'romance.printer';
const ERR_UNSUPPORTED = 'Este navegador no soporta Bluetooth. Usá Chrome en Android.';
const ERR_NOT_CONNECTED = 'La impresora no está conectada. Conectala desde Ajustes.';

let device = null;
let characteristic = null;
let chunkSize = 180;
let chunkDelayMs = 20;
let queue = Promise.resolve();
const listeners = new Set();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function bt() {
  return typeof navigator !== 'undefined' && navigator ? navigator.bluetooth : undefined;
}

function storage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

function remember(dev) {
  const s = storage();
  if (!s || !dev) return;
  try { s.setItem(STORAGE_KEY, JSON.stringify({ id: dev.id, name: dev.name || '' })); } catch { /* ignore */ }
}

function remembered() {
  const s = storage();
  if (!s) return null;
  try { return JSON.parse(s.getItem(STORAGE_KEY) || 'null'); } catch { return null; }
}

function emit() {
  const st = { connected: isConnected(), name: deviceName() };
  for (const cb of listeners) {
    try { cb(st); } catch (err) { console.error('printer status listener', err); }
  }
}

function onDisconnected() {
  characteristic = null;
  emit();
}

export function isSupported() {
  return !!bt();
}

export function isConnected() {
  return !!(device && device.gatt && device.gatt.connected && characteristic);
}

export function deviceName() {
  return device ? device.name || 'Impresora' : (remembered()?.name || '');
}

export function setChunkSize(n) {
  const v = Math.floor(Number(n));
  if (v >= 20 && v <= 512) chunkSize = v;
  return chunkSize;
}

export function setChunkDelay(ms) {
  const v = Math.floor(Number(ms));
  if (v >= 0 && v <= 1000) chunkDelayMs = v;
  return chunkDelayMs;
}

export function onStatusChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function translateError(err) {
  const name = err && err.name;
  if (name === 'NotFoundError') return new Error('No se seleccionó ninguna impresora.');
  if (name === 'SecurityError') return new Error('Bluetooth requiere HTTPS y un toque del usuario para conectar.');
  if (name === 'NotAllowedError') return new Error('Permiso de Bluetooth denegado. Revisá los permisos de Chrome y que el Bluetooth y la ubicación estén activados.');
  if (name === 'NetworkError') return new Error('No se pudo conectar con la impresora. Verificá que esté encendida, cerca y no conectada a otro equipo.');
  return new Error(err && err.message ? `Error de Bluetooth: ${err.message}` : 'Error de Bluetooth desconocido.');
}

function serviceRank(uuid) {
  const i = PRINTER_SERVICES.indexOf(String(uuid).toLowerCase());
  return i < 0 ? PRINTER_SERVICES.length : i;
}

/** Busca la característica escribible: servicios conocidos primero; dentro, writeWithoutResponse primero. */
async function findWritable(server) {
  let services;
  try {
    services = await server.getPrimaryServices();
  } catch (err) {
    throw new Error('La impresora no expone servicios BLE compatibles. Verificá que sea una impresora Bluetooth LE (BLE).');
  }
  services = [...services].sort((a, b) => serviceRank(a.uuid) - serviceRank(b.uuid));
  let fallback = null;
  for (const svc of services) {
    let chars;
    try { chars = await svc.getCharacteristics(); } catch { continue; }
    let withResp = null;
    for (const c of chars) {
      const p = c.properties || {};
      if (p.writeWithoutResponse) return c;
      if (p.write && !withResp) withResp = c;
    }
    if (withResp) {
      // En un servicio conocido aceptamos write-con-respuesta de inmediato.
      if (serviceRank(svc.uuid) < PRINTER_SERVICES.length) return withResp;
      if (!fallback) fallback = withResp;
    }
  }
  if (fallback) return fallback;
  throw new Error('No se encontró un canal de escritura en la impresora. Puede que no sea compatible.');
}

async function attach(dev) {
  if (device && device !== dev) {
    device.removeEventListener('gattserverdisconnected', onDisconnected);
  }
  device = dev;
  device.removeEventListener('gattserverdisconnected', onDisconnected);
  device.addEventListener('gattserverdisconnected', onDisconnected);
  let server;
  try {
    server = await device.gatt.connect();
  } catch (err) {
    characteristic = null;
    emit();
    throw translateError(err);
  }
  try {
    characteristic = await findWritable(server);
  } catch (err) {
    try { device.gatt.disconnect(); } catch { /* ignore */ }
    characteristic = null;
    emit();
    throw err;
  }
  remember(device);
  emit();
  return { name: deviceName() };
}

/** Abre el selector de dispositivos (requiere gesto del usuario). Devuelve {name}. */
export async function connect() {
  const b = bt();
  if (!b) throw new Error(ERR_UNSUPPORTED);
  let dev;
  try {
    dev = await b.requestDevice({ acceptAllDevices: true, optionalServices: PRINTER_SERVICES });
  } catch (err) {
    throw translateError(err);
  }
  return attach(dev);
}

function waitForAdvertisement(dev, timeoutMs = 6000) {
  return new Promise((resolve) => {
    if (typeof dev.watchAdvertisements !== 'function') return resolve(false);
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const done = (ok) => {
      clearTimeout(t);
      dev.removeEventListener('advertisementreceived', onAdv);
      try { ac && ac.abort(); } catch { /* ignore */ }
      resolve(ok);
    };
    const onAdv = () => done(true);
    const t = setTimeout(() => done(false), timeoutMs);
    dev.addEventListener('advertisementreceived', onAdv);
    dev.watchAdvertisements(ac ? { signal: ac.signal } : undefined).catch(() => done(false));
  });
}

/**
 * Reconecta sin diálogo a la última impresora (misma sesión o vía navigator.bluetooth.getDevices()).
 * Devuelve {name} si conectó, o null si no hay soporte / impresora recordada / no se pudo. Nunca lanza.
 */
export async function reconnect() {
  const b = bt();
  if (!b) return null;
  if (isConnected()) return { name: deviceName() };
  try {
    let dev = device;
    if (!dev && typeof b.getDevices === 'function') {
      const saved = remembered();
      const devices = await b.getDevices();
      dev = (saved && devices.find((d) => d.id === saved.id))
        || (saved && saved.name && devices.find((d) => d.name === saved.name))
        || null;
    }
    if (!dev) return null;
    try {
      return await attach(dev);
    } catch (err) {
      // Dispositivos de getDevices() a veces requieren ver un anuncio antes de conectar.
      if (await waitForAdvertisement(dev)) return await attach(dev);
      throw err;
    }
  } catch (err) {
    console.warn('No se pudo reconectar la impresora:', err && err.message);
    return null;
  }
}

export function disconnect() {
  if (device && device.gatt && device.gatt.connected) {
    try { device.gatt.disconnect(); } catch { /* ignore */ }
  }
  characteristic = null;
  emit();
}

/** Olvida la impresora recordada (no revoca el permiso de Chrome). */
export function forget() {
  disconnect();
  if (device) device.removeEventListener('gattserverdisconnected', onDisconnected);
  device = null;
  const s = storage();
  try { s && s.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  emit();
}

async function writeChunk(c, chunk) {
  const p = c.properties || {};
  if (p.writeWithoutResponse && typeof c.writeValueWithoutResponse === 'function') {
    try {
      await c.writeValueWithoutResponse(chunk);
      return;
    } catch (err) {
      if (!p.write) throw err;
      // Cae a write con respuesta.
    }
  }
  if (typeof c.writeValueWithResponse === 'function' && p.write) {
    await c.writeValueWithResponse(chunk);
    return;
  }
  await c.writeValue(chunk); // API vieja
}

async function doPrint(bytes) {
  if (!isConnected()) {
    await reconnect();
    if (!isConnected()) throw new Error(ERR_NOT_CONNECTED);
  }
  const data = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes || []);
  for (let off = 0; off < data.length; off += chunkSize) {
    const c = characteristic;
    if (!c || !isConnected()) throw new Error('Se perdió la conexión con la impresora durante la impresión.');
    const chunk = data.slice(off, off + chunkSize);
    try {
      await writeChunk(c, chunk);
    } catch (err) {
      throw new Error(`Error al enviar datos a la impresora: ${err && err.message ? err.message : err}`);
    }
    if (chunkDelayMs && off + chunkSize < data.length) await sleep(chunkDelayMs);
  }
}

/** Envía bytes ESC/POS en chunks. Las impresiones se encolan (no se solapan operaciones GATT). */
export function print(bytes) {
  const job = queue.then(() => doPrint(bytes));
  queue = job.catch(() => {});
  return job;
}
