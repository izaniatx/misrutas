/* Service worker: app disponible sin conexión + caché de teselas del mapa ya vistas */
const APP = 'misrutas-app-v1';
const TILES = 'misrutas-tiles-v1';
const MAX_TILES = 3000;
const SHELL = ['./', './index.html', './app.js', './app.css', './manifest.webmanifest',
  './vendor/leaflet.js', './vendor/leaflet.css', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== APP && k !== TILES).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const isTile = u => u.hostname === 'tile.openstreetmap.org';
let puts = 0;

async function tile(req) {
  const c = await caches.open(TILES);
  const hit = await c.match(req);
  if (hit) {
    const age = Date.now() - Date.parse(hit.headers.get('date') || 0);
    if (age > 30 * 864e5) fetch(req).then(r => r.ok && c.put(req, r)).catch(() => {});
    return hit;
  }
  try {
    const r = await fetch(req);
    if (r.ok) { c.put(req, r.clone()); if (++puts % 100 === 0) trim(c); }
    return r;
  } catch (e) { return Response.error(); }
}
async function trim(c) {
  const ks = await c.keys();
  for (let i = 0; i < ks.length - MAX_TILES; i++) await c.delete(ks[i]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (isTile(u)) { e.respondWith(tile(req)); return; }
  if (u.origin === location.origin) {
    // red primero (para recibir actualizaciones), caché si no hay conexión
    e.respondWith(fetch(req).then(r => {
      if (r.ok) { const cp = r.clone(); caches.open(APP).then(c => c.put(req, cp)); }
      return r;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
  }
});
