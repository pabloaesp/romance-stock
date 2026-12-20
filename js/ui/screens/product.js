// Ficha de producto: datos, stock grande, ingreso / ajuste / vender / editar / eliminar, últimos movimientos.
import { formatMoney, isLowStock } from '../../logic.js';
import { getProduct, getStock, listMovements, addMovement, deleteProduct } from '../../db.js';
import { esc, toast, modal, confirmModal, feedback, parseIntInput, fmtDate, fmtQty, MOVEMENT_LABEL } from '../dom.js';
import { addToCart } from '../state.js';

const QTY_FIELD = (value = '1') => `
  <label class="field"><span class="label">Cantidad</span>
    <input name="qty" class="input input-xl" type="text" inputmode="numeric" pattern="[0-9]*" value="${esc(value)}" autocomplete="off" required>
  </label>`;
const NOTE_FIELD = (placeholder) => `
  <label class="field"><span class="label">Nota (opcional)</span>
    <input name="note" class="input" type="text" maxlength="200" placeholder="${esc(placeholder)}" autocomplete="off">
  </label>`;

function readQty(form) {
  const qty = parseIntInput(form.elements.qty.value);
  if (qty === null || Number.isNaN(qty) || qty <= 0) throw new Error('Ingresá una cantidad entera mayor a 0');
  return qty;
}

