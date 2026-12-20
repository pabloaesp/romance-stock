# Romance Stock — Spec MVP v0.1 (PWA)

Decisión: PWA sin build step (HTML + ES modules + IndexedDB), publicada en GitHub Pages.
Tablet: Samsung Galaxy Tab A8 (SM-X200), Chrome Android, landscape. Debe ser liviana.
Requisitos originales completos: `docs/Prompt-App-Stock-Romance.md` (lo de seguridad avanzada / Kotlin queda para versiones posteriores).

## Alcance v0.1
- Escanear (escáner BT en modo HID/teclado) → si existe: ficha; si no: alta rápida con el código precargado.
- CRUD de prendas (soft delete). Cada variante (talle/color) es un registro con su propio código de barras.
- Movimientos (ledger append-only): ingreso, venta, ajuste. Stock = suma de movimientos.
- Venta: escanear → carrito → confirmar → registra movimientos de venta (qty negativa) → opción imprimir.
- Impresión de comprobante por Web Bluetooth (BLE) en ESC/POS — Urovo K329, papel 58 u 80 mm.
- Reporte de stock: listado + stock bajo (stock <= minStock).
- Ajustes: conectar impresora, diagnóstico de escáner, exportar/importar respaldo JSON.
- Moneda: UYU, formato `$ 1.234` (es-UY, sin decimales).
- Sin permisos de red más allá de servir la app; datos solo en la tablet.

## Estructura de archivos
```
index.html              shell de la app (UI agent)
manifest.webmanifest    PWA (UI agent)
sw.js                   service worker cache-first (UI agent)
css/app.css             tema Romance con tokens CSS (UI agent)
icons/                  icon-192.png, icon-512.png (UI agent; pueden ser SVG→PNG generados por script)
js/app.js               router + pantallas (UI agent)
js/db.js                IndexedDB (DATA agent)
js/logic.js             lógica pura (DATA agent)
js/escpos.js            generación de bytes ESC/POS, pura (HW agent)
js/printer.js           Web Bluetooth (HW agent)
js/scanner.js           captura de escáner HID (HW agent)
tests/*.test.mjs        node --test (cada agente sus tests)
package.json            "test": "node --test tests/"  (sin dependencias)
```
Todos los módulos son ES modules (`export`), sin dependencias externas, sin bundler.
Los módulos puros (`logic.js`, `escpos.js`) NO deben tocar `window`, `document` ni `indexedDB`, para poder testearlos en Node.

## Contratos

### Modelo
```js
Product = {
  id: string,            // crypto.randomUUID()
  barcode: string,       // único entre productos no borrados
  name: string,
  category: string,      // '' permitido
  size: string,          // talle, '' permitido
  color: string,         // '' permitido
  price: number,         // precio venta UYU, entero >= 0
  cost: number,          // costo UYU, entero >= 0
  minStock: number,      // entero >= 0, default 1
  deleted: boolean,
  createdAt: number,     // Date.now()
  updatedAt: number
}
Movement = {
  id: number,            // autoIncrement
  productId: string,
  type: 'in' | 'sale' | 'adjust',
  qty: number,           // entero != 0; 'in' > 0, 'sale' < 0, 'adjust' cualquier signo
  unitPrice: number,     // para 'sale' el precio cobrado; otros: 0 o costo
  saleId: string | null, // agrupa líneas de una venta
  note: string,
  timestamp: number
}
```

### js/logic.js (puro)
```js
export function normalizeBarcode(raw)          // trim, quita caracteres de control/no imprimibles; devuelve string
export function validateBarcode(code)          // {ok:boolean, error?:string} — 3..64 chars, solo [A-Za-z0-9\-._/ ]; si son 8/12/13 dígitos valida checksum EAN-8/UPC-A/EAN-13 pero solo como warning: {ok:true, warning:'checksum'}
export function computeStock(movements)        // Map<productId, number>
export function validateProduct(p)             // {ok, errors:{campo:mensaje}}
export function isLowStock(product, stock)     // stock <= product.minStock
export function formatMoney(n)                 // '$ 1.234'
export function cartAdd(cart, product, qty=1)  // cart = [{productId, name, size, color, barcode, unitPrice, qty}] → nuevo array (inmutable); suma qty si ya está
export function cartSetQty(cart, productId, qty) // qty<=0 elimina
export function cartTotal(cart)                // number
export function saleMovements(cart, saleId, timestamp) // Movement[] sin id, type 'sale', qty negativa
```

