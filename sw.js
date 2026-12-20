/* Romance Stock — service worker (cache-first app shell). */
const VERSION = 'v0.2.3';
const CACHE = `romance-stock-${VERSION}`;

// Mantener sincronizado con los archivos reales de la app (rutas relativas al scope).
const APP_FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/logic.js',
  'js/db.js',
  'js/escpos.js',
  'js/printer.js',
  'js/scanner.js',
  'js/code128.js',
  'js/ui/dom.js',
  'js/ui/state.js',
  'js/ui/print.js',
  'js/ui/receipt.js',
  'js/ui/scanner-codes.js',
  'js/ui/screens/scan.js',
  'js/ui/screens/sale.js',
  'js/ui/screens/products.js',
  'js/ui/screens/product.js',
  'js/ui/screens/product-form.js',
  'js/ui/screens/stock.js',
  'js/ui/screens/movements.js',
  'js/ui/screens/settings.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-192.png',
  'icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(APP_FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('romance-stock-') && k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navegaciones: siempre servir el shell (la app usa rutas por hash).
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('index.html', { cacheName: CACHE })
        .then((hit) => hit || fetch(req))
        .catch(() => caches.match('index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
