// sw.js — offline cache + push notifications.
const CACHE = 'attendance-v1'; // bump this when you change any file
const FILES = ['./', './index.html', './style.css', './app.js', './rules.js', './db.js', './manifest.json', './icon.svg', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  // allSettled: one missing file (e.g. an icon) must not break offline mode
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.allSettled(FILES.map(f => c.add(f))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Cache-first: the app opens with no internet.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});

// Fired by the server even when the app is closed.
self.addEventListener('push', e => {
  const data = e.data ? e.data.json() : { title: 'Attendance Planner', body: 'Check tomorrow’s classes' };
  e.waitUntil(self.registration.showNotification(data.title, { body: data.body, icon: 'icon-192.png', tag: 'night-before' }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(list =>
    list.length ? list[0].focus() : clients.openWindow('./')));
});