// Alta / edición de prenda.
import { normalizeBarcode, validateBarcode, validateProduct } from '../../logic.js';
import { getProduct, listProducts, saveProduct, addMovement } from '../../db.js';
import { esc, toast, feedback, parseIntInput } from '../dom.js';
import { scannerOffHtml } from '../scanner-codes.js';

const FIELDS = ['barcode', 'name', 'category', 'size', 'color', 'price', 'cost', 'minStock', 'initialStock'];

export async function render(main, ctx) {
  const isNew = ctx.params.mode === 'new';
  const [existing, all] = await Promise.all([
    isNew ? Promise.resolve(null) : getProduct(ctx.params.id),
    listProducts()
  ]);
  if (!ctx.isActive()) return;
  if (!isNew && (!existing || existing.deleted)) {
    main.innerHTML = `<section class="screen"><div class="card empty"><p>No se encontró el producto.</p>
      <a class="btn btn-primary" href="#/products">Ir a Productos</a></div></section>`;
    return;
  }

  const prefill = isNew ? normalizeBarcode(ctx.query.get('barcode') || '') : '';
  const p = existing || { barcode: prefill, name: '', category: '', size: '', color: '', price: '', cost: '', minStock: 1 };
  const categories = [...new Set(all.map((x) => x.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const cancelHref = isNew ? '#/products' : `#/product/${encodeURIComponent(existing.id)}`;

  const field = (name, label, value, { attrs = '', cls = '', hint = '', prefix = '' } = {}) => `
    <label class="field ${cls}">
      <span class="label">${esc(label)}</span>
      ${prefix ? `<span class="input-prefix"><span>${esc(prefix)}</span>` : ''}
      <input class="input input-lg" name="${name}" id="f-${name}" value="${esc(value ?? '')}" autocomplete="off" ${attrs}>
      ${prefix ? '</span>' : ''}
      ${hint ? `<span class="field-hint">${esc(hint)}</span>` : ''}
      <span class="field-error" data-err="${name}"></span>
    </label>`;

  main.innerHTML = `
    <section class="screen">
      <header class="screen-head">
        <h1>${isNew ? 'Nueva prenda' : 'Editar prenda'}</h1>
        ${scannerOffHtml()}
      </header>
      <form class="card form-grid" id="pf" novalidate autocomplete="off">
        <div class="form-error" id="form-error" role="alert" hidden></div>
        <div class="warn-box" id="form-warn" hidden></div>
        ${field('barcode', 'Código de barras *', p.barcode, { attrs: 'data-scan="true" type="text" spellcheck="false" required', hint: 'Escaneá o escribí el código' })}
        ${field('name', 'Nombre *', p.name, { cls: 'span-2', attrs: 'type="text" required maxlength="120"' })}
        ${field('category', 'Categoría', p.category, { attrs: 'type="text" list="cat-list" maxlength="60"' })}
        ${field('size', 'Talle', p.size, { attrs: 'type="text" maxlength="20"' })}
        ${field('color', 'Color', p.color, { attrs: 'type="text" maxlength="40"' })}
        ${field('price', 'Precio de venta', p.price, { attrs: 'type="text" inputmode="numeric"', prefix: '$' })}
        ${field('cost', 'Costo', p.cost, { attrs: 'type="text" inputmode="numeric"', prefix: '$' })}
        ${field('minStock', 'Stock mínimo', p.minStock, { attrs: 'type="text" inputmode="numeric"', hint: 'Avisa “stock bajo” al llegar a este número' })}
        ${isNew ? field('initialStock', 'Stock inicial (opcional)', '', { attrs: 'type="text" inputmode="numeric" placeholder="0"', hint: 'Registra un ingreso inicial' }) : ''}
        <datalist id="cat-list">${categories.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>
        <div class="form-actions">
          <a class="btn btn-ghost btn-lg" href="${esc(cancelHref)}">Cancelar</a>
          <button type="submit" class="btn btn-primary btn-xl">Guardar</button>
        </div>
      </form>
    </section>`;

  const form = main.querySelector('#pf');
  const errBox = main.querySelector('#form-error');
  const warnBox = main.querySelector('#form-warn');
  const submitBtn = form.querySelector('button[type="submit"]');
  const el = (name) => form.elements[name];

  function clearErrors() {
    errBox.hidden = true;
    form.querySelectorAll('[data-err]').forEach((s) => { s.textContent = ''; });
    form.querySelectorAll('.input.invalid').forEach((i) => i.classList.remove('invalid'));
  }
  function showErrors(errors) {
    let first = null;
    for (const [k, msg] of Object.entries(errors)) {
      const span = form.querySelector(`[data-err="${k}"]`);
      const input = el(k);
      if (span) span.textContent = msg;
      if (input) { input.classList.add('invalid'); if (!first) first = input; }
    }
    const unknown = Object.entries(errors).filter(([k]) => !FIELDS.includes(k));
    if (unknown.length) { errBox.textContent = unknown.map(([, m]) => m).join(' · '); errBox.hidden = false; }
    if (first) first.focus();
  }
  function checkBarcodeWarning() {
    const v = validateBarcode(normalizeBarcode(el('barcode').value));
    warnBox.hidden = !(v.ok && v.warning);
    warnBox.textContent = v.warning ? 'Ojo: el dígito verificador del código no coincide (EAN/UPC). Revisá que esté bien leído.' : '';
  }
  el('barcode').addEventListener('change', checkBarcodeWarning);

  // Un escaneo en esta pantalla completa el código (no navega).
  ctx.setScanHandler(async (code, found) => {
    el('barcode').value = code;
    checkBarcodeWarning();
    if (found && (!existing || found.id !== existing.id)) {
      feedback('warn');
      toast(`Ese código ya es de “${found.name}”`, {
        type: 'warn',
        action: { label: 'Ver', onClick: () => ctx.navigate(`#/product/${encodeURIComponent(found.id)}`) }
      });
    } else {
      feedback('ok');
      if (!el('name').value.trim()) el('name').focus();
    }
    return true;
  });

  const intOr = (raw, def) => { const n = parseIntInput(raw); return n === null ? def : n; };

  let saving = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return;
    clearErrors();
    const data = {
      ...(existing || { deleted: false }),
      barcode: normalizeBarcode(el('barcode').value),
      name: el('name').value.trim(),
      category: el('category').value.trim(),
      size: el('size').value.trim(),
      color: el('color').value.trim(),
      price: intOr(el('price').value, 0),
      cost: intOr(el('cost').value, 0),
      minStock: intOr(el('minStock').value, 1)
    };
    const errors = {};
    const bv = validateBarcode(data.barcode);
    if (!bv.ok) errors.barcode = bv.error || 'Código inválido';
    const pv = validateProduct(data);
    if (!pv.ok) Object.assign(errors, pv.errors || {}, errors);
    for (const k of ['price', 'cost', 'minStock']) {
      if (Number.isNaN(data[k])) errors[k] = 'Ingresá un número entero';
      else if (data[k] < 0) errors[k] = 'No puede ser negativo';
    }
    let initial = 0;
    if (isNew) {
      const n = intOr(el('initialStock').value, 0);
      if (Number.isNaN(n) || n < 0) errors.initialStock = 'Ingresá un número entero, 0 o más';
      else initial = n;
    }
    if (Object.keys(errors).length) {
      showErrors(errors);
      feedback('error');
      return;
    }

    saving = true;
    submitBtn.disabled = true;
    try {
      const saved = await saveProduct(data);
      if (initial > 0) {
        await addMovement({
          productId: saved.id, type: 'in', qty: initial, unitPrice: saved.cost || 0,
          saleId: null, note: 'Stock inicial', timestamp: Date.now()
        });
      }
      toast(isNew ? 'Prenda registrada' : 'Cambios guardados', { type: 'ok' });
      ctx.navigate(`#/product/${encodeURIComponent(saved.id)}`, { replace: true });
    } catch (err) {
      errBox.textContent = (err && err.message) || 'No se pudo guardar';
      errBox.hidden = false;
      feedback('error');
      errBox.scrollIntoView({ block: 'nearest' });
    } finally {
      saving = false;
      submitBtn.disabled = false;
    }
  });

  checkBarcodeWarning();
  // Con código precargado, el foco va al nombre. Sin código no se enfoca nada:
  // así no se abre el teclado en pantalla y se puede escanear directamente.
  if (isNew && prefill) el('name').focus();
}
