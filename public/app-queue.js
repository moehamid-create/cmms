/* ما يحفظه الجوال وما يرسله. يعمل داخل التطبيق وداخل عامل الخدمة (app-sw.js) معاً:
   ما سُجّل بلا إنترنت يُرسل عند عودته حتى لو كان التطبيق مغلقاً.
   · kv: آخر نسخة من بيانات كل مستخدم، ومسودات النماذج  · ops: إجراءات تنتظر الإرسال بالترتيب  · blobs: صور لم تُرفع بعد */
(function (root) {
  'use strict';
  const STORES = ['kv', 'ops', 'blobs'], PHOTOS = 'app-photos';

  /* ---------- التخزين ---------- */
  let dbp = null, mem = null;
  function open() {
    if (!dbp) dbp = new Promise((ok, no) => {
      const r = indexedDB.open('amlaki', 1);
      r.onupgradeneeded = () => STORES.forEach(s => { if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); });
      r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; r.result.onclose = () => { dbp = null; }; ok(r.result); };
      r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
    }).catch(() => { mem = { kv: new Map(), ops: new Map(), blobs: new Map() }; return null; });   /* تصفح خاص يمنع التخزين: يعمل التطبيق ما دام مفتوحاً */
    return dbp;
  }
  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((ok, no) => { const t = db.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error || new Error('storage')); });
  }
  const get = async (s, k) => { await open(); return mem ? mem[s].get(k) : tx(s, 'readonly', o => o.get(k)); };
  const put = async (s, k, v) => { await open(); if (mem) mem[s].set(k, v); else await tx(s, 'readwrite', o => o.put(v, k)); return v; };
  const del = async (s, k) => { await open(); if (mem) mem[s].delete(k); else await tx(s, 'readwrite', o => o.delete(k)); };
  const keys = async s => { await open(); return mem ? [...mem[s].keys()] : tx(s, 'readonly', o => o.getAllKeys()); };
  const all = async s => { await open(); return mem ? [...mem[s].values()] : tx(s, 'readonly', o => o.getAll()); };

  /* ---------- الاتصال ---------- */
  class ApiError extends Error { constructor(status, code, data) { super(code); this.status = status; this.code = code; this.data = data || {}; } }
  let csrf = '';
  async function api(method, path, body, o) {
    o = o || {};
    if (method !== 'GET' && !csrf && path !== '/api/login') await api('GET', '/api/csrf');   /* أول إرسال بعد فتح التطبيق أو من عامل الخدمة */
    const h = { 'X-App': '1' }, blob = typeof Blob !== 'undefined' && body instanceof Blob;
    if (body !== undefined) h['Content-Type'] = blob ? body.type || 'image/jpeg' : 'application/json';
    if (method !== 'GET') h['X-CSRF-Token'] = csrf;
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), o.timeout || 30000);
    let r, j;
    try {
      r = await fetch(path, { method, headers: h, body: body === undefined ? undefined : blob ? body : JSON.stringify(body), signal: stop.signal, credentials: 'same-origin', cache: 'no-store' });
      /* شبكة واي فاي تطلب تسجيل دخول ترد بصفحتها هي: ليس رداً من خادمنا، ولا يجوز اعتبار ما أُرسل محفوظاً */
      j = /json/.test(r.headers.get('content-type') || '') ? await r.json() : null;
    } catch (e) { throw new ApiError(0, 'NET'); } finally { clearTimeout(t); }
    if (r.ok && j) { if (typeof j.csrf === 'string') csrf = j.csrf; return j; }
    if (!j) throw new ApiError(r.status >= 500 ? r.status : 0, 'NET');
    if (r.status === 403 && j.error === 'CSRF' && !o.again) { await api('GET', '/api/csrf'); return api(method, path, body, Object.assign({}, o, { again: true })); }
    throw new ApiError(r.status, j.error || 'HTTP', j);
  }

  /* ---------- النسخة المحفوظة ---------- */
  let sent = 0;   /* يزيد مع كل إرسال: رد sync بدأ قبله صار قديماً */
  async function pull(uid) {
    const old = await get('kv', 'snap:' + uid), n = sent;
    const r = await api('GET', '/api/tech/sync' + (old && old.ver ? '?ver=' + encodeURIComponent(old.ver) : ''), undefined, { timeout: 75000 });
    if (r.same) return { same: true, build: r.build, push: r.push };
    if (!r.me || r.me.id !== uid) throw new ApiError(401, 'AUTH');
    if (n !== sent) return pull(uid);
    const push = r.push; delete r.push; delete r.csrf; r.at = Date.now();
    await put('kv', 'snap:' + uid, r);
    return { snap: r, build: r.build, push };
  }
  /* رد الخادم على الإجراء يحل محل نسختنا فوراً، فلا يعود الأمر لحالته القديمة لحظةً حتى تصل النسخة الكاملة */
  async function patch(uid, op, r) {
    sent++;
    const s = await get('kv', 'snap:' + uid); if (!s) return;
    if (r.wo) { const i = s.wos.findIndex(w => w.no === r.wo.no); if (i < 0) s.wos.unshift(r.wo); else s.wos[i] = r.wo; }
    if (op.act === 'pr') s.prs = (s.prs || []).filter(p => p.no !== op.pr);
    if (op.act === 'close' && !r.same) (op.parts || []).forEach(p => { const it = (s.inv || []).find(x => x.id === p.id); if (it) it.qty = Math.max(0, it.qty - p.qty); });
    s.ver = '';
    await put('kv', 'snap:' + uid, s);
  }

  /* ---------- الإرسال ---------- */
  const isLocal = v => typeof v === 'string' && v.startsWith('local:');
  /* كل خانة صورة داخل الإجراء */
  function shots(op) {
    const l = (op.photos || []).map(p => ({ get: () => p.d, set: v => { p.d = v; } }));
    (op.checklist || []).forEach(x => { if (x && x.photo) l.push({ get: () => x.photo, set: v => { x.photo = v; } }); });
    return l;
  }
  const localIds = op => shots(op).map(s => s.get()).filter(isLocal).map(v => v.slice(6));
  async function uploads(op) {
    for (const s of shots(op)) {
      const v = s.get(); if (!isLocal(v)) continue;
      const pid = v.slice(6), b = await get('blobs', pid);
      if (!b) throw new ApiError(410, 'PHOTO_LOST');
      const url = b.url || (await api('POST', '/api/uploads', b.blob, { timeout: 120000 })).url;
      if (!b.url) { b.url = url; await put('blobs', pid, b); await keep(url, b.blob); }
      s.set(url); await put('ops', op.cid, op);   /* رُفعت: لا تُرفع ثانية إذا انقطع الاتصال بعدها */
    }
  }
  /* الصورة موجودة على الجوال أصلاً: لا داعي لتنزيلها من جديد */
  async function keep(url, blob) { try { await (await caches.open(PHOTOS)).put(url, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg' } })); } catch (e) {} }

  const list = async uid => (await all('ops')).filter(o => o && o.uid === uid).sort((a, b) => a.n - b.n);
  let last = 0;
  async function add(uid, op) {
    last = Math.max(last + 1, Date.now());
    const x = Object.assign({ cid: '', uid, n: last, at: Date.now() }, op);
    x.cid = x.cid || newId(); await put('ops', x.cid, x); return x;
  }
  const newId = () => Date.now().toString(36) + '-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('');
  async function drop(op) { await del('ops', op.cid); for (const id of op.pids || []) await del('blobs', id); }

  let busy = false;
  async function once(fn) {
    if (navigator.locks) return navigator.locks.request('amlaki-send', { ifAvailable: true }, l => (l ? fn() : { busy: true }));
    if (busy) return { busy: true };
    busy = true; try { return await fn(); } finally { busy = false; }
  }
  /* يرسل المنتظر بالترتيب. الناتج: {sent, failed, stop} — stop: NET لا اتصال، AUTH انتهت الجلسة، PW_CHANGE */
  const flush = (uid, on) => once(async () => {
    on = on || {};
    const out = { sent: 0, failed: 0, stop: '' };
    for (;;) {
      const op = (await list(uid)).find(o => !o.failed); if (!op) break;
      if (on.start) on.start(op);
      try {
        await uploads(op);
        const { uid: u, n, at, pids, tries, label, ...body } = op;
        const r = await api('POST', '/api/tech/act', Object.assign(body, { ago: Math.max(0, Date.now() - at) }), { timeout: 60000 });
        if (r.ok !== true) throw new ApiError(0, 'NET');
        await patch(uid, op, r); await drop(op); out.sent++;
        if (on.sent) on.sent(op, r);
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        if (e.status === 401) { out.stop = 'AUTH'; break; }
        if (e.code === 'PW_CHANGE') { out.stop = 'PW_CHANGE'; break; }
        op.tries = (op.tries || 0) + 1;
        /* خطأ 500 متكرر لإجراء بعينه لا يحبس ما بعده إلى الأبد */
        if (!e.status || e.status === 429 || e.status === 408 || (e.status >= 500 && !(e.status === 500 && op.tries > 12))) { await put('ops', op.cid, op); out.stop = 'NET'; break; }
        op.failed = Object.assign({ at: Date.now() }, e.data, { error: e.code }); await put('ops', op.cid, op); out.failed++;
        if (on.failed) on.failed(op);
      }
    }
    if (out.sent && !out.stop) { try { await pull(uid); } catch (e) {} }
    return out;
  });

  /* يمسح كل ما يخص المستخدم من الجوال (تسجيل الخروج) */
  async function wipe(uid) {
    for (const o of await list(uid)) await drop(o);
    for (const k of await keys('kv')) if (typeof k === 'string' && (k === 'snap:' + uid || k.startsWith('draft:' + uid + ':'))) await del('kv', k);
    for (const k of await keys('blobs')) { const b = await get('blobs', k); if (!b || b.uid === uid) await del('blobs', k); }
    try { await caches.delete(PHOTOS); } catch (e) {}
  }
  /* صور لا يشير إليها إجراء ولا مسودة */
  async function tidy(uid) {
    const used = new Set(); (await list(uid)).forEach(o => (o.pids || []).forEach(x => used.add(x)));
    for (const k of await keys('kv')) if (typeof k === 'string' && k.startsWith('draft:' + uid + ':')) { const f = await get('kv', k); (f && f.pids || []).forEach(x => used.add(x)); }
    for (const k of await keys('blobs')) if (!used.has(k)) { const b = await get('blobs', k); if (!b || (b.uid === uid && Date.now() - (b.at || 0) > 864e5)) await del('blobs', k); }
  }

  root.AppQueue = { get, put, del, keys, api, ApiError, pull, add, drop, list, flush, wipe, tidy, newId, localIds, shots, PHOTOS, inMemory: () => !!mem };
})(self);
