/* عامل خدمة تطبيق الجوال (نطاق /app).
   · يحفظ ملفات التطبيق ويفتحه منها فوراً، حتى بلا إنترنت. رقم البناء يحقنه الخادم، وتغيّره يُنزّل نسخة جديدة
   · يحفظ صور الأوامر التي عُرضت   · يعرض التنبيهات   · يرسل ما سُجّل بلا إنترنت عند عودته */
'use strict';
importScripts('/app-queue.js');
const BUILD = '__BUILD__', SHELL = 'app-shell-' + BUILD, FONTS = 'app-fonts', PHOTOS = AppQueue.PHOTOS, MAX_PHOTOS = 300;
const FILES = [/*__SHELL__*/];

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(SHELL), page = await fetch('/app', { cache: 'reload' });
  /* صفحة خطأ من الاستضافة أو شبكة تطلب تسجيل الدخول لا تُحفظ مكان التطبيق */
  if (!page.ok || page.redirected || page.headers.get('X-App-Shell') !== BUILD) throw new Error('not the app page');
  await c.put('/app', page);
  await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (/^(app|tech)-shell-/.test(k) && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));

async function cacheFirst(req, name, key) {
  const c = await caches.open(name), hit = await c.match(key || req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok && !r.redirected) { await c.put(key || req, r.clone()); if (name === PHOTOS) trim(c); }
  return r;
}
async function trim(c) { const k = await c.keys(); for (let i = 0; i < k.length - MAX_PHOTOS; i++) await c.delete(k[i]); }

self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin) return;
  const p = u.pathname;
  if (req.mode === 'navigate') { if (p === '/app' || p === '/app/') e.respondWith(cacheFirst(req, SHELL, '/app')); return; }
  if (FILES.includes(p)) return e.respondWith(cacheFirst(req, SHELL, p));
  if (p.startsWith('/vendor/fonts/')) return e.respondWith(cacheFirst(req, FONTS));
  if (/^\/api\/files\/F[0-9a-f]+$/.test(p) || /^\/api\/tech\/wos\/[^/]+\/photos\//.test(p)) return e.respondWith(cacheFirst(req, PHOTOS, p));
});

const tell = async m => { for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage(m); };

/* عاد الإنترنت: يرسل ما ينتظر حتى لو كان التطبيق مغلقاً */
self.addEventListener('sync', e => {
  if (e.tag !== 'send') return;
  e.waitUntil((async () => {
    const me = await AppQueue.get('kv', 'me'); if (!me) return;
    const r = await AppQueue.flush(me.id);
    await tell({ k: 'changed' });
    if (r.stop === 'NET') throw new Error('retry');   /* المتصفح يعيد المحاولة لاحقاً بنفسه */
  })());
});

self.addEventListener('push', e => {
  let m = {}; try { m = e.data.json(); } catch (x) {}
  if (!m.t) return;
  e.waitUntil(Promise.all([
    self.registration.showNotification(m.t, { body: m.b || '', tag: m.tag || undefined, renotify: !!m.tag, data: { u: m.u || '/app' }, icon: '/app-icon-192.png', badge: '/app-badge.png',
      dir: /[\u0600-\u06FF]/.test(m.t) ? 'rtl' : 'ltr', vibrate: m.urgent ? [200, 90, 200, 90, 260] : [140] }),
    tell({ k: 'pull' })
  ]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const u = new URL((e.notification.data || {}).u || '/app', location.origin); if (u.origin !== location.origin) return;
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window' })).find(c => new URL(c.url).pathname.replace(/\/$/, '') === '/app');
    if (!open) return self.clients.openWindow(u.pathname + u.hash);
    open.postMessage({ k: 'go', hash: u.hash }); await open.focus();
  })());
});
