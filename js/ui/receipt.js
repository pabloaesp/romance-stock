// Comprobante de venta: armado desde el carrito o desde movimientos guardados, e impresión.
import { buildReceipt } from '../escpos.js';
import { listMovements, listProducts } from '../db.js';
import { getPaperWidth } from './state.js';
import { printBytes } from './print.js';

/** sale = { saleId, timestamp, total, lines:[{name,size,color,qty,unitPrice}] } */
export function receiptBytes(sale) {
  return buildReceipt({
    lines: sale.lines.map((l) => ({ name: l.name, size: l.size, color: l.color, qty: l.qty, unitPrice: l.unitPrice })),
    total: sale.total,
    saleId: sale.saleId,
    date: new Date(sale.timestamp),
    paperWidth: getPaperWidth()
  });
}

/** Reconstruye una venta pasada desde el historial de movimientos. null si no existe. */
export async function loadSale(saleId) {
  const [movs, products] = await Promise.all([listMovements({ limit: 100000 }), listProducts({ includeDeleted: true })]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const ms = movs.filter((m) => m.type === 'sale' && m.saleId === saleId);
  if (!ms.length) return null;
  const lines = ms.map((m) => {
    const p = byId.get(m.productId) || {};
    return { productId: m.productId, name: p.name || 'Producto', size: p.size || '', color: p.color || '', barcode: p.barcode || '', qty: -m.qty, unitPrice: m.unitPrice };
  });
  return {
    saleId,
    timestamp: Math.min(...ms.map((m) => m.timestamp)),
    lines,
    total: lines.reduce((s, l) => s + l.qty * l.unitPrice, 0)
  };
}

export function printSale(sale, okMessage = 'Comprobante enviado a la impresora') {
  return printBytes(() => receiptBytes(sale), okMessage);
}
