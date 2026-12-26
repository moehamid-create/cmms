/* تطبيق الفني القديم (/tech) صار /app. هذا العامل يحذف نفسه وما حفظه من الجوالات التي ثبّتته. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('tech-shell-') === 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.registration.unregister(); }).then(function () { return self.clients.matchAll({ type: 'window' }); }).then(function (l) {
    l.forEach(function (c) { if (c.navigate) c.navigate(c.url); });
  }));
});
