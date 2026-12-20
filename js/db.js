// Capa IndexedDB de Romance Stock. Usa globalThis.indexedDB (en Node se puede inyectar fake-indexeddb).
import { computeStock, normalizeBarcode, validateProduct } from './logic.js';

const DB_NAME = 'romance-stock';
const DB_VERSION = 1;
const MOVEMENT_TYPES = ['in', 'sale', 'adjust'];

let dbPromise = null;

// ---------- helpers ----------
function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transacción abortada'));
  });
}

async function withTx(storeNames, mode, fn) {
  const db = await openDb();
  const tx = db.transaction(storeNames, mode);
  const done = txDone(tx);
  let result;
  try {
    result = await fn(tx);
  } catch (err) {
    try { tx.abort(); } catch { /* ya terminada */ }
    done.catch(() => {});
    throw err;
  }
  await done;
  return result;
}

function newId() {
  return globalThis.crypto.randomUUID();
}

// ---------- apertura ----------
export function openDb() {
  if (dbPromise) return dbPromise;
  const idb = globalThis.indexedDB;
  if (!idb) return Promise.reject(new Error('Este navegador no soporta IndexedDB'));
  dbPromise = new Promise((resolve, reject) => {
    const r = idb.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('products')) {
        const ps = db.createObjectStore('products', { keyPath: 'id' });
        ps.createIndex('barcode', 'barcode', { unique: false });
      }
      if (!db.objectStoreNames.contains('movements')) {
        const ms = db.createObjectStore('movements', { keyPath: 'id', autoIncrement: true });
        ms.createIndex('productId', 'productId', { unique: false });
        ms.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    r.onerror = () => { dbPromise = null; reject(r.error); };
    r.onblocked = () => { /* otra pestaña tiene la DB abierta con versión vieja; esperamos */ };
  });
  return dbPromise;
}

/** Cierra la conexión (útil en tests). No forma parte del contrato. */
export async function closeDb() {
  if (!dbPromise) return;
  const p = dbPromise;
  dbPromise = null;
  try { (await p).close(); } catch { /* ignore */ }
}

// ---------- productos ----------
export async function getProductByBarcode(barcode) {
  const code = normalizeBarcode(barcode);
  if (!code) return null;
  return withTx('products', 'readonly', async (tx) => {
    const list = await req(tx.objectStore('products').index('barcode').getAll(code));
    return list.find((p) => !p.deleted) || null;
  });
}

export async function getProduct(id) {
  if (id === undefined || id === null || id === '') return null;
  return withTx('products', 'readonly', async (tx) => {
    return (await req(tx.objectStore('products').get(id))) || null;
  });
}

export async function listProducts({ includeDeleted = false } = {}) {
  const all = await withTx('products', 'readonly', (tx) => req(tx.objectStore('products').getAll()));
  return all
    .filter((p) => includeDeleted || !p.deleted)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es', { sensitivity: 'base' }));
}

export async function saveProduct(product) {
  if (!product || typeof product !== 'object') throw new Error('Producto inválido');
  const now = Date.now();
  const p = {
    ...product,
    barcode: normalizeBarcode(product.barcode),
    name: typeof product.name === 'string' ? product.name.trim() : product.name,
    category: product.category ?? '',
    size: product.size ?? '',
    color: product.color ?? '',
    minStock: product.minStock ?? 1,
  };
  const v = validateProduct(p);
  if (!v.ok) {
    const err = new Error(Object.values(v.errors).join('. '));
    err.errors = v.errors;
    throw err;
  }

  return withTx('products', 'readwrite', async (tx) => {
    const store = tx.objectStore('products');
    let existing = null;
    if (p.id) existing = (await req(store.get(p.id))) || null;

    const sameCode = await req(store.index('barcode').getAll(p.barcode));
    const clash = sameCode.find((o) => !o.deleted && o.id !== p.id);
    if (clash && !p.deleted) {
      const err = new Error(`Ya existe un producto con el código ${p.barcode}: ${clash.name}`);
      err.errors = { barcode: 'Código de barras ya usado por otro producto' };
      throw err;
    }

    const record = {
      ...p,
      id: p.id || newId(),
      deleted: Boolean(p.deleted),
      createdAt: existing?.createdAt ?? p.createdAt ?? now,
      updatedAt: now,
    };
    await req(store.put(record));
    return record;
  });
}

export async function deleteProduct(id) {
  return withTx('products', 'readwrite', async (tx) => {
    const store = tx.objectStore('products');
    const p = await req(store.get(id));
    if (!p) throw new Error('Producto no encontrado');
    const record = { ...p, deleted: true, updatedAt: Date.now() };
    await req(store.put(record));
    return record;
  });
}

