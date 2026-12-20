// Lógica pura de Romance Stock. Sin window/document/indexedDB: testeable en Node.

const BARCODE_CHARS = /^[A-Za-z0-9\-._/ ]+$/;
const NON_PRINTABLE = /\p{C}/gu; // control, formato (zero-width), privados, sin asignar

/** trim + quita caracteres de control / no imprimibles. Siempre devuelve string. */
export function normalizeBarcode(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw).replace(NON_PRINTABLE, '').trim();
}

function gtinChecksumOk(digits) {
  // Válido para EAN-8, UPC-A (12) y EAN-13: pesos 3,1,3,... desde la derecha (sin el dígito verificador).
  const payload = digits.slice(0, -1);
  let sum = 0;
  for (let i = payload.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) {
    sum += Number(payload[i]) * w;
  }
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

/** {ok, error?} o {ok:true, warning:'checksum'} si un EAN-8/UPC-A/EAN-13 tiene verificador incorrecto. */
export function validateBarcode(code) {
  if (typeof code !== 'string' || code.length === 0) {
    return { ok: false, error: 'El código de barras es obligatorio' };
  }
  if (code.length < 3) return { ok: false, error: 'El código de barras debe tener al menos 3 caracteres' };
  if (code.length > 64) return { ok: false, error: 'El código de barras no puede superar los 64 caracteres' };
  if (!BARCODE_CHARS.test(code)) {
    return { ok: false, error: 'El código de barras tiene caracteres no permitidos (solo letras, números, espacio y - . _ /)' };
  }
  if (/^\d+$/.test(code) && (code.length === 8 || code.length === 12 || code.length === 13)) {
    if (!gtinChecksumOk(code)) return { ok: true, warning: 'checksum' };
  }
  return { ok: true };
}

/** Map<productId, number> sumando qty de los movimientos. */
export function computeStock(movements) {
  const map = new Map();
  for (const m of movements || []) {
    map.set(m.productId, (map.get(m.productId) || 0) + (Number(m.qty) || 0));
  }
  return map;
}

const isNonNegInt = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** {ok, errors:{campo:mensaje}} */
export function validateProduct(p) {
  const errors = {};
  if (!p || typeof p !== 'object') {
    return { ok: false, errors: { _: 'Producto inválido' } };
  }
  const bc = validateBarcode(p.barcode);
  if (!bc.ok) errors.barcode = bc.error;

  if (typeof p.name !== 'string' || p.name.trim() === '') errors.name = 'El nombre es obligatorio';
  else if (p.name.length > 120) errors.name = 'El nombre no puede superar los 120 caracteres';

  const labels = { category: 'La categoría', size: 'El talle', color: 'El color' };
  for (const f of Object.keys(labels)) {
    if (p[f] !== undefined && p[f] !== null && typeof p[f] !== 'string') errors[f] = `${labels[f]} debe ser texto`;
  }

  if (!isNonNegInt(p.price)) errors.price = 'El precio debe ser un número entero mayor o igual a 0';
  if (!isNonNegInt(p.cost)) errors.cost = 'El costo debe ser un número entero mayor o igual a 0';
  if (!isNonNegInt(p.minStock)) errors.minStock = 'El stock mínimo debe ser un número entero mayor o igual a 0';

  return { ok: Object.keys(errors).length === 0, errors };
}

/** stock <= minStock (stock ausente cuenta como 0). */
export function isLowStock(product, stock) {
  return (Number(stock) || 0) <= (Number(product?.minStock) || 0);
}

/** '$ 1.234' (UYU, sin decimales, separador de miles '.'). Negativos: '-$ 50'. */
export function formatMoney(n) {
  let v = Math.round(Number(n));
  if (!Number.isFinite(v)) v = 0;
  const neg = v < 0;
  const digits = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}$ ${digits}`;
}

/** Devuelve un carrito nuevo; si el producto ya está suma qty. */
export function cartAdd(cart, product, qty = 1) {
  const list = cart || [];
  const idx = list.findIndex((l) => l.productId === product.id);
  if (idx >= 0) {
    return list.map((l, i) => (i === idx ? { ...l, qty: l.qty + qty } : l));
  }
  return [
    ...list,
    {
      productId: product.id,
      name: product.name,
      size: product.size ?? '',
      color: product.color ?? '',
      barcode: product.barcode,
      unitPrice: product.price,
      qty,
    },
  ];
}

/** Devuelve un carrito nuevo; qty <= 0 elimina la línea. */
export function cartSetQty(cart, productId, qty) {
  const list = cart || [];
  if (qty <= 0) return list.filter((l) => l.productId !== productId);
  return list.map((l) => (l.productId === productId ? { ...l, qty } : l));
}

export function cartTotal(cart) {
  return (cart || []).reduce((s, l) => s + l.unitPrice * l.qty, 0);
}

/** Movement[] sin id, type 'sale', qty negativa. Ignora líneas con qty <= 0. */
export function saleMovements(cart, saleId, timestamp) {
  return (cart || [])
    .filter((l) => l.qty > 0)
    .map((l) => ({
      productId: l.productId,
      type: 'sale',
      qty: -l.qty,
      unitPrice: l.unitPrice,
      saleId,
      note: '',
      timestamp,
    }));
}