export async function render(main, ctx) {
  const id = ctx.params.id;
  const product = await getProduct(id);
  if (!ctx.isActive()) return;
  if (!product || product.deleted) {
    main.innerHTML = `<section class="screen"><div class="card empty">
      <p>${product ? 'Este producto fue eliminado.' : 'No se encontró el producto.'}</p>
      <a class="btn btn-primary" href="#/products">Ir a Productos</a></div></section>`;
    return;
  }
  const [stock, movements] = await Promise.all([getStock(id), listMovements({ productId: id, limit: 20 })]);
  if (!ctx.isActive()) return;
  const low = isLowStock(product, stock);

  main.innerHTML = `
    <section class="screen">
      <header class="screen-head">
        <a class="btn btn-ghost" href="#/products">← Productos</a>
      </header>
      <div class="ficha">
        <div class="card">
          <h1 class="ficha-name">${esc(product.name)}</h1>
          <dl class="attrs">
            <div><dt>Talle</dt><dd>${esc(product.size || '—')}</dd></div>
            <div><dt>Color</dt><dd>${esc(product.color || '—')}</dd></div>
            <div><dt>Categoría</dt><dd>${esc(product.category || '—')}</dd></div>
            <div><dt>Código</dt><dd class="mono">${esc(product.barcode)}</dd></div>
            <div><dt>Precio</dt><dd>${esc(formatMoney(product.price))}</dd></div>
            <div><dt>Costo</dt><dd>${esc(formatMoney(product.cost || 0))}</dd></div>
            <div><dt>Stock mínimo</dt><dd>${esc(product.minStock)}</dd></div>
          </dl>
        </div>
        <div class="card ficha-stock">
          <div class="muted">Stock actual</div>
          <div class="stock-big ${low ? 'low' : ''}">${esc(stock)}</div>
          ${low ? '<span class="badge badge-low">Stock bajo</span>' : '<span class="muted small">unidades</span>'}
        </div>
      </div>
      <div class="ficha-actions">
        <button type="button" class="btn btn-primary" data-action="in">+ Ingreso</button>
        <button type="button" class="btn" data-action="adjust">± Ajuste</button>
        <button type="button" class="btn btn-ok" data-action="sell">Vender</button>
        <button type="button" class="btn" data-action="edit">Editar</button>
        <button type="button" class="btn btn-danger" data-action="delete">Eliminar</button>
      </div>
      <div class="card card-flush">
        <h2 style="padding:16px 20px 0">Últimos movimientos</h2>
        <table class="table">
          <thead><tr><th>Fecha</th><th>Tipo</th><th class="num">Cantidad</th><th class="num">Precio</th><th>Nota</th></tr></thead>
          <tbody>${movements.length ? movements.map((m) => `
            <tr>
              <td class="nowrap">${esc(fmtDate(m.timestamp))}</td>
              <td><span class="badge badge-${esc(m.type)}">${esc(MOVEMENT_LABEL[m.type] || m.type)}</span></td>
              <td class="num"><span class="${m.qty > 0 ? 'qty-pos' : 'qty-neg'}">${esc(fmtQty(m.qty))}</span></td>
              <td class="num">${m.type === 'sale' ? esc(formatMoney(m.unitPrice)) : ''}</td>
              <td>${esc(m.note)}</td>
            </tr>`).join('') : '<tr><td colspan="5" class="empty">Sin movimientos todavía.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>`;

  async function doIngreso() {
    const qty = await modal({
      title: `Ingreso · ${product.name}`,
      body: QTY_FIELD('1') + NOTE_FIELD('Proveedor, factura…'),
      actions: [{ label: 'Cancelar', value: null, kind: 'ghost' }, { label: 'Registrar ingreso', value: 'ok', kind: 'primary', submit: true }],
      submit: async (form) => {
        const n = readQty(form);
        await addMovement({
          productId: product.id, type: 'in', qty: n, unitPrice: product.cost || 0,
          saleId: null, note: form.elements.note.value.trim(), timestamp: Date.now()
        });
        return n;
      }
    });
    if (typeof qty === 'number') {
      feedback('ok');
      toast(`Ingreso de ${qty} ${qty === 1 ? 'unidad' : 'unidades'} registrado`, { type: 'ok' });
      ctx.rerender();
    }
  }

  async function doAjuste() {
    const body = `
      <div class="field"><span class="label">Tipo de ajuste</span>
        <div class="segmented" role="radiogroup">
          <label><input type="radio" name="sign" value="-1" checked><span>− Restar</span></label>
          <label><input type="radio" name="sign" value="1"><span>+ Sumar</span></label>
        </div>
      </div>
      ${QTY_FIELD('1')}
      ${NOTE_FIELD('Motivo: conteo, falla, pérdida…')}
      <p class="muted small">Stock actual: ${esc(stock)}</p>`;
    const qty = await modal({
      title: `Ajuste · ${product.name}`,
      body,
      actions: [{ label: 'Cancelar', value: null, kind: 'ghost' }, { label: 'Registrar ajuste', value: 'ok', kind: 'primary', submit: true }],
      submit: async (form) => {
        const n = readQty(form);
        const sign = form.querySelector('input[name="sign"]:checked').value === '1' ? 1 : -1;
        const signed = n * sign;
        await addMovement({
          productId: product.id, type: 'adjust', qty: signed, unitPrice: 0,
          saleId: null, note: form.elements.note.value.trim(), timestamp: Date.now()
        });
        return signed;
      }
    });
    if (typeof qty === 'number') {
      feedback('ok');
      toast(`Ajuste ${fmtQty(qty)} registrado`, { type: 'ok' });
      ctx.rerender();
    }
  }

  async function doDelete() {
    const ok = await confirmModal({
      title: 'Eliminar prenda',
      message: `¿Eliminar “${product.name}”? Deja de aparecer en listados; el historial de movimientos se conserva.`,
      confirmLabel: 'Eliminar',
      danger: true
    });
    if (!ok) return;
    try {
      await deleteProduct(product.id);
      toast('Prenda eliminada', { type: 'ok' });
      ctx.navigate('#/products', { replace: true });
    } catch (e) {
      toast(`No se pudo eliminar: ${(e && e.message) || e}`, { type: 'error' });
    }
  }

  main.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    switch (btn.dataset.action) {
      case 'in': doIngreso(); break;
      case 'adjust': doAjuste(); break;
      case 'sell': {
        const n = addToCart(product, 1);
        if (n > stock) toast(`Ojo: en el carrito hay ${n} y el stock es ${stock}`, { type: 'warn' });
        else toast('Agregado al carrito', { type: 'ok' });
        ctx.navigate('#/sale');
        break;
      }
      case 'edit': ctx.navigate(`#/product/${encodeURIComponent(product.id)}/edit`); break;
      case 'delete': doDelete(); break;
      default: break;
    }
  });
}
