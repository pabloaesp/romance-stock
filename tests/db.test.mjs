// Tests de js/db.js con fake-indexeddb (opcional). Si no está instalado, se saltean.
//   npm i --no-save fake-indexeddb && node --test tests/db.test.mjs
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

let available = true;
try {
  await import('fake-indexeddb/auto');
} catch {
  available = false;
}

const skip = available ? false : 'fake-indexeddb no instalado';
let db;

describe('db.js (fake-indexeddb)', { skip }, () => {
  before(async () => {
    db = await import('../js/db.js');
  });

  beforeEach(async () => {
    await db.importAll({ version: 1, products: [], movements: [] });
  });

  const base = { barcode: '7790895000782', name: 'Remera', category: '', size: 'M', color: 'Rojo', price: 1200, cost: 600, minStock: 1 };

  test('saveProduct crea con id, timestamps y defaults', async () => {
    const p = await db.saveProduct({ barcode: ' ABC-1 ', name: ' Jean ', price: 100, cost: 50 });
    assert.equal(typeof p.id, 'string');
    assert.equal(p.barcode, 'ABC-1');
    assert.equal(p.name, 'Jean');
    assert.equal(p.minStock, 1);
    assert.equal(p.deleted, false);
    assert.equal(p.category, '');
    assert.ok(p.createdAt > 0 && p.updatedAt >= p.createdAt);
    assert.deepEqual(await db.getProduct(p.id), p);
  });

  test('saveProduct valida y lanza en español', async () => {
    await assert.rejects(db.saveProduct({ ...base, name: '' }), /nombre es obligatorio/);
    await assert.rejects(db.saveProduct({ ...base, price: -1 }), /precio/);
  });

  test('unicidad de barcode entre no borrados', async () => {
    const a = await db.saveProduct(base);
    await assert.rejects(db.saveProduct({ ...base, name: 'Otra' }), /Ya existe un producto/);
    // actualizar el mismo producto con su propio código está OK
    const upd = await db.saveProduct({ ...a, price: 1300 });
    assert.equal(upd.price, 1300);
    assert.equal(upd.createdAt, a.createdAt);
    // tras borrar, el código queda libre
    await db.deleteProduct(a.id);
    const b = await db.saveProduct({ ...base, name: 'Nueva' });
    assert.notEqual(b.id, a.id);
    assert.equal((await db.getProductByBarcode(base.barcode)).id, b.id);
  });

  test('getProductByBarcode ignora borrados y devuelve null', async () => {
    assert.equal(await db.getProductByBarcode('NOPE'), null);
    const a = await db.saveProduct(base);
    assert.equal((await db.getProductByBarcode(base.barcode)).id, a.id);
    await db.deleteProduct(a.id);
    assert.equal(await db.getProductByBarcode(base.barcode), null);
    assert.equal((await db.getProduct(a.id)).deleted, true);
  });

  test('listProducts ordena por nombre y filtra borrados', async () => {
    await db.saveProduct({ ...base, barcode: 'BC1', name: 'zapato' });
    const x = await db.saveProduct({ ...base, barcode: 'BC2', name: 'Abrigo' });
    await db.saveProduct({ ...base, barcode: 'BC3', name: 'medias' });
    assert.deepEqual((await db.listProducts()).map((p) => p.name), ['Abrigo', 'medias', 'zapato']);
    await db.deleteProduct(x.id);
    assert.equal((await db.listProducts()).length, 2);
    assert.equal((await db.listProducts({ includeDeleted: true })).length, 3);
  });

  test('addMovement valida signo y entero', async () => {
    const p = await db.saveProduct(base);
    await assert.rejects(db.addMovement({ productId: p.id, type: 'in', qty: -1 }), /positiva/);
    await assert.rejects(db.addMovement({ productId: p.id, type: 'sale', qty: 1 }), /negativa/);
    await assert.rejects(db.addMovement({ productId: p.id, type: 'adjust', qty: 0 }), /entero distinto de 0/);
    await assert.rejects(db.addMovement({ productId: p.id, type: 'in', qty: 1.5 }), /entero/);
    await assert.rejects(db.addMovement({ productId: p.id, type: 'xx', qty: 1 }), /Tipo/);
    const id = await db.addMovement({ productId: p.id, type: 'in', qty: 10 });
    assert.equal(typeof id, 'number');
    await db.addMovement({ productId: p.id, type: 'adjust', qty: -2 });
    assert.equal(await db.getStock(p.id), 8);
  });

  test('addMovements es atómico', async () => {
    const p = await db.saveProduct(base);
    const ids = await db.addMovements([
      { productId: p.id, type: 'in', qty: 5, timestamp: 1 },
      { productId: p.id, type: 'sale', qty: -2, unitPrice: 1200, saleId: 's1', timestamp: 2 },
    ]);
    assert.equal(ids.length, 2);
    await assert.rejects(db.addMovements([
      { productId: p.id, type: 'sale', qty: -1 },
      { productId: p.id, type: 'sale', qty: 1 },
    ]));
    assert.equal(await db.getStock(p.id), 3);
    const map = await db.getStockMap();
    assert.equal(map.get(p.id), 3);
  });

  test('listMovements: más recientes primero, filtro y límite', async () => {
    const a = await db.saveProduct(base);
    const b = await db.saveProduct({ ...base, barcode: 'OTRO1' });
    await db.addMovement({ productId: a.id, type: 'in', qty: 1, timestamp: 100 });
    await db.addMovement({ productId: b.id, type: 'in', qty: 1, timestamp: 300 });
    await db.addMovement({ productId: a.id, type: 'in', qty: 1, timestamp: 200 });
    const all = await db.listMovements();
    assert.deepEqual(all.map((m) => m.timestamp), [300, 200, 100]);
    assert.equal(all[0].saleId, null);
    assert.equal(all[0].note, '');
    assert.deepEqual((await db.listMovements({ productId: a.id })).map((m) => m.timestamp), [200, 100]);
    assert.equal((await db.listMovements({ limit: 1 })).length, 1);
  });

  test('exportAll / importAll round-trip y reemplazo', async () => {
    const p = await db.saveProduct(base);
    await db.addMovement({ productId: p.id, type: 'in', qty: 4 });
    const dump = await db.exportAll();
    assert.equal(dump.version, 1);
    assert.equal(typeof dump.exportedAt, 'number');
    assert.equal(dump.products.length, 1);
    assert.equal(dump.movements.length, 1);

    await db.saveProduct({ ...base, barcode: 'EXTRA' });
    const res = await db.importAll(JSON.parse(JSON.stringify(dump)));
    assert.deepEqual(res, { products: 1, movements: 1 });
    assert.equal((await db.listProducts()).length, 1);
    assert.equal(await db.getStock(p.id), 4);
  });

  test('importAll rechaza datos mal formados sin tocar nada', async () => {
    await db.saveProduct(base);
    await assert.rejects(db.importAll(null), /inválido/);
    await assert.rejects(db.importAll({ version: 2, products: [], movements: [] }), /Versión/);
    await assert.rejects(db.importAll({ version: 1, products: [{}], movements: [] }), /producto 1/);
    await assert.rejects(db.importAll({ version: 1, products: [], movements: [{ productId: 'x', type: 'in', qty: 'a' }] }), /movimiento 1/);
    assert.equal((await db.listProducts()).length, 1);
  });
});
