/* عامل خدمة تطبيق الفني (نطاق /tech فقط): يُبقي واجهة التطبيق متاحة دون اتصال.
   الشبكة أولاً دائماً — النسخة المخزّنة احتياط عند انقطاع الشبكة فقط، فلا يبقى الجوال على نسخة قديمة.
   لا يلمس /api إطلاقاً: بيانات الأوامر والصور والجلسة لا تُخزَّن هنا. */
var CACHE = 'tech-shell-v1';
var SHELL = ['/tech', '/tech.js', '/tech.webmanifest', '/tech-icon.svg', '/tech-icon-192.png', '/fonts.css'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('tech-shell-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.indexOf('/api/') === 0) return;
  var isPage = req.mode === 'navigate';
  if (!isPage && SHELL.indexOf(url.pathname) < 0) return;
  var key = isPage ? '/tech' : url.pathname;
  e.respondWith(fetch(req).then(function (res) {
    if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(key, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(key).then(function (hit) { return hit || Response.error(); });
  }));
});
