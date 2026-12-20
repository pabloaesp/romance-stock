// Productos: listado con búsqueda instantánea + "Nueva prenda".
import { formatMoney, isLowStock } from '../../logic.js';
import { listProducts, getStockMap } from '../../db.js';
import { esc, fold, initialShown, LIST_PAGE } from '../dom.js';
import { scannerOffHtml } from '../scanner-codes.js';

let lastQuery = '';

export async function render(main, ctx) {
  const [products, stockMap] = await Promise.all([listProducts(), getStockMap()]);
  if (!ctx.isActive()) return;

  const rows = products.map((p) => ({
    p,
    stock: stockMap.get(p.id) || 0,
    hay: fold([p.name, p.barcode, p.category, p.size, p.color].join(' '))
  }));

  main.innerHTML = `
    <section class="screen">
      <header class="screen-head">
        <h1>Productos</h1>
        ${scannerOffHtml()}
        <a class="btn btn-primary btn-lg" href="#/product/new">+ Nueva prenda</a>
      </header>
      <div class="toolbar">
        <input type="search" id="q" class="input input-lg" placeholder="Buscar por nombre, código, categoría, talle o color"
          aria-label="Buscar productos" autocomplete="off" spellcheck="false">
        <span class="muted" id="count"></span>
      </div>
      <div class="card card-flush">
        <table class="table">
          <thead><tr><th>Prenda</th><th>Talle</th><th>Color</th><th>Categoría</th><th class="num">Precio</th><th class="num">Stock</th></tr></thead>
          <tbody id="rows"></tbody>
        </table>
        <div class="more-row" id="more" hidden><button type="button" class="btn" data-action="more">Mostrar más</button></div>
      </div>
    </section>`;

  const q = main.querySelector('#q');
  const tbody = main.querySelector('#rows');
  const moreEl = main.querySelector('#more');
  const countEl = main.querySelector('#count');
  let filtered = rows;
  let shown = 0;

  function rowHtml({ p, stock }) {
    const low = isLowStock(p, stock);
    return `<tr data-href="#/product/${esc(encodeURIComponent(p.id))}">
      <td><strong>${esc(p.name)}</strong><span class="sub mono">${esc(p.barcode)}</span></td>
      <td>${esc(p.size)}</td><td>${esc(p.color)}</td><td>${esc(p.category)}</td>
      <td class="num">${esc(formatMoney(p.price))}</td>
      <td class="num"><span class="stock-num ${low ? 'low' : ''}">${esc(stock)}</span>${low ? ' <span class="badge badge-low">Bajo</span>' : ''}</td>
    </tr>`;
  }

  function apply() {
    const terms = fold(q.value).split(/\s+/).filter(Boolean);
    filtered = terms.length ? rows.filter((r) => terms.every((t) => r.hay.includes(t))) : rows;
    shown = initialShown(filtered.length);
    paint();
  }
  function paint() {
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty">${rows.length ? 'No hay productos que coincidan.' : 'Todavía no hay productos. Escaneá uno o tocá “Nueva prenda”.'}</td></tr>`;
    } else {
      tbody.innerHTML = filtered.slice(0, shown).map(rowHtml).join('');
    }
    moreEl.hidden = shown >= filtered.length;
    countEl.textContent = `${filtered.length} de ${rows.length}`;
  }

  let t = 0;
  q.addEventListener('input', () => {
    lastQuery = q.value;
    clearTimeout(t);
    t = setTimeout(apply, 80);
  });
  main.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="more"]')) {
      shown = Math.min(filtered.length, shown + LIST_PAGE);
      paint();
      return;
    }
    const tr = e.target.closest('tr[data-href]');
    if (tr) ctx.navigate(tr.dataset.href);
  });

  q.value = lastQuery;
  apply();
  return () => clearTimeout(t);
}
