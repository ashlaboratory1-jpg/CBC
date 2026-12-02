const V = 'autolab-v3.5';
const SHELL = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  'roster.html', 'roster.css', 'roster.js', 'vendor/supabase.js', 'vendor/sortable.min.js', 'assets/aurora-logo.png', 'assets/iso-badge.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // Only cache this app's own files; bridge (localhost) and Supabase calls go straight to the network
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(m => m || caches.match('./'))));
});