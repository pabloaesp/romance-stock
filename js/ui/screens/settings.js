// Ajustes: impresora, ancho de papel, diagnóstico de escáner, respaldo JSON, versión.
import { isSupported, connect, reconnect, isConnected, print } from '../../printer.js';
import { buildTestPage } from '../../escpos.js';
import { onRawKey } from '../../scanner.js';
import { exportAll, importAll } from '../../db.js';
import { esc, toast, confirmModal, feedback, fmtDate, fmtTime } from '../dom.js';
import { scannerCodesCardHtml } from '../scanner-codes.js';
import {
  APP_VERSION, getPrinterStatus, onPrinterStatus, getPaperWidth, setPaperWidth,
  getLastScan, onLastScan, setCart
} from '../state.js';

const KEYLOG_MAX = 40;

export async function render(main, ctx) {
  const supported = (() => { try { return isSupported(); } catch { return false; } })();
  const pw = getPaperWidth();

  main.innerHTML = `
    <section class="screen">
      <header class="screen-head"><h1>Ajustes</h1></header>
      <div class="settings-grid">
        ${scannerCodesCardHtml()}
        <div class="card">
          <h2>Impresora</h2>
          ${supported ? '' : '<div class="error-box" style="margin-bottom:12px">Este navegador no soporta Web Bluetooth. Usá Chrome en Android.</div>'}
          <div class="status-line"><span class="dot" id="p-dot"></span><span id="p-text"></span></div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" data-action="connect" ${supported ? '' : 'disabled'}>Conectar impresora</button>
            <button type="button" class="btn" data-action="reconnect" ${supported ? '' : 'disabled'}>Reconectar</button>
            <button type="button" class="btn" data-action="test" ${supported ? '' : 'disabled'}>Página de prueba</button>
          </div>
          <div class="settings-section">
            <div class="field"><span class="label">Ancho de papel</span>
              <div class="segmented" role="radiogroup" id="paper">
                <label><input type="radio" name="paper" value="58" ${pw === 58 ? 'checked' : ''}><span>58 mm</span></label>
                <label><input type="radio" name="paper" value="80" ${pw === 80 ? 'checked' : ''}><span>80 mm</span></label>
              </div>
            </div>
          </div>
        </div>

        <div class="card">
          <h2>Respaldo</h2>
          <p class="muted">Los datos quedan solo en esta tablet. Exportá un respaldo seguido y guardalo en otro lado.</p>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" data-action="export">Exportar respaldo (JSON)</button>
            <button type="button" class="btn" data-action="import">Importar respaldo…</button>
            <input type="file" id="import-file" accept="application/json,.json" hidden>
          </div>
          <div class="settings-section">
            <h2>Acerca de</h2>
            <dl class="kv"><dt>Aplicación</dt><dd>Romance Stock</dd><dt>Versión</dt><dd>${esc(APP_VERSION)}</dd></dl>
          </div>
        </div>

        <div class="card" style="grid-column:1 / -1">
          <h2>Diagnóstico del escáner</h2>
          <p class="muted">Mientras estés en esta pantalla, los escaneos se muestran acá y no abren fichas.</p>
          <dl class="kv" id="last-scan"></dl>
          <div class="btn-row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong>Teclas recibidas</strong>
            <button type="button" class="btn" data-action="clear-log">Limpiar</button>
          </div>
          <div class="keylog">
            <table class="table"><thead><tr><th>Tecla</th><th>Código</th><th class="num">Gap (ms)</th></tr></thead>
            <tbody id="keylog"><tr><td colspan="3" class="muted">Escaneá algo para ver las teclas.</td></tr></tbody></table>
          </div>
        </div>
      </div>
    </section>`;

  // ---- Impresora
  const pDot = main.querySelector('#p-dot');
  const pText = main.querySelector('#p-text');
  const paintPrinter = (s) => {
    pDot.classList.toggle('on', s.connected);
    pText.textContent = s.connected ? `Conectada: ${s.name || 'impresora'}` : 'Sin impresora conectada';
  };
  paintPrinter(getPrinterStatus());
  const unsubPrinter = onPrinterStatus(paintPrinter);

  main.querySelector('#paper').addEventListener('change', (e) => {
    if (e.target.name === 'paper') {
      setPaperWidth(e.target.value);
      toast(`Ancho de papel: ${getPaperWidth()} mm`, { type: 'ok' });
    }
  });

  // ---- Escáner
  const lastEl = main.querySelector('#last-scan');
  const paintLast = (s) => {
    if (!s) { lastEl.innerHTML = '<dt>Último escaneo</dt><dd class="muted">—</dd>'; return; }
    lastEl.innerHTML = `
      <dt>Último escaneo</dt><dd class="mono">${esc(s.code)}</dd>
      <dt>Largo</dt><dd>${esc(s.code.length)} caracteres</dd>
      <dt>Terminador</dt><dd>${esc(s.terminator)}</dd>
      <dt>Duración</dt><dd>${s.durationMs == null ? '—' : esc(Math.round(s.durationMs)) + ' ms'}</dd>
      <dt>Validación</dt><dd>${s.ok ? (s.warning ? 'OK (checksum no coincide)' : 'OK') : esc(s.error || 'inválido')}</dd>
      <dt>Hora</dt><dd>${esc(fmtTime(s.at))}</dd>`;
  };
  paintLast(getLastScan());
  const unsubScan = onLastScan(paintLast);

  const keylogEl = main.querySelector('#keylog');
  let keys = [];
  let raf = 0;
  const paintKeys = () => {
    raf = 0;
    keylogEl.innerHTML = keys.length
      ? keys.map((k) => `<tr><td class="mono">${esc(k.key === ' ' ? '␠' : k.key)}</td><td class="mono">${esc(k.code)}</td><td class="num">${k.gapMs == null ? '' : esc(Math.round(k.gapMs))}</td></tr>`).join('')
      : '<tr><td colspan="3" class="muted">Escaneá algo para ver las teclas.</td></tr>';
  };
  let unsubKeys = () => {};
  try {
    const u = onRawKey((k) => {
      keys = [k, ...keys].slice(0, KEYLOG_MAX);
      if (!raf) raf = requestAnimationFrame(paintKeys);
    });
    if (typeof u === 'function') unsubKeys = u;
  } catch (e) { console.error(e); }

  ctx.setScanHandler(async () => { feedback('ok'); return true; });

  // ---- Respaldo
  const fileInput = main.querySelector('#import-file');
  async function doExport() {
    try {
      const data = await exportAll();
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const a = document.createElement('a');
      a.href = url;
      a.download = `romance-stock-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast(`Respaldo exportado: ${data.products.length} prendas, ${data.movements.length} movimientos`, { type: 'ok' });
    } catch (e) {
      toast(`No se pudo exportar: ${(e && e.message) || e}`, { type: 'error' });
    }
  }
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      toast('El archivo no es un JSON válido', { type: 'error' });
      return;
    }
    if (!data || !Array.isArray(data.products) || !Array.isArray(data.movements)) {
      toast('El archivo no parece un respaldo de Romance Stock', { type: 'error' });
      return;
    }
    const when = data.exportedAt ? ` del ${fmtDate(data.exportedAt)}` : '';
    const ok = await confirmModal({
      title: 'Importar respaldo',
      message: `Se van a REEMPLAZAR todos los datos actuales por los del respaldo${when} (${data.products.length} prendas, ${data.movements.length} movimientos). No se puede deshacer. Te conviene exportar un respaldo antes.`,
      confirmLabel: 'Reemplazar datos',
      danger: true
    });
    if (!ok) return;
    try {
      await importAll(data);
      setCart([]);
      toast('Respaldo importado', { type: 'ok' });
    } catch (e) {
      toast(`No se pudo importar: ${(e && e.message) || e}`, { type: 'error' });
    }
  });

  // ---- Acciones
  main.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.action;
    if (action === 'connect') {
      try {
        const r = await connect();
        toast(`Impresora conectada${r && r.name ? ': ' + r.name : ''}`, { type: 'ok' });
      } catch (err) {
        if (err && err.name === 'NotFoundError') return; // el usuario canceló el diálogo
        toast(`No se pudo conectar: ${(err && err.message) || err}`, { type: 'error' });
      }
    } else if (action === 'reconnect') {
      try {
        await reconnect();
        if (isConnected()) toast('Impresora reconectada', { type: 'ok' });
        else toast('No se encontró la impresora anterior. Usá “Conectar impresora”.', { type: 'warn' });
      } catch (err) {
        toast(`No se pudo reconectar: ${(err && err.message) || err}`, { type: 'error' });
      }
    } else if (action === 'test') {
      if (!isConnected()) { toast('Primero conectá la impresora', { type: 'warn' }); return; }
      try {
        await print(buildTestPage(getPaperWidth()));
        toast('Página de prueba enviada', { type: 'ok' });
      } catch (err) {
        toast(`Error al imprimir: ${(err && err.message) || err}`, { type: 'error' });
      }
    } else if (action === 'export') doExport();
    else if (action === 'import') fileInput.click();
    else if (action === 'clear-log') { keys = []; paintKeys(); }
  });

  return () => {
    unsubPrinter();
    unsubScan();
    unsubKeys();
    if (raf) cancelAnimationFrame(raf);
  };
}
