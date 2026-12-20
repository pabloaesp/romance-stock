// Reporte de stock: resumen, búsqueda, filtro "solo stock bajo", imprimir.
import { isLowStock } from '../../logic.js';
import { listProducts, getStockMap } from '../../db.js';
import { buildStockReport } from '../../escpos.js';
import { esc, fold, initialShown, LIST_PAGE } from '../dom.js';
import { getPaperWidth } from '../state.js';
import { printBytes } from '../print.js';
import { scannerOffHtml } from '../scanner-codes.js';

let lastQuery = '';
let lastLowOnly = false;

export async function render(main, ctx) {
  const [products, stockMap] = await Promise.all([listProducts(), getStockMap()]);
  if (!ctx.isActive()) return;

  const rows = products.map((p) => {
    const stock = stockMap.get(p.id) || 0;
    return { p, stock, low: isLowStock(p, stock), hay: fold([p.name, p.barcode, p.category, p.size, p.color].join(' ')) };
  });
  const totalUnits = rows.reduce((s, r) => s + r.stock, 0);
  const lowCount = rows.filter((r) => r.low).length;

  main.innerHTML = `
    <section class="screen">
      <header class="screen-head">
        <h1>Stock</h1>
        ${scannerOffHtml()}
        <button type="button" class="btn btn-primary btn-lg" data-action="print">Imprimir reporte</button>
      </header>
      <div class="stats">
        <div class="card stat"><div class="stat-value">${esc(rows.length)}</div><div class="stat-label">Prendas</div></div>
        <div class="card stat"><div class="stat-value">${esc(totalUnits)}</div><div class="stat-label">Unidades en stock</div></div>
        <div class="card stat ${lowCount ? 'danger' : ''}"><div class="stat-value">${esc(lowCount)}</div><div class="stat-label">Con stock bajo</div></div>
      </div>
      <div class="toolbar">
        <input type="search" id="q" class="input input-lg" placeholder="Buscar" aria-label="Buscar en stock" autocomplete="off" spellcheck="false">
        <label class="toggle"><input type="checkbox" id="low-only"> Solo stock bajo</label>
        <span class="muted" id="count"></span>
      </div>
      <div class="card card-flush">
        <table class="table">
          <thead><tr><th>Prenda</th><th>Talle</th><th>Color</th><th>Código</th><th class="num">Mínimo</th><th class="num">Stock</th></tr></thead>
          <tbody id="rows"></tbody>
        </table>
        <div class="more-row" id="more" hidden><button type="button" class="btn" data-action="more">Mostrar más</button></div>
      </div>
    </section>`;

  const q = main.querySelector('#q');
  const lowOnly = main.querySelector('#low-only');
  const tbody = main.querySelector('#rows');
  const moreEl = main.querySelector('#more');
  const countEl = main.querySelector('#count');
  let filtered = rows;
  let shown = 0;

  function apply() {
    const terms = fold(q.value).split(/\s+/).filter(Boolean);
    filtered = rows.filter((r) => (!lowOnly.checked || r.low) && terms.every((t) => r.hay.includes(t)));
    shown = initialShown(filtered.length);
    paint();
  }
  function paint() {
    tbody.innerHTML = filtered.length
      ? filtered.slice(0, shown).map(({ p, stock, low }) => `
          <tr data-href="#/product/${esc(encodeURIComponent(p.id))}">
            <td><strong>${esc(p.name)}</strong>${p.category ? `<span class="sub">${esc(p.category)}</span>` : ''}</td>
            <td>${esc(p.size)}</td><td>${esc(p.color)}</td>
            <td class="mono small">${esc(p.barcode)}</td>
            <td class="num">${esc(p.minStock)}</td>
            <td class="num"><span class="stock-num ${low ? 'low' : ''}">${esc(stock)}</span>${low ? ' <span class="badge badge-low">Bajo</span>' : ''}</td>
          </tr>`).join('')
      : `<tr><td colspan="6" class="empty">${lowOnly.checked ? 'No hay prendas con stock bajo.' : 'No hay prendas que coincidan.'}</td></tr>`;
    moreEl.hidden = shown >= filtered.length;
    countEl.textContent = `${filtered.length} de ${rows.length}`;
  }

  let t = 0;
  q.addEventListener('input', () => { lastQuery = q.value; clearTimeout(t); t = setTimeout(apply, 80); });
  lowOnly.addEventListener('change', () => { lastLowOnly = lowOnly.checked; apply(); });
  main.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (btn && btn.dataset.action === 'more') { shown = Math.min(filtered.length, shown + LIST_PAGE); paint(); return; }
    if (btn && btn.dataset.action === 'print') {
      const reportRows = filtered.map(({ p, stock, low }) => ({ name: p.name, size: p.size, color: p.color, stock, low }));
      if (!reportRows.length) return;
      printBytes(() => buildStockReport({ rows: reportRows, paperWidth: getPaperWidth(), date: new Date() }), 'Reporte enviado a la impresora');
      return;
    }
    const tr = e.target.closest('tr[data-href]');
    if (tr) ctx.navigate(tr.dataset.href);
  });

  q.value = lastQuery;
  lowOnly.checked = lastLowOnly;
  apply();
  return () => clearTimeout(t);
}
