/* تطبيق الجوال: الشاشات والأزرار. الحسابات في app-model.js، والتخزين والإرسال في app-queue.js.
   كل ما يُضغط يحمل data-a باسم الإجراء (لا كود داخل الصفحة: سياسة الأمان تمنعه)، والشاشات روابط بعد # حتى يعمل زر الرجوع. */
(function () {
  'use strict';
  const R = WoRules, A = WoActs, M = AppModel, Q = AppQueue;
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"'`]/g, c => '&#' + c.charCodeAt(0) + ';');
  const bd = s => `<bdi>${esc(s)}</bdi>`;   /* نص كتبه المستخدم داخل سطر بلغة أخرى: يبقى ترتيب كلماته كما كُتب */
  const enc = encodeURIComponent, DAY = 864e5;
  const mem = { get(k) { try { return localStorage.getItem('app_' + k); } catch (e) { return null; } }, set(k, v) { try { if (v == null) localStorage.removeItem('app_' + k); else localStorage.setItem('app_' + k, v); } catch (e) {} } };

  /* ---------- اللغة والمظهر ---------- */
  let lang = mem.get('lang') === 'en' ? 'en' : 'ar', theme = mem.get('theme') || 'auto';
  const lb = s => { const i = s.indexOf('||'); return i < 0 ? s : lang === 'ar' ? s.slice(0, i) : s.slice(i + 2); };
  const CM = () => (lang === 'ar' ? '، ' : ', '), join = (...a) => a.flat().filter(Boolean).join(CM());
  const darkQ = matchMedia('(prefers-color-scheme:dark)');
  function applyLook() {
    const h = document.documentElement, dark = theme === 'dark' || (theme === 'auto' && darkQ.matches);
    h.lang = lang; h.dir = lang === 'ar' ? 'rtl' : 'ltr'; h.className = dark ? 'dark' : 'light'; document.title = lb('أملاكي||Amlaki');
    $$('meta[name=theme-color]').forEach(m => { m.content = dark ? '#070a13' : '#f4f6fb'; });
  }
  darkQ.addEventListener('change', applyLook); applyLook();
  /* التطبيق بالعربية والإنجليزية: من كانت لغة جواله إحداهما لا يعرض عليه Chrome ترجمة الصفحة. ومن لغته غيرهما (أردو، هندي…) يبقى له العرض */
  if (/^(ar|en)\b/i.test(navigator.language || '')) document.head.append(Object.assign(document.createElement('meta'), { name: 'google', content: 'notranslate' }));

  /* ---------- كلمات وأرقام ---------- */
  /* المعدود بالعربية: يوم، يومين، 3 أيام، 11 يوماً */
  const N = { day: [['يوم', 'يومين', 'أيام', 'يوماً', 'يوم'], 'day'], hour: [['ساعة', 'ساعتين', 'ساعات', 'ساعة', 'ساعة'], 'hour'], min: [['دقيقة', 'دقيقتين', 'دقائق', 'دقيقة', 'دقيقة'], 'minute'],
    order: [['أمر واحد', 'أمرين', 'أوامر', 'أمراً', 'أمر'], 'order'], change: [['تغيير واحد', 'تغييرين', 'تغييرات', 'تغييراً', 'تغيير'], 'change'] };
  function cnt(n, k) {
    n = Math.abs(Math.round(n)); const [ar, en] = N[k]; if (lang !== 'ar') return n + ' ' + en + (n === 1 ? '' : 's');
    const r = n % 100; return n === 1 ? ar[0] : n === 2 ? ar[1] : n + ' ' + (r >= 3 && r <= 10 ? ar[2] : r >= 11 ? ar[3] : ar[4]);
  }
  const openTxt = n => (lang !== 'ar' ? cnt(n, 'order') + ' open' : n === 1 ? 'أمر واحد مفتوح' : n === 2 ? 'أمران مفتوحان' : cnt(n, 'order') + (n % 100 < 3 ? ' مفتوح' : n % 100 < 11 ? ' مفتوحة' : ' مفتوحاً'));
  const span = ms => { const m = Math.max(0, Math.round(ms / 6e4)); return m < 60 ? cnt(m || 1, 'min') : m < 1440 ? cnt(m / 60, 'hour') : cnt(m / 1440, 'day'); };
  const ago = t => (!t ? '' : Date.now() - t < 6e4 ? lb('الآن||just now') : lang === 'ar' ? 'منذ ' + span(Date.now() - t) : span(Date.now() - t) + ' ago');
  const today = () => M.dayOf(Date.now());
  const LOC = () => (lang === 'ar' ? 'ar-EG-u-ca-gregory-nu-latn' : 'en-GB');
  const dayTxt = v => { const d = typeof v === 'number' ? new Date(v) : new Date(v + 'T12:00:00'); if (isNaN(d)) return ''; const o = { day: 'numeric', month: 'long' }; if (d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric'; return d.toLocaleDateString(LOC(), o); };
  const timeTxt = t => (t ? new Date(t).toLocaleString(LOC(), { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : '');
  const daysTo = day => Math.round((Date.parse(day + 'T12:00:00Z') - Date.parse(today() + 'T12:00:00Z')) / DAY);
  const money = n => (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US') + lb(' ر.س|| SAR');
  const minsTxt = m => { m = Math.round(m || 0); const h = Math.floor(m / 60), r = m % 60; return lang === 'ar' ? [h ? cnt(h, 'hour') : '', r || !h ? cnt(r || 1, 'min') : ''].filter(Boolean).join(' و') : (h ? h + 'h ' : '') + (r || !h ? r + 'm' : ''); };
  const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)), p = n => String(n).padStart(2, '0'), h = Math.floor(s / 3600); return (h ? h + ':' + p(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + p(s % 60); };
  const PRIO = { urgent: 'عاجل||Urgent', high: 'مرتفع||High', normal: 'عادي||Normal', low: 'منخفض||Low' };   /* نفس كلمات الموقع */
  const ROLE = { admin: 'مدير||Admin', engineer: 'مهندس||Engineer', sitemgr: 'مدير موقع||Site manager', supervisor: 'مشرف||Supervisor', planner: 'مخطط صيانة||Planner', tech: 'فني||Technician', viewer: 'مشاهد||Viewer' };

  /* ---------- أيقونات (نفس أيقونات الموقع) ---------- */
  const ICONS = {
    tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    plus: '<path d="M5 12h14M12 5v14"/>', user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>', users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    homes: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>', bldg: '<rect x="4" y="2" width="16" height="20" rx="1"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M8 10h.01M16 10h.01M12 10h.01M8 14h.01M16 14h.01M12 14h.01"/>',
    layers: '<path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>', stamp: '<path d="M9 12l2 2 4-4"/><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>', check: '<path d="M20 6L9 17l-5-5"/>', x: '<path d="M18 6L6 18M6 6l12 12"/>',
    play: '<path d="M6 4l14 8-14 8V4z"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>', clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-4"/>',
    chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>', pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
    cam: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>', img: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>', send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>', search: '<circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>',
    dots: '<g fill="currentColor" stroke="none"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></g>', back: '<path d="M4 12h16M10 6l-6 6 6 6"/>', chev: '<path d="M6 9l6 6 6-6"/>', sync: '<path d="M21 12a9 9 0 0 1-15.5 6.2M3 12a9 9 0 0 1 15.5-6.2"/><path d="M19 2v4h-4M5 22v-4h4"/>',
    bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>', alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>', flag: '<path d="M4 22V4s1-1 4-1 5 2 8 2 4-1 4-1v11s-1 1-4 1-5-2-8-2-4 1-4 1"/>', cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20"/>', lock: '<rect x="4" y="10" width="16" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/>', out: '<path d="M10 3H4v18h6M9 12h12m-5-5 5 5-5 5"/>', down: '<path d="M12 4v12m-5-5 5 5 5-5M5 20h14"/>',
    del: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>', moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>', minus: '<path d="M5 12h14"/>', box: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.3 7l8.7 5 8.7-5M12 22V12"/>'
  };
  const ic = (n, s) => `<svg aria-hidden="true" width="${s || 22}" height="${s || 22}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ''}</svg>`;

  /* ---------- الحالة ---------- */
  const S = { me: null, snap: null, ops: [], d: null, net: navigator.onLine !== false, at: 0, cmp: mem.get('cmp') || '', gate: '', logs: new Map(), extra: new Map(), places: new Map(), old: null, q: '', view: 'open', kind: '' };
  const D = () => S.d, who = () => S.d.who, isTech = () => S.d.who.role === 'tech', decides = () => A.DECIDE.includes(S.d.who.role), viewer = () => S.d.who.role === 'viewer';
  const pending = () => S.ops.filter(o => !o.failed), failed = () => S.ops.filter(o => o.failed);
  async function load() {
    if (!S.me) return;
    S.snap = await Q.get('kv', 'snap:' + S.me.id) || null; S.ops = await Q.list(S.me.id); S.at = S.snap ? S.snap.at || 0 : 0; rebuild();
  }
  function rebuild() {
    S.d = S.snap ? M.replay(S.snap, S.ops, lang) : null;
    if (S.d && S.cmp && !S.d.compounds.some(c => c.id === S.cmp)) S.cmp = '';
  }
  /* الأمر من النسخة المحفوظة، أو أمر قديم فُتح من البحث */
  const orderOf = no => A.find(S.d, no) || S.extra.get(no) || null;

  /* ---------- الاتصال: إرسال ما ينتظر ثم جلب الجديد ---------- */
  let running = null, again = false, retryT = 0, tries = 0, slowT = 0;
  function sync() {
    if (!S.me || S.gate) return Promise.resolve();
    if (running) { again = true; return running; }
    clearTimeout(retryT); slowT = setTimeout(paintNet, 2500);
    running = cycle().catch(e => console.error(e)).finally(() => { running = null; clearTimeout(slowT); paintNet(); if (again) { again = false; sync(); } });
    paintNet(); return running;
  }
  async function cycle() {
    const uid = S.me.id; let sent = 0;
    try {
      if (pending().length) {
        const r = await Q.flush(uid, { sent: op => { sent++; S.ops = S.ops.filter(o => o.cid !== op.cid); paintNet(); }, failed: op => toast(lb('لم يُقبل: ||Not accepted: ') + why(op.failed), 'bad') });
        if (r.stop) throw new Q.ApiError({ AUTH: 401, PW_CHANGE: 403 }[r.stop] || 0, r.stop);
      }
      const r = await Q.pull(uid);
      if (!S.me || S.me.id !== uid) return;
      S.net = true; tries = 0; S.at = Date.now(); newBuild(r.build); Push.keep(r.push === false);
      if (r.snap || sent) { S.logs.forEach(x => { x.old = true; }); S.places.forEach(x => { x.old = true; }); S.extra.forEach(w => { w.slim = true; }); }
      await load(); refresh();
    } catch (e) {
      if (!(e instanceof Q.ApiError)) throw e;
      await load();
      if (e.status === 401) return lockOut();
      if (e.code === 'PW_CHANGE') { S.gate = 'pw'; return render(); }
      if (e.code === 'ROLE') { S.gate = 'role'; return render(); }
      S.net = false; if (!S.d) render(); else refresh();
      retryT = setTimeout(sync, Math.min(60, 5 * Math.pow(2, tries++)) * 1000);
    }
  }
  /* انتهت الجلسة: ما على الجوال يبقى محفوظاً حتى يدخل المستخدم نفسه */
  function lockOut() { S.gate = 'login'; S.msg = lb('انتهت الجلسة. ادخل من جديد، وما سجّلته محفوظ على الجوال.||Your session ended. Sign in again. What you recorded is still on this phone.'); render(); }
  const viewer0 = () => !!S.d && S.d.who.role === 'viewer';
  function paintNet() {
    const el = $('#net'), n = pending().length, off = !S.net; let t = '';
    if (S.me && !S.gate) {
      if (off) { const c = navigator.onLine === false ? lb('بدون إنترنت||You are offline') : lb('لا يوجد اتصال بالخادم||The server cannot be reached'); t = c + (n ? lb('، وينتظر الإرسال: ||. Waiting to send: ') + cnt(n, 'change') : viewer0() ? '' : lb('. ما تسجّله يُحفظ ويُرسل لاحقاً||. What you record is saved and sent later')); }
      else if (n && running) t = lb('يُرسل الآن: ||Sending: ') + cnt(n, 'change');
    }
    el.hidden = !t; el.className = off ? 'off' : ''; if (el.textContent !== t) el.textContent = t;
    const b = $('.sync'); if (b) b.classList.toggle('spin', !!running);
  }
  addEventListener('online', () => { S.net = true; tries = 0; sync(); });
  addEventListener('offline', () => { S.net = false; paintNet(); refresh(); });
  /* العودة للتطبيق: قد يكون عامل الخدمة أرسل شيئاً في غيابنا */
  document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && S.me && !S.gate) { await load(); refresh(); if (Date.now() - S.at > 15000 || pending().length) sync(); } });
  setInterval(() => { if (document.visibilityState === 'visible' && S.me && !S.gate && Date.now() - S.at > 60000) sync(); }, 15000);

  /* ---------- تنفيذ إجراء ---------- */
  function why(r) {
    switch (r && r.error) {
      case 'ALREADY_CLOSED': return lb('أُغلق هذا الأمر من قبل||This order is already closed') + (r.by ? lb('، أغلقه ||, by ') + r.by : '');
      case 'TAKEN': return lb('استلمه ||Already taken by ') + (r.by || '');
      case 'STATE': return r.by ? lb('سبق البت فيه: ||Already decided by ') + r.by : lb('تغيّرت حالة الأمر، راجعه من جديد||The order changed, check it again');
      case 'FORBIDDEN': return lb('لا تملك صلاحية هذا الإجراء||You are not allowed to do this');
      case 'NOT_FOUND': return lb('لم يعد هذا الأمر عندك||This order is no longer yours');
      case 'REASON': return lb('اكتب السبب بكلمات واضحة||Write a clear reason');
      case 'NOTES': return lb('اكتب ما الذي تم عمله||Write what was done');
      case 'PHOTO_AFTER': return lb('أضف صورة بعد الإصلاح||Add a photo after the repair');
      case 'PART': return lb('قطعة لم تعد في المخزون||A part is no longer in stock');
      case 'STOCK': return lb('الكمية غير متوفرة: ||Not enough in stock: ') + (r.item || '');
      case 'CHECKLIST': return lb('أكمل الفحص: ||Complete the checklist: ') + (r.items || []).join(CM());
      case 'CHECKLIST_PHOTO': return lb('أضف صورة البند: ||Add a photo for: ') + (r.items || []).join(CM());
      case 'USER': case 'TEAM': return lb('لم يعد هذا الاسم متاحاً||This name is no longer available');
      case 'PHOTO_LOST': case 'BAD_TYPE': case 'TOO_LARGE': return lb('تعذّر رفع الصورة||The photo could not be uploaded');
      case 'BAD_INPUT': return { photos: lb('عدد الصور أكبر من المسموح||Too many photos'), title: lb('اكتب المشكلة||Describe the problem'), compoundId: lb('اختر المجمع||Choose the compound') }[r.field] || lb('معلومة ناقصة أو غير صحيحة||Something is missing or wrong');
    }
    return lb('تعذّر الحفظ||Could not save');
  }
  /* يُطبَّق على الشاشة فوراً ويُحفظ على الجوال، ثم يُرسل. القواعد نفسها على الخادم، فالرفض نادر */
  async function act(op, say, quiet) {
    const x = Object.assign({ cid: Q.newId(), at: Date.now(), day: today() }, op);
    if (x.no && !A.find(S.d, x.no) && S.extra.has(x.no)) { S.snap.wos.push(S.extra.get(x.no)); await Q.put('kv', 'snap:' + S.me.id, S.snap); }
    const t = M.replay(S.snap, S.ops, lang), r = M.apply(t, x);
    if (!r.ok) { if (!quiet) toast(why(r), 'bad'); return r; }
    if (r.same && !r.dup) { if (say) toast(say); return r; }
    x.pids = Q.localIds(x);
    try { S.ops.push(await Q.add(S.me.id, x)); } catch (e) { toast(lb('مساحة الجوال ممتلئة، ولم يُحفظ شيء||The phone storage is full. Nothing was saved'), 'bad'); return { error: 'STORAGE' }; }
    rebuild(); if (say) toast(say + (S.net ? '' : lb('. يُرسل عند عودة الإنترنت||. It will be sent when you are online')), 'ok');
    try { const g = await navigator.serviceWorker.ready; if (g.sync) await g.sync.register('send'); } catch (e) {}
    sync(); return r;
  }

  /* ---------- قطع مشتركة ---------- */
  let toastT = 0;
  function toast(t, k) { const el = $('#toast'); el.innerHTML = `<span>${k === 'ok' ? ic('check', 18) : k === 'bad' ? ic('alert', 18) : ''}${esc(t)}</span>`; el.className = 'on ' + (k || ''); clearTimeout(toastT); toastT = setTimeout(() => { el.className = ''; }, k === 'bad' ? 5200 : 3000); }
  const hush = () => { clearTimeout(toastT); $('#toast').className = ''; };   /* الرسالة تخص الصفحة التي ظهرت فيها */
  const btn = (a, label, o) => { o = o || {}; return `<button type="button" class="btn ${o.c || ''}" data-a="${a}" ${o.d ? Object.keys(o.d).map(k => `data-${k}="${esc(o.d[k])}"`).join(' ') : ''}>${o.i ? ic(o.i, 20) : ''}<span>${label}</span></button>`; };
  const tel = p => String(p || '').replace(/\D/g, ''), callable = p => tel(p).length >= 10;
  const callBtns = (p, c) => (callable(p) ? `<a class="btn ${c || 'sm'}" href="tel:+${tel(p)}" aria-label="${lb('اتصال||Call')}">${ic('phone', 20)}</a><a class="btn ${c || 'sm'}" href="https://wa.me/${tel(p)}" target="_blank" rel="noopener" aria-label="${lb('واتساب||WhatsApp')}">${ic('chat', 20)}</a>` : '');
  const PLATE_IC = { villa: 'homes', tower: 'bldg', mall: 'bldg', area: 'layers' };
  const placeText = w => M.placeText(S.d, w, CM(), lb('المجمع كله||Whole compound'));
  function face(w) {
    const b = M.building(S.d, M.placeOf(S.d, w).buildingId), code = b ? Place.plate(b.name) : '';
    return { st: b || w.placeGeneral ? M.plateState(w) : w.status === 'closed' ? 'closed' : M.plateState(w) === 'urgent' ? 'urgent' : 'none', in: code ? `<span>${esc(code)}</span>` : b ? ic(PLATE_IC[b.type] || 'bldg', 24) : w.placeGeneral ? ic('layers', 24) : ic('pin', 22) };
  }
  const plate = w => { const f = face(w); return `<span class="plate s-${f.st}" aria-hidden="true">${f.in}</span>`; };
  /* لافتة الباب: رقم الفيلا كما هو على بابها، ولونها حالة الأمر */
  function sign(w, tag, more) {
    const f = face(w), pl = placeText(w), inner = `<span class="sign-n ${/<span>.{4,}<\/span>/.test(f.in) ? 'lg' : ''}">${f.in}</span><span class="sign-t"><${tag === 'a' ? 'b' : 'h1'}>${bd(M.title(w) || '—')}</${tag === 'a' ? 'b' : 'h1'}><small>${bd(pl || lb('لم يُحدد المكان||No location set'))}</small></span>`;
    return `<section class="sign s-${f.st}">${tag === 'a' ? `<a class="sign-a" href="#${enc(w.no)}">${inner}</a>` : `<div class="sign-a">${inner}</div>`}${more || ''}</section>`;
  }
  function due(w) {
    if (w.status === 'closed') return { t: w.closedAt ? dayTxt(w.closedAt) : '', c: '' };
    if (!w.dueDate) return { t: '', c: '' };
    const n = daysTo(w.dueDate);
    return n < 0 ? { t: lb('متأخر ||Late by ') + cnt(n, 'day'), c: 'bad' } : n === 0 ? { t: lb('اليوم||Today'), c: 'warn' } : n === 1 ? { t: lb('غداً||Tomorrow'), c: '' } : n < 8 ? { t: lb('بعد ||In ') + cnt(n, 'day'), c: '' } : { t: dayTxt(w.dueDate), c: '' };
  }
  const respTxt = w => w.assigneeName || (w.teamName ? w.teamName : lb('بلا مسؤول||Unassigned'));
  /* سطر واحد يقول لماذا هذا الأمر هنا */
  function note(w, k) {
    const x = due(w), P = (t, c) => `<span class="${c || ''}">${t}</span>`, late = x.c === 'bad' ? P(x.t, 'bad') : '', nm = esc(w.assigneeName || w.teamName || '');
    if (k === 'assign') { const u = w.priority === 'urgent', t = ago(w.createdAt); return P(join(u ? lb(PRIO.urgent) : '', lang === 'ar' ? 'بلا مسؤول ' + t : (u ? 'r' : 'R') + 'eported ' + t + ', unassigned'), u ? 'bad' : ''); }
    if (k === 'unclaimed') return P(lb('لم يستلمه أحد من ||Nobody took it from ') + esc(w.teamName || ''), 'warn') + late;
    if (k === 'review') return P(lb('أغلقه ||Closed by ') + esc(w.closedBy || w.assigneeName || '') + ' ' + ago(w.closedAt));
    if (k === 'approve') return P(lb('صيانة دورية تنتظر الاعتماد||Scheduled maintenance to approve')) + (x.t ? P(x.t, x.c) : '');
    if (w.status === 'wait') return P(lb('مؤجل: ||On hold: ') + esc(w.deferReason || ''), 'warn') + (isTech() ? '' : nm ? P(nm) : '');
    if (w.status === 'closed') return P(w.approval === 'rejected' ? lb('مرفوض||Rejected') : w.review === 'pending' ? lb('بانتظار المراجعة||Waiting for review') : lb('أُغلق||Closed'), w.review === 'pending' ? 'warn' : '') + P(x.t);
    const ret = R.pendingReturn(w); if (ret) return P(lb('أُرجع: ||Sent back: ') + esc(ret.reason), 'warn') + (isTech() ? '' : P(nm));
    if (w.status === 'planned') return P(lb('ينتظر الاعتماد||Waiting for approval')) + P(x.t, x.c);
    return (w.priority === 'urgent' ? P(lb(PRIO.urgent), 'bad') : w.priority === 'high' ? P(lb(PRIO.high), 'warn') : '') + (x.t ? P(x.t, x.c) : '')
      + (isTech() ? (w.assigneeId === who().id ? '' : P(nm)) : P(nm || lb('بلا مسؤول||Unassigned'), nm ? '' : 'warn')) + (w.status === 'inprog' ? P(isTech() ? lb('بدأ العمل||Started') : lb('قيد التنفيذ||In progress'), 'good') : '');
  }
  const ACT = { approve: ['اعتماد||Approve', 'اعتماد الأمر||Approve order', 'check', 'ok'], reject: ['رفض||Reject', 'رفض الأمر||Reject order', 'x', ''], review: ['مراجعة||Review', 'اعتماد الإغلاق||Approve closing', 'check', 'ok'], return: ['إرجاع||Send back', 'إرجاع للفني||Send back', 'undo', ''],
    assign: ['إسناد||Assign', 'إسناد لفني أو فريق||Assign to someone', 'users', 'pri'], claim: ['استلام||Take', 'استلام الأمر||Take this order', 'check', 'pri'], start: ['ابدأ||Start', 'ابدأ العمل||Start work', 'play', 'pri'], resume: ['استئناف||Resume', 'استئناف العمل||Resume work', 'play', 'pri'],
    wait: ['تأجيل||Hold', 'تأجيل بسبب||Put on hold', 'clock', ''], close: ['إغلاق||Close', 'إغلاق الأمر||Close order', 'check', 'ok'] };
  const doBtn = (k, w, small, c) => btn('do', lb(ACT[k][small ? 0 : 1]), { c: (small ? 'sm soft ' : '') + (c != null ? c : ACT[k][3]), i: small ? '' : ACT[k][2], d: { k, no: w.no } });
  const manyCmp = () => S.d.compounds.length > 1 && !S.cmp;
  function row(w, o) {
    o = o || {}; let n = o.k === undefined || o.k ? R.next(w, who()) : ''; const pl = placeText(w), as = w.assetName && w.assetName !== pl ? w.assetName : '';
    const cmp = manyCmp() ? (S.d.compounds.find(c => c.id === w.compoundId) || {}).name : ''; let end = '';
    /* أمر عند فني آخر لا يغلقه المدير من القائمة: ما يفيده هنا هو الاتصال به */
    if (/^(start|resume|close)$/.test(n) && !isTech() && w.assigneeId !== who().id) { n = ''; const u = o.why && w.assigneeId && S.d.users.find(x => x.id === w.assigneeId); if (u && callable(u.phone)) end = `<a class="btn round" href="tel:+${tel(u.phone)}" aria-label="${esc(lb('اتصال بـ||Call ') + u.name)}">${ic('phone', 20)}</a>`; }
    return `<li class="row"><a class="row-a" href="#${enc(w.no)}">${plate(w)}<span class="row-t"><b>${bd(M.title(w) || '—')}</b><span class="row-p">${esc(join(pl, as, cmp))}</span><span class="row-n">${note(w, o.why)}${w.unsent && !S.net ? `<span class="wait">${ic('clock', 14)}${lb('لم يُرسل بعد||Not sent yet')}</span>` : ''}</span></span></a>${n ? doBtn(n, w, true) : end}</li>`;
  }
  const sec = (t, l, o) => (l.length ? `<section class="sec"><h2>${t}<span class="n">${l.length}</span></h2><ul class="rows">${l.map(w => row(w, o)).join('')}</ul></section>` : '');
  const fold = (t, s, h, open, id) => `<details class="fold" ${id ? `id="${id}"` : ''} ${open ? 'open' : ''}><summary><b>${t}</b><span>${s || ''}</span>${ic('chev', 18)}</summary><div>${h}</div></details>`;
  const empty = (t, s, b) => `<div class="empty"><b>${t}</b>${s ? `<p>${s}</p>` : ''}${b || ''}</div>`;
  const band = (c, i, t, s, b) => `<div class="band ${c}">${ic(i, 22)}<div><b>${t}</b>${s ? `<p>${s}</p>` : ''}${b ? `<div class="band-b">${b}</div>` : ''}</div></div>`;
  const top = (t, o) => { o = o || {}; return `<header class="top">${o.back ? `<button type="button" class="ib" data-a="back" aria-label="${lb('رجوع||Back')}">${ic('back', 24)}</button>` : ''}<h1 ${o.small ? 'class="small"' : ''}>${t}</h1>${o.more || ''}</header>`; };
  const syncBtn = () => `<button type="button" class="ib sync ${running ? 'spin' : ''}" data-a="sync" aria-label="${lb('تحديث||Refresh')}">${ic('sync', 22)}</button>`;
  const cmpBtn = () => (S.d.compounds.length > 1 ? `<button type="button" class="cmp" data-a="cmp">${esc((S.d.compounds.find(c => c.id === S.cmp) || {}).name || lb('كل المجمعات||All compounds'))}${ic('chev', 16)}</button>` : '');

  /* ---------- الرئيسية ---------- */
  function notices() {
    const f = failed().length, out = [];
    if (f) out.push(band('bad', 'alert', lb('لم يُقبل: ||Not accepted: ') + cnt(f, 'change'), lb('ما كتبته وصورك محفوظة. راجعها وقرر ما تفعل بها.||What you wrote and your photos are saved. Check them and decide.'), `<a class="btn sm" href="#/outbox">${lb('مراجعة||Check')}</a>`));
    else if (!viewer() && Push.ask()) out.push(band('info', 'bell', isTech() ? lb('اعرف بالأمر الجديد فور إسناده لك||Know as soon as an order is yours') : lb('اعرف بالبلاغ العاجل فور وصوله||Know as soon as an urgent report arrives'), '', btn('push', lb('تشغيل التنبيهات||Turn on notifications'), { c: 'sm pri' }) + btn('pushLater', lb('ليس الآن||Not now'), { c: 'sm' })));
    else if (Install.ask()) out.push(band('info', 'down', lb('ضع أملاكي على شاشة الجوال||Put Amlaki on your home screen'), Install.ios ? lb('من زر المشاركة اختر «إضافة إلى الشاشة الرئيسية»||From the share button choose “Add to Home Screen”') : '', (Install.ios ? '' : btn('install', lb('إضافة||Add'), { c: 'sm pri' })) + btn('installLater', lb('ليس الآن||Not now'), { c: 'sm' })));
    return out.join('');
  }
  function homeTech() {
    const g = M.mine(S.d), n = g.back.length + g.todo.length + g.hold.length + (g.run ? 1 : 0);
    const run = g.run ? sign(g.run.w, 'a', `<div class="sign-b"><span class="tick" data-since="${g.run.e.start}">${clock(Date.now() - g.run.e.start)}</span>${btn('do', lb('تأجيل||Hold'), { c: 'glass', d: { k: 'wait', no: g.run.w.no } })}${btn('do', lb('إغلاق الأمر||Close order'), { c: 'white', d: { k: 'close', no: g.run.w.no } })}</div>`) : '';
    return top(lb('عملي||My work'), { more: syncBtn() }) + notices() + run
      + sec(lb('أُرجع لك لتكمله||Sent back to you'), g.back) + sec(g.run ? lb('بعده||Next') : lb('عليك الآن||To do'), g.todo) + sec(lb('لفريقك، ولم يستلمه أحد||For your team, nobody took it'), g.take) + sec(lb('مؤجل||On hold'), g.hold)
      + sec(lb('بلاغات لم تُرسل بعد||Reports not sent yet'), g.reported)
      + (n + g.take.length ? '' : empty(lb('لا يوجد عليك شيء الآن||Nothing for you right now'), lb('إذا لاحظت عطلاً فسجّله، ولو لم يكن عليك.||If you notice a fault, report it even if it is not yours.'), `<a class="btn pri" href="#/new">${ic('plus', 20)}<span>${lb('بلاغ جديد||New report')}</span></a>`))
      + (g.planned.length ? fold(lb('قادم بعد الاعتماد||Coming up after approval'), String(g.planned.length), `<ul class="rows">${g.planned.map(w => row(w, { k: '' })).join('')}</ul>`) : '')
      + (g.done.length ? fold(lb('ما أغلقته آخر أسبوعين||Closed in the last two weeks'), String(g.done.length), `<ul class="rows">${g.done.slice(0, 60).map(w => row(w, { k: '' })).join('')}</ul>`) : '');
  }
  const KINDS = { assign: 'إسناد||To assign', review: 'مراجعة||To review', approve: 'اعتماد||To approve', pr: 'مشتريات||Purchases', wait: 'مؤجل||On hold', watch: 'متأخر وعاجل||Late and urgent' };
  function prRow(p) {
    const tot = (p.items || []).reduce((s, i) => s + i.qty * i.price, 0);
    return `<li class="row"><button type="button" class="row-a" data-a="pr" data-no="${esc(p.no)}"><span class="plate s-calm" aria-hidden="true">${ic('cart', 22)}</span><span class="row-t"><b>${esc(p.title)}</b><span class="row-p">${esc(join(lb('طلب شراء||Purchase request'), p.by))}</span><span class="row-n"><span>${money(tot)}</span></span></span></button>${btn('pr', lb('مراجعة||Review'), { c: 'sm soft', d: { no: p.no } })}</li>`;
  }
  function homeBoss() {
    const all = M.decisions(S.d, S.cmp, today()), n = {}; all.forEach(x => { const k = M.KIND[x.k]; n[k] = (n[k] || 0) + 1; });
    if (S.kind && !n[S.kind]) S.kind = '';
    const l = S.kind ? all.filter(x => M.KIND[x.k] === S.kind) : all, run = M.running(S.d), crew = M.crew(S.d, S.cmp, today()).filter(c => c.w || c.n);
    const chip = (k, t, c) => `<button type="button" class="chip" aria-pressed="${S.kind === k}" data-a="kind" data-k="${k}">${t}<i>${c}</i></button>`;
    return top(lb('القرارات||Decisions'), { more: cmpBtn() + syncBtn() }) + notices()
      + (run ? sign(run.w, 'a', `<div class="sign-b"><span class="tick" data-since="${run.e.start}">${clock(Date.now() - run.e.start)}</span>${btn('do', lb('إغلاق الأمر||Close order'), { c: 'white', d: { k: 'close', no: run.w.no } })}</div>`) : '')
      + (Object.keys(n).length > 1 ? `<div class="chips" role="group" aria-label="${lb('نوع القرار||Kind of decision')}">${chip('', lb('الكل||All'), all.length)}${Object.keys(KINDS).filter(k => n[k]).map(k => chip(k, lb(KINDS[k]), n[k])).join('')}</div>` : '')
      + (l.length ? `<section class="sec"><ul class="rows">${l.slice(0, S.all ? 500 : 25).map(x => (x.pr ? prRow(x.pr) : row(x.w, { why: x.k }))).join('')}</ul>${l.length > 25 && !S.all ? btn('all', lb('عرض الكل||Show all') + ' (' + l.length + ')', { c: 'wide' }) : ''}</section>`
        : empty(lb('لا يوجد شيء ينتظر قرارك||Nothing is waiting for you'), lb('الأوامر المفتوحة عند المسؤولين عنها.||Open orders are with the people responsible.'), `<a class="btn" href="#/orders">${lb('الأوامر المفتوحة||Open orders')}</a>`))
      + (crew.length ? `<section class="sec"><h2>${lb('الفنيون الآن||Technicians now')}</h2><ul class="rows">${crew.slice(0, 12).map(c => `<li class="row"><${c.w ? `a href="#${enc(c.w.no)}"` : 'div'} class="row-a"><span class="dot ${c.w ? 'on' : ''}" aria-hidden="true"></span><span class="row-t"><b>${esc(c.u.name)}</b><span class="row-p">${c.w ? esc(join(M.title(c.w), placeText(c.w))) : lb('عنده ||Has ') + cnt(c.n, 'order') + lb('، ولا يعمل على شيء الآن||, not working on one now')}</span>${c.w ? `<span class="row-n"><span class="good">${lb('يعمل ||Working ')}${ago(c.e.start)}</span></span>` : ''}</span></${c.w ? 'a' : 'div'}>${callBtns(c.u.phone, 'round')}</li>`).join('')}</ul></section>` : '');
  }

  /* ---------- قائمة الأوامر ---------- */
  const VIEW_L = { open: 'المفتوحة||Open', unassigned: 'بلا مسؤول||Unassigned', urgent: 'عاجلة||Urgent', late: 'متأخرة||Late', hold: 'مؤجلة||On hold', approve: 'للاعتماد||To approve', review: 'للمراجعة||To review', closed: 'المغلقة||Closed' };
  function listHtml() {
    const l = M.orders(S.d, S.cmp, S.view, S.q, today()), have = new Set(l.map(w => w.no)), old = S.q && S.old && S.old.q === S.q ? S.old.wos.filter(w => !have.has(w.no)) : [];
    return (l.length ? `<ul class="rows">${l.slice(0, S.all ? 1000 : 40).map(w => row(w)).join('')}</ul>${l.length > 40 && !S.all ? btn('all', lb('عرض الكل||Show all') + ' (' + l.length + ')', { c: 'wide' }) : ''}` : '')
      + (old.length ? `<h2 class="sub">${lb('أوامر أقدم||Older orders')}</h2><ul class="rows">${old.map(w => row(w, { k: '' })).join('')}</ul>` : '')
      + (l.length + old.length ? '' : S.q && S.net && !(S.old && S.old.q === S.q) ? empty(lb('يبحث في الأوامر القديمة…||Searching older orders…')) : empty(S.q ? lb('لا يوجد أمر بهذه الكلمات||No order matches') : lb('لا أوامر هنا||No orders here'), S.q ? (S.net ? lb('جرّب رقم الفيلا أو كلمة من المشكلة.||Try the villa number or a word from the problem.') : lb('بدون إنترنت يشمل البحث الأوامر الحديثة فقط.||Offline, only recent orders are searched.')) : ''));
  }
  function pageOrders() {
    const t = today(), c = k => S.d.wos.filter(w => (!S.cmp || w.compoundId === S.cmp) && M.VIEWS[k](w, S.d, t)).length;
    return top(lb('الأوامر||Orders'), { more: cmpBtn() + syncBtn() })
      + `<div class="find">${ic('search', 20)}<input type="search" id="q" enterkeyhint="search" autocomplete="off" value="${esc(S.q)}" placeholder="${lb('رقم الفيلا، المشكلة، أو رقم الأمر||Villa, problem, or order number')}" aria-label="${lb('بحث في الأوامر||Search orders')}"></div>
      <div class="chips" ${S.q ? 'hidden' : ''}>${Object.keys(VIEW_L).map(k => [k, c(k)]).filter(([k, n]) => n || k === 'open' || k === S.view).map(([k, n]) => `<button type="button" class="chip" aria-pressed="${S.view === k}" data-a="view" data-k="${k}">${lb(VIEW_L[k])}<i>${n}</i></button>`).join('')}</div>
      <section class="sec" id="list">${listHtml()}</section>`;
  }
  let qT = 0;
  function searchOrders(v) {
    S.q = v.trim(); S.all = false; $('.chips').hidden = !!S.q; $('#list').innerHTML = listHtml(); clearTimeout(qT);
    if (S.q.length > 1 && S.net) qT = setTimeout(async () => {
      const q = S.q; try { const r = await Q.api('GET', '/api/tech/wos?q=' + enc(q)); r.wos.forEach(w => S.extra.has(w.no) || S.extra.set(w.no, Object.assign(w, { slim: true }))); S.old = { q, wos: r.wos }; } catch (e) { S.old = { q, wos: [] }; }
      if (S.q === q && $('#list')) $('#list').innerHTML = listHtml();
    }, 450);
  }

  /* ---------- لوحة الأبواب ---------- */
  function rack(cid, a, sel, tag) {
    const one = g => `<${tag || 'a'} ${tag ? 'type="button" role="radio" aria-checked="' + g.ids.includes(sel) + '" data-a="' + a + '" data-b="' + esc(g.ids[0]) + '"' : 'href="#/place/' + enc(cid) + '/' + enc(g.ids.join(',')) + '"'} class="plate s-${g.st} ${g.wide ? 'wide' : ''}" data-key="${esc(Place.toks(g.name).join(' '))}" aria-label="${esc(g.name)}${g.n ? CM() + cnt(g.n, 'order') : ''}"><span>${esc(g.wide ? g.name : g.code)}</span>${g.n > 1 ? `<i>${g.n}</i>` : ''}</${tag || 'a'}>`;
    const l = M.board(S.d, cid), n = l.filter(g => !g.wide), w = l.filter(g => g.wide);
    return (n.length ? `<div class="rack">${n.map(one).join('')}</div>` : '') + (w.length ? `<div class="rack w">${w.map(one).join('')}</div>` : '');
  }
  function filterRack(q) {
    const t = Place.toks(q); let n = 0;
    $$('.rack .plate').forEach(p => { const k = p.dataset.key.split(' '), ok = t.every((x, i) => k.some(y => (/^\d+$/.test(x) && i < t.length - 1 ? y === x : y.startsWith(x)))); p.hidden = !ok; if (ok) n++; });
    const e = $('.rack-e'); if (e) e.hidden = n > 0;
  }
  const rackFind = () => `<div class="find">${ic('search', 20)}<input type="search" data-in="rack" autocomplete="off" placeholder="${lb('اكتب رقم الفيلا||Type the villa number')}" aria-label="${lb('بحث عن مكان||Find a place')}"></div>`;
  function pageVillas() {
    const cs = S.d.compounds.filter(c => !S.cmp || c.id === S.cmp).filter(c => S.d.buildings.some(b => b.compoundId === c.id));
    const used = new Set(cs.flatMap(c => M.board(S.d, c.id)).map(g => g.st)), key = [['urgent', 'عاجل||Urgent'], ['wait', 'مؤجل||On hold'], ['open', 'مفتوح||Open'], ['planned', 'للاعتماد||To approve']].filter(k => used.has(k[0]));
    return top(lb('الفلل||Villas'), { more: cmpBtn() + syncBtn() }) + (cs.length ? rackFind() : '')
      + (key.length ? `<p class="key">${key.map(k => `<span><i class="s-${k[0]}"></i>${lb(k[1])}</span>`).join('')}</p>` : '')
      + cs.map(c => `<section class="pad">${cs.length > 1 ? `<h2 class="sub in">${esc(c.name)}</h2>` : ''}${rack(c.id)}</section>`).join('') + `<p class="empty rack-e" hidden>${lb('لا يوجد مكان بهذا الاسم||No place matches')}</p>`
      + (cs.length ? '' : empty(lb('لم تُسجّل فلل بعد||No villas yet'), lb('أضفها من الموقع، صفحة الوحدات.||Add them on the website, on the units page.')));
  }
  function pagePlace(cid, ids) {
    const l = ids.split(','), b = M.building(S.d, l[0]); if (!b) return top(lb('المكان||Place'), { back: 1 }) + empty(lb('لم يعد هذا المكان مسجلاً||This place is no longer registered'));
    const key = cid + '/' + ids, r = S.places.get(key), here = S.d.wos.filter(w => w.compoundId === cid && l.includes(M.placeOf(S.d, w).buildingId)), have = new Set(here.map(w => w.no));
    const all = here.concat(r ? r.wos.filter(w => !have.has(w.no)) : []).sort(R.compare), open = all.filter(w => w.status !== 'closed'), st = ['urgent', 'wait', 'open', 'planned'].find(s => open.some(w => M.plateState(w) === s)) || 'closed';
    if ((!r || r.old) && S.net) fetchPlace(key, cid, ids);
    return top(esc(b.name), { back: 1 }) + `<section class="sign s-${st}"><div class="sign-a"><span class="sign-n">${Place.plate(b.name) ? `<span>${esc(Place.plate(b.name))}</span>` : ic(PLATE_IC[b.type] || 'bldg', 40)}</span><span class="sign-t"><h1>${open.length ? openTxt(open.length) : lb('لا أوامر مفتوحة||No open orders')}</h1><small>${r ? lb('كل ما سُجّل لهذا المكان: ||All orders for this place: ') + r.total : ''}</small></span></div></section>`
      + (r && (r.residents || []).length ? `<section class="sec"><h2>${lb('الساكن||Resident')}</h2><ul class="rows">${r.residents.map(t => `<li class="row"><div class="row-a"><span class="row-t"><b>${esc(t.name)}</b></span></div>${callBtns(t.phone, 'round')}</li>`).join('')}</ul></section>` : '')
      + (r && r.spend ? `<dl class="nums"><div><dt>${lb('تكلفة الأوامر||Order cost')}</dt><dd>${money(r.spend.orders)}</dd></div><div><dt>${lb('الفواتير||Invoices')}</dt><dd>${money(r.spend.receipts)}</dd></div></dl>` : '')
      + (all.length ? `<section class="sec"><h2>${lb('الأوامر||Orders')}</h2><ul class="rows">${all.map(w => row(w, w.status === 'closed' ? { k: '' } : {})).join('')}</ul></section>` : '')
      + (!r && !S.net ? `<p class="hint">${lb('السجل القديم والتكلفة يظهران عند عودة الإنترنت.||Older history and cost appear when you are online.')}</p>` : '')
      + (viewer() ? '' : `<div class="pad"><a class="btn pri full" href="#/new/${enc(cid)}/${enc(l[0])}">${ic('plus', 20)}<span>${lb('بلاغ جديد هنا||New report here')}</span></a></div>`);
  }
  async function fetchPlace(key, cid, ids) {
    if (fetching.has(key)) return; fetching.add(key);
    try { const r = await Q.api('GET', '/api/tech/place?c=' + enc(cid) + '&b=' + enc(ids)); S.places.set(key, r); r.wos.forEach(w => { if (!S.extra.has(w.no)) S.extra.set(w.no, Object.assign(w, { slim: true })); }); refresh(); } catch (e) {}
    fetching.delete(key);
  }

  /* ---------- صفحة الأمر ---------- */
  const TAG = { before: 'قبل الإصلاح||Before', during: 'أثناء العمل||During', after: 'بعد الإصلاح||After' };
  const okSrc = u => /^(local:|\/api\/(files|tech)\/)/.test(String(u || ''));
  const img = u => (u.startsWith('local:') ? `<img data-local="${esc(u.slice(6))}" alt="">` : `<img loading="lazy" src="${esc(u)}" alt="">`);
  const addShots = (a, d) => ['cam', 'img'].map(k => `<button type="button" class="shot add" data-a="${a}" data-cam="${k === 'cam' ? 1 : ''}" ${Object.keys(d).map(x => `data-${x}="${esc(d[x])}"`).join(' ')}>${ic(k, 24)}<span>${k === 'cam' ? lb('تصوير||Camera') : lb('من الجوال||Gallery')}</span></button>`).join('');
  /* كل صور الأمر بترتيب واحد: صوره ثم صور بنود الفحص */
  const gallery = w => (w.photos || []).map(p => p && ({ d: p.d, id: p.id, by: p.by, at: p.at, tag: TAG[p.tag] ? p.tag : 'after', t: lb(TAG[p.tag] || TAG.after) })).concat((w.checklist || []).map((c, i) => c.photo && ({ d: c.photo, ck: i, t: c.t }))).filter(x => x && okSrc(x.d));
  const thumb = (w, x, i) => `<button type="button" class="shot" data-a="look" data-no="${esc(w.no)}" data-i="${i}" aria-label="${esc(x.t)}">${img(x.d)}</button>`;
  /* add = الأقسام التي يُضاف إليها الآن: «قبل» حتى يبدأ العمل، ثم «بعد» أيضاً */
  function shotsHtml(w, add) {
    const l = gallery(w).map((x, i) => ({ x, i }));
    return ['before', 'during', 'after'].map(t => { const g = l.filter(o => o.x.tag === t); if (!g.length && !add.includes(t)) return '';
      return `<h3>${lb(TAG[t])}</h3><div class="shots ${g.length ? '' : 'none'}">${g.map(o => thumb(w, o.x, o.i)).join('')}${add.includes(t) ? addShots('shoot', { no: w.no, tag: t }) : ''}</div>`; }).join('');
  }
  const LOG = { create: 'سُجّل البلاغ||Reported', update: 'تعديل||Edited', status: 'بدأ العمل||Work started', claim: 'استلمه||Taken', assign: 'إسناد||Assigned', defer: 'أُجّل||Put on hold', approve: 'اعتُمد||Approved', review: 'اعتُمد الإغلاق||Closing approved', return: 'أُرجع للفني||Sent back', dismiss: 'رُفض||Rejected', close: 'أُغلق||Closed',
    labor: 'وقت العمل||Work time', cost: 'تكلفة||Cost', note: 'ملاحظة||Note', sign: 'توقيع||Signature', start: 'بدأ العمل||Work started', photo: 'أضاف صورة||Photo added', finish: 'أُغلق||Closed' };
  function logText(e) {
    const p = /^priority: (\w+)$/.exec(e.d || ''); if (p && PRIO[p[1]]) return lb('الأهمية: ||Priority: ') + lb(PRIO[p[1]]);
    return e.d === 'place' ? lb('المكان||Location') : ['status', 'start', 'review'].includes(e.k) ? '' : e.d || '';
  }
  function logHtml(no) {
    const x = (S.logs.get(no) || {}).l; if (!x) return `<p class="hint">${S.net ? lb('جارٍ التحميل…||Loading…') : lb('يظهر السجل عند عودة الإنترنت.||History appears when you are online.')}</p>`;
    return `<ol class="log">${x.map(e => `<li><b>${LOG[e.k] ? lb(LOG[e.k]) : esc(e.k)}</b>${logText(e) ? ` ${esc(logText(e))}` : ''}<small>${esc(join(e.by, timeTxt(e.at)))}</small></li>`).join('') || `<li>${lb('لا يوجد سجل||No history')}</li>`}</ol>`;
  }
  const fetching = new Set();
  async function fetchOrder(no) {
    if (String(no).startsWith('cid:') || fetching.has(no)) return; fetching.add(no);
    try { const r = await Q.api('GET', '/api/tech/wos/' + enc(no)); S.logs.set(no, { l: r.log || [] }); S.extra.set(no, r.wo); } catch (e) { if (e.status) S.logs.set(no, { l: [] }); else { S.net = false; sync(); } if (e.status === 404) S.extra.delete(no); }
    fetching.delete(no); refresh();
  }
  const partList = l => (l || []).map(p => bd(p.name + ' × ' + p.qty)).join(CM());
  function pageOrder(no) {
    const w = orderOf(no), g = S.logs.get(no);
    if ((!w || w.slim) && S.net && (!g || g.old)) fetchOrder(no);
    if (!w) return top(esc(no), { back: 1, small: 1 }) + (S.net && !g ? `<div class="load">${ic('sync', 28)}</div>` : empty(lb('هذا الأمر ليس عندك||This order is not in your list'), S.net ? lb('قد يكون أُسند لغيرك أو حُذف.||It may have been given to someone else or deleted.') : lb('أنت بدون إنترنت، والأمر غير محفوظ على الجوال.||You are offline and this order is not on this phone.'), `<a class="btn" href="#/home">${lb('الرئيسية||Home')}</a>`));
    const c = k => R.can(k, w, who()), closed = w.status === 'closed', ret = R.pendingReturn(w), a = w.assetId ? S.d.assets.find(x => x.id === w.assetId) : null, T = R.laborTotals(w, Date.now()), mineT = M.timer(w, who().id), x = due(w);
    const works = c('note'), boss = !isTech(), rq = w.requester || {}, fact = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : ''), link = (n, t) => `<a href="#${enc(n)}"><bdi>${esc(t || n)}</bdi></a>`;
    const timer = !closed && w.status === 'inprog' && works && (mineT || !w.assigneeId || w.assigneeId === who().id)
      ? `<div class="sign-b">${mineT ? `<span class="tick" data-since="${mineT.start}">${clock(Date.now() - mineT.start)}</span>` : `<span class="tick off">${lb('المؤقت متوقف||Timer stopped')}</span>`}${btn('timer', mineT ? lb('إيقاف المؤقت||Stop timer') : lb('تشغيل المؤقت||Start timer'), { c: 'glass', i: mineT ? 'stop' : 'play', d: { no: w.no, on: mineT ? '' : 1 } })}</div>` : '';
    const bands = [
      w.unsent && !S.net ? band('warn', 'clock', lb('فيه تغييرات لم تُرسل بعد||Has changes that are not sent yet')) : '',
      ret ? band('warn', 'undo', lb('أُرجع ليكتمل||Sent back to be completed'), `${esc(ret.reason)}<small>${esc(join(ret.by, timeTxt(ret.at)))}</small>`) : '',
      w.status === 'wait' ? band('warn', 'clock', lb('العمل مؤجل||Work is on hold'), esc(w.deferReason || '')) : '',
      w.status === 'planned' ? band('info', 'clock', lb('ينتظر الاعتماد||Waiting for approval'), c('approve') ? '' : lb('لا يبدأ العمل قبل اعتماده.||Work starts after it is approved.')) : '',
      c('review') ? band('info', 'stamp', w.closedBy || w.assigneeName ? lb('أغلقه ||Closed by ') + esc(w.closedBy || w.assigneeName) + lb('، وينتظر مراجعتك||, waiting for your review') : lb('أُغلق، وينتظر مراجعتك||Closed, waiting for your review'), (w.photos || []).length ? lb('راجع الصور وما كُتب، ثم اعتمد الإغلاق أو أرجعه.||Check the photos and notes, then approve or send it back.') : lb('أُغلق بلا صور. راجع ما كُتب، ثم اعتمد الإغلاق أو أرجعه.||Closed without photos. Check the notes, then approve or send it back.')) : closed && w.review === 'pending' ? band('info', 'clock', lb('أُغلق وينتظر مراجعة المشرف||Closed, waiting for the supervisor')) : '',
      !closed && w.partsReady === false ? band('bad', 'box', lb('قطع غير متوفرة في المخزون||Parts not in stock'), partList(w.reqParts)) : ''
    ].join('');
    const caller = rq.name || rq.phone || w.tenantName ? `<div class="person"><span><small>${rq.phone || rq.name ? lb('صاحب البلاغ||Reported by') : lb('الساكن||Resident')}</small><b>${esc(rq.name || w.tenantName || lb('الساكن||Resident'))}</b></span>${callBtns(rq.phone, 'round')}</div>` : '';
    const desc = w.desc && w.desc.trim() !== String(w.title || '').trim() ? `<p class="text" dir="auto">${esc(w.desc)}</p>` : '';
    const done = w.closeNotes ? `<section class="block"><h2>${lb('ما الذي تم عمله||What was done')}</h2><p class="text" dir="auto">${esc(w.closeNotes)}</p>${(w.parts || []).length ? `<p class="hint">${lb('قطع مستخدمة: ||Parts used: ')}${partList(w.parts)}</p>` : ''}</section>` : '';
    const ph = shotsHtml(w, !works || closed || w.status === 'planned' ? [] : w.status === 'open' ? ['before'] : ['before', 'after']), gal = gallery(w), notes = (w.techNotes || []).slice().reverse();
    const ck = (w.checklist || []).length ? `<section class="block"><h2>${lb('قائمة الفحص||Checklist')}</h2><ul class="cks">${w.checklist.map((k, i) => { const st = k.status || (closed ? (k.done ? 'pass' : 'fail') : ''); return `<li class="${st}">${ic(st === 'pass' ? 'check' : st === 'fail' ? 'x' : st === 'flagged' ? 'alert' : 'minus', 18)}<span>${bd(k.t)}${k.type === 'number' && Checklist.rangeText(k) ? ` <small>${bd(Checklist.rangeText(k))}</small>` : ''}${k.crit ? ` <em>${lb('حرج||Critical')}</em>` : ''}${k.v !== '' && k.v != null ? ` <b>${bd(k.v + (k.unit ? ' ' + k.unit : ''))}</b>` : ''}</span>${k.photo ? gal.map((x, j) => (x.ck === i ? thumb(w, x, j) : '')).join('') : ''}</li>`; }).join('')}</ul></section>` : '';
    const steps = (w.steps || []).length || w.tools || w.safety || w.permits || (w.reqParts || []).length ? fold(lb('خطوات العمل والسلامة||Steps and safety'), w.estMins ? minsTxt(w.estMins) : '', `<dl class="facts">${fact(lb('السلامة||Safety'), esc(w.safety))}${fact(lb('الأدوات||Tools'), esc(w.tools))}${fact(lb('التصاريح||Permits'), esc(w.permits))}${fact(lb('قطع مطلوبة||Required parts'), partList(w.reqParts))}</dl>${(w.steps || []).length ? `<ol class="steps">${w.steps.map(s => `<li>${bd(s.t || '')}</li>`).join('')}</ol>` : ''}`, !closed && !!w.safety) : '';
    const cost = boss && !viewer() ? (closed ? +w.cost || 0 : T.cost) + R.partsCost(w) + R.extraCost(w) : 0;
    return top(`<bdi>${w.no.startsWith('cid:') ? lb('بلاغ لم يُرسل بعد||Not sent yet') : esc(w.no)}</bdi>`, { back: 1, small: 1, more: viewer() ? '' : `<button type="button" class="ib" data-a="menu" data-no="${esc(w.no)}" aria-haspopup="menu" aria-label="${lb('إجراءات أخرى||More actions')}">${ic('dots', 24)}</button>` })
      + sign(w, 'h1', timer) + bands + (caller || desc ? `<section class="block">${caller}${desc}</section>` : '') + (closed ? '' : steps) + done + (ph ? `<section class="block"><h2>${lb('الصور||Photos')}</h2>${ph}</section>` : '') + ck
      + (notes.length || (works && !closed) ? `<section class="block"><h2>${lb('الملاحظات||Notes')}</h2>${notes.length ? `<ul class="msgs">${notes.map(n => `<li><p dir="auto">${esc(n.text)}</p><small>${esc(join(n.by, timeTxt(n.at)))}</small></li>`).join('')}</ul>` : ''}${works ? btn('do', lb('إضافة ملاحظة||Add a note'), { c: 'sm', i: 'chat', d: { k: 'note', no: w.no } }) : ''}</section>` : '')
      + `<section class="block"><dl class="facts">${fact(lb('المسؤول||Responsible'), esc(join(w.assigneeName, w.teamName)) || `<span class="warn">${lb('لم يُحدد||Not set')}</span>`)}${closed ? '' : fact(lb('الأهمية||Priority'), lb(PRIO[w.priority] || PRIO.normal))}${closed ? '' : fact(lb('الموعد||Due'), w.dueDate ? `${dayTxt(w.dueDate)}${x.c ? ` <span class="${x.c}">${x.t}</span>` : ''}` : '')}
        ${fact(lb('الأصل||Asset'), esc((a && a.name) || w.assetLabel || w.assetName))}${fact(lb('سُجّل||Reported'), esc(join(timeTxt(w.createdAt), rq.name ? '' : w.reportedBy)))}${fact(lb('أُغلق||Closed'), closed ? esc(join(timeTxt(w.closedAt), w.closedBy)) : '')}${fact(lb('وقت العمل||Time worked'), T.mins ? minsTxt(T.mins) : '')}${fact(lb('التكلفة||Cost'), cost ? money(cost) : '')}
        ${fact(lb('أمر المتابعة||Follow-up'), w.followUpNo ? link(w.followUpNo) : '')}${fact(lb('متابعة لـ||Follows'), w.fromWo ? link(w.fromWo) : '')}</dl></section>`
      + (closed ? steps : '') + (w.no.startsWith('cid:') ? '' : fold(lb('سجل الأمر||History'), '', `<div data-log="${esc(w.no)}">${logHtml(w.no)}</div>`, false, 'f-log'));
  }
  /* زر الخطوة التالية ثابت أسفل الشاشة، ومعه البديل الأكثر استعمالاً.
     والأمر الذي ينفّذه غيرك: الاتصال به أولاً، لا «ابدأ العمل» باسمك */
  const others1 = (w, n) => !isTech() && w.assigneeId && w.assigneeId !== who().id && /^(start|resume|close)$/.test(n);
  function footKeys(w) {
    const n = R.next(w, who()); if (!n) return [];
    if (others1(w, n)) { const u = S.d.users.find(x => x.id === w.assigneeId); return [u && callable(u.phone) ? 'call' : 'assign', 'close']; }
    return [n, { approve: 'reject', review: 'return', close: 'wait', start: 'close', resume: 'close' }[n]].filter(Boolean);
  }
  function footOrder(no) {
    const w = orderOf(no); if (!w) return '';
    return footKeys(w).map((k, i) => {
      if (k === 'call') { const u = S.d.users.find(x => x.id === w.assigneeId); return `<a class="btn pri" href="tel:+${tel(u.phone)}">${ic('phone', 20)}<span>${esc(lb('اتصال بـ||Call ') + u.name)}</span></a>`; }
      if (k === 'assign' && w.assigneeId) return btn('do', lb('تغيير المسؤول||Change who is responsible'), { c: 'pri', i: 'users', d: { k, no: w.no } });
      return i ? btn('do', lb(ACT[k][0]), { d: { k, no: w.no } }) : doBtn(k, w);
    }).join('');
  }
  async function menu(no) {
    const w = orderOf(no); if (!w) return; const me = who(), c = k => R.can(k, w, me), it = [], shown = footKeys(w);
    const add = (k, show, icon, label) => { if (show) it.push(`<button type="button" data-a="sheetOk" data-v="${k}">${ic(icon, 22)}<span>${label}</span></button>`); };
    ['start', 'resume', 'claim', 'close', 'wait'].forEach(k => add(k, c(k) && !shown.includes(k), ACT[k][2], lb(ACT[k][1])));
    add('assign', c('assign') && !shown.includes('assign'), 'users', w.assigneeId || w.teamId ? lb('تغيير المسؤول||Change who is responsible') : lb(ACT.assign[1]));
    add('note', c('note'), 'chat', lb('إضافة ملاحظة||Add a note'));
    add('priority', c('priority') && w.status !== 'closed', 'flag', lb('تغيير الأهمية||Change priority'));
    add('place', c('place') && S.d.buildings.some(b => b.compoundId === w.compoundId), 'pin', M.placeOf(S.d, w).buildingId ? lb('تغيير المكان||Change location') : lb('تحديد المكان||Set location'));
    const b = M.placeOf(S.d, w).buildingId; add('door', !!b, 'homes', lb('سجل المكان||Place history'));
    const u = w.assigneeId && S.d.users.find(x => x.id === w.assigneeId); add('wa', w.status !== 'closed' && !isTech() && u && callable(u.phone), 'send', lb('إرسال للفني بواتساب||Send to the technician on WhatsApp'));
    const k = await sheet(`<h2>${esc(M.title(w)).slice(0, 80)}</h2><div class="menu">${it.join('')}</div>`); if (!k) return;
    if (k === 'door') return go('#/place/' + enc(w.compoundId) + '/' + enc(b));
    if (k === 'wa') return void open('https://wa.me/' + tel(u.phone) + '?text=' + enc((lang === 'ar' ? '*بلاغ صيانة*' : '*Maintenance report*') + '\n' + [w.no, placeText(w), M.title(w), lb(PRIO[w.priority] || PRIO.normal)].filter(Boolean).join('\n') + '\n\n' + location.origin + '/app#' + enc(w.no)), '_blank', 'noopener');
    doIt(k, no);
  }
  const ASK = {
    wait: ['لماذا يتأجل العمل؟||Why is the work on hold?', ['بانتظار قطعة غيار||Waiting for a part', 'الساكن غير موجود||Resident not home', 'بانتظار موافقة||Waiting for approval', 'يحتاج شركة متخصصة||Needs a specialist'], 'تأجيل||Put on hold'],
    return: ['ما الذي يجب على الفني إكماله؟||What should the technician complete?', ['الصور غير واضحة||Photos are not clear', 'العطل ما زال موجوداً||The fault is still there', 'العمل غير مكتمل||Work is incomplete'], 'إرجاع للفني||Send back'],
    reject: ['لماذا يُرفض هذا الأمر؟||Why reject this order?', ['لا يحتاج صيانة الآن||No maintenance needed now', 'مكرر||Duplicate'], 'رفض الأمر||Reject order'],
    note: ['الملاحظة||Note', null, 'إضافة||Add'] };
  const SAID = { start: 'بدأ العمل||Work started', resume: 'استؤنف العمل||Work resumed', claim: 'استلمت الأمر||You took the order', wait: 'أُجّل الأمر||Order put on hold', approve: 'اعتُمد الأمر||Order approved', review: 'اعتُمد الإغلاق||Closing approved', return: 'أُرجع الأمر للفني||Order sent back', reject: 'رُفض الأمر||Order rejected', note: 'أُضيفت الملاحظة||Note added' };
  async function doIt(k, no) {
    if (k === 'close') return go('#/close/' + enc(no)); if (k === 'assign') return go('#/assign/' + enc(no)); if (k === 'place') return go('#/where/' + enc(no));
    const w = orderOf(no); if (!w) return;
    if (k === 'review' && route().p !== 'order') return go('#' + enc(no));   /* المراجعة تبدأ برؤية الصور */
    if (k === 'priority') { const p = await sheet(`<h2>${lb('ما أهمية هذا الأمر؟||How urgent is it?')}</h2><div class="menu">${Object.keys(PRIO).map(x => `<button type="button" data-a="sheetOk" data-v="${x}" aria-pressed="${w.priority === x}">${ic(w.priority === x ? 'check' : 'flag', 22)}<span>${lb(PRIO[x])}</span></button>`).join('')}</div>`); if (p) act({ act: 'priority', no, priority: p }, lb('تغيّرت الأهمية||Priority changed')).then(refresh); return; }
    const op = { act: k, no };
    if (ASK[k]) { const t = await askText(...ASK[k]); if (t == null) return; op.text = t; }
    const r = await act(op, r0(k)); refresh();
    if (r.ok && r.other && k !== 'note') toast(lb(SAID[k]) + lb('، وتوقف مؤقتك على أمر آخر||. Your timer on another order stopped'), 'ok');
    if (r.ok && ['approve', 'review', 'reject', 'return'].includes(k) && route().p === 'order') back();
  }
  const r0 = k => lb(SAID[k]);

  /* ---------- نافذة سفلية (قائمة، سؤال، تأكيد). زر الرجوع في الجوال يغلقها ---------- */
  let sheetEnd = null, sheetVal = null, lastFocus = null;
  const others = () => ['#app', '#foot', '#tabs'].map(s => $(s));
  function sheet(html, cls) {
    lastFocus = document.activeElement; sheetVal = null; $('#toast').className = '';
    $('#over').innerHTML = `<div class="shade" data-a="sheetX"></div><div class="sheet ${cls || ''}" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
    others().forEach(x => { x.inert = true; }); { const st = cur(); history.pushState({ i: st.i + 1, b: st.b, sheet: 1 }, ''); } fillImgs($('#over'));
    const f = $('.sheet [autofocus]') || $('.sheet'); setTimeout(() => f.focus({ preventScroll: true }), 30);
    return new Promise(ok => { sheetEnd = ok; });
  }
  function endSheet(v) { if (!sheetEnd) return; sheetVal = v == null ? null : v; history.back(); }
  function sheetGone() { const f = sheetEnd, v = sheetVal; sheetEnd = null; $('#over').innerHTML = ''; others().forEach(x => { x.inert = false; }); if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true }); f(v); }
  const askText = (t, chips, ok) => sheet(`<form data-form="ask"><h2><label for="askt">${lb(t)}</label></h2>${chips ? `<div class="picks">${chips.map(c => `<button type="button" class="pick" data-a="fillAsk" data-t="${esc(lb(c))}">${lb(c)}</button>`).join('')}</div>` : ''}<textarea id="askt" rows="3" maxlength="500" ${chips ? '' : 'autofocus'}></textarea><button class="btn pri full">${lb(ok)}</button></form>`);
  const confirmBox = (t, s, ok, danger) => sheet(`<h2>${t}</h2>${s ? `<p class="text">${s}</p>` : ''}<div class="two">${btn('sheetOk', ok, { c: danger ? 'bad' : 'pri', d: { v: 1 } })}${btn('sheetX', lb('رجوع||Back'))}</div>`);
  /* عارض الصور: سحب أفقي بين صور الأمر */
  function look(no, i) {
    const w = orderOf(no), l = gallery(w), at = +i, mine = x => x.id && R.can('note', w, who()) && w.status !== 'closed' && (!isTech() || x.by === who().name);
    sheet(`<div class="reel">${l.map(x => `<figure>${img(x.d)}<figcaption><span>${esc(x.t)}<small>${esc(join(x.by, timeTxt(x.at)))}</small></span>${mine(x) ? btn('unshoot', lb('حذف||Delete'), { c: 'sm glass', i: 'del', d: { no, pid: x.id } }) : ''}</figcaption></figure>`).join('')}</div><button type="button" class="ib reel-x" data-a="sheetX" aria-label="${lb('إغلاق||Close')}">${ic('x', 26)}</button>`, 'full');
    const r = $('.reel'); if (r && r.children[at]) r.children[at].scrollIntoView({ behavior: 'instant', inline: 'start', block: 'nearest' });
  }

  /* ---------- الصور ---------- */
  const URLS = new Map();
  async function fillImgs(root) {
    for (const el of $$('img[data-local]', root)) {
      const id = el.dataset.local; if (!URLS.has(id)) { const b = await Q.get('blobs', id); if (b) URLS.set(id, URL.createObjectURL(b.blob)); }
      if (URLS.has(id)) el.src = URLS.get(id); else el.parentNode.classList.add('gone');
    }
  }
  document.addEventListener('error', e => { const t = e.target; if (t.tagName === 'IMG' && t.closest('.shot,figure')) t.parentNode.classList.add('gone'); }, true);
  const pick = cam => new Promise(ok => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; if (cam) i.capture = 'environment'; else i.multiple = true; i.hidden = true; document.body.append(i);
    i.onchange = () => { ok([...i.files]); i.remove(); }; i.oncancel = () => { ok([]); i.remove(); }; i.click();
  });
  /* أكبر ضلع 1600 نقطة: واضحة للمراجعة، وخفيفة على باقة الجوال */
  async function shrink(file) {
    const u = URL.createObjectURL(file), im = new Image();
    try {
      im.src = u; await im.decode(); const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      return await new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('blob'))), 'image/jpeg', .8));
    } finally { URL.revokeObjectURL(u); }
  }
  async function takePhotos(cam, tag, room) {
    const files = await pick(cam), out = []; if (!files.length) return out;
    if (files.length > room) toast(lb('أكثر عدد مسموح: ||Most allowed: ') + room, 'bad');
    for (const f of files.slice(0, room)) {
      try { const id = Q.newId(), blob = await shrink(f); await Q.put('blobs', id, { blob, uid: S.me.id, at: Date.now() }); URLS.set(id, URL.createObjectURL(blob)); out.push({ d: 'local:' + id, tag }); } catch (e) { toast(lb('تعذّر فتح الصورة||The photo could not be opened'), 'bad'); }
    }
    return out;
  }

  /* ---------- النماذج: كل ما يُكتب يُحفظ مسودة، فلا يضيع بالرجوع أو بإغلاق الجوال ---------- */
  const F = { key: '', f: null, t: 0 };
  const draftKey = k => 'draft:' + S.me.id + ':' + k;
  async function openForm(key, make) {
    if (F.key !== key || !F.f) { let d = await Q.get('kv', draftKey(key)); try { const l = JSON.parse(mem.get('draft')); if (l && l.k === draftKey(key) && (!d || l.at > d.at)) d = l; } catch (e) {} F.key = key; F.f = Object.assign(make(), d && d.f); }
    return F.f;
  }
  function saveDraft(now) { if (!F.f) return; clearTimeout(F.t); const k = draftKey(F.key), v = { f: F.f, pids: Q.localIds(F.f), at: Date.now() }; if (now) return Q.put('kv', k, v); F.t = setTimeout(() => Q.put('kv', k, v), 350); }
  async function endForm() { clearTimeout(F.t); const k = draftKey(F.key); F.key = ''; F.f = null; mem.set('draft', null); await Q.del('kv', k); }
  /* عند ترك التطبيق: نسخة فورية (localStorage) لأن قاعدة البيانات قد لا تلحق إن أُغلق في اللحظة نفسها */
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && F.f) { saveDraft(true); mem.set('draft', JSON.stringify({ k: draftKey(F.key), at: Date.now(), f: F.f })); } });
  const formShots = tag => `<div class="shots ${F.f.photos.some(p => p.tag === tag) ? '' : 'none'}" data-shots="${tag}">${F.f.photos.map((p, i) => ({ p, i })).filter(x => x.p.tag === tag).map(x => `<span class="shot">${img(x.p.d)}<button type="button" class="rm" data-a="rmShot" data-i="${x.i}" aria-label="${lb('حذف الصورة||Remove photo')}">${ic('x', 16)}</button></span>`).join('')}${addShots('addShot', { tag })}</div>`;
  const label = (t, id, need) => `<label class="lab" ${id ? `for="${id}"` : ''}>${t}${need ? ` <em>${lb('مطلوب||Required')}</em>` : ''}</label>`;
  const radios = (name, opts, val, c) => `<div class="seg ${c || ''}" role="radiogroup">${opts.map(([v, t, k]) => `<label><input type="radio" name="${name}" data-f="${name}" value="${v}" ${val === v ? 'checked' : ''}><span class="${k || ''}">${t}</span></label>`).join('')}</div>`;

  /* --- إغلاق الأمر --- */
  async function pageClose(no) {
    const w = orderOf(no); if (!w) return top(lb('إغلاق الأمر||Close order'), { back: 1 }) + empty(lb('هذا الأمر ليس عندك||This order is not in your list'));
    const a = w.assetId ? S.d.assets.find(x => x.id === w.assetId) : null, g = w.gaugeId && a ? (a.gauges || []).find(x => x.id === w.gaugeId) : null, ret = R.pendingReturn(w), cks = w.checklist || [], T = R.laborTotals(w, Date.now()), inv = S.d.inv.filter(i => i.compoundId === w.compoundId);
    const f = await openForm('close:' + no, () => ({ notes: ret ? ret.notes || '' : '', photos: [], ck: cks.map(c => ({ value: c.v == null ? '' : String(c.v), status: c.status || (c.done ? 'pass' : ''), photo: '' })), parts: [], assetUp: true, meter: '', gauge: '', cost: '', fu: false, fuText: '' }));
    const have = (w.photos || []).filter(p => p.tag === 'after').length, meter = a && a.meter != null && a.meter !== '', req = (w.reqParts || []);
    return top(lb('إغلاق الأمر||Close order'), { back: 1 }) + `<p class="for">${plate(w)}<span><b>${bd(M.title(w))}</b><small>${esc(placeText(w))}</small></span></p>`
      + (ret ? band('warn', 'undo', lb('أُرجع لإكمال: ||Sent back for: '), esc(ret.reason)) : '')
      + `<form class="form" data-form="close" data-no="${esc(w.no)}">
      <section class="block">${label(lb('ما الذي تم عمله؟||What was done?'), 'c-notes', 1)}<textarea id="c-notes" data-f="notes" rows="3" placeholder="${lb('مثال: غيّرت محبس المغسلة وتأكدت أن التسريب توقف||e.g. Replaced the sink valve and checked the leak stopped')}">${esc(f.notes)}</textarea></section>
      <section class="block" id="c-photos">${label(lb('صور بعد الإصلاح||Photos after the repair'), '', S.d.woPhotoReq && !have)}${have ? `<p class="hint">${lb('صور موجودة في الأمر: ||Already on the order: ')}${have}</p>` : ''}${formShots('after')}</section>
      ${g ? `<section class="block">${label(lb('قراءة ||Reading of ') + esc(g.name) + lb(' بعد الإصلاح|| after the repair'), 'c-g')}<input id="c-g" type="number" step="any" inputmode="decimal" data-f="gauge" value="${esc(f.gauge)}" placeholder="${esc(ltr(limits(g)))}"></section>` : ''}
      ${cks.length ? `<section class="block" id="c-ck"><div class="lab-row"><h2>${lb('قائمة الفحص||Checklist')}</h2><span id="ck-sum"></span></div>${cks.map((c, i) => ckHtml(c, f.ck[i] || (f.ck[i] = { value: '', status: '', photo: '' }), i)).join('')}<button type="button" class="link" data-a="ckAll">${lb('الباقي كله مطابق||Mark the rest as pass')}</button></section>` : ''}
      ${a && a.status === 'down' ? `<section class="block"><label class="tick-row"><input type="checkbox" data-f="assetUp" ${f.assetUp ? 'checked' : ''}><span>${esc(a.name)} ${lb('عاد للعمل||is working again')}</span></label></section>` : ''}
      ${inv.length || req.length ? fold(lb('قطع الغيار||Spare parts'), f.parts.length ? String(f.parts.length) : lb('تُخصم من المخزون||Taken from stock'), `${req.length ? `<p class="hint">${lb('مطلوبة في الخطة: ||Required by the plan: ')}${partList(req)}</p>` : ''}<div id="c-parts">${partsHtml(w)}</div>`, f.parts.length > 0 || req.length > 0, 'f-parts') : ''}
      ${meter || !isTech() ? fold(isTech() ? lb('قراءة العداد||Meter reading') : lb('الوقت والتكلفة||Time and cost'), T.mins ? minsTxt(T.mins) : '', `${isTech() ? '' : `${label(lb('تكلفة العمالة (ريال)||Labour cost (SAR)'), 'c-cost')}<input id="c-cost" type="number" step="any" min="0" inputmode="decimal" data-f="cost" value="${esc(f.cost)}" placeholder="${T.cost || 0}">`}${meter ? `${label(lb('قراءة العداد الآن||Meter reading now') + (a.meterUnit ? ` (${esc(a.meterUnit)})` : ''), 'c-m')}<input id="c-m" type="number" step="any" min="0" inputmode="decimal" data-f="meter" value="${esc(f.meter)}" placeholder="${esc(a.meter)}">` : ''}`, meter && isTech()) : ''}
      ${fold(lb('يحتاج متابعة||Needs a follow-up'), lb('يفتح أمراً جديداً||Opens a new order'), `<label class="tick-row"><input type="checkbox" data-f="fu" ${f.fu ? 'checked' : ''}><span>${lb('افتح أمر متابعة||Open a follow-up order')}</span></label><textarea data-f="fuText" rows="2" aria-label="${lb('ما المطلوب في المتابعة؟||What should the follow-up do?')}" placeholder="${lb('ما المطلوب في المتابعة؟||What should the follow-up do?')}">${esc(f.fuText)}</textarea>`, f.fu, 'f-fu')}
      </form>`;
  }
  const ltr = s => (s ? '\u2066' + s + '\u2069' : '');   /* «12.2 – 14.4 V» بترتيبها داخل حقل عربي */
  const limits = g => (g.min != null && g.max != null ? g.min + ' – ' + g.max : g.max != null ? '≤ ' + g.max : g.min != null ? '≥ ' + g.min : '') + (g.unit ? ' ' + g.unit : '');
  function ckHtml(c, x, i) {
    const type = c.type || 'check', rng = type === 'number' ? Checklist.rangeText(c) : '';
    return `<div class="ck" data-ck="${i}"><p><b>${bd(c.t)}</b>${rng ? ` <small>${bd(rng)}</small>` : ''}${c.crit ? ` <em>${lb('حرج||Critical')}</em>` : ''}</p>
      ${type === 'check' ? radios('ck.' + i + '.status', [['pass', lb('مطابق||Pass'), 'g'], ['flagged', lb('ملاحظة||Note'), 'w'], ['fail', lb('عطل||Fail'), 'b']], x.status) + `<input type="text" data-f="ck.${i}.value" value="${esc(x.value)}" placeholder="${lb('ملاحظة أو قياس||Note or reading')}" aria-label="${lb('ملاحظة أو قياس||Note or reading')}" ${x.status === 'fail' || x.status === 'flagged' || x.value ? '' : 'hidden'}>`
        : type === 'choice' ? radios('ck.' + i + '.value', (c.options || []).map(o => [esc(o.v), bd(o.v), o.bad ? 'b' : 'g']), x.value, 'wrap')
        : `<input type="${type === 'number' ? 'number' : 'text'}" ${type === 'number' ? 'step="any" inputmode="decimal"' : ''} data-f="ck.${i}.value" value="${esc(x.value)}" placeholder="${esc(ltr(rng) || lb('اكتب القيمة||Enter the value'))}" aria-label="${esc(c.t)}">`}
      ${c.photoReq ? `<div class="shots" data-ckshot="${i}">${ckShot(c, x, i)}</div>` : ''}</div>`;
  }
  const ckShot = (c, x, i) => { const u = x.photo || (okSrc(c.photo) ? c.photo : ''); return (u ? `<span class="shot">${img(u)}</span>` : '') + `<button type="button" class="shot add" data-a="ckPhoto" data-i="${i}">${ic('cam', 24)}<span>${u ? lb('تبديل||Replace') : lb('صورة مطلوبة||Photo required')}</span></button>`; };
  function ckSum(w) {
    const el = $('#ck-sum'); if (!el) return; const rows = (w.checklist || []).map((c, i) => { const x = F.f.ck[i], r = Checklist.evaluate(c, x.value, x.status); if ((c.type || 'check') === 'check' && !x.status) { r.missing = true; r.status = ''; } if (c.photoReq && !x.photo && !c.photo) r.missing = true; return { c, r, x }; });
    const left = rows.filter(r => r.r.missing).length, bad = rows.filter(r => r.r.status === 'fail');
    el.innerHTML = `${rows.length - left}/${rows.length}${bad.length ? ` <span class="bad">${lb('أعطال: ||Failed: ')}${bad.length}</span>` : ''}`;
    if (bad.some(r => r.c.crit)) el.innerHTML += `<span class="warn">${lb('سيُفتح أمر متابعة عاجل||An urgent follow-up will open')}</span>`;
    const all = $('[data-a=ckAll]'); if (all) all.hidden = !rows.some(r => (r.c.type || 'check') === 'check' && !r.x.status);
  }
  function partsHtml() {
    return F.f.parts.map((p, i) => { const it = S.d.inv.find(x => x.id === p.id) || p; return `<div class="part"><span><b>${bd(it.name || p.name)}</b><small>${lb('المتوفر ||In stock ')}${it.qty == null ? 0 : it.qty} ${esc(it.unit || '')}</small></span><button type="button" class="ib" data-a="qty" data-i="${i}" data-by="-1" aria-label="${lb('أقل||Less')}">${ic(p.qty > 1 ? 'minus' : 'del', 20)}</button><b class="q">${p.qty}</b><button type="button" class="ib" data-a="qty" data-i="${i}" data-by="1" aria-label="${lb('أكثر||More')}">${ic('plus', 20)}</button></div>`; }).join('')
      + btn('addPart', lb('إضافة قطعة||Add a part'), { c: 'sm', i: 'plus' });
  }
  async function submitClose(no) {
    const f = F.f, w = orderOf(no), op = { act: 'close', no, notes: f.notes, photos: f.photos, parts: f.parts.map(p => ({ id: p.id, qty: p.qty })), checklist: (w.checklist || []).length ? f.ck : [], assetUp: !!f.assetUp, meter: f.meter, gauge: f.gauge, followUp: { on: !!f.fu, text: f.fuText } };
    if (!isTech() && f.cost !== '') op.cost = f.cost;
    const r = await act(JSON.parse(JSON.stringify(op)), lb('أُغلق الأمر||Order closed'), true);
    if (!r.ok) {
      const at = { NOTES: '#c-notes', PHOTO_AFTER: '#c-photos', CHECKLIST: '#c-ck', CHECKLIST_PHOTO: '#c-ck', STOCK: '#f-parts', PART: '#f-parts' }[r.error];
      let el = at && $(at); if (/^CHECKLIST/.test(r.error)) { const i = w.checklist.findIndex(c => r.items.includes(c.t)); el = $(`[data-ck="${i}"]`) || el; }
      if (el) { if (el.tagName === 'DETAILS') el.open = true; el.classList.add('miss'); setTimeout(() => el.classList.remove('miss'), 2600); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (el.focus) el.focus({ preventScroll: true }); }
      return toast(why(r), 'bad');
    }
    if (r.opensFollowUp) toast(lb('أُغلق الأمر، ويُفتح له أمر متابعة||Order closed, and a follow-up order will open'), 'ok');
    await endForm(); finish();
  }

  /* --- بلاغ جديد --- */
  const COMMON = ['تسريب ماء||Water leak', 'المكيف لا يبرد||AC not cooling', 'انقطاع كهرباء||Power cut', 'انسداد||Blocked drain', 'باب أو قفل||Door or lock', 'إنارة||Lighting'];
  async function pageNew(cid, bid) {
    const f = await openForm('new', () => ({ cmp: '', b: '', text: '', title: '', desc: '', prio: 'normal', photos: [], self: false, to: null }));
    if (cid && bid && f.at !== cid + bid) { f.cmp = cid; f.b = bid; f.at = cid + bid; }
    const cs = S.d.compounds; if (!cs.some(c => c.id === f.cmp)) f.cmp = S.cmp || (cs.length === 1 ? cs[0].id : S.d.me.activeCmp && cs.some(c => c.id === S.d.me.activeCmp) ? S.d.me.activeCmp : cs[0] ? cs[0].id : '');
    if (!cs.length) return top(lb('بلاغ جديد||New report')) + empty(lb('حسابك غير مرتبط بمجمع||Your account is not linked to a compound'), lb('اطلب من المدير إضافتك من صفحة المستخدمين في الموقع.||Ask the admin to add you on the website, on the users page.'));
    return top(lb('بلاغ جديد||New report'), { back: 1 }) + `<form class="form" data-form="new">
      <section class="block" id="n-where">${whereHtml()}</section>
      <section class="block">${label(lb('ما المشكلة؟||What is the problem?'), 'n-title', 1)}<div class="picks">${COMMON.map(c => `<button type="button" class="pick" data-a="common" data-t="${esc(lb(c))}">${lb(c)}</button>`).join('')}</div><input id="n-title" type="text" maxlength="140" data-f="title" value="${esc(f.title)}" placeholder="${lb('مثال: ماء تحت مغسلة المطبخ||e.g. Water under the kitchen sink')}">
        <textarea data-f="desc" rows="2" aria-label="${lb('تفاصيل||Details')}" placeholder="${lb('تفاصيل تساعد من سينفّذ (اختياري)||Details that help whoever does it (optional)')}">${esc(f.desc)}</textarea></section>
      <section class="block">${label(lb('صور المشكلة||Photos of the problem'))}${formShots('before')}</section>
      <section class="block">${label(lb('ما أهميتها؟||How urgent is it?'))}${radios('prio', [['low', lb(PRIO.low)], ['normal', lb(PRIO.normal)], ['high', lb(PRIO.high), 'w'], ['urgent', lb(PRIO.urgent), 'b']], f.prio)}<p class="hint" id="n-due">${dueHint()}</p></section>
      <section class="block">${isTech() ? `<label class="tick-row"><input type="checkbox" data-f="self" ${f.self ? 'checked' : ''}><span>${lb('سأنفّذه بنفسي||I will do it myself')}<small>${lb('إن لم تختر، يصل للمشرف ليُسنده.||If not, it goes to the supervisor to assign.')}</small></span></label>` : `${label(lb('من ينفّذه؟||Who will do it?'))}<button type="button" class="choose" data-a="newTo">${ic('users', 22)}<span>${f.to ? esc(f.to.name) : lb('يُحدد لاحقاً||Decide later')}</span>${ic('chev', 18)}</button>`}</section></form>`;
  }
  const dueHint = () => { const n = A.PRIO_DAYS[F.f.prio]; return lb('الموعد: ||Due: ') + (n === 0 ? lb('اليوم||today') : dayTxt(R.addDays(today(), n))); };
  function whereHtml() {
    const f = F.f, cs = S.d.compounds, b = f.b && f.b !== 'general' ? M.building(S.d, f.b) : null, us = b ? S.d.units.filter(u => u.buildingId === b.id) : [], has = S.d.buildings.some(x => x.compoundId === f.cmp);
    const pickCmp = cs.length > 1 ? `<select data-f="cmp" aria-label="${lb('المجمع||Compound')}">${cs.map(c => `<option value="${esc(c.id)}" ${c.id === f.cmp ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : '';
    if (b || f.b === 'general') return label(lb('أين؟||Where?')) + `<div class="picked"><span class="plate s-open ${b && !Place.plate(b.name) ? 'wide' : ''}">${b ? `<span>${esc(Place.plate(b.name) || b.name)}</span>` : ic('layers', 24)}</span><b>${b ? esc(b.name) : lb('المجمع كله||Whole compound')}</b>${btn('unplace', lb('تغيير||Change'), { c: 'sm' })}</div>${us.length > 1 ? `<select data-f="unit" aria-label="${lb('الوحدة||Unit')}"><option value="">${lb('الوحدة غير محددة||Unit not set')}</option>${us.map(u => `<option value="${esc(u.id)}" ${f.unit === u.id ? 'selected' : ''}>${esc(u.code)}</option>`).join('')}</select>` : ''}`;
    return label(lb('أين؟||Where?')) + pickCmp + (has ? rackFind() + rack(f.cmp, 'place', '', 'button') + `<p class="hint rack-e" hidden>${lb('لا يوجد مكان بهذا الاسم||No place matches')}</p><button type="button" class="link" data-a="place" data-b="general">${lb('ليس لفيلا محددة||Not a specific villa')}</button>` : `<input type="text" data-f="text" maxlength="80" value="${esc(f.text)}" placeholder="${lb('رقم الفيلا أو المكان||Villa number or place')}">`);
  }
  async function submitNew() {
    const f = F.f, op = { act: 'new', compoundId: f.cmp, title: f.title, desc: f.desc, priority: f.prio, photos: f.photos, placeId: f.b === 'general' ? 'general' : f.unit ? 'u:' + f.unit : f.b ? 'b:' + f.b : '', placeText: f.text };
    if (isTech() ? f.self : f.to) op.assign = isTech() ? { kind: 'u', id: who().id } : { kind: f.to.kind, id: f.to.id };
    if (!f.title.trim()) { const el = $('#n-title'); el.classList.add('miss'); setTimeout(() => el.classList.remove('miss'), 2600); el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); return toast(lb('اكتب المشكلة||Describe the problem'), 'bad'); }
    if (!f.b && !f.text.trim() && S.d.buildings.some(b => b.compoundId === f.cmp) && !(await confirmBox(lb('لم تحدد المكان||No location set'), lb('بدون المكان قد يتأخر من سينفّذ.||Without it, whoever does the work may lose time.'), lb('إرسال بدونه||Send anyway')))) return $('#n-where').scrollIntoView({ block: 'start' });
    const r = await act(JSON.parse(JSON.stringify(op)), isTech() && !f.self ? lb('سُجّل البلاغ، ويصل للمشرف||Report saved. It goes to the supervisor') : lb('سُجّل البلاغ||Report saved')); if (!r.ok) return;
    await endForm(); finish();
  }
  const personRow = (k, id, name, s, on, icon) => `<button type="button" class="who" data-a="${on.a}" data-kind="${k}" data-id="${esc(id)}" data-name="${esc(name)}" aria-pressed="${!!on.on}"><span class="av">${icon ? ic(icon, 22) : esc((String(name || '').trim()[0] || '؟').toUpperCase())}</span><span><b>${bd(name)}</b><small>${s}</small></span>${on.on ? ic('check', 22) : ''}</button>`;
  const loadTxt = c => (c.w ? lb('يعمل الآن، ||Working now, ') : '') + (c.n ? cnt(c.n, 'order') + (c.late ? lb('، منها متأخر: ||, late: ') + c.late : '') : lb('بلا أوامر الآن||No orders now'));
  function peopleHtml(w, a) {
    const c = M.candidates(S.d, w, today());
    return (c.people.length ? `<h2 class="sub">${lb('الفنيون||Technicians')}</h2><div class="whos">${c.people.map(p => personRow('u', p.u.id, p.u.name, (p.inTeam ? lb('من الفريق||In the team') + CM() : '') + loadTxt(p), { a, on: w.assigneeId === p.u.id })).join('')}</div>` : empty(lb('لا يوجد فنيون في هذا المجمع||No technicians in this compound'), lb('يضيفهم المدير من صفحة المستخدمين في الموقع.||The admin adds them on the website, on the users page.')))
      + (c.teams.length ? `<h2 class="sub">${lb('أو فريق، ويستلمه أحد أعضائه||Or a team, and one of its members takes it')}</h2><div class="whos">${c.teams.map(t => personRow('t', t.t.id, t.t.name, t.n ? lb('ينتظر الاستلام: ||Waiting to be taken: ') + t.n : lb('لا شيء ينتظر||Nothing waiting'), { a, on: !w.assigneeId && w.teamId === t.t.id }, 'users')).join('')}</div>` : '');
  }
  function pageAssign(no) {
    const w = orderOf(no); if (!w) return top(lb('إسناد||Assign'), { back: 1 }) + empty(lb('هذا الأمر ليس عندك||This order is not in your list'));
    return top(lb('من ينفّذ الأمر؟||Who will do it?'), { back: 1 }) + `<p class="for">${plate(w)}<span><b>${bd(M.title(w))}</b><small>${esc(placeText(w))}</small></span></p><section class="sec">${peopleHtml(w, 'assignTo')}</section>${w.assigneeId || w.teamId ? `<div class="pad"><button type="button" class="btn full" data-a="assignTo" data-kind="" data-id="">${lb('إلغاء الإسناد||Unassign')}</button></div>` : ''}`;
  }
  function pageWhere(no) {
    const w = orderOf(no); if (!w) return top(lb('المكان||Place'), { back: 1 }) + empty(lb('هذا الأمر ليس عندك||This order is not in your list'));
    const typed = join(w.bname, w.unitCode);
    return top(lb('أين المكان؟||Where is it?'), { back: 1 }) + `<p class="for">${plate(w)}<span><b>${bd(M.title(w))}</b><small>${typed ? lb('المكتوب في البلاغ: ||Written in the report: ') + esc(typed) : ''}</small></span></p><section class="block">${rackFind()}${rack(w.compoundId, 'whereTo', M.placeOf(S.d, w).buildingId, 'button')}<p class="hint rack-e" hidden>${lb('لا يوجد مكان بهذا الاسم||No place matches')}</p><button type="button" class="link" data-a="whereTo" data-b="general">${lb('ليس لفيلا محددة||Not a specific villa')}</button></section>`;
  }

  /* ---------- ما لم يُرسل أو لم يُقبل ---------- */
  const OPS = { start: 'بدء العمل||Start work', resume: 'استئناف العمل||Resume work', timer: 'المؤقت||Timer', wait: 'تأجيل||Put on hold', close: 'إغلاق الأمر||Close order', note: 'ملاحظة||Note', photo: 'صور||Photos', unphoto: 'حذف صورة||Delete a photo', assign: 'إسناد||Assign', claim: 'استلام الأمر||Take the order',
    approve: 'اعتماد الأمر||Approve order', reject: 'رفض الأمر||Reject order', review: 'اعتماد الإغلاق||Approve closing', return: 'إرجاع للفني||Send back', place: 'تحديد المكان||Set location', priority: 'تغيير الأهمية||Change priority', new: 'بلاغ جديد||New report', pr: 'طلب شراء||Purchase request' };
  function opHtml(o) {
    const w = o.no ? orderOf(o.no) : null, pr = o.pr && S.d.prs.find(p => p.no === o.pr), text = o.text || o.notes || o.desc || '', ph = Q.shots(o).map(s => s.get()).filter(okSrc), f = o.failed, gone = f && /^(ALREADY_CLOSED|STATE|TAKEN|NOT_FOUND|FORBIDDEN)$/.test(f.error);
    const b = !f ? '' : [(o.act === 'new' || (o.act === 'close' && !gone)) && btn('reopen', lb('تعديل وإرسال||Edit and send'), { c: 'sm pri', d: { cid: o.cid } }), !gone && !/^(new|close)$/.test(o.act) && btn('retry', lb('إعادة المحاولة||Try again'), { c: 'sm pri', d: { cid: o.cid } }),
      w && (text || ph.length) && /^(close|wait|note)$/.test(o.act) && !/^(NOT_FOUND|FORBIDDEN)$/.test(f.error) && btn('asNote', lb('إضافته كملاحظة وصور||Add as a note and photos'), { c: 'sm', d: { cid: o.cid } }), btn('dropOp', lb('حذف||Delete'), { c: 'sm', d: { cid: o.cid } })].filter(Boolean).join('');
    return `<li class="op"><b>${lb(OPS[o.act] || '')}${CM()}${esc(o.act === 'new' ? o.title : w ? M.title(w) : pr ? pr.title : o.no || o.pr || '')}</b>${f ? `<p class="bad">${why(f)}</p>` : ''}${text ? `<p class="text">${esc(text)}</p>` : ''}${ph.length ? `<div class="shots">${ph.map(u => `<span class="shot">${img(u)}</span>`).join('')}</div>` : ''}<small>${timeTxt(o.at)}</small>${b ? `<div class="band-b">${b}</div>` : ''}</li>`;
  }
  function pageOutbox() {
    const f = failed(), p = pending();
    return top(lb('ما لم يُرسل||Not sent yet'), { back: 1 }) + (f.length ? `<section class="sec"><h2>${lb('لم يُقبل||Not accepted')}<span class="n">${f.length}</span></h2><ul class="ops">${f.map(opHtml).join('')}</ul></section>` : '')
      + (p.length ? `<section class="sec"><h2>${lb('ينتظر الإرسال||Waiting to be sent')}<span class="n">${p.length}</span></h2><p class="hint in">${lb('يُرسل وحده عند وجود إنترنت، بالترتيب نفسه.||It is sent by itself when you are online, in this order.')}</p><ul class="ops">${p.map(opHtml).join('')}</ul></section>` : '')
      + (f.length + p.length ? '' : empty(lb('كل شيء أُرسل||Everything is sent')));
  }
  const opOf = cid => S.ops.find(o => o.cid === cid);
  async function reopen(cid) {
    const o = opOf(cid); if (!o) return; let key, f;
    if (o.act === 'new') { key = 'new'; const to = o.assign || {}, who1 = to.kind === 'u' ? S.d.users.find(u => u.id === to.id) : to.kind === 't' ? S.d.teams.find(t => t.id === to.id) : null, pid = String(o.placeId || ''), u = pid.startsWith('u:') ? S.d.units.find(x => x.id === pid.slice(2)) : null;
      f = { cmp: o.compoundId, b: pid === 'general' ? pid : u ? u.buildingId : pid.slice(2), unit: u ? u.id : '', text: o.placeText || '', title: o.title, desc: o.desc || '', prio: o.priority, photos: o.photos || [], self: !!(isTech() && to.id), to: !isTech() && who1 ? { kind: to.kind, id: who1.id, name: who1.name } : null }; }
    else { key = 'close:' + o.no; f = { notes: o.notes, photos: o.photos || [], ck: o.checklist || [], parts: (o.parts || []).map(p => Object.assign({ name: (S.d.inv.find(i => i.id === p.id) || {}).name || '' }, p)), assetUp: o.assetUp, meter: o.meter || '', gauge: o.gauge || '', cost: o.cost == null ? '' : o.cost, fu: !!(o.followUp && o.followUp.on), fuText: (o.followUp || {}).text || '' }; if (!f.ck.length) delete f.ck; }
    await Q.put('kv', draftKey(key), { f, pids: Q.localIds(f), at: Date.now() }); await Q.del('ops', cid); F.key = ''; F.f = null; await load();
    go(o.act === 'new' ? '#/new' : '#/close/' + enc(o.no));
  }
  async function asNote(cid) {
    const o = opOf(cid); if (!o) return; const text = (o.act === 'close' ? lb('عمل لم يُسجّل عند الإغلاق: ||Work not recorded at closing: ') : '') + (o.text || o.notes || ''), ph = (o.photos || []).slice();
    await Q.del('ops', cid); await load();
    if (text.trim()) await act({ act: 'note', no: o.no, text }, r0('note'));
    if (ph.length) await act({ act: 'photo', no: o.no, photos: ph }, lb('أُضيفت الصور||Photos added'));
    refresh();
  }

  /* ---------- التنبيهات ---------- */
  const b64 = b => (b ? btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');
  const Push = {
    can: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    on() { return this.can && Notification.permission === 'granted' && !!mem.get('push'); },
    ask() { return this.can && Notification.permission !== 'denied' && !this.on() && S.net && !(+mem.get('pushNo') > Date.now()); },
    async link(test, fresh) {
      const who = S.me.id + lang, { key } = await Q.api('GET', '/api/tech/push'), g = await navigator.serviceWorker.ready; let s = await g.pushManager.getSubscription();
      if (s && (fresh || b64(s.options.applicationServerKey) !== key)) { await s.unsubscribe(); s = null; }
      s = s || await g.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const r = await Q.api('POST', '/api/tech/push', { sub: s.toJSON(), lang, test: !!test }, { timeout: 45000 });
      if (r.gone && !fresh) return this.link(test, true);   /* خدمة التوصيل لا تعرف هذا الاشتراك: اشتراك جديد، مرة واحدة */
      mem.set('push', who); mem.set('pushAt', String(Date.now())); return r.ok;
    },
    /* بعد كل تحديث ناجح: قد ينسى الخادم أو خدمة التوصيل أو المتصفح هذا الجوال، فيشترك من جديد وحده. وكل يوم مرة لأن مفتاح الخادم قد يتبدل */
    async keep(gone) {
      const age = Date.now() - (+mem.get('pushAt') || 0), who = S.me.id + lang; if (!this.on() || age < 12e4) return;
      try {
        const lost = gone || !(await (await navigator.serviceWorker.ready).pushManager.getSubscription()); if (!lost && age < DAY && mem.get('push') === who) return;
        mem.set('pushAt', String(Date.now())); await this.link(false, lost);
      } catch (e) { mem.set('pushAt', String(Date.now() - DAY)); }
    },
    async start() {
      if (await Notification.requestPermission() !== 'granted') {
        const den = Notification.permission === 'denied'; if (!den) mem.set('pushNo', String(Date.now() + 7 * DAY));   /* الممنوع يُعرض من جديد متى سُمح به */
        toast(den ? lb('التنبيهات ممنوعة من إعدادات الجوال||Notifications are blocked in the phone settings') : lb('لم تُشغّل التنبيهات||Notifications stay off')); return refresh();
      }
      try { const ok = await this.link(true); toast(ok ? lb('التنبيهات تعمل، ووصلك تنبيه تجريبي||Notifications are on. A test one was sent') : lb('شُغّلت، لكن لم يصل التنبيه التجريبي||Turned on, but the test did not arrive'), ok ? 'ok' : 'bad'); }
      catch (e) { console.error(e); toast(e instanceof Q.ApiError ? lb('لا يوجد اتصال بالخادم. حاول بعد قليل||The server cannot be reached. Try again shortly') : lb('تعذّر تشغيل التنبيهات على هذا الجوال||Notifications could not be turned on for this phone'), 'bad'); }
      refresh();
    },
    async stop() {
      mem.set('push', null); mem.set('pushNo', String(Date.now() + 30 * DAY));
      try { const g = await navigator.serviceWorker.getRegistration('/app'), s = g && await g.pushManager.getSubscription(); if (s) { await s.unsubscribe(); await Q.api('POST', '/api/tech/push', { off: s.endpoint }); } } catch (e) {}
    }
  };
  const Install = {
    ev: null, android: /android/i.test(navigator.userAgent), ios: /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    in: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || /^android-app:/.test(document.referrer),
    can() { return !this.in && !!(this.ev || this.ios); }, ask() { return this.can() && !mem.get('instNo'); }
  };
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); Install.ev = e; refresh(); });
  addEventListener('appinstalled', () => { Install.ev = null; Install.in = true; refresh(); });

  /* ---------- حسابي ---------- */
  const setRow = (a, icon, t, s, d) => `<button type="button" class="set" data-a="${a}" ${d || ''}>${ic(icon, 22)}<span><b>${t}</b>${s ? `<small>${s}</small>` : ''}</span></button>`;
  const setLink = (h, icon, t, s, c) => `<a class="set" href="${h}">${ic(icon, 22)}<span><b>${t}</b>${s ? `<small class="${c || ''}">${s}</small>` : ''}</span></a>`;
  function pageMe() {
    const m = S.d.me, n = S.ops.length, on = Push.on(), den = Push.can && Notification.permission === 'denied';
    return top(lb('حسابي||My account'), { more: syncBtn() }) + `<section class="block id"><b>${esc(m.name)}</b><p>${esc(join(lb(ROLE[m.role] || ''), S.d.compounds.length > 3 ? '' : S.d.compounds.map(c => c.name)))}</p></section>
      <div class="sets">${n ? setLink('#/outbox', failed().length ? 'alert' : 'clock', lb('ما لم يُرسل||Not sent yet'), failed().length ? lb('لم يُقبل: ||Not accepted: ') + cnt(failed().length, 'change') : cnt(n, 'change'), failed().length ? 'bad' : '') : ''}
      ${!Push.can ? `<div class="set">${ic('bell', 22)}<span><b>${lb('التنبيهات||Notifications')}</b><small>${Install.ios && !Install.in ? lb('أضف التطبيق إلى الشاشة الرئيسية أولاً، ثم شغّلها من هنا.||Add the app to your Home Screen first, then turn them on here.') : lb('هذا المتصفح لا يدعمها. افتح التطبيق من Chrome.||This browser does not support them. Open the app in Chrome.')}</small></span></div>`
        : den ? `<div class="set">${ic('bell', 22)}<span><b>${lb('التنبيهات||Notifications')}</b><small class="bad">${lb('ممنوعة. اسمح بها من إعدادات الجوال، ثم التطبيقات، ثم أملاكي.||Blocked. Allow them in the phone settings, under Apps, Amlaki.')}</small></span></div>`
        : `<div class="set">${ic('bell', 22)}<span><b>${lb('التنبيهات||Notifications')}</b><small class="${on ? 'good' : ''}">${on ? lb('تعمل||On') : lb('متوقفة||Off')}</small></span>${on ? btn('pushTest', lb('تجربة||Test'), { c: 'sm' }) + btn('pushOff', lb('إيقاف||Turn off'), { c: 'sm' }) : btn('push', lb('تشغيل||Turn on'), { c: 'sm pri' })}</div>`}
      ${Install.can() ? (Install.ios ? `<div class="set">${ic('down', 22)}<span><b>${lb('إضافة إلى الشاشة الرئيسية||Add to Home Screen')}</b><small>${lb('من زر المشاركة في Safari اختر «إضافة إلى الشاشة الرئيسية».||From the share button in Safari choose “Add to Home Screen”.')}</small></span></div>` : setRow('install', 'down', lb('إضافة إلى الشاشة الرئيسية||Add to home screen'))) : ''}
      ${Install.android && !Install.in && !Install.can() ? setLink('/install', 'down', lb('تنزيل تطبيق الأندرويد||Download the Android app')) : ''}
      <div class="set">${ic('globe', 22)}<span><b>${lb('اللغة||Language')}</b></span>${radios('lang', [['ar', 'العربية'], ['en', 'English']], lang, 'mini')}</div>
      <div class="set">${ic('moon', 22)}<span><b>${lb('المظهر||Theme')}</b></span>${radios('theme', [['auto', lb('تلقائي||Auto')], ['light', lb('فاتح||Light')], ['dark', lb('داكن||Dark')]], theme, 'mini')}</div>
      ${isTech() ? '' : setRow('web', 'homes', lb('فتح الموقع الكامل||Open the full website'), lb('التقارير والأصول والفواتير والإعدادات||Reports, assets, invoices and settings'))}
      ${setLink('#/pw', 'lock', lb('تغيير كلمة المرور||Change password'))}${setRow('logout', 'out', lb('تسجيل الخروج||Sign out'))}</div>
      <p class="hint in">${S.at ? lb('آخر تحديث: ||Last updated: ') + ago(S.at) : ''}</p>`;
  }
  const pwForm = first => `<form class="form" data-form="pw"><section class="block">${label(lb('كلمة المرور الحالية||Current password'), 'p-cur')}<input id="p-cur" name="current" type="password" autocomplete="current-password" required maxlength="200">
    ${label(lb('كلمة المرور الجديدة||New password'), 'p-new')}<input id="p-new" name="next" type="password" autocomplete="new-password" required minlength="6" maxlength="200"><p class="hint">${lb('6 أحرف على الأقل. ستطلب بقية أجهزتك الدخول من جديد.||At least 6 characters. Your other devices will ask you to sign in again.')}</p><p class="msg" role="alert"></p>
    <button class="btn pri full">${lb('حفظ كلمة المرور||Save password')}</button>${first ? `<button type="button" class="link" data-a="logout">${lb('تسجيل الخروج||Sign out')}</button>` : ''}</section></form>`;

  /* ---------- قبل الدخول ---------- */
  const brand = s => `<section class="sign s-open brand"><div class="sign-a"><span class="sign-n"><img src="/logo-mark.svg" width="56" height="56" alt=""></span><span class="sign-t"><h1>${lb('أملاكي||Amlaki')}</h1><small>${s}</small></span></div></section>`;
  function gatePage(g) {
    if (g === 'pw') return `<div class="gate">${brand(lb('اختر كلمة مرور خاصة بك قبل المتابعة||Choose your own password to continue'))}${pwForm(true)}</div>`;
    if (g === 'role') return `<div class="gate">${brand(esc(S.me.name || ''))}${empty(lb('هذا التطبيق لأوامر الصيانة||This app is for maintenance orders'), lb('عملك في المخزون والمشتريات على الموقع نفسه.||Your work with stock and purchases is on the website.'), btn('web', lb('فتح الموقع||Open the website'), { c: 'pri' }) + btn('logout', lb('تسجيل الخروج||Sign out')))}</div>`;
    return `<div class="gate">${brand(lb('أوامر الصيانة على جوالك||Maintenance orders on your phone'))}<form class="form" data-form="login"><section class="block">${S.msg ? `<p class="msg info">${S.msg}</p>` : ''}
      ${label(lb('اسم المستخدم||Username'), 'l-u')}<input id="l-u" name="u" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr" required maxlength="200" value="${esc((S.me && S.me.u) || '')}">
      ${label(lb('كلمة المرور||Password'), 'l-p')}<div class="pwbox"><input id="l-p" name="p" type="password" autocomplete="current-password" dir="ltr" required maxlength="200"><button type="button" class="link" data-a="showPw">${lb('إظهار||Show')}</button></div>
      <p class="msg" role="alert"></p><button class="btn pri full">${lb('دخول||Sign in')}</button><p class="hint">${lb('نفس اسمك وكلمة مرورك في الموقع. إن نسيتها فاطلبها من المدير.||The same name and password as the website. If you forgot them, ask the admin.')}</p></section></form>
      <button type="button" class="link" data-a="lang">${lang === 'ar' ? 'English' : 'العربية'}</button></div>`;
  }
  const firstLoad = () => (S.net ? `<div class="load">${ic('sync', 30)}<p>${lb('جارٍ تحميل أوامرك…||Loading your orders…')}</p><p class="late">${lb('الخادم كان نائماً، وقد يحتاج دقيقة ليستيقظ.||The server was asleep and may need a minute to wake up.')}</p></div>`
    : empty(lb('لا يوجد اتصال بالخادم||The server cannot be reached'), lb('افتح التطبيق مرة وأنت متصل بالإنترنت ليحفظ أوامرك على الجوال.||Open the app once while online so it can save your orders on this phone.'), btn('sync', lb('إعادة المحاولة||Try again'), { c: 'pri' })));
  async function login(form) {
    const m = $('.msg[role=alert]', form), b = $('.btn', form), slow = setTimeout(() => { m.className = 'msg info'; m.textContent = lb('الخادم كان نائماً، وقد يحتاج دقيقة ليستيقظ.||The server was asleep and may need a minute to wake up.'); }, 5000);
    b.disabled = true; m.textContent = '';
    try {
      const u = form.elements.u.value.trim(), r = await Q.api('POST', '/api/login', { u, p: form.elements.p.value }, { timeout: 90000 });
      if (S.me && S.me.id !== r.user.id) { S.snap = S.d = null; S.ops = []; S.cmp = ''; }
      S.me = { id: r.user.id, name: r.user.name, role: r.user.role, u }; await Q.put('kv', 'me', S.me); await Q.del('kv', 'bye'); mem.set('push', mem.get('push') && 'again'); S.gate = r.mustChange ? 'pw' : ''; S.msg = '';
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
      await load(); await render(); scrollTo(0, 0); sync();
    } catch (e) {
      m.className = 'msg bad'; b.disabled = false;
      m.textContent = e.code === 'BAD_LOGIN' ? lb('الاسم أو كلمة المرور غير صحيحة||Wrong username or password') : e.code === 'LOCKED' || e.status === 429 ? lb('محاولات كثيرة. حاول بعد ||Too many tries. Try again in ') + span((e.data.retryAfterSec || 300) * 1000) : lb('لا يوجد اتصال بالخادم. تأكد من الإنترنت وحاول من جديد||The server cannot be reached. Check your internet and try again');
    } finally { clearTimeout(slow); }
  }
  async function savePw(form) {
    const m = $('.msg[role=alert]', form), b = $('.btn', form); b.disabled = true; m.textContent = '';
    try {
      await Q.api('POST', '/api/password', { current: form.elements.current.value, next: form.elements.next.value });
      toast(lb('تغيّرت كلمة المرور||Password changed'), 'ok'); if (S.gate) { S.gate = ''; await render(); sync(); } else back();
    } catch (e) {
      b.disabled = false; m.className = 'msg bad';
      m.textContent = e.code === 'BAD_CURRENT' ? lb('كلمة المرور الحالية غير صحيحة||The current password is wrong') : e.code === 'BAD_NEW' ? lb('كلمة المرور الجديدة قصيرة||The new password is too short') : e.status === 401 ? lb('انتهت الجلسة. ادخل من جديد||Your session ended. Sign in again') : lb('تعذّر الحفظ. حاول من جديد||Could not save. Try again');
      if (e.status === 401) lockOut();
    }
  }
  async function logout() {
    const n = S.ops.length;
    if (!(await confirmBox(lb('تسجيل الخروج؟||Sign out?'), n ? lb('على الجوال ما لم يُرسل: ||Not sent yet from this phone: ') + cnt(n, 'change') + lb('. الخروج الآن يحذفها نهائياً.||. Signing out now deletes them for good.') : lb('تتوقف التنبيهات على هذا الجوال.||Notifications stop on this phone.'), n ? lb('خروج وحذفها||Sign out and delete') : lb('خروج||Sign out'), !!n))) return;
    await Q.put('kv', 'bye', 1); await Push.stop(); mem.set('pushNo', null); bye(); await Q.wipe(S.me.id); await Q.del('kv', 'me');
    Object.assign(S, { me: null, snap: null, ops: [], d: null, cmp: '', gate: 'login', msg: '', q: '', kind: '', view: 'open', old: null }); S.logs.clear(); S.extra.clear(); S.places.clear(); mem.set('cmp', null); mem.set('draft', null); F.key = ''; F.f = null;
    history.replaceState({ i: 0, b: 0 }, '', '#/home'); render();
  }
  /* خرج وهو بلا إنترنت: تُغلق الجلسة على الخادم عند أول اتصال */
  async function bye() { try { await Q.api('POST', '/api/logout', {}); await Q.del('kv', 'bye'); } catch (e) { if (e.status === 401) await Q.del('kv', 'bye'); } }
  async function openWeb() {
    try { await Q.api('POST', '/api/tech/web', {}); }
    catch (e) {
      if (e.code !== 'OTHER_USER') return e.status === 401 ? lockOut() : toast(lb('يحتاج فتح الموقع إلى إنترنت||Opening the website needs internet'), 'bad');
      if (!(await confirmBox(lb('الموقع مفتوح باسم ||The website is open as ') + esc(e.data.name || ''), lb('سيُسجَّل خروجه من الموقع على هذا الجوال، وتدخل أنت.||They will be signed out of the website on this phone, and you will be signed in.'), lb('دخول باسمي||Sign in as me')))) return;
      try { await Q.api('POST', '/api/tech/web', { force: true }); } catch (x) { return toast(lb('يحتاج فتح الموقع إلى إنترنت||Opening the website needs internet'), 'bad'); }
    }
    location.href = '/';
  }

  /* ---------- التنقل. كل صفحة رابط بعد # ، وحالة التاريخ {i: ترتيبها، b: آخر صفحة رئيسية قبلها، y: موضع التمرير} ---------- */
  const TOP = { home: 1, orders: 1, villas: 1, me: 1 }, FORMS = { close: 1, new: 1, pw: 1 };
  function route(h) {
    h = (h == null ? location.hash : h).replace(/^#/, ''); const de = x => { try { return decodeURIComponent(x); } catch (e) { return x; } };
    if (h && h[0] !== '/') return { p: 'order', no: de(h), a: [] };
    const a = h.split('/').slice(1).map(de); return { p: PAGES[a[0]] ? a[0] : 'home', a: a.slice(1) };
  }
  const PAGES = {
    home: () => (isTech() ? homeTech() : decides() ? homeBoss() : pageOrders()), orders: pageOrders, villas: pageVillas, me: pageMe, outbox: pageOutbox, place: r => pagePlace(r.a[0], r.a[1] || ''), order: r => pageOrder(r.no),
    new: r => pageNew(r.a[0], r.a[1]), close: r => pageClose(r.a[0]), assign: r => pageAssign(r.a[0]), where: r => pageWhere(r.a[0]), pw: () => top(lb('تغيير كلمة المرور||Change password'), { back: 1 }) + pwForm()
  };
  const footOf = r => (r.p === 'order' ? footOrder(r.no) : r.p === 'close' && F.f ? btn('submit', lb(ACT.close[1]), { c: 'ok', i: 'check' }) : r.p === 'new' && F.f ? btn('submit', lb('إرسال البلاغ||Send report'), { c: 'pri', i: 'send' }) : '');
  function tabsHtml(p) {
    const g = isTech() ? M.mine(S.d) : null, n = g ? g.back.length + g.todo.length : decides() ? M.decisions(S.d, S.cmp, today()).filter(x => M.KIND[x.k] !== 'watch').length : 0;
    const home = ['home', isTech() ? 'tool' : decides() ? 'stamp' : 'tool', isTech() ? lb('عملي||My work') : decides() ? lb('القرارات||Decisions') : lb('الأوامر||Orders'), n], add = ['new', 'plus', lb('بلاغ جديد||New report')], villas = ['villas', 'homes', lb('الفلل||Villas')], me = ['me', 'user', lb('حسابي||Me'), S.ops.some(o => o.failed) ? '!' : ''];
    const l = isTech() ? [home, add, me] : decides() ? [home, ['orders', 'tool', lb('الأوامر||Orders')], add, villas, me] : viewer() ? [home, villas, me] : [home, add, villas, me];
    return l.map(([k, i, t, c]) => `<a href="#/${k}" data-tab="${k}" class="${k === 'new' ? 'add' : ''}" ${p === k ? 'aria-current="page"' : ''}><span class="ti">${ic(i, 24)}${c ? `<i>${c}</i>` : ''}</span><span>${t}</span></a>`).join('');
  }
  let seq = 0, drawn = '', lastHtml = '';
  /* keep = إعادة رسم الصفحة نفسها ببيانات أحدث: يبقى التمرير والتركيز وما فُتح من أقسام */
  async function render(o) {
    const n = ++seq, r = route(), keep = !!(o && o.keep) && drawn === location.hash + S.gate; let h, foot = '', tab = false;
    if (S.gate) h = gatePage(S.gate); else if (!S.d) h = firstLoad();
    else { h = await PAGES[r.p](r); if (n !== seq) return; foot = footOf(r); tab = !!TOP[r.p]; }
    const all = h + foot + (tab ? tabsHtml(r.p) : ''); if (keep && all === lastHtml) return paintNet();
    const app = $('#app'), y = scrollY, open = keep ? $$('details[open]>summary b', app).map(x => x.textContent) : [], act = keep && app.contains(document.activeElement) ? document.activeElement : null, key = act && (act.id ? '#' + act.id : act.dataset.a ? `[data-a="${act.dataset.a}"]${act.dataset.no ? `[data-no="${CSS.escape(act.dataset.no)}"]` : ''}` : act.getAttribute('href') ? `a[href="${CSS.escape(act.getAttribute('href'))}"]` : '');
    app.innerHTML = h; $('#foot').innerHTML = foot; const nav = $('#tabs'); nav.hidden = !tab; nav.innerHTML = tab ? tabsHtml(r.p) : ''; document.body.className = (tab ? 'has-tabs' : '') + (foot ? ' has-foot' : '');
    if (open.length) $$('details', app).forEach(d => { if (open.includes($('b', d).textContent)) d.open = true; });
    drawn = location.hash + S.gate; lastHtml = all; fillImgs(app); paintNet();
    if (r.p === 'close' && F.f && !S.gate) ckSum(orderOf(r.a[0]) || {});
    if (keep) { scrollTo(0, y); const f = key && $(key, app); if (f) f.focus({ preventScroll: true }); } else { const t = $('h1', app); if (t && !S.gate) { t.tabIndex = -1; t.focus({ preventScroll: true }); } }
  }
  function refresh() {
    if (S.gate) return paintNet(); const r = route(), f = document.activeElement;
    if ((FORMS[r.p] && drawn === location.hash) || (f && f.dataset && f.dataset.in && $('#app').contains(f))) return paintNet();   /* لا نعيد رسم ما يكتب فيه المستخدم */
    if (f && f.id === 'q') { $('#list').innerHTML = listHtml(); return paintNet(); }
    render({ keep: 1 });
  }
  const cur = () => (history.state && history.state.i != null ? history.state : { i: 0, b: TOP[route().p] ? 0 : -1 });
  let then = null;
  history.scrollRestoration = 'manual';
  function turn(y) { S.all = false; if (S.fresh && !FORMS[route().p]) return location.reload(); return render().then(() => scrollTo(0, y || 0)); }
  async function go(h, swap) {
    if (sheetEnd) await closeSheet();
    const st = cur(), t = TOP[route(h).p]; saveDraft(true);
    if (swap) history.replaceState({ i: st.i, b: t ? st.i : st.b < st.i ? st.b : -1 }, '', h);
    else { history.replaceState(Object.assign({}, st, { y: scrollY }), ''); history.pushState({ i: st.i + 1, b: t ? st.i + 1 : st.b }, '', h); }
    return turn(0);
  }
  const back = () => (cur().i > 0 ? history.back() : go('#/home', true));
  /* انتهى النموذج: نعود إلى القائمة التي بدأ منها، لا إلى الأمر الذي أُغلق */
  function finish() { const st = cur(); if (st.b >= 0 && st.b < st.i) return history.go(st.b - st.i); if (!st.i) return go('#/home', true); then = () => go('#/home', true); history.go(-st.i); }
  /* الرجوع من أي تبويب يعود للرئيسية ثم يخرج، كبقية تطبيقات الأندرويد */
  function goTab(k) {
    const h = '#/' + k, at = route().p, st = cur(); if (k === 'new') return go(h); if (k === at) return scrollTo({ top: 0, behavior: 'smooth' });
    if (k !== 'home') return go(h, at !== 'home'); if (!st.i) return go(h, true);
    then = () => (route().p === 'home' ? turn(0) : go(h, true)); history.go(-st.i);
  }
  addEventListener('popstate', () => {
    if (sheetEnd) return sheetGone();
    if (history.state && history.state.sheet) return history.back();   /* «للأمام» إلى نافذة أُغلقت */
    if (!history.state) history.replaceState({ i: 1, b: TOP[route().p] ? 1 : -1 }, '');
    saveDraft(true); if (then) { const f = then; then = null; return f(); }
    turn(history.state.y);
  });

  /* ---------- الأزرار ---------- */
  const closeSheet = () => new Promise(ok => { if (!sheetEnd) return ok(); const f = sheetEnd; sheetEnd = v => { f(v); ok(); }; endSheet(null); });
  const redraw = (sel, html) => { const el = $(sel); if (el) { el.innerHTML = html; fillImgs(el); } };
  const redrawShots = tag => { const el = $(`[data-shots="${tag}"]`); if (el) { el.outerHTML = formShots(tag); fillImgs($(`[data-shots="${tag}"]`)); } };
  async function prSheet(no) {
    const p = S.d.prs.find(x => x.no === no); if (!p) return; const tot = p.items.reduce((s, i) => s + i.qty * i.price, 0);
    const v = await sheet(`<h2>${esc(p.title)}</h2><p class="hint">${esc(join(p.by, p.date && dayTxt(p.date), manyCmp() ? (S.d.compounds.find(c => c.id === p.compoundId) || {}).name : ''))}</p><ul class="items">${p.items.map(i => `<li><span>${esc(i.desc)}<small>${i.qty} × ${money(i.price)}</small></span><b>${money(i.qty * i.price)}</b></li>`).join('')}<li class="tot"><span>${lb('المجموع||Total')}</span><b>${money(tot)}</b></li></ul>${p.notes ? `<p class="text">${esc(p.notes)}</p>` : ''}<div class="two">${btn('sheetOk', lb('اعتماد الشراء||Approve purchase'), { c: 'ok', i: 'check', d: { v: 'yes' } })}${btn('sheetOk', lb('رفض||Reject'), { d: { v: 'no' } })}</div>`);
    if (!v) return; await act({ act: 'pr', pr: no, ok: v === 'yes' }, v === 'yes' ? lb('اعتُمد الشراء||Purchase approved') : lb('رُفض طلب الشراء||Purchase rejected')); refresh();
  }
  const DO = {
    back, submit: () => { const p = route().p; return p === 'close' ? submitClose(route().a[0]) : submitNew(); },
    async sync() { S.net = navigator.onLine !== false; tries = 0; if (!S.d) render(); await sync(); if (S.me && !S.gate) toast(S.net ? lb('محدّث الآن||Up to date') : lb('لا يوجد اتصال بالخادم||The server cannot be reached'), S.net ? 'ok' : 'bad'); },
    async cmp() { const v = await sheet(`<h2>${lb('أي مجمع؟||Which compound?')}</h2><div class="menu">${[{ id: '', name: lb('كل المجمعات||All compounds') }].concat(S.d.compounds).map(c => `<button type="button" data-a="sheetOk" data-v="${esc(c.id) || '*'}" aria-pressed="${S.cmp === c.id}">${ic(S.cmp === c.id ? 'check' : 'homes', 22)}<span>${esc(c.name)}</span></button>`).join('')}</div>`); if (v) { S.cmp = v === '*' ? '' : v; mem.set('cmp', S.cmp || null); S.all = false; render(); scrollTo(0, 0); } },
    kind: d => { S.kind = d.k; S.all = false; render({ keep: 1 }); }, view: d => { S.view = d.k; S.all = false; render({ keep: 1 }); }, all: () => { S.all = true; render({ keep: 1 }); },
    do: d => doIt(d.k, d.no), menu: d => menu(d.no), pr: d => prSheet(d.no), sheetOk: d => endSheet(d.v), sheetX: () => endSheet(null),
    fillAsk: d => { const t = $('#askt'); t.value = d.t; t.focus(); },
    async timer(d) { const r = await act({ act: 'timer', no: d.no, on: !!d.on }, d.on ? lb('المؤقت يعمل||Timer running') : lb('توقف المؤقت||Timer stopped')); if (r.ok) refresh(); },
    look: d => look(d.no, d.i),
    async shoot(d) { const l = await takePhotos(!!d.cam, d.tag, 12); if (l.length) { await act({ act: 'photo', no: d.no, photos: l }, lb('أُضيفت الصورة||Photo added')); refresh(); } },
    async unshoot(d) {
      await closeSheet(); if (!(await confirmBox(lb('حذف هذه الصورة؟||Delete this photo?'), '', lb('حذف الصورة||Delete photo'), true))) return;
      if (running) await running;
      /* صورة لم تُرسل بعد: تُحذف من مكانها، ولا يُرسل شيء */
      const p = ((orderOf(d.no) || {}).photos || []).find(x => x.id === d.pid), o = p && S.ops.find(x => (x.photos || []).some(y => y.d === p.d));
      if (o) { o.photos = o.photos.filter(y => y.d !== p.d); if (o.act === 'photo' && !o.photos.length) await Q.del('ops', o.cid); else await Q.put('ops', o.cid, o); await Q.del('blobs', p.d.slice(6)); await load(); toast(lb('حُذفت الصورة||Photo deleted')); }
      else if (p) await act({ act: 'unphoto', no: d.no, pid: d.pid }, lb('حُذفت الصورة||Photo deleted'));
      refresh();
    },
    async addShot(d) { saveDraft(true); const l = await takePhotos(!!d.cam, d.tag, 12 - F.f.photos.length); if (l.length && F.f) { F.f.photos.push(...l); saveDraft(true); redrawShots(d.tag); } },
    rmShot(d) { const [p] = F.f.photos.splice(+d.i, 1); saveDraft(true); if (p && p.d.startsWith('local:')) Q.del('blobs', p.d.slice(6)); redrawShots(p.tag); },
    ckAll() { orderOf(route().a[0]).checklist.forEach((c, i) => { if ((c.type || 'check') === 'check' && !F.f.ck[i].status) { F.f.ck[i].status = 'pass'; const r = $(`[data-f="ck.${i}.status"][value=pass]`); if (r) r.checked = true; } }); saveDraft(); ckSum(orderOf(route().a[0])); },
    async ckPhoto(d) { saveDraft(true); const l = await takePhotos(true, 'after', 1), c = orderOf(route().a[0]).checklist[+d.i]; if (l.length && F.f) { F.f.ck[+d.i].photo = l[0].d; saveDraft(true); redraw(`[data-ckshot="${d.i}"]`, ckShot(c, F.f.ck[+d.i], +d.i)); ckSum(orderOf(route().a[0])); } },
    qty(d) { const p = F.f.parts[+d.i], it = S.d.inv.find(x => x.id === p.id), max = it ? it.qty : 0, q = p.qty + +d.by; if (q > max) return toast(lb('المتوفر في المخزون: ||In stock: ') + max, 'bad'); if (q < 1) F.f.parts.splice(+d.i, 1); else p.qty = q; saveDraft(); redraw('#c-parts', partsHtml()); },
    async addPart() {
      const w = orderOf(route().a[0]), l = S.d.inv.filter(i => i.compoundId === w.compoundId && !F.f.parts.some(p => p.id === i.id));
      const id = await sheet(`<h2>${lb('أي قطعة؟||Which part?')}</h2>${l.length > 8 ? `<div class="find">${ic('search', 20)}<input type="search" data-in="inv" autocomplete="off" placeholder="${lb('اسم القطعة||Part name')}" aria-label="${lb('بحث عن قطعة||Find a part')}"></div>` : ''}<div class="menu">${l.map(i => `<button type="button" data-a="sheetOk" data-v="${esc(i.id)}" data-key="${esc(' ' + Place.toks(i.name).join(' '))}">${ic('box', 22)}<span>${bd(i.name)}<small>${lb('المتوفر ||In stock ')}${i.qty} ${esc(i.unit)}</small></span></button>`).join('') || `<p class="hint">${lb('لا توجد قطع أخرى في مخزون هذا المجمع.||No other parts in this compound’s stock.')}</p>`}</div>`), it = l.find(x => x.id === id);
      if (it && F.f) { F.f.parts.push({ id: it.id, name: it.name, qty: 1 }); saveDraft(); redraw('#c-parts', partsHtml()); }
    },
    common(d) { F.f.title = d.t; $('#n-title').value = F.f.title; saveDraft(); $('#n-title').focus(); },
    place(d) { F.f.b = d.b; F.f.unit = ''; saveDraft(); redraw('#n-where', whereHtml()); }, unplace() { F.f.b = ''; F.f.unit = ''; saveDraft(); redraw('#n-where', whereHtml()); },
    async newTo() {
      const t = F.f.to || {}, v = await sheet(`<h2>${lb('من ينفّذه؟||Who will do it?')}</h2><button type="button" class="who" data-a="sheetTo" data-kind="" aria-pressed="${!t.id}"><span class="av">${ic('clock', 22)}</span><span><b>${lb('يُحدد لاحقاً||Decide later')}</b><small>${lb('يبقى في القرارات حتى يُسند||Stays in Decisions until assigned')}</small></span></button>${peopleHtml({ compoundId: F.f.cmp, assigneeId: t.kind === 'u' ? t.id : '', teamId: t.kind === 't' ? t.id : '' }, 'sheetTo')}`, 'tall');
      if (v && F.f) { F.f.to = v.id ? v : null; saveDraft(); $('.choose span').textContent = v.id ? v.name : lb('يُحدد لاحقاً||Decide later'); }
    },
    sheetTo: d => endSheet({ kind: d.kind, id: d.id || '', name: d.name || '' }),
    async assignTo(d) { const r = await act({ act: 'assign', no: route().a[0], kind: d.kind, id: d.id }, d.kind ? lb('أُسند إلى ||Assigned to ') + d.name : lb('أُلغي الإسناد||Unassigned')); if (r.ok) back(); },
    async whereTo(d) { const r = await act({ act: 'place', no: route().a[0], placeId: d.b === 'general' ? d.b : 'b:' + d.b }, lb('حُدد المكان||Location set')); if (r.ok) back(); },
    push: () => Push.start(), pushLater: () => { mem.set('pushNo', String(Date.now() + 14 * DAY)); refresh(); }, async pushOff() { await Push.stop(); toast(lb('توقفت التنبيهات||Notifications are off')); refresh(); },
    async pushTest() { let ok = false; try { ok = await Push.link(true); } catch (e) {} toast(ok ? lb('أُرسل تنبيه تجريبي||A test notification was sent') : lb('لم يُرسل التنبيه. حاول بعد قليل||The test could not be sent. Try again shortly'), ok ? 'ok' : 'bad'); },
    async install() { const e = Install.ev; if (!e) return; e.prompt(); await e.userChoice; Install.ev = null; refresh(); }, installLater: () => { mem.set('instNo', '1'); refresh(); },
    web: openWeb, logout, lang: () => setLang(lang === 'ar' ? 'en' : 'ar'), showPw: (d, b) => { const i = $('#l-p'), on = i.type === 'password'; i.type = on ? 'text' : 'password'; b.textContent = on ? lb('إخفاء||Hide') : lb('إظهار||Show'); i.focus(); },
    async retry(d) { const o = opOf(d.cid); if (!o) return; delete o.failed; o.tries = 0; await Q.put('ops', o.cid, o); await load(); refresh(); sync(); }, reopen: d => reopen(d.cid), asNote: d => asNote(d.cid),
    async dropOp(d) { const o = opOf(d.cid); if (o && await confirmBox(lb('حذف ما سجّلته؟||Delete what you recorded?'), lb('يُحذف النص والصور من الجوال ولا يمكن استرجاعها.||The text and photos are removed from this phone and cannot be recovered.'), lb('حذف||Delete'), true)) { await Q.drop(o); await load(); refresh(); } }
  };
  function setLang(v) { lang = v; mem.set('lang', v); applyLook(); rebuild(); lastHtml = ''; render(S.gate ? {} : { keep: 1 }); if (S.me && !S.gate) Push.keep(); }
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]'); if (a) { e.preventDefault(); hush(); return a.dataset.tab ? goTab(a.dataset.tab) : go(a.getAttribute('href')); }
    const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; e.preventDefault();
    const f = DO[b.dataset.a]; if (!f) return; const r = f(b.dataset, b); if (r && r.catch) r.catch(x => { console.error(x); toast(lb('حدث خطأ. أعد فتح التطبيق وحاول من جديد||Something went wrong. Reopen the app and try again'), 'bad'); });
  });
  document.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target, k = f.dataset.form;
    if (k === 'ask') { const t = $('#askt'), v = t.value.trim(); if (v.length < 3) { t.classList.add('miss'); setTimeout(() => t.classList.remove('miss'), 2600); return t.focus(); } return endSheet(v); }
    if (k === 'login') login(f); else if (k === 'pw') savePw(f); else if (k === 'close') submitClose(f.dataset.no); else if (k === 'new') submitNew();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetEnd) endSheet(null); });
  /* لوحة المفاتيح تصغّر الشاشة وترفع الزر السفلي معها: الحقل الذي يُكتب فيه يبقى فوقه (المسافة في app.css) */
  let tall = innerHeight, kbAt = 0;
  addEventListener('resize', () => {
    const less = tall - innerHeight, f = document.activeElement; tall = innerHeight; if (less > 120) kbAt = Date.now();   /* أقل من ذلك شريط المتصفح، وليس لوحة المفاتيح */
    if (less > 0 && Date.now() - kbAt < 1500 && f && f.matches('input,textarea,select')) f.scrollIntoView({ block: 'nearest' });
  });
  document.addEventListener('input', e => {
    const t = e.target, f = t.dataset && t.dataset.f; if (t.id === 'q') return searchOrders(t.value);
    if (t.dataset.in === 'rack') return filterRack(t.value);
    if (t.dataset.in === 'inv') { const q = Place.toks(t.value); return $$('.sheet .menu [data-key]').forEach(b => { b.hidden = !q.every(x => b.dataset.key.includes(' ' + x)); }); }
    if (f === 'lang') return setLang(t.value); if (f === 'theme') { theme = t.value; mem.set('theme', theme); return applyLook(); }
    if (!f || !F.f) return; const v = t.type === 'checkbox' ? t.checked : t.value, p = f.split('.');
    if (p[0] === 'ck') { F.f.ck[+p[1]][p[2]] = v; const n = $(`input[type=text][data-f="ck.${p[1]}.value"]`); if (p[2] === 'status' && n) n.hidden = v === 'pass' && !n.value; ckSum(orderOf(route().a[0])); } else F.f[f] = v;
    if (f === 'prio') $('#n-due').textContent = dueHint(); if (f === 'cmp') { F.f.b = ''; F.f.unit = ''; F.f.to = null; redraw('#n-where', whereHtml()); const c = $('.choose span'); if (c) c.textContent = lb('يُحدد لاحقاً||Decide later'); }
    if (f === 'fuText' && v.trim() && !F.f.fu) { F.f.fu = true; $('[data-f=fu]').checked = true; }
    saveDraft();
  });
  document.addEventListener('toggle', e => { const d = e.target; if (d.id === 'f-log' && d.open) { const no = $('[data-log]', d).dataset.log, g = S.logs.get(no); if (S.net && (!g || g.old)) fetchOrder(no); } }, true);
  setInterval(() => { $$('.tick[data-since]').forEach(t => { t.textContent = clock(Date.now() - t.dataset.since); }); }, 1000);

  /* ---------- البداية ---------- */
  let sw = null;
  /* نسخة جديدة من التطبيق: تُفتح حالاً، أو بعد أن يُنهي المستخدم ما يكتبه */
  function newBuild(b) { if (S.build && S.build !== b && sw) sw.update().catch(() => {}); S.build = b; }
  if ('serviceWorker' in navigator) {
    let had = !!navigator.serviceWorker.controller;   /* أول تثبيت يتسلم الصفحة أيضاً، وليس نسخة جديدة */
    navigator.serviceWorker.register('/app-sw.js', { scope: '/app', updateViaCache: 'none' }).then(r => { sw = r; }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) { had = true; return; } if (FORMS[route().p] || sheetEnd) S.fresh = true; else location.reload(); });
    navigator.serviceWorker.addEventListener('message', async e => { const m = e.data || {}; if (m.k === 'go' && /^#/.test(m.hash)) { await go(m.hash); sync(); } else if (m.k === 'pull') sync(); else if (m.k === 'changed' && S.me && !S.gate) { await load(); refresh(); sync(); } });
  }
  (async function boot() {
    const at = location.hash;
    if (!history.state || history.state.sheet) {
      /* فُتح من تنبيه على أمر بعينه: الرجوع منه يذهب للرئيسية */
      if (at && !TOP[route().p]) { history.replaceState({ i: 0, b: 0 }, '', '#/home'); history.pushState({ i: 1, b: 0 }, '', at); } else history.replaceState({ i: 0, b: 0 }, '', at || '#/home');
    }
    S.me = await Q.get('kv', 'me') || null; if (await Q.get('kv', 'bye')) bye();
    if (!S.me) { S.gate = 'login'; return render(); }
    await load(); await render(); if (S.d) scrollTo(0, history.state.y || 0);
    sync().then(() => Q.tidy(S.me.id));
  })();
})();
