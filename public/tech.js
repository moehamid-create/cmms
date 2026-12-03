(function () {
  'use strict';

  /* ---------- i18n ---------- */
  var T = {
    ar: {
      appName: 'أملاكي', appSub: 'تطبيق الفني', user: 'اسم المستخدم', pass: 'كلمة المرور',
      signin: 'دخول', signingIn: 'جارٍ الدخول…', badLogin: 'اسم المستخدم أو كلمة المرور غير صحيحة',
      chgTitle: 'غيّر كلمة المرور', chgSub: 'حسابك يستخدم كلمة مرور افتراضية. اختر كلمة مرور جديدة للمتابعة.',
      cur: 'كلمة المرور الحالية', nxt: 'كلمة المرور الجديدة', cnf: 'تأكيد كلمة المرور', save: 'حفظ',
      pwShort: 'كلمة المرور الجديدة 6 أحرف على الأقل', pwMismatch: 'التأكيد لا يطابق كلمة المرور الجديدة', pwDone: 'تم تغيير كلمة المرور',
      hello: 'أهلاً', logout: 'خروج', refresh: 'تحديث', lang: 'EN',
      current: 'الحالية', done: 'المنجزة (7 أيام)', open: 'مفتوحة', urgentN: 'عاجلة',
      newReq: 'طلب جديد', emptyCur: 'لا توجد مهام حالية', emptyCurS: 'عندما يُسند إليك أمر عمل سيظهر هنا.',
      emptyDone: 'لا توجد مهام منجزة', emptyDoneS: 'الأوامر المغلقة خلال آخر 7 أيام تظهر هنا.',
      due: 'الاستحقاق', overdue: 'متأخر', photos: 'صور', noDue: 'بلا موعد',
      st_open: 'مفتوح', st_inprog: 'قيد التنفيذ', st_wait: 'بانتظار', st_planned: 'مخطط', st_closed: 'مغلق',
      pr_urgent: 'عاجل', pr_high: 'مرتفع', pr_normal: 'عادي', pr_low: 'منخفض',
      back: 'رجوع', requester: 'مقدّم الطلب', phone: 'الجوال', asset: 'الأصل',
      start: 'ابدأ العمل', finish: 'إنهاء', started: 'بدأ العمل', closed: 'أُغلق',
      ph_before: 'قبل', ph_during: 'أثناء', ph_after: 'بعد', addPhoto: 'إضافة صورة', photosH: 'الصور',
      upResize: 'تجهيز…', upSend: 'رفع…', upSave: 'حفظ…', retry: 'إعادة', remove: 'حذف',
      notes: 'الملاحظات', addNote: 'أضف ملاحظة…', send: 'إرسال', noNotes: 'لا توجد ملاحظات بعد',
      finishT: 'إنهاء أمر العمل', closeNotes: 'ملاحظات الإغلاق (اختياري)', confirmFinish: 'تأكيد الإنهاء', cancel: 'إلغاء',
      fullClose: 'هذا الأمر يحتاج إلى الإغلاق الكامل من الموقع الإلكتروني', openSite: 'افتح الموقع',
      notFoundT: 'الأمر غير موجود', notFound: 'هذا الأمر غير مسند إليك أو غير موجود.', toList: 'العودة إلى مهامي',
      newT: 'طلب صيانة جديد', compound: 'المجمّع', tenant: 'اسم المستأجر', unit: 'الفيلا / الوحدة', problem: 'وصف المشكلة',
      photosMax: 'حتى 6 صور', submit: 'إرسال الطلب', sending: 'جارٍ الإرسال…', waitUp: 'انتظر اكتمال رفع الصور', fixPh: 'أعد محاولة الصور الفاشلة أو احذفها',
      reqDone: 'تم إنشاء الطلب', reqNo: 'رقم الأمر', openOrder: 'فتح الأمر', needDesc: 'اكتب وصف المشكلة', needComp: 'اختر المجمّع',
      offline: 'لا يوجد اتصال بالإنترنت', started_ok: 'بدأ العمل', finished_ok: 'تم إنهاء الأمر', noteAdded: 'أُضيفت الملاحظة',
      loadErr: 'تعذّر التحميل', tryAgain: 'حاول مرة أخرى', netErr: 'تعذّر الاتصال بالخادم', forbidden: 'ليس لديك صلاحية استخدام تطبيق الفني',
      readonly: 'حسابك للقراءة فقط', tooMany: 'محاولات كثيرة، انتظر قليلاً',
      locked: 'الحساب مقفل مؤقتاً بعد محاولات خاطئة، حاول بعد قليل', badCurrent: 'كلمة المرور الحالية غير صحيحة', langLbl: 'اللغة', badInput: 'بيانات غير صالحة', already: 'الأمر مغلق مسبقاً',
      conflict: 'تغيّرت حالة الأمر، أعد المحاولة', tooBig: 'تعذّر قراءة الصورة', maxPh: 'بلغت الحد الأقصى للصور',
      sessionEnd: 'انتهت الجلسة، سجّل الدخول من جديد'
    },
    en: {
      appName: 'Amlaki', appSub: 'Technician app', user: 'Username', pass: 'Password',
      signin: 'Sign in', signingIn: 'Signing in…', badLogin: 'Wrong username or password',
      chgTitle: 'Change your password', chgSub: 'Your account uses a default password. Choose a new one to continue.',
      cur: 'Current password', nxt: 'New password', cnf: 'Confirm password', save: 'Save',
      pwShort: 'New password must be at least 6 characters', pwMismatch: 'Confirmation does not match', pwDone: 'Password changed',
      hello: 'Hello', logout: 'Log out', refresh: 'Refresh', lang: 'ع',
      current: 'Current', done: 'Done (7 days)', open: 'Open', urgentN: 'Urgent',
      newReq: 'New request', emptyCur: 'No current tasks', emptyCurS: 'Work orders assigned to you will show up here.',
      emptyDone: 'No finished tasks', emptyDoneS: 'Orders closed in the last 7 days appear here.',
      due: 'Due', overdue: 'Overdue', photos: 'photos', noDue: 'No due date',
      st_open: 'Open', st_inprog: 'In progress', st_wait: 'Waiting', st_planned: 'Planned', st_closed: 'Closed',
      pr_urgent: 'Urgent', pr_high: 'High', pr_normal: 'Normal', pr_low: 'Low',
      back: 'Back', requester: 'Requester', phone: 'Phone', asset: 'Asset',
      start: 'Start work', finish: 'Finish', started: 'Started', closed: 'Closed',
      ph_before: 'Before', ph_during: 'During', ph_after: 'After', addPhoto: 'Add photo', photosH: 'Photos',
      upResize: 'Preparing…', upSend: 'Uploading…', upSave: 'Saving…', retry: 'Retry', remove: 'Remove',
      notes: 'Notes', addNote: 'Add a note…', send: 'Send', noNotes: 'No notes yet',
      finishT: 'Finish work order', closeNotes: 'Closing notes (optional)', confirmFinish: 'Confirm finish', cancel: 'Cancel',
      fullClose: 'This order needs the full close on the website', openSite: 'Open website',
      notFoundT: 'Order not found', notFound: "This order isn't assigned to you or doesn't exist.", toList: 'Back to my tasks',
      newT: 'New maintenance request', compound: 'Compound', tenant: 'Tenant name', unit: 'Villa / unit', problem: 'Problem description',
      photosMax: 'up to 6 photos', submit: 'Submit request', sending: 'Sending…', waitUp: 'Wait for photos to finish uploading', fixPh: 'Retry or remove the failed photos',
      reqDone: 'Request created', reqNo: 'Order number', openOrder: 'Open order', needDesc: 'Describe the problem', needComp: 'Choose a compound',
      offline: 'You are offline', started_ok: 'Work started', finished_ok: 'Order finished', noteAdded: 'Note added',
      loadErr: 'Could not load', tryAgain: 'Try again', netErr: 'Could not reach the server', forbidden: 'Your account cannot use the technician app',
      readonly: 'Your account is read-only', tooMany: 'Too many attempts, wait a moment',
      locked: 'Account temporarily locked after failed attempts, try again shortly', badCurrent: 'Current password is wrong', langLbl: 'Language', badInput: 'Invalid input', already: 'Order is already closed',
      conflict: 'The order changed, please retry', tooBig: 'Could not read the image', maxPh: 'Maximum photos reached',
      sessionEnd: 'Session ended, please sign in again'
    }
  };
  var lang = 'ar';
  try { var sv = localStorage.getItem('tech_lang'); if (sv === 'en' || sv === 'ar') lang = sv; } catch (e) {}
  function t(k) { var d = T[lang]; return (d && d[k] != null) ? d[k] : (T.ar[k] != null ? T.ar[k] : k); }
  function applyLang() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = lang === 'ar' ? 'أملاكي — الفني' : 'Amlaki — Technician';
  }

  /* ---------- helpers ---------- */
  var $app = document.getElementById('app');
  var $toasts = document.getElementById('toasts');
  var $off = document.getElementById('offline');
  var $picker = document.getElementById('picker');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"'`]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c];
    });
  }
  var ICONS = {
    pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    cam: '<path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.6"/>',
    wrench: '<path d="M14.5 6.5a4 4 0 0 0 4.9 5L21 13l-8 8-4-4 8-8z"/><path d="M5 19l-2 2"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    out: '<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M16 8l4 4-4 4M20 12H9"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'
  };
  function ic(name) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>'; }
  function toast(msg, kind) {
    var d = document.createElement('div');
    d.className = 'toast ' + (kind || '');
    d.textContent = msg;
    $toasts.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, kind === 'err' ? 4800 : 2400);
  }
  function setBar(on) { $app.classList.toggle('has-bar', !!on); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function loc() { return lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB'; }
  function fmtDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
    if (!m) return String(s || '');
    try { return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(loc(), { day: 'numeric', month: 'short' }); } catch (e) { return s; }
  }
  function fmtAt(ms) {
    if (!ms) return '';
    try { return new Date(ms).toLocaleString(loc(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }
  function telHref(p) { var c = String(p || '').replace(/[^0-9+]/g, ''); return c ? 'tel:' + c : ''; }
  function safeUrl(u) { return /^\/api\/files\/F[0-9a-f]+$/.test(String(u || '')) ? u : ''; }
  function isAuthStop(e) { return e instanceof ApiError && (e.status === 401 || e.code === 'PW_CHANGE'); }

  /* ---------- state ---------- */
  var S = { csrf: '', me: null, compounds: [], wos: null, tab: 'cur', wo: null, pend: [], sheet: false, listErr: false, newForm: null, gen: 0 };
  var nextPid = 1;

  /* ---------- api ---------- */
  function ApiError(status, code, data) { this.status = status; this.code = code; this.data = data || {}; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function api(method, path, body, _retried) {
    var opt = { method: method, credentials: 'same-origin', headers: {} };
    if (method !== 'GET') {
      opt.headers['Content-Type'] = 'application/json';
      if (S.csrf) opt.headers['X-CSRF-Token'] = S.csrf;
      opt.body = JSON.stringify(body || {});
    }
    return fetch(path, opt).then(function (res) {
      return res.text().then(function (txt) {
        var data = {};
        try { data = txt ? JSON.parse(txt) : {}; } catch (e) { data = {}; }
        if (res.ok) return data;
        var code = (data && data.error) || ('HTTP_' + res.status);
        if (res.status === 409 && code === 'CONFLICT' && !_retried) {
          return sleep(250).then(function () { return api(method, path, body, true); });
        }
        throw new ApiError(res.status, code, data);
      });
    }, function () { throw new ApiError(0, 'NETWORK'); });
  }
  function errMsg(e) {
    if (!(e instanceof ApiError)) return t('netErr');
    if (e.status === 0) return navigator.onLine === false ? t('offline') : t('netErr');
    switch (e.code) {
      case 'FORBIDDEN': return t('forbidden');
      case 'READONLY': return t('readonly');
      case 'TOO_MANY': return t('tooMany');
      case 'LOCKED': return t('locked');
      case 'BAD_CURRENT': return t('badCurrent');
      case 'BAD_INPUT': return t('badInput');
      case 'ALREADY_CLOSED': return t('already');
      case 'CONFLICT': return t('conflict');
      case 'NOT_FOUND': return t('notFound');
    }
    return t('loadErr') + ' (' + e.code + ')';
  }
  // central handling of auth failures; returns true if handled
  function authFail(e) {
    if (!(e instanceof ApiError)) return false;
    if (e.status === 401) { var was = !!S.me; S.me = null; S.csrf = ''; showLogin(null, was); return true; }   /* «انتهت الجلسة» فقط لمن كان داخلاً */
    if (e.status === 403 && e.code === 'PW_CHANGE') { showChange(''); return true; }
    return false;
  }

  /* ---------- connectivity ---------- */
  function netUpdate() {
    $off.classList.toggle('hidden', navigator.onLine !== false);
    $off.textContent = t('offline');
  }
  window.addEventListener('online', netUpdate);
  window.addEventListener('offline', netUpdate);

  /* ---------- routing ---------- */
  function route() {
    var h = '';
    try { h = decodeURIComponent((location.hash || '').replace(/^#\/?/, '')).trim(); } catch (e) { h = ''; }
    return h;
  }
  window.addEventListener('hashchange', function () { if (S.me) render(); });

  function render() {
    closeSheetKeep(); S.sheet = false;
    if (!S.me) return;
    var r = route();
    if (r === '') viewList();
    else if (r === 'new') viewNew();
    else viewOrder(r);
    window.scrollTo(0, 0);
  }

  /* ---------- boot ---------- */
  function boot() {
    S.noConn = false;
    applyLang(); netUpdate();
    skeletonList();
    api('GET', '/api/tech/wos').then(function (d) {
      return api('GET', '/api/csrf').then(function (c) { S.csrf = (c && c.csrf) || ''; return d; }, function () { return d; });
    }).then(function (d) {
      acceptList(d);
      render();
    }, function (e) {
      if (authFail(e)) return;
      if (e instanceof ApiError && e.status === 403) { showLogin(errMsg(e)); return; }
      /* لا شبكة عند الفتح (مثلاً من أيقونة الشاشة الرئيسية بلا تغطية): الجلسة قد تكون سليمة —
         شاشة "لا اتصال" مع إعادة المحاولة بدل شاشة الدخول التي توحي بأنه خرج */
      if (e instanceof ApiError && e.status === 0) { showNoConn(errMsg(e)); return; }
      showLogin(null);
    });
  }
  function showNoConn(msg) {
    setBar(false); S.noConn = true;
    $app.innerHTML = '<div class="auth">' + brandHead(t('appSub')) +
      '<div class="panel"><div class="empty"><div class="ic">' + ic('refresh') + '</div><h3>' + esc(msg) + '</h3>' +
      '<button class="btn pri" data-act="boot" type="button">' + esc(t('tryAgain')) + '</button></div></div></div>';
  }
  window.addEventListener('online', function () { if (S.noConn) boot(); });
  function acceptList(d) {
    S.me = d.me || S.me; S.compounds = d.compounds || []; S.wos = d.wos || [];
  }

  /* ---------- auth screens ---------- */
  function langBtn() { return '<button class="langbtn" data-act="lang" type="button">' + esc(t('lang')) + '</button>'; }
  function brandHead(sub) {
    return '<div class="brand"><div class="mk"><img src="/tech-icon.svg" alt=""></div><h1>' + esc(t('appName')) + '</h1><p>' + esc(sub) + '</p></div>';
  }
  function showLogin(msg, ended) {
    setBar(false); S.sheet = false; closeSheetKeep();
    $app.innerHTML = '<div class="auth">' + brandHead(t('appSub')) +
      '<form class="panel" id="f-login" autocomplete="on" novalidate>' +
      (ended ? '<div class="err-inline">' + esc(t('sessionEnd')) + '</div>' : '') +
      '<div class="err-inline hidden" id="lerr"></div>' +
      '<div class="field"><label for="u">' + esc(t('user')) + '</label><input class="inp" id="u" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr"></div>' +
      '<div class="field"><label for="p">' + esc(t('pass')) + '</label><input class="inp" id="p" name="password" type="password" autocomplete="current-password" dir="ltr"></div>' +
      '<button class="btn pri block" type="submit" id="lbtn">' + esc(t('signin')) + '</button></form>' + langBtn() + '</div>';
    if (msg) { var le = document.getElementById('lerr'); le.textContent = msg; le.classList.remove('hidden'); }
  }
  function submitLogin(form) {
    var u = form.u.value.trim(), p = form.p.value;
    var btn = document.getElementById('lbtn'), le = document.getElementById('lerr');
    le.classList.add('hidden');
    if (!u || !p) { le.textContent = t('badLogin'); le.classList.remove('hidden'); return; }
    btn.disabled = true; btn.textContent = t('signingIn');
    api('POST', '/api/login', { u: u, p: p }).then(function (d) {
      S.csrf = d.csrf || '';
      if (d.mustChange) { showChange(''); return; }
      return afterAuth();
    }, function (e) {
      btn.disabled = false; btn.textContent = t('signin');
      le.textContent = (e instanceof ApiError && (e.status === 401 || e.status === 400)) ? t('badLogin') : errMsg(e);
      le.classList.remove('hidden');
    });
  }
  function afterAuth() {
    skeletonList();
    return api('GET', '/api/tech/wos').then(function (d) { acceptList(d); S.wo = null; S.pend = []; render(); }, function (e) {
      if (authFail(e)) return;
      showLogin(errMsg(e));
    });
  }
  function showChange(msg) {
    setBar(false); S.sheet = false; closeSheetKeep();
    $app.innerHTML = '<div class="auth">' + brandHead(t('chgTitle')) +
      '<form class="panel" id="f-chg" novalidate><p style="margin:0 0 14px;color:var(--muted)">' + esc(t('chgSub')) + '</p>' +
      '<div class="err-inline' + (msg ? '' : ' hidden') + '" id="cerr">' + esc(msg) + '</div>' +
      '<div class="field"><label for="c0">' + esc(t('cur')) + '</label><input class="inp" id="c0" type="password" autocomplete="current-password" dir="ltr"></div>' +
      '<div class="field"><label for="c1">' + esc(t('nxt')) + '</label><input class="inp" id="c1" type="password" autocomplete="new-password" dir="ltr"></div>' +
      '<div class="field"><label for="c2">' + esc(t('cnf')) + '</label><input class="inp" id="c2" type="password" autocomplete="new-password" dir="ltr"></div>' +
      '<button class="btn pri block" type="submit" id="cbtn">' + esc(t('save')) + '</button></form>' + langBtn() + '</div>';
  }
  function submitChange() {
    var a = document.getElementById('c0').value, b = document.getElementById('c1').value, c = document.getElementById('c2').value;
    var er = document.getElementById('cerr'), btn = document.getElementById('cbtn');
    function bad(m) { er.textContent = m; er.classList.remove('hidden'); }
    if (b.length < 6 || b.length > 200) return bad(t('pwShort'));
    if (b !== c) return bad(t('pwMismatch'));
    er.classList.add('hidden'); btn.disabled = true;
    api('POST', '/api/password', { current: a, next: b }).then(function () {
      toast(t('pwDone'), 'ok');
      return api('GET', '/api/csrf').then(function (x) { S.csrf = (x && x.csrf) || S.csrf; }, function () {}).then(afterAuth);
    }, function (e) {
      btn.disabled = false;
      if (e instanceof ApiError && e.status === 401) { showLogin(null, true); return; }
      bad(e instanceof ApiError && e.status === 400 && e.code !== 'BAD_CURRENT' ? t('badInput') : errMsg(e));
    });
  }
  function doLogout() {
    api('POST', '/api/logout', {}).then(function () {}, function () {}).then(function () {
      S.me = null; S.csrf = ''; S.wos = null; S.wo = null; S.pend = []; S.newForm = null;
      try { history.replaceState(null, '', location.pathname); } catch (e) {}
      showLogin(null);
    });
  }

  /* ---------- list screen ---------- */
  function skeletonList() {
    setBar(false);
    $app.innerHTML = '<div class="top" style="padding-bottom:56px"><div class="sk" style="height:48px;opacity:.35"></div></div><div class="wrap" style="margin-top:14px">' +
      '<div class="sk sk-card"></div><div class="sk sk-card"></div><div class="sk sk-card"></div></div>';
  }
  function statusChip(st) {
    var cls = { open: 'blue', inprog: 'brand', wait: 'amber', planned: '', closed: 'green' }[st] || '';
    return '<span class="chip ' + cls + '">' + esc(T.ar['st_' + st] ? t('st_' + st) : st) + '</span>';
  }
  function prioChip(p) {
    if (!p) return '';
    var cls = { urgent: 'solid-red', high: 'amber', normal: 'blue', low: '' }[p] || '';
    return '<span class="chip ' + cls + '">' + esc(T.ar['pr_' + p] ? t('pr_' + p) : p) + '</span>';
  }
  function locLine(w) { return [w.compoundName, w.bname, w.unitCode].filter(Boolean).join(' · '); }
  function isOverdue(w) { return w.status !== 'closed' && w.dueDate && w.dueDate < todayStr(); }
  function dueRow(w) {
    var od = isOverdue(w);
    return '<div class="' + (od ? 'od' : '') + '">' + ic('cal') + '<span>' +
      (w.dueDate ? esc(t('due')) + ': ' + esc(fmtDate(w.dueDate)) + (od ? ' — ' + esc(t('overdue')) : '') : esc(t('noDue'))) + '</span></div>';
  }
  function card(w) {
    var l = locLine(w);
    return '<a class="card p-' + esc(w.priority || 'normal') + (w.status === 'closed' ? ' done' : '') + '" href="#' + encodeURIComponent(w.no || w.id) + '">' +
      '<div class="c-top"><span class="no">' + esc(w.no || w.id) + '</span><span class="chips">' + prioChip(w.priority) + statusChip(w.status) + '</span></div>' +
      '<h3 class="c-title">' + esc(w.title) + '</h3>' +
      '<div class="meta">' + (l ? '<div>' + ic('pin') + '<span>' + esc(l) + '</span></div>' : '') + dueRow(w) +
      (w.photoCount ? '<div>' + ic('cam') + '<span>' + esc(w.photoCount) + ' ' + esc(t('photos')) + '</span></div>' : '') +
      '</div></a>';
  }
  function viewList() {
    setBar(false);
    if (!S.wos) { skeletonList(); loadList(); return; }
    var cur = S.wos.filter(function (w) { return w.status !== 'closed'; });
    var done = S.wos.filter(function (w) { return w.status === 'closed'; });
    var urgent = cur.filter(function (w) { return w.priority === 'urgent'; }).length;
    var rows = S.tab === 'cur' ? cur : done;
    var body;
    if (S.listErr) {
      body = '<div class="empty"><div class="ic">' + ic('refresh') + '</div><h3>' + esc(t('loadErr')) + '</h3><button class="btn pri" data-act="refresh" type="button">' + esc(t('tryAgain')) + '</button></div>';
    } else if (!rows.length) {
      body = '<div class="empty"><div class="ic">' + ic(S.tab === 'cur' ? 'wrench' : 'check') + '</div><h3>' + esc(S.tab === 'cur' ? t('emptyCur') : t('emptyDone')) + '</h3><div>' + esc(S.tab === 'cur' ? t('emptyCurS') : t('emptyDoneS')) + '</div></div>';
    } else body = '<div class="list">' + rows.map(card).join('') + '</div>';
    $app.innerHTML =
      '<div class="top"><div class="top-row"><div class="grow"><div class="hello">' + esc(t('hello')) + '</div><div class="who">' + esc(S.me && S.me.name) + '</div></div>' +
      '<button class="ibtn" data-act="lang" type="button" aria-label="' + esc(t('langLbl')) + '">' + esc(t('lang')) + '</button>' +
      '<button class="ibtn" id="rbtn" data-act="refresh" type="button" aria-label="' + esc(t('refresh')) + '">' + ic('refresh') + '</button>' +
      '<button class="ibtn" data-act="logout" type="button" aria-label="' + esc(t('logout')) + '">' + ic('out') + '</button></div>' +
      '<div class="stats"><div class="stat"><b>' + cur.length + '</b><span>' + esc(t('open')) + '</span></div><div class="stat"><b>' + urgent + '</b><span>' + esc(t('urgentN')) + '</span></div></div></div>' +
      '<div class="tabs" role="tablist"><button class="tab' + (S.tab === 'cur' ? ' on' : '') + '" data-act="tab" data-v="cur" role="tab" aria-selected="' + (S.tab === 'cur') + '">' + esc(t('current')) + '<span class="n">' + cur.length + '</span></button>' +
      '<button class="tab' + (S.tab === 'done' ? ' on' : '') + '" data-act="tab" data-v="done" role="tab" aria-selected="' + (S.tab === 'done') + '">' + esc(t('done')) + '<span class="n">' + done.length + '</span></button></div>' +
      '<div class="wrap">' + body + '</div>' +
      '<a class="fab" href="#new">' + ic('plus') + esc(t('newReq')) + '</a>';
  }
  function loadList() {
    var b = document.getElementById('rbtn'); if (b) b.classList.add('spin');
    return api('GET', '/api/tech/wos').then(function (d) { acceptList(d); S.listErr = false; }, function (e) {
      if (authFail(e)) return 'auth';
      S.listErr = true; if (!S.wos) S.wos = []; toast(errMsg(e), 'err');
    }).then(function (r) { if (r !== 'auth' && S.me && route() === '') viewList(); });
  }

  /* ---------- order screen ---------- */
  function subHead(title) {
    return '<div class="sub"><a class="back" href="#" aria-label="' + esc(t('back')) + '">' + ic('back') + '</a><h1>' + esc(title) + '</h1>' +
      '<button class="ibtn" data-act="lang" type="button">' + esc(t('lang')) + '</button></div>';
  }
  function viewOrder(id) {
    setBar(false);
    $app.innerHTML = subHead(id) + '<div class="wrap"><div class="sk sk-card" style="margin-top:14px;height:180px"></div><div class="sk sk-card"></div></div>';
    var gen = ++S.gen;
    if (S.wo && S.wo.id !== id && S.wo.no !== id) { S.wo = null; S.pend = []; }
    api('GET', '/api/tech/wos/' + encodeURIComponent(id)).then(function (d) {
      if (gen !== S.gen) return;
      if (!S.wo || S.wo.id !== d.wo.id) S.pend = [];
      S.wo = d.wo; paintOrder();
    }, function (e) {
      if (gen !== S.gen || authFail(e)) return;
      if (e instanceof ApiError && e.status === 404) {
        $app.innerHTML = subHead(id) + '<div class="wrap"><div class="empty"><div class="ic">' + ic('list') + '</div><h3>' + esc(t('notFoundT')) + '</h3><div>' + esc(t('notFound')) + '</div><p><a class="btn pri" href="#">' + esc(t('toList')) + '</a></p></div></div>';
        return;
      }
      $app.innerHTML = subHead(id) + '<div class="wrap"><div class="empty"><div class="ic">' + ic('refresh') + '</div><h3>' + esc(errMsg(e)) + '</h3><button class="btn pri" data-act="reload" type="button">' + esc(t('tryAgain')) + '</button></div></div>';
    });
  }
  function adoptWo(wo) {
    S.wo = wo;
    if (S.wos) {
      for (var i = 0; i < S.wos.length; i++) if (S.wos[i].id === wo.id) { S.wos[i] = Object.assign({}, S.wos[i], wo); break; }
    }
  }
  function photoGroup(tag, wo) {
    var items = (wo.photos || []).filter(function (p) { return p.tag === tag && safeUrl(p.url); });
    var pend = S.pend.filter(function (p) { return p.tag === tag; });
    var html = items.map(function (p) {
      return '<a class="ph" href="' + esc(p.url) + '" target="_blank" rel="noopener"><img src="' + esc(p.url) + '" alt="" loading="lazy"></a>';
    }).join('');
    html += pend.map(function (p) {
      var lbl = esc(t(p.st === 'resize' ? 'upResize' : p.st === 'send' ? 'upSend' : 'upSave'));
      return '<div class="ph pend' + (p.err ? ' fail' : '') + '">' + (p.thumb ? '<img src="' + esc(p.thumb) + '" alt="">' : '') +
        (p.err ? '<span style="color:var(--red);font-weight:700">' + esc(p.err) + '</span><button class="rt" data-act="pretry" data-pid="' + p.pid + '" type="button">' + esc(t('retry')) + '</button><button class="x" data-act="pdrop" data-pid="' + p.pid + '" type="button" aria-label="' + esc(t('remove')) + '">×</button>'
          : '<span>' + lbl + '</span><div class="bar"><i></i></div>') + '</div>';
    }).join('');
    if (wo.status !== 'closed') html += '<button class="addph" data-act="addph" data-tag="' + tag + '" type="button">' + ic('cam') + '<span>' + esc(t('addPhoto')) + '</span></button>';
    return '<div class="sec"><h2>' + esc(t('ph_' + tag)) + ' <span class="n">' + items.length + '</span></h2><div class="photos">' + html + '</div></div>';
  }
  function paintOrder() {
    var wo = S.wo; if (!wo) return;
    var l = locLine(wo), closed = wo.status === 'closed';
    var req = wo.requester;
    var notes = (wo.techNotes || []).slice().reverse().map(function (n) {
      return '<div class="note"><p>' + esc(n.text) + '</p><small>' + esc(n.by || '') + (n.at ? ' · ' + esc(fmtAt(n.at)) : '') + '</small></div>';
    }).join('') || '<div class="count">' + esc(t('noNotes')) + '</div>';
    var canStart = wo.status !== 'inprog' && !closed;
    var html = subHead(wo.no || wo.id) + '<div class="wrap">' +
      '<div class="card hero-card"><div class="c-top"><span class="no">' + esc(wo.no || wo.id) + '</span><span class="chips">' + prioChip(wo.priority) + statusChip(wo.status) + '</span></div>' +
      '<h2 class="c-title" style="font-size:19px;margin:0">' + esc(wo.title) + '</h2>' +
      '<div class="meta">' + (l ? '<div>' + ic('pin') + '<span>' + esc(l) + '</span></div>' : '') + dueRow(wo) + '</div>' +
      (wo.desc ? '<p class="desc">' + esc(wo.desc) + '</p>' : '') +
      '<div class="kv">' +
      (wo.assetName ? '<div class="row"><span>' + esc(t('asset')) + '</span><b>' + esc(wo.assetName) + '</b></div>' : '') +
      (req && req.name ? '<div class="row"><span>' + esc(t('requester')) + '</span><b>' + esc(req.name) + '</b></div>' : '') +
      (req && telHref(req.phone) ? '<div class="row"><span>' + esc(t('phone')) + '</span><a class="call" href="' + esc(telHref(req.phone)) + '">' + ic('phone') + esc(req.phone) + '</a></div>' : '') +
      (wo.startedAt ? '<div class="row"><span>' + esc(t('started')) + '</span><b>' + esc(fmtAt(wo.startedAt)) + '</b></div>' : '') +
      (closed && wo.closedAt ? '<div class="row"><span>' + esc(t('closed')) + '</span><b>' + esc(fmtAt(wo.closedAt)) + '</b></div>' : '') +
      '</div></div>' +
      (closed && wo.closeNotes ? '<div class="sec"><div class="note"><p>' + esc(wo.closeNotes) + '</p></div></div>' : '') +
      photoGroup('before', wo) + photoGroup('during', wo) + photoGroup('after', wo) +
      '<div class="sec"><h2>' + esc(t('notes')) + ' <span class="n">' + (wo.techNotes || []).length + '</span></h2>' +
      (closed ? '' : '<div class="addnote"><textarea class="inp" id="ntext" maxlength="1000" placeholder="' + esc(t('addNote')) + '" rows="1"></textarea><button class="btn pri sm" data-act="addnote" type="button">' + esc(t('send')) + '</button></div><div style="height:10px"></div>') +
      notes + '</div></div>';
    if (!closed) {
      html += '<div class="actbar"><div class="in">' +
        (canStart ? '<button class="btn pri" data-act="start" type="button">' + ic('wrench') + esc(t('start')) + '</button>' : '') +
        '<button class="btn ok" data-act="finishsheet" type="button">' + esc(t('finish')) + '</button></div></div>';
    }
    var nt0 = document.getElementById('ntext'), draft = nt0 ? nt0.value : '';
    var sy = window.scrollY;
    $app.innerHTML = html; setBar(!closed);
    if (draft) { var nt = document.getElementById('ntext'); if (nt) nt.value = draft; }
    window.scrollTo(0, sy);
  }
  function wrote(path, body, btn, okMsg) {
    var wo = S.wo; if (btn) btn.disabled = true;
    return api('POST', '/api/tech/wos/' + encodeURIComponent(wo.id) + path, body).then(function (d) {
      if (btn) btn.disabled = false;
      if (d.wo) adoptWo(d.wo);
      if (okMsg) toast(okMsg, 'ok');
      var r = route(); if (r && r !== 'new') paintOrder();
      return d;
    }, function (e) {
      if (btn) btn.disabled = false;
      authFail(e);
      throw e;
    });
  }
  function doStart(btn) {
    wrote('/start', {}, btn, t('started_ok')).catch(function (e) { if (!isAuthStop(e)) toast(errMsg(e), 'err'); });
  }
  function doNote(btn) {
    var ta = document.getElementById('ntext'); var v = ta.value.trim();
    if (!v) { ta.focus(); return; }
    wrote('/note', { text: v.slice(0, 1000) }, btn, t('noteAdded')).catch(function (e) { if (!isAuthStop(e)) toast(errMsg(e), 'err'); });
  }
  function openFinishSheet() {
    S.sheet = true;
    closeSheetKeep();
    var s = document.createElement('div'); s.className = 'scrim'; s.id = 'sheet';
    var inner;
    if (S.wo.canFinish === false) {
      inner = '<h3>' + esc(t('finishT')) + '</h3><div class="callout">' + esc(t('fullClose')) + '<br><a href="/">' + esc(t('openSite')) + '</a></div>' +
        '<div style="height:14px"></div><button class="btn block" data-act="closesheet" type="button">' + esc(t('cancel')) + '</button>';
    } else {
      inner = '<h3>' + esc(t('finishT')) + '</h3><div class="field"><label for="fnotes">' + esc(t('closeNotes')) + '</label><textarea class="inp" id="fnotes" maxlength="2000"></textarea></div>' +
        '<button class="btn ok block" data-act="finish" type="button">' + esc(t('confirmFinish')) + '</button><div style="height:8px"></div>' +
        '<button class="btn block" data-act="closesheet" type="button">' + esc(t('cancel')) + '</button>';
    }
    s.innerHTML = '<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-t"><div class="grab"></div>' + inner.replace('<h3>', '<h3 id="sheet-t" tabindex="-1">') + '</div>';
    document.body.appendChild(s);
    /* التركيز على العنوان (لقارئ الشاشة) بدل حقل النص — لا تنبثق لوحة المفاتيح فجأة على الجوال */
    var h = document.getElementById('sheet-t');
    if (h) try { h.focus({ preventScroll: true }); } catch (e) {}
  }
  function closeSheetKeep() { var s = document.getElementById('sheet'); if (s && s.parentNode) s.parentNode.removeChild(s); }
  function closeSheet() { S.sheet = false; closeSheetKeep(); }
  function doFinish(btn) {
    var notes = (document.getElementById('fnotes').value || '').trim().slice(0, 2000);
    wrote('/finish', { notes: notes }, btn, t('finished_ok')).then(function () { closeSheet(); }, function (e) {
      if (e instanceof ApiError && e.status === 409 && e.code === 'FULL_CLOSE') { S.wo.canFinish = false; openFinishSheet(); return; }
      if (e instanceof ApiError && e.status === 409 && e.code === 'ALREADY_CLOSED') { closeSheet(); toast(t('already'), 'err'); viewOrder(route()); return; }
      if (!isAuthStop(e)) toast(errMsg(e), 'err');
    });
  }

  /* ---------- photos ---------- */
  var pickCtx = null;
  function openPicker(onFile) { pickCtx = onFile; $picker.value = ''; $picker.click(); }
  $picker.addEventListener('change', function () {
    var f = $picker.files && $picker.files[0];
    var cb = pickCtx; pickCtx = null;
    if (f && cb) cb(f);
  });
  /* القراءة عبر data: لا blob: — سياسة المحتوى (img-src 'self' data:) تحجب صور blob فتفشل كل صورة */
  function resizeImage(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onerror = function () { reject(new Error('img')); };
      fr.onload = function () {
        var img = new Image();
        img.onload = function () {
          var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, 1600 / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
          var cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
          var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cw, ch); cx.drawImage(img, 0, 0, cw, ch);
          try { resolve(cv.toDataURL('image/jpeg', 0.8)); } catch (e) { reject(new Error('img')); }
        };
        img.onerror = function () { reject(new Error('img')); };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }
  function jpgName(n) { return (n || 'photo').replace(/\.[^.]*$/, '') + '.jpg'; }
  function uploadData(dataUrl, name, compoundId) {
    return api('POST', '/api/uploads', { data: dataUrl, name: name, compoundId: compoundId || '' }).then(function (d) {
      if (!d || !safeUrl(d.url)) throw new ApiError(500, 'BAD_UPLOAD');
      return d.url;
    });
  }
  function photoErr(e) { return (e && e.message === 'img') ? t('tooBig') : errMsg(e); }

  function startOrderPhoto(file, tag) {
    var wo = S.wo;
    if ((wo.photos || []).length + S.pend.length >= 30) { toast(t('maxPh'), 'err'); return; }
    var p = { pid: nextPid++, tag: tag, st: 'resize', err: '', thumb: '', data: '', url: '', file: file, name: file.name, woId: wo.id, cid: wo.compoundId };
    S.pend.push(p); repaintOrder(p.woId); runOrderPhoto(p);
  }
  function runOrderPhoto(p) {
    p.err = '';
    var step = p.data ? Promise.resolve(p.data) : (p.st = 'resize', repaintOrder(p.woId), resizeImage(p.file).then(function (d) { p.data = d; p.thumb = d; return d; }));
    step.then(function (d) {
      if (p.url) return p.url;
      p.st = 'send'; repaintOrder(p.woId);
      return uploadData(d, jpgName(p.name), p.cid).then(function (u) { p.url = u; return u; });
    }).then(function (u) {
      p.st = 'save'; repaintOrder(p.woId);
      return api('POST', '/api/tech/wos/' + encodeURIComponent(p.woId) + '/photo', { url: u, tag: p.tag });
    }).then(function (d) {
      S.pend = S.pend.filter(function (x) { return x !== p; });
      if (d.wo) adoptWo(d.wo);
      repaintOrder(p.woId);
    }, function (e) {
      if (authFail(e)) return;
      p.err = photoErr(e); repaintOrder(p.woId);
    });
  }
  function repaintOrder(woId) {
    var r = route();
    if (r && r !== 'new' && S.me && S.wo && S.wo.id === woId && !document.getElementById('sheet')) paintOrder();
  }

  /* ---------- new request ---------- */
  function newState() {
    return { cid: (S.compounds.length === 1 ? S.compounds[0].id : ''), tenant: '', unit: '', phone: '', desc: '', photos: [], sending: false, done: null };
  }
  function viewNew() {
    setBar(false);
    if (!S.newForm || S.newForm.done) S.newForm = newState();
    paintNew();
  }
  function paintNew() {
    var f = S.newForm;
    var comp = '';
    if (S.compounds.length > 1) {
      comp = '<div class="field"><label for="n-c">' + esc(t('compound')) + '</label><select class="inp" id="n-c"><option value="">—</option>' +
        S.compounds.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === f.cid ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></div>';
    }
    var ph = f.photos.map(function (p) {
      return '<div class="ph pend' + (p.err ? ' fail' : '') + '">' +
        (p.thumb ? '<img src="' + esc(p.thumb) + '" alt="" style="opacity:' + (p.url ? 1 : 0.35) + '">' : '') +
        (p.err ? '<span style="color:var(--red);font-weight:700">' + esc(p.err) + '</span><button class="rt" data-act="nretry" data-pid="' + p.pid + '" type="button">' + esc(t('retry')) + '</button>'
          : (p.url ? '' : '<span>' + esc(t(p.st === 'resize' ? 'upResize' : 'upSend')) + '</span><div class="bar"><i></i></div>')) +
        '<button class="x" data-act="ndrop" data-pid="' + p.pid + '" type="button" aria-label="' + esc(t('remove')) + '">×</button></div>';
    }).join('');
    if (f.photos.length < 6) ph += '<button class="addph" data-act="naddph" type="button">' + ic('cam') + '<span>' + esc(t('addPhoto')) + '</span></button>';
    $app.innerHTML = subHead(t('newT')) + '<div class="wrap"><form class="panel" id="f-new" style="margin-top:14px" novalidate>' + comp +
      '<div class="field"><label for="n-t">' + esc(t('tenant')) + '</label><input class="inp" id="n-t" maxlength="80" value="' + esc(f.tenant) + '" autocomplete="off"></div>' +
      '<div class="field"><label for="n-u">' + esc(t('unit')) + '</label><input class="inp" id="n-u" maxlength="30" value="' + esc(f.unit) + '" autocomplete="off"></div>' +
      '<div class="field"><label for="n-p">' + esc(t('phone')) + '</label><input class="inp" id="n-p" type="tel" inputmode="tel" maxlength="30" dir="ltr" value="' + esc(f.phone) + '" autocomplete="off"></div>' +
      '<div class="field"><label for="n-d">' + esc(t('problem')) + '</label><textarea class="inp" id="n-d" maxlength="2000">' + esc(f.desc) + '</textarea></div>' +
      '<div class="field"><label>' + esc(t('photosH')) + ' <span style="color:var(--muted);font-weight:500">(' + esc(t('photosMax')) + ')</span></label><div class="photos">' + ph + '</div></div>' +
      '<button class="btn pri block" type="submit"' + (f.sending ? ' disabled' : '') + '>' + esc(f.sending ? t('sending') : t('submit')) + '</button></form></div>';
  }
  function syncNewForm() {
    var f = S.newForm; if (!f || f.done || route() !== 'new') return;
    var g = function (id) { var e = document.getElementById(id); return e ? e.value : null; };
    var v;
    if ((v = g('n-c')) !== null) f.cid = v;
    if ((v = g('n-t')) !== null) f.tenant = v;
    if ((v = g('n-u')) !== null) f.unit = v;
    if ((v = g('n-p')) !== null) f.phone = v;
    if ((v = g('n-d')) !== null) f.desc = v;
  }
  function repaintNew() { if (route() === 'new' && S.me && S.newForm && !S.newForm.done) { syncNewForm(); paintNew(); } }
  function addNewPhoto(file) {
    var f = S.newForm; if (!f || f.photos.length >= 6) return;
    var p = { pid: nextPid++, st: 'resize', err: '', thumb: '', data: '', url: '', file: file, name: file.name };
    f.photos.push(p); repaintNew(); runNewPhoto(p);
  }
  function runNewPhoto(p) {
    p.err = ''; p.st = p.data ? 'send' : 'resize'; repaintNew();
    var step = p.data ? Promise.resolve(p.data) : resizeImage(p.file).then(function (d) { p.data = d; p.thumb = d; return d; });
    step.then(function (d) {
      p.st = 'send'; repaintNew();
      return uploadData(d, jpgName(p.name), S.newForm && S.newForm.cid);
    }).then(function (u) { p.url = u; repaintNew(); }, function (e) {
      if (authFail(e)) return;
      p.err = photoErr(e); repaintNew();
    });
  }
  function submitNew() {
    syncNewForm();
    var f = S.newForm;
    if (!f || f.sending) return;
    if (!f.cid) { toast(t('needComp'), 'err'); return; }
    if (!f.desc.trim()) { toast(t('needDesc'), 'err'); var d = document.getElementById('n-d'); if (d) d.focus(); return; }
    if (f.photos.some(function (p) { return !p.url && !p.err; })) { toast(t('waitUp'), 'err'); return; }
    if (f.photos.some(function (p) { return p.err; })) { toast(t('fixPh'), 'err'); return; }
    f.sending = true; paintNew();
    api('POST', '/api/tech/requests', {
      compoundId: f.cid, tenantName: f.tenant.trim(), unit: f.unit.trim(), phone: f.phone.trim(), details: f.desc.trim(),
      photos: f.photos.map(function (p) { return p.url; })
    }).then(function (d) {
      f.sending = false; S.wos = null; S.newForm = null;
      toast(t('reqDone') + ' — ' + (d.no || d.id), 'ok');
      var h = encodeURIComponent(d.no || d.id);
      if (location.hash === '#' + h) render(); else location.hash = h;
    }, function (e) {
      f.sending = false;
      if (authFail(e)) return;
      toast(errMsg(e), 'err'); repaintNew();
    });
  }

  /* ---------- events ---------- */
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!el) { if (ev.target.id === 'sheet') closeSheet(); return; }
    var act = el.getAttribute('data-act');
    var pid = +el.getAttribute('data-pid');
    switch (act) {
      case 'lang':
        syncNewForm();
        lang = lang === 'ar' ? 'en' : 'ar';
        try { localStorage.setItem('tech_lang', lang); } catch (e) {}
        applyLang(); netUpdate();
        if (!S.me) { if (document.getElementById('f-chg')) showChange(''); else showLogin(null); }
        else { var keep = S.sheet; var r = route(); if (r === '') viewList(); else if (r === 'new') paintNew(); else { paintOrder(); if (keep) openFinishSheet(); } }
        break;
      case 'logout': doLogout(); break;
      case 'refresh': loadList(); break;
      case 'reload': render(); break;
      case 'boot': boot(); break;
      case 'tab': S.tab = el.getAttribute('data-v'); viewList(); break;
      case 'start': doStart(el); break;
      case 'addnote': doNote(el); break;
      case 'finishsheet': openFinishSheet(); break;
      case 'closesheet': closeSheet(); break;
      case 'finish': doFinish(el); break;
      case 'addph': (function (tag) { openPicker(function (f) { startOrderPhoto(f, tag); }); })(el.getAttribute('data-tag')); break;
      case 'pretry': S.pend.forEach(function (p) { if (p.pid === pid) runOrderPhoto(p); }); break;
      case 'pdrop': S.pend = S.pend.filter(function (p) { return p.pid !== pid; }); paintOrder(); break;
      case 'naddph': syncNewForm(); openPicker(addNewPhoto); break;
      case 'nretry': if (!S.newForm) break; S.newForm.photos.forEach(function (p) { if (p.pid === pid) runNewPhoto(p); }); break;
      case 'ndrop': syncNewForm(); S.newForm.photos = S.newForm.photos.filter(function (p) { return p.pid !== pid; }); paintNew(); break;
    }
  });
  document.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var id = ev.target.id;
    if (id === 'f-login') submitLogin(ev.target);
    else if (id === 'f-chg') submitChange();
    else if (id === 'f-new') submitNew();
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && S.me && route() === '' && S.wos) loadList();
  });

  boot();

  /* التثبيت على الشاشة الرئيسية + فتح الواجهة دون اتصال (tech-sw.js، نطاق /tech فقط) */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/tech-sw.js', { scope: '/tech' }).catch(function () {});
    });
  }
})();
