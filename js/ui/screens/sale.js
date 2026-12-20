// Venta: carrito, total, confirmar → movimientos → imprimir comprobante.
import { cartSetQty, cartTotal, formatMoney, saleMovements } from '../../logic.js';
import { addMovements, getStockMap, getStock } from '../../db.js';
import { buildReceipt } from '../../escpos.js';
import { esc, toast, modal, feedback, variantText, confirmModal } from '../dom.js';
import { getCart, setCart, addToCart, getPaperWidth } from '../state.js';
import { printBytes } from '../print.js';

export async function render(main, ctx) {
  let stockMap = new Map();
  try { stockMap = await getStockMap(); } catch (e) { console.error(e); }
  if (!ctx.isActive()) return;

  main.innerHTML = `
    <section class="screen">
      <header class="screen-head">
        <h1>Venta</h1>
        <button type="button" class="btn btn-ghost" data-action="clear">Vaciar carrito</button>
      </header>
      <div class="sale-layout">
        <div class="card" id="cart"></div>
        <aside class="card sale-summary">
          <div class="muted">Total</div>
          <div class="total-big" id="total">${esc(formatMoney(0))}</div>
          <div class="muted" id="units"></div>
          <div class="warn-box" id="sale-warn" hidden></div>
          <button type="button" class="btn btn-primary btn-block btn-confirm" data-action="confirm">Confirmar venta</button>
        </aside>
      </div>
    </section>`;

  const cartEl = main.querySelector('#cart');
  const totalEl = main.querySelector('#total');
  const unitsEl = main.querySelector('#units');
  const warnEl = main.querySelector('#sale-warn');
  const confirmBtn = main.querySelector('[data-action="confirm"]');
  let busy = false;

  const stockOf = (id) => (stockMap.has(id) ? stockMap.get(id) : 0);

  function renderCart() {
    const cart = getCart();
    if (!cart.length) {
      cartEl.innerHTML = '<div class="empty">El carrito está vacío.<br>Escaneá productos para agregarlos.</div>';
    } else {
      cartEl.innerHTML = cart.map((l) => {
        const stock = stockOf(l.productId);
        const over = l.qty > stock;
        const variant = variantText(l);
        return `
          <div class="cart-line" data-id="${esc(l.productId)}">
            <div>
              <div class="cart-name">${esc(l.name)}</div>
              <div class="muted small">${variant ? esc(variant) + ' · ' : ''}<span class="mono">${esc(l.barcode)}</span> · ${esc(formatMoney(l.unitPrice))} c/u</div>
              ${over ? `<span class="badge badge-warn">Stock registrado: ${esc(stock)}</span>` : ''}
            </div>
            <div class="cart-qty">
              <button type="button" class="btn btn-round" data-action="dec" aria-label="Restar uno">−</button>
              <span class="qty">${esc(l.qty)}</span>
              <button type="button" class="btn btn-round" data-action="inc" aria-label="Sumar uno">+</button>
            </div>
            <div class="cart-sub">${esc(formatMoney(l.unitPrice * l.qty))}</div>
            <button type="button" class="btn btn-icon btn-danger" data-action="remove" aria-label="Quitar">
              <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>
            </button>
          </div>`;
      }).join('');
    }
    const units = cart.reduce((s, l) => s + l.qty, 0);
    totalEl.textContent = formatMoney(cartTotal(cart));
    unitsEl.textContent = units ? `${units} ${units === 1 ? 'unidad' : 'unidades'}` : '';
    const overCount = cart.filter((l) => l.qty > stockOf(l.productId)).length;
    warnEl.hidden = overCount === 0;
    warnEl.textContent = overCount
      ? `${overCount === 1 ? 'Hay 1 producto' : `Hay ${overCount} productos`} con más unidades que el stock registrado. Podés vender igual.`
      : '';
    confirmBtn.disabled = cart.length === 0 || busy;
  }

  async function addProduct(product) {
    const qty = addToCart(product, 1);
    try { stockMap.set(product.id, await getStock(product.id)); } catch { /* usa el mapa cargado */ }
    renderCart();
    if (qty > stockOf(product.id)) {
      feedback('warn');
      toast(`${product.name}: vendés más de lo que hay en stock (${stockOf(product.id)})`, { type: 'warn' });
    } else {
      feedback('ok');
    }
  }

  ctx.setScanHandler(async (code, product) => {
    if (!product) {
      feedback('error');
      toast(`No hay un producto con el código ${code}`, {
        type: 'error',
        action: { label: 'Registrar', onClick: () => ctx.navigate(`#/product/new?barcode=${encodeURIComponent(code)}`) }
      });
      return true;
    }
    await addProduct(product);
    return true;
  });

  async function confirmSale() {
    const cart = getCart();
    if (!cart.length) { toast('El carrito está vacío', { type: 'warn' }); return; }
    if (busy) return;
    busy = true;
    confirmBtn.disabled = true;
    try {
      const saleId = crypto.randomUUID();
      const timestamp = Date.now();
      await addMovements(saleMovements(cart, saleId, timestamp));
      const snapshot = cart.slice();
      const total = cartTotal(snapshot);
      setCart([]);
      try { stockMap = await getStockMap(); } catch { /* noop */ }
      busy = false;
      if (ctx.isActive()) renderCart();
      feedback('ok');
      const wantPrint = await modal({
        title: 'Venta registrada',
        body: `<p>Total cobrado: <strong>${esc(formatMoney(total))}</strong></p><p>¿Imprimir comprobante?</p>`,
        actions: [
          { label: 'No, gracias', value: false, kind: 'ghost' },
          { label: 'Imprimir', value: true, kind: 'primary' }
        ]
      });
      if (wantPrint) {
        await printBytes(() => buildReceipt({
          lines: snapshot.map((l) => ({ name: l.name, size: l.size, color: l.color, qty: l.qty, unitPrice: l.unitPrice })),
          total,
          saleId,
          date: new Date(timestamp),
          paperWidth: getPaperWidth()
        }), 'Comprobante enviado a la impresora');
      }
    } catch (e) {
      console.error(e);
      feedback('error');
      toast(`No se pudo registrar la venta: ${(e && e.message) || e}`, { type: 'error' });
    } finally {
      busy = false;
      if (ctx.isActive()) renderCart();
    }
  }

  main.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || !main.contains(btn)) return;
    const action = btn.dataset.action;
    const line = btn.closest('.cart-line');
    const id = line ? line.dataset.id : null;
    const cart = getCart();
    const current = id ? cart.find((l) => l.productId === id) : null;
    if (action === 'inc' && current) { setCart(cartSetQty(cart, id, current.qty + 1)); renderCart(); }
    else if (action === 'dec' && current) { setCart(cartSetQty(cart, id, current.qty - 1)); renderCart(); }
    else if (action === 'remove' && current) { setCart(cartSetQty(cart, id, 0)); renderCart(); }
    else if (action === 'clear') {
      if (!cart.length) return;
      if (await confirmModal({ title: 'Vaciar carrito', message: '¿Quitar todos los productos del carrito?', confirmLabel: 'Vaciar', danger: true })) {
        setCart([]);
        renderCart();
      }
    } else if (action === 'confirm') confirmSale();
  });

  renderCart();
}

