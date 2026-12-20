import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeBarcode, validateBarcode, computeStock, validateProduct, isLowStock,
  formatMoney, cartAdd, cartSetQty, cartTotal, saleMovements,
} from '../js/logic.js';

describe('normalizeBarcode', () => {
  test('trims whitespace', () => {
    assert.equal(normalizeBarcode('  7790001  '), '7790001');
  });
  test('removes control / non-printable chars', () => {
    assert.equal(normalizeBarcode('\u0002ABC123\r\n\u0003'), 'ABC123');
    assert.equal(normalizeBarcode('AB\u0000C\u007F1\u200B2'), 'ABC12');
    assert.equal(normalizeBarcode('\tX-1\t'), 'X-1');
  });
  test('handles null/undefined/numbers', () => {
    assert.equal(normalizeBarcode(null), '');
    assert.equal(normalizeBarcode(undefined), '');
    assert.equal(normalizeBarcode(12345), '12345');
  });
  test('keeps inner spaces', () => {
    assert.equal(normalizeBarcode(' A B '), 'A B');
  });
});

describe('validateBarcode', () => {
  test('valid simple codes', () => {
    assert.deepEqual(validateBarcode('ABC'), { ok: true });
    assert.deepEqual(validateBarcode('RMC-001/A.b_2 x'), { ok: true });
  });
  test('too short / too long / empty', () => {
    for (const c of ['', 'AB', 'x'.repeat(65)]) {
      const r = validateBarcode(c);
      assert.equal(r.ok, false);
      assert.equal(typeof r.error, 'string');
      assert.ok(r.error.length > 0);
    }
    assert.equal(validateBarcode('x'.repeat(64)).ok, true);
    assert.equal(validateBarcode(null).ok, false);
  });
  test('invalid charset', () => {
    for (const c of ['ABC#1', 'ñandú', 'A,B,C', 'abc\n']) {
      const r = validateBarcode(c);
      assert.equal(r.ok, false, c);
      assert.match(r.error, /caracter/i);
    }
  });
  test('EAN-13 valid checksum → ok without warning', () => {
    assert.deepEqual(validateBarcode('4006381333931'), { ok: true });
    assert.deepEqual(validateBarcode('7790895000782'), { ok: true });
  });
  test('EAN-13 bad checksum → ok with warning', () => {
    assert.deepEqual(validateBarcode('4006381333932'), { ok: true, warning: 'checksum' });
  });
  test('EAN-8', () => {
    assert.deepEqual(validateBarcode('96385074'), { ok: true });
    assert.deepEqual(validateBarcode('96385075'), { ok: true, warning: 'checksum' });
  });
  test('UPC-A', () => {
    assert.deepEqual(validateBarcode('036000291452'), { ok: true });
    assert.deepEqual(validateBarcode('036000291453'), { ok: true, warning: 'checksum' });
  });
  test('other digit lengths do not get checksum warning', () => {
    assert.deepEqual(validateBarcode('1234567'), { ok: true });
    assert.deepEqual(validateBarcode('12345678901234'), { ok: true });
  });
});

describe('computeStock', () => {
  test('sums qty per product', () => {
    const m = computeStock([
      { productId: 'a', type: 'in', qty: 10 },
      { productId: 'b', type: 'in', qty: 3 },
      { productId: 'a', type: 'sale', qty: -2 },
      { productId: 'a', type: 'adjust', qty: -1 },
      { productId: 'b', type: 'adjust', qty: 2 },
    ]);
    assert.ok(m instanceof Map);
    assert.equal(m.get('a'), 7);
    assert.equal(m.get('b'), 5);
    assert.equal(m.size, 2);
  });
  test('empty / nullish input', () => {
    assert.equal(computeStock([]).size, 0);
    assert.equal(computeStock(undefined).size, 0);
  });
  test('can go negative', () => {
    assert.equal(computeStock([{ productId: 'x', qty: -3 }]).get('x'), -3);
  });
});

describe('validateProduct', () => {
  const good = { barcode: '7790895000782', name: 'Remera', category: '', size: 'M', color: '', price: 1200, cost: 600, minStock: 1 };
  test('valid product', () => {
    assert.deepEqual(validateProduct(good), { ok: true, errors: {} });
  });
  test('missing name', () => {
    const r = validateProduct({ ...good, name: '   ' });
    assert.equal(r.ok, false);
    assert.equal(r.errors.name, 'El nombre es obligatorio');
  });
  test('invalid barcode', () => {
    const r = validateProduct({ ...good, barcode: 'A' });
    assert.equal(r.ok, false);
    assert.ok(r.errors.barcode);
  });
  test('barcode checksum warning is not an error', () => {
    assert.equal(validateProduct({ ...good, barcode: '4006381333932' }).ok, true);
  });
  test('price/cost/minStock must be integers >= 0', () => {
    for (const field of ['price', 'cost', 'minStock']) {
      for (const bad of [-1, 1.5, NaN, '10', null, Infinity]) {
        const r = validateProduct({ ...good, [field]: bad });
        assert.equal(r.ok, false, `${field}=${bad}`);
        assert.match(r.errors[field], /entero/);
      }
      assert.equal(validateProduct({ ...good, [field]: 0 }).ok, true);
    }
  });
  test('optional text fields must be strings if present', () => {
    const r = validateProduct({ ...good, size: 5 });
    assert.equal(r.ok, false);
    assert.ok(r.errors.size);
    assert.equal(validateProduct({ ...good, category: undefined, size: undefined, color: undefined }).ok, true);
  });
  test('null product', () => {
    assert.equal(validateProduct(null).ok, false);
  });
  test('multiple errors at once', () => {
    const r = validateProduct({ barcode: '', name: '', price: -1, cost: 0, minStock: 0 });
    assert.deepEqual(Object.keys(r.errors).sort(), ['barcode', 'name', 'price']);
  });
});

