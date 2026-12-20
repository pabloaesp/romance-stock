// Historial de movimientos con nombre de producto y filtro por tipo.
import { formatMoney } from '../../logic.js';
import { listMovements, listProducts } from '../../db.js';
import { esc, fmtDate, fmtQty, variantText, MOVEMENT_LABEL, initialShown, LIST_PAGE, toast } from '../dom.js';
import { loadSale, printSale } from '../receipt.js';

const FETCH_STEP = 500;
let lastType = 'all';

export async function render(main, ctx) {
  let limit = FETCH_STEP;
  const products = await listProducts({ includeDeleted: true });
  if (!ctx.isActive()) return;
  const byId = new Map(products.map((p) => [p.id, p]));

  main.innerHTML = `
    <section class="screen">
      <header class="screen-head">
        <h1>Movimientos</h1>
        <div class="segmented" role="group" aria-label="Filtrar por tipo" id="types">
          <button type="button" data-type="all">Todos</button>
          <button type="button" data-type="in">Ingresos</button>
          <button type="button" data-type="sale">Ventas</button>
          <button type="button" data-type="adjust">Ajustes</button>
        </div>
      </header>
      <div class="card card-flush">
        <table class="table">
          <thead><tr><th>Fecha</th><th>Prenda</th><th>Tipo</th><th class="num">Cantidad</th><th class="num">Precio</th><th>Nota</th></tr></thead>
          <tbody id="rows"><tr><td colspan="6" class="loading">Cargando…</td></tr></tbody>
        </table>
        <div class="more-row" id="more" hidden><button type="button" class="btn" data-action="more">Mostrar más</button></div>
      </div>
    </section>`;

  const tbody = main.querySelector('#rows');
  const moreEl = main.querySelector('#more');
  const typesEl = main.querySelector('#types');
  let all = [];
  let filtered = [];
  let shown = 0;

  async function load() {
    all = await listMovements({ limit });
    if (!ctx.isActive()) return;
    apply();
  }
  function apply() {
    typesEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.type === lastType));
    filtered = lastType === 'all' ? all : all.filter((m) => m.type === lastType);
    shown = Math.max(shown, initialShown(filtered.length));
    shown = Math.min(shown, filtered.length);
    paint();
  }
  function paint() {
    tbody.innerHTML = filtered.length
      ? filtered.slice(0, shown).map((m) => {
          const p = byId.get(m.productId);
          const name = p ? p.name : 'Producto desconocido';
          const variant = p ? variantText(p) : '';
          const href = p && !p.deleted ? `#/product/${encodeURIComponent(p.id)}` : '';
          return `<tr ${href ? `data-href="${esc(href)}"` : ''}>
            <td class="nowrap">${esc(fmtDate(m.timestamp))}</td>
            <td><strong>${esc(name)}</strong>${p && p.deleted ? ' <span class="badge">eliminada</span>' : ''}${variant ? `<span class="sub">${esc(variant)}</span>` : ''}</td>
            <td><span class="badge badge-${esc(m.type)}">${esc(MOVEMENT_LABEL[m.type] || m.type)}</span></td>
            <td class="num"><span class="${m.qty > 0 ? 'qty-pos' : 'qty-neg'}">${esc(fmtQty(m.qty))}</span></td>
            <td class="num">${m.type === 'sale' ? esc(formatMoney(m.unitPrice)) : ''}</td>
            <td>${esc(m.note)}${m.type === 'sale' && m.saleId ? ` <button type="button" class="btn btn-sm" data-reprint="${esc(m.saleId)}">Reimprimir</button>` : ''}</td>
          </tr>`;
        }).join('')
      : '<tr><td colspan="6" class="empty">No hay movimientos.</td></tr>';
    // Hay más para mostrar si quedan filas en memoria o si la consulta llegó al límite.
    moreEl.hidden = !(shown < filtered.length || all.length >= limit);
  }

  typesEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-type]');
    if (!b) return;
    lastType = b.dataset.type;
    shown = 0;
    apply();
  });
  main.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action="more"]')) {
      if (shown < filtered.length) { shown = Math.min(filtered.length, shown + LIST_PAGE); paint(); }
      else if (all.length >= limit) { limit += FETCH_STEP; shown += LIST_PAGE; await load(); }
      return;
    }
    const rp = e.target.closest('[data-reprint]');
    if (rp) {
      const sale = await loadSale(rp.dataset.reprint);
      if (!sale) { toast('No se encontró la venta', { type: 'error' }); return; }
      await printSale(sale, 'Comprobante reimpreso');
      return;
    }
    const tr = e.target.closest('tr[data-href]');
    if (tr) ctx.navigate(tr.dataset.href);
  });

  await load();
}
