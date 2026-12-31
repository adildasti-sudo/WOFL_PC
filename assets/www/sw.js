// WOFL Petty Cash Tracking — service worker
// Cache-first strategy: once installed, the app never needs the network again.
// Bump CACHE_NAME whenever any shell file changes so clients pick up the update.
const CACHE_NAME = 'wofl-petty-cash-v156';

const SHELL_FILES = [
  './admin-cashdesk.js',
  './admin-cashdesk.js?v=2',
  './desk/index.html',
  './desk/app.js',
  './desk/eos.js',
  './desk/leave.js',
  './desk/banks.js',
  './desk/sif.js',
  './desk/provision.js',
  './desk/loans.js',
  './desk/batches.js',
  './desk/sign.js',
  './lib/pdf-lib.min.js',
  './desk/plan.js',
  './desk/payroll.js',
  './desk/payroll.css',
  './desk/theme.css',
  './desk/orgchart.js',
  './desk/wages.js',
  './desk/mgmt.js',
  './desk/books.js',
  './desk/settings.js',
  './desk/config.js',
  './index.html',
  './style.css',
  './app.js',
  './items.js',
  './admin-items.js',
  './admin-cats.js',
  './admin-payments.js',
  './payments.js',
  './payslip-pdf.js',
  './payslips.js',
  './fonts/Museo-300.otf',
  './fonts/Museo-500.otf',
  './fonts/Museo-700.otf',
  './admin-payslips.js',
  './admin-audit.js',
  './similar.js',
  './lock.js',
  './ledger.js',
  './export.js',
  './features.js',
  './report-view.js',
  './home-admin.js',
  './split.js',
  './app.js?v=25',
  './cloud.js?v=10',
  './publish.js',
  './admin.js?v=8',
  './admin-reports.js?v=14',
  './admin-ui.js',
  './admin-vendors.js',
  './admin-report-center.js',
  './admin.css',
  './admin.html',
  './admin.js',
  './manifest.json',
  './lib/wofl-logo-data.js',
  './lib-loader.js',
  './lib/supabase.min.js',
  './config.js?v=2',
  './lib/pdf.classic.min.js',
  './lib/pdf.classic.worker.min.js',
  './lib/pdf.min.mjs',
  './lib/pdf.worker.min.mjs',
  './assets/wofl-logo.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(SHELL_FILES.map((url) => fetch(url).then((response) => {
        if (!response.ok) throw new Error(`${url} ${response.status}`);
        // Cloudflare redirects .html addresses, and a browser refuses a redirected response for a page load
        const copy = response.redirected ? new Response(response.body, { status: response.status, statusText: response.statusText, headers: response.headers }) : response;
        return cache.put(url, copy);
      }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      )
    ).then(() => self.clients.claim())
  );
});

// Cache-first: serve the shell from cache; only touch the network if a file
// is somehow missing from the cache, and cache whatever comes back.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  // Cloud traffic (Supabase API, auth, storage) must always go straight to the network.
  if (new URL(event.request.url).origin !== self.location.origin) return;

  // config.js holds the project URL/key: always prefer the freshest copy, fall back to cache offline.
  if (new URL(event.request.url).pathname.endsWith('/config.js')) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) { const copy = response.clone(); caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)); }
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;

      return fetch(event.request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => {
          // Offline and not cached — for navigations, fall back to the app shell.
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
        });
    })
  );
});