describe('isLowStock', () => {
  test('stock <= minStock', () => {
    assert.equal(isLowStock({ minStock: 2 }, 2), true);
    assert.equal(isLowStock({ minStock: 2 }, 1), true);
    assert.equal(isLowStock({ minStock: 2 }, 3), false);
    assert.equal(isLowStock({ minStock: 0 }, 0), true);
    assert.equal(isLowStock({ minStock: 0 }, -1), true);
  });
  test('undefined stock counts as 0', () => {
    assert.equal(isLowStock({ minStock: 1 }, undefined), true);
  });
});

describe('formatMoney', () => {
  test('thousand separators with dot, no decimals', () => {
    assert.equal(formatMoney(1234), '$ 1.234');
    assert.equal(formatMoney(0), '$ 0');
    assert.equal(formatMoney(999), '$ 999');
    assert.equal(formatMoney(1000), '$ 1.000');
    assert.equal(formatMoney(1234567), '$ 1.234.567');
  });
  test('rounds decimals', () => {
    assert.equal(formatMoney(1234.6), '$ 1.235');
    assert.equal(formatMoney(0.4), '$ 0');
  });
  test('negatives use "-$ " prefix', () => {
    assert.equal(formatMoney(-50), '-$ 50');
    assert.equal(formatMoney(-1234), '-$ 1.234');
    assert.equal(formatMoney(-0.2), '$ 0');
  });
  test('invalid → $ 0', () => {
    assert.equal(formatMoney(NaN), '$ 0');
    assert.equal(formatMoney(undefined), '$ 0');
  });
});

describe('cart', () => {
  const p1 = { id: 'p1', name: 'Remera', size: 'M', color: 'Rojo', barcode: '111', price: 500, cost: 200 };
  const p2 = { id: 'p2', name: 'Jean', size: '40', color: '', barcode: '222', price: 1500, cost: 800 };

  test('cartAdd adds a new line with product data', () => {
    const cart = [];
    const c1 = cartAdd(cart, p1);
    assert.deepEqual(c1, [{ productId: 'p1', name: 'Remera', size: 'M', color: 'Rojo', barcode: '111', unitPrice: 500, qty: 1 }]);
    assert.deepEqual(cart, []);
    assert.notEqual(c1, cart);
  });
  test('cartAdd sums qty for existing product immutably', () => {
    const c1 = cartAdd([], p1);
    const c2 = cartAdd(c1, p1, 2);
    assert.equal(c2[0].qty, 3);
    assert.equal(c1[0].qty, 1);
    assert.notEqual(c2[0], c1[0]);
    const c3 = cartAdd(c2, p2);
    assert.equal(c3.length, 2);
    assert.equal(c2.length, 1);
    assert.equal(c3[1].productId, 'p2');
  });
  test('cartSetQty changes qty immutably', () => {
    const c1 = cartAdd(cartAdd([], p1), p2);
    const c2 = cartSetQty(c1, 'p2', 5);
    assert.equal(c2[1].qty, 5);
    assert.equal(c1[1].qty, 1);
    assert.notEqual(c2, c1);
  });
  test('cartSetQty <= 0 removes line', () => {
    const c1 = cartAdd(cartAdd([], p1), p2);
    assert.deepEqual(cartSetQty(c1, 'p1', 0).map(l => l.productId), ['p2']);
    assert.deepEqual(cartSetQty(c1, 'p2', -1).map(l => l.productId), ['p1']);
    assert.equal(c1.length, 2);
  });
  test('cartSetQty unknown id returns equal copy', () => {
    const c1 = cartAdd([], p1);
    const c2 = cartSetQty(c1, 'zzz', 3);
    assert.deepEqual(c2, c1);
    assert.notEqual(c2, c1);
  });
  test('cartTotal', () => {
    assert.equal(cartTotal([]), 0);
    const c = cartAdd(cartAdd([], p1, 2), p2);
    assert.equal(cartTotal(c), 2500);
  });
});

describe('saleMovements', () => {
  test('creates negative sale movements without id', () => {
    const cart = [
      { productId: 'p1', name: 'Remera', size: 'M', color: '', barcode: '111', unitPrice: 500, qty: 2 },
      { productId: 'p2', name: 'Jean', size: '', color: '', barcode: '222', unitPrice: 1500, qty: 1 },
    ];
    const ms = saleMovements(cart, 'sale-1', 1700000000000);
    assert.deepEqual(ms, [
      { productId: 'p1', type: 'sale', qty: -2, unitPrice: 500, saleId: 'sale-1', note: '', timestamp: 1700000000000 },
      { productId: 'p2', type: 'sale', qty: -1, unitPrice: 1500, saleId: 'sale-1', note: '', timestamp: 1700000000000 },
    ]);
    for (const m of ms) assert.equal('id' in m, false);
  });
  test('skips lines with qty <= 0', () => {
    const ms = saleMovements([{ productId: 'p1', unitPrice: 1, qty: 0 }], 's', 1);
    assert.deepEqual(ms, []);
  });
});
