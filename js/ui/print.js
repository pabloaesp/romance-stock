// Impresión con reconexión automática y alternativa de conectar / ir a Ajustes.
import { isSupported, connect, reconnect, isConnected, print } from '../printer.js';
import { modal, toast } from './dom.js';

/** Asegura conexión con la impresora. Devuelve true si quedó conectada. */
export async function ensurePrinter() {
  if (!isSupported()) {
    toast('Este navegador no soporta Bluetooth. Usá Chrome en Android.', { type: 'error' });
    return false;
  }
  if (isConnected()) return true;
  try { await reconnect(); } catch { /* sigue abajo */ }
  if (isConnected()) return true;

  const choice = await modal({
    title: 'Impresora no conectada',
    body: '<p>No se pudo reconectar automáticamente con la impresora. Verificá que esté encendida y cerca.</p>',
    actions: [
      { label: 'Cancelar', value: null, kind: 'ghost' },
      { label: 'Ir a Ajustes', value: 'settings' },
      { label: 'Conectar', value: 'connect', kind: 'primary' }
    ]
  });
  if (choice === 'settings') { location.hash = '#/settings'; return false; }
  if (choice !== 'connect') return false;
  try {
    await connect();
  } catch (e) {
    toast(`No se pudo conectar: ${(e && e.message) || 'error desconocido'}`, { type: 'error' });
    return false;
  }
  return isConnected();
}

/** getBytes: () => Uint8Array (se genera recién cuando hay impresora). */
export async function printBytes(getBytes, okMessage = 'Enviado a la impresora') {
  if (!(await ensurePrinter())) return false;
  try {
    toast('Imprimiendo…');
    await print(getBytes());
    toast(okMessage, { type: 'ok' });
    return true;
  } catch (e) {
    toast(`Error al imprimir: ${(e && e.message) || 'error desconocido'}`, { type: 'error' });
    return false;
  }
}