// ---------- movimientos ----------
function prepareMovement(m) {
  if (!m || typeof m !== 'object') throw new Error('Movimiento inválido');
  if (!m.productId || typeof m.productId !== 'string') throw new Error('El movimiento no tiene producto');
  if (!MOVEMENT_TYPES.includes(m.type)) throw new Error(`Tipo de movimiento inválido: ${m.type}`);
  const qty = m.qty;
  if (typeof qty !== 'number' || !Number.isInteger(qty) || qty === 0) {
    throw new Error('La cantidad debe ser un número entero distinto de 0');
  }
  if (m.type === 'in' && qty <= 0) throw new Error('Un ingreso debe tener cantidad positiva');
  if (m.type === 'sale' && qty >= 0) throw new Error('Una venta debe tener cantidad negativa');
  const unitPrice = m.unitPrice ?? 0;
  if (typeof unitPrice !== 'number' || !Number.isFinite(unitPrice) || unitPrice < 0) {
    throw new Error('El precio unitario debe ser un número mayor o igual a 0');
  }
  const out = {
    productId: m.productId,
    type: m.type,
    qty,
    unitPrice,
    saleId: m.saleId ?? null,
    note: m.note ?? '',
    timestamp: m.timestamp ?? Date.now(),
  };
  return out; // sin id: lo asigna autoIncrement
}

export async function addMovement(m) {
  const rec = prepareMovement(m);
  return withTx('movements', 'readwrite', (tx) => req(tx.objectStore('movements').add(rec)));
}

export async function addMovements(ms) {
  if (!Array.isArray(ms) || ms.length === 0) throw new Error('No hay movimientos para registrar');
  const recs = ms.map(prepareMovement); // valida todo antes de escribir
  return withTx('movements', 'readwrite', async (tx) => {
    const store = tx.objectStore('movements');
    const ids = [];
    for (const r of recs) ids.push(await req(store.add(r)));
    return ids;
  });
}

export async function listMovements({ productId, limit = 200 } = {}) {
  return withTx('movements', 'readonly', async (tx) => {
    const store = tx.objectStore('movements');
    let list;
    if (productId !== undefined && productId !== null) {
      list = await req(store.index('productId').getAll(productId));
    } else {
      list = await req(store.getAll());
    }
    list.sort((a, b) => (b.timestamp - a.timestamp) || (b.id - a.id));
    return limit > 0 ? list.slice(0, limit) : list;
  });
}

export async function getStockMap() {
  const all = await withTx('movements', 'readonly', (tx) => req(tx.objectStore('movements').getAll()));
  return computeStock(all);
}

export async function getStock(productId) {
  const list = await withTx('movements', 'readonly', (tx) =>
    req(tx.objectStore('movements').index('productId').getAll(productId)));
  return computeStock(list).get(productId) || 0;
}

// ---------- respaldo ----------
export async function exportAll() {
  return withTx(['products', 'movements'], 'readonly', async (tx) => {
    const products = await req(tx.objectStore('products').getAll());
    const movements = await req(tx.objectStore('movements').getAll());
    return { version: 1, exportedAt: Date.now(), products, movements };
  });
}

export async function importAll(data) {
  if (!data || typeof data !== 'object') throw new Error('Respaldo inválido');
  if (data.version !== 1) throw new Error('Versión de respaldo no soportada');
  if (!Array.isArray(data.products) || !Array.isArray(data.movements)) {
    throw new Error('Respaldo inválido: faltan productos o movimientos');
  }
  data.products.forEach((p, i) => {
    if (!p || typeof p.id !== 'string' || !p.id || typeof p.barcode !== 'string' || typeof p.name !== 'string') {
      throw new Error(`Respaldo inválido: producto ${i + 1} mal formado`);
    }
  });
  data.movements.forEach((m, i) => {
    if (!m || typeof m.productId !== 'string' || !MOVEMENT_TYPES.includes(m.type) ||
        typeof m.qty !== 'number' || !Number.isInteger(m.qty)) {
      throw new Error(`Respaldo inválido: movimiento ${i + 1} mal formado`);
    }
  });

  await withTx(['products', 'movements'], 'readwrite', async (tx) => {
    const ps = tx.objectStore('products');
    const ms = tx.objectStore('movements');
    await req(ps.clear());
    await req(ms.clear());
    for (const p of data.products) await req(ps.put(p));
    for (const m of data.movements) {
      const rec = { ...m };
      if (typeof rec.id !== 'number') delete rec.id; // autoIncrement asigna uno nuevo
      await req(ms.put(rec));
    }
  });
  return { products: data.products.length, movements: data.movements.length };
}
