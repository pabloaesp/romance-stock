// Códigos de configuración del escáner (tarjeta "Wireless barcode scanner V3.1").
// Decodificados de la tarjeta física: Code 128.
import { code128Svg } from '../code128.js';

export const SCANNER_CODES = {
  shutdown: { text: '%%SpecCode38', label: 'Apagar escáner' },
  keyboard: { text: '%%SpecCode1A', label: 'Mostrar/ocultar teclado' },
  battery: { text: '%%SpecCode15', label: 'Nivel de batería' },
  hid: { text: '%%SpecCodeAA', label: 'Modo Bluetooth HID' }
};

/** Bloque compacto para el margen derecho de un título: código "Apagar escáner". */
export function scannerOffHtml() {
  const c = SCANNER_CODES.shutdown;
  return `
    <figure class="scancode scancode-inline" title="Escaneá este código para apagar el escáner y poder escribir">
      ${code128Svg(c.text, { module: 3, height: 60, title: c.label })}
      <figcaption>Apagar escáner</figcaption>
    </figure>`;
}

/** Tarjeta con todos los códigos útiles (pantalla Ajustes). */
export function scannerCodesCardHtml() {
  const item = (key, hint) => {
    const c = SCANNER_CODES[key];
    return `
      <figure class="scancode">
        ${code128Svg(c.text, { module: 3, height: 72, title: c.label })}
        <figcaption><strong>${c.label}</strong>${hint ? `<span class="muted"> · ${hint}</span>` : ''}</figcaption>
      </figure>`;
  };
  return `
    <div class="card card-wide">
      <h2>Códigos del escáner</h2>
      <p class="muted">Apuntá el escáner a la pantalla. Subí el brillo si no lo lee.</p>
      <div class="scancode-grid">
        ${item('shutdown', 'para usar el teclado de la tablet')}
        ${item('keyboard', 'pensado para iOS; probá si en Android muestra el teclado sin apagar el escáner')}
        ${item('battery')}
        ${item('hid', 'modo teclado, el que usa la app')}
      </div>
    </div>`;
}