### js/db.js (IndexedDB, DB 'romance-stock', version 1)
Stores: `products` (keyPath 'id', index 'barcode' no-unique), `movements` (keyPath 'id' autoIncrement, index 'productId', index 'timestamp').
```js
export async function openDb()
export async function getProductByBarcode(barcode)   // ignora deleted; null si no hay
export async function getProduct(id)
export async function listProducts({includeDeleted=false}={})  // ordenado por name
export async function saveProduct(product)           // crea (si no id) o actualiza; valida con validateProduct y unicidad de barcode; lanza Error con message en español; devuelve product
export async function deleteProduct(id)              // soft delete
export async function addMovement(m)                 // valida signo según type; devuelve id
export async function addMovements(ms)               // en una sola transacción (venta)
export async function listMovements({productId, limit=200}={})  // más recientes primero
export async function getStockMap()                  // Map<productId, number> vía computeStock
export async function getStock(productId)
export async function exportAll()                    // {version:1, exportedAt, products, movements}
export async function importAll(data)                // reemplaza todo, en una transacción; valida forma básica
```
Para tests en Node se permite usar `fake-indexeddb` como devDependency SOLO en tests (opcional); si no, testear logic.js a fondo y db.js en navegador.

### js/escpos.js (puro)
```js
export function buildReceipt({ storeName='ROMANCE', lines, total, saleId, date, paperWidth=58, footer }) // Uint8Array
//   lines: [{name, size, color, qty, unitPrice}]
//   58mm → 32 cols, 80mm → 48 cols. Init ESC @, codepage CP858 (ESC t 19) con mapeo de á é í ó ú ñ Ñ ü ¿ ¡ °, centrado, negrita en título y total, corte/feed final.
export function buildStockReport({ rows, paperWidth=58, date })  // rows: [{name, size, color, stock, low}]
export function buildTestPage(paperWidth=58)
export function encodeText(str)   // Uint8Array en CP858; caracteres no mapeados → '?'
```

### js/printer.js (Web Bluetooth)
```js
export function isSupported()            // !!navigator.bluetooth
export async function connect()          // requestDevice con acceptAllDevices + optionalServices de impresoras BLE comunes (18f0, e7810a71-73ae-499d-8c15-faa9aef0c3f2, 49535343-fe7d-4ae5-8fa9-9fafd205e455, ff00, ffe0, ...); busca la primera característica con write/writeWithoutResponse; guarda en módulo; devuelve {name}
export async function reconnect()        // usa navigator.bluetooth.getDevices() si existe para reconectar al último sin diálogo
export function isConnected()
export function deviceName()
export async function print(bytes)       // escribe en chunks de 180 bytes (configurable), con await entre chunks
export function onStatusChange(cb)       // cb({connected, name})
```

### js/scanner.js
```js
export function startScanner({ onScan, maxGapMs = 60, minLength = 3 })
//   escucha keydown en document. Acumula chars que llegan con gap < maxGapMs; termina en Enter o Tab
//   (o timeout 120ms sin terminador si length>=minLength). Si el foco está en un <input> o <textarea>
//   que NO tenga data-scan="true", y el tipeo es lento (humano), no interfiere.
//   Si la ráfaga es de escáner, hace preventDefault y llama onScan(code, {terminator:'Enter'|'Tab'|'none', durationMs}).
//   Devuelve stop().
export function onRawKey(cb)  // para pantalla de diagnóstico: cb({key, code, gapMs}) ; devuelve unsubscribe
```

### UI (js/app.js + index.html + css)
- Landscape: nav lateral izquierda fija con botones grandes (>=56dp, íconos + texto): Escanear, Venta, Productos, Stock, Movimientos, Ajustes.
- Router por hash (`#/scan`, `#/sale`, `#/products`, `#/product/:id`, `#/product/new?barcode=`, `#/stock`, `#/movements`, `#/settings`).
- Escaneo global: en cualquier pantalla, un scan → si la pantalla actual es Venta, agrega al carrito; si no, abre la ficha o el alta. Feedback: flash verde/rojo + beep (WebAudio) + `navigator.vibrate`.
- Ficha de producto: datos, stock actual grande, botones "+ Ingreso", "− Ajuste", "Editar", "Eliminar" (confirmación con modal propio, no `confirm()`), últimos movimientos.
- Alta/edición: formulario con campos grandes; barcode precargado; también input manual con data-scan="true".
- Venta: carrito con +/−, total grande, "Confirmar venta" → movimientos → modal "¿Imprimir comprobante?".
- Stock: tabla virtualizada simple o paginada, búsqueda instantánea, filtro "solo stock bajo", botón imprimir reporte.
- Ajustes: estado impresora + Conectar + Página de prueba + ancho papel (58/80, en localStorage); diagnóstico de escáner (log de teclas con gap ms y terminador); exportar JSON (descarga) / importar JSON.
- Toasts para éxito/error. Nada de `alert/confirm/prompt`.
- Tema: tokens CSS en `:root` (`--rose-50 .. --rose-900`, `--primary`, `--ok`, `--warn`, `--danger`, `--bg`, `--surface`, `--text`), placeholder rosado accesible (AA) hasta tener los HEX de Romance.
- Escapar todo texto del usuario al insertar en el DOM (usar textContent o una función esc()).
