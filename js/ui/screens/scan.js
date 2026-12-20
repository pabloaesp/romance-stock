// Inicio: "Escaneá un producto" + código manual + últimos escaneos.
import { esc, fmtTime } from '../dom.js';
import { getRecentScans } from '../state.js';
import { getProductByBarcode } from '../../db.js';

export async function render(main, ctx) {
  main.innerHTML = `
    <section class="screen">
      <div class="card scan-hero">
        <svg class="ico-hero" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10.5 8v8M14 8v8M17 8v8"/></svg>
        <h1 class="scan-title">Escaneá un producto</h1>
        <p class="muted">Usá el lector en cualquier pantalla, o ingresá el código a mano.</p>
        <form class="scan-manual" id="manual-form" autocomplete="off">
          <input id="manual-code" class="input input-xl mono" data-scan="true" type="text" inputmode="text"
            enterkeyhint="search" placeholder="Código de barras" aria-label="Código de barras" autocomplete="off" spellcheck="false">
          <button class="btn btn-primary btn-xl" type="submit">Buscar</button>
        </form>
      </div>
      <div class="card">
        <h2>Últimos escaneos</h2>
        <ul class="recent-list" id="recent"></ul>
      </div>
    </section>`;

  const form = main.querySelector('#manual-form');
  const input = main.querySelector('#manual-code');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const value = input.value;
    if (!value.trim()) { input.focus(); return; }
    input.value = '';
    input.blur();
    ctx.scan(value, { terminator: 'manual', durationMs: 0 });
  });

  const list = main.querySelector('#recent');
  // El historial guarda una foto del momento del escaneo; se vuelve a consultar la base
  // para reflejar prendas registradas, renombradas o eliminadas después.
  const recent = await Promise.all(getRecentScans().map(async (r) => {
    try {
      const p = await getProductByBarcode(r.code);
      return { ...r, productId: p ? p.id : null, name: p ? p.name : null };
    } catch { return r; }
  }));
  list.innerHTML = recent.length
    ? recent.map((r) => `
        <li data-code="${esc(r.code)}" data-id="${esc(r.productId || '')}">
          <span class="mono">${esc(r.code)}</span>
          ${r.productId ? `<strong>${esc(r.name)}</strong>` : '<span class="badge badge-warn">No registrado</span>'}
          <span class="when">${esc(fmtTime(r.at))}</span>
        </li>`).join('')
    : '<li class="muted" style="cursor:default">Todavía no escaneaste nada en esta sesión.</li>';

  list.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-code]');
    if (!li) return;
    if (li.dataset.id) ctx.navigate(`#/product/${encodeURIComponent(li.dataset.id)}`);
    else ctx.navigate(`#/product/new?barcode=${encodeURIComponent(li.dataset.code)}`);
  });
}
