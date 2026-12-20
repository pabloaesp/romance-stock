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

/** Tarjeta de Ajustes: solo el código "Apagar escáner", en tamaño grande. */
export function scannerCodesCardHtml() {
  const c = SCANNER_CODES.shutdown;
  return `
    <div class="card">
      <h2>Apagar escáner</h2>
      <p class="muted">Escaneá este código para apagar el escáner y usar el teclado de la tablet. Si no lo lee, subí el brillo.</p>
      <figure class="scancode">
        ${code128Svg(c.text, { module: 3, height: 72, title: c.label })}
      </figure>
    </div>`;
}
