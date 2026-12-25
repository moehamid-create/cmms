/* قواعد أمر الشغل: ما الخطوة التالية، من يحق له ماذا، وكيف يُغلق الأمر أو يُرجَع للفني.
   ملف واحد للموقع (index.html) وتطبيق الجوال (app.js) والخادم (/api/tech/*)، فلا تختلف النتيجة بينها.
   الدوال تعدّل كائن الحالة مباشرة؛ الحفظ وسجل التدقيق والإشعارات على من يستدعيها. */
(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./checklist.js'));
  else root.WoRules = make(root.Checklist);
})(typeof self !== 'undefined' ? self : this, function (Checklist) {
  'use strict';

  /* ---------- الصلاحيات والخطوة التالية ---------- */
  const ENG = ['admin', 'engineer'];
  const APPR = ['admin', 'engineer', 'sitemgr', 'supervisor'];       /* يعتمد ويُسند ويراجع */
  const WORK = ['admin', 'engineer', 'sitemgr', 'supervisor', 'planner'];
  const PRIO = { urgent: 0, high: 1, normal: 2, low: 3 };
  const inTeam = (w, who) => !!(w.teamId && (who.teamIds || []).includes(w.teamId));
  const mine = (w, who) => !!who && (w.assigneeId === who.id || inTeam(w, who));

  /* who = {id, role, teamIds} */
  function can(k, w, who) {
    if (!w || !who) return false;
    const r = who.role, st = w.status, open = st !== 'closed';
    const works = r === 'tech' ? mine(w, who) : WORK.includes(r);
    switch (k) {
      case 'approve': case 'reject': return st === 'planned' && APPR.includes(r);
      case 'review': case 'return': return st === 'closed' && w.review === 'pending' && APPR.includes(r);
      case 'assign': return open && (APPR.includes(r) || r === 'planner');
      case 'claim': return open && st !== 'planned' && !w.assigneeId && r === 'tech' && inTeam(w, who);
      case 'start': return st === 'open' && works;
      case 'resume': return st === 'wait' && works;
      case 'wait': return (st === 'open' || st === 'inprog') && works;
      case 'close': return open && st !== 'planned' && works;
      case 'note': return works;
      case 'place': case 'priority': return APPR.includes(r);
      case 'edit': case 'del': return ENG.includes(r);
    }
    return false;
  }
  /* خطوة واحدة فقط لكل حالة — هي الزر الظاهر، والباقي في قائمة «المزيد» */
  function next(w, who) {
    if (!w || !who) return '';
    if (can('approve', w, who)) return 'approve';
    if (can('review', w, who)) return 'review';
    if (w.status === 'closed' || w.status === 'planned') return '';
    if (!w.assigneeId && w.status === 'open') {
      if (can('claim', w, who)) return 'claim';
      if (can('assign', w, who)) return 'assign';
    }
    return ['resume', 'start', 'close'].find(k => can(k, w, who)) || '';
  }
  const isLate = (w, today) => w.status !== 'closed' && !!w.dueDate && w.dueDate < today;
  const prioRank = w => PRIO[w.priority] ?? 2;
  /* ما الذي ينتظر قراراً من المشرف/المهندس/المدير — الأصغر رتبةً أولاً */
  function decision(w, who, today) {
    if (!w || !who || !APPR.includes(who.role)) return null;
    if (w.status === 'planned') return { k: 'approve', rank: 5 };
    if (w.status === 'closed') return w.review === 'pending' ? { k: 'review', rank: 3 } : null;
    const urgent = w.priority === 'urgent';
    if (!w.assigneeId && !w.teamId && w.status === 'open') return { k: 'assign', rank: urgent ? 0 : 4 };
    /* وُجّه لفريق ولم يستلمه أحد منه حتى اليوم التالي: يعود للمشرف بدل أن يُنسى */
    if (!w.assigneeId && w.status === 'open' && !urgent && w.createdAt && iso(new Date(w.createdAt)) < today) return { k: 'unclaimed', rank: 4 };
    if (w.status === 'wait') return { k: 'wait', rank: urgent ? 1 : 6 };
    if (isLate(w, today)) return { k: 'late', rank: urgent ? 2 : 7 };
    if (urgent) return { k: 'urgent', rank: 2 };
    return null;
  }
  /* المفتوح قبل المغلق، ثم الأولوية، ثم الأقرب موعداً؛ والمغلق الأحدث أولاً */
  function compare(a, b) {
    const ca = a.status === 'closed', cb = b.status === 'closed';
    if (ca !== cb) return ca - cb;
    if (ca) return (b.closedAt || 0) - (a.closedAt || 0);
    return prioRank(a) - prioRank(b) || cmpText(a.dueDate || '9999', b.dueDate || '9999') || (b.createdAt || 0) - (a.createdAt || 0);
  }
  const cmpText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  /* ---------- أي فريق يستلم بلاغ الساكن ---------- */
  const KINDS = [
    ['fire', /fire|smoke|safety|حريق|إطفاء|اطفاء|دخان|رشاش|سلامة/i],
    ['elevator', /elevator|\blifts?\b|مصعد|مصاعد|سلالم متحركة/i],
    ['hvac', /hvac|cooling|تكييف|مكيف|تبريد/i],
    ['plumb', /plumb|pump|water|heater|سباك|مياه|مضخ|سخان|مسبح|جاكوزي/i],
    ['elec', /elec|light|generator|كهرب|إنار|انار|مولد|لوحة/i],
    ['civil', /civil|paint|carpent|مدني|تشطيب|دهان|نجار/i],
    ['emergency', /emergency|طوارئ/i],
    ['general', /general|clean|landscape|security|عام|عمليات|أخرى|اخرى|نظاف|بوابة/i],
  ];
  /* نوع واحد لكل المسميات: «سباكة» في بوابة السكان و plumbing في الفريق القديم و plumb في الجديد */
  const teamKind = s => { s = String(s || '').trim(); const k = s && KINDS.find(x => x[1].test(s)); return k ? k[0] : ''; };
  const inSite = (t, cid) => !!t && (!t.compoundId || t.compoundId === cid);
  /* عضو واحد على الأقل يرى هذا الموقع، وإلا اختفى البلاغ عن الجميع */
  function teamReach(d, t, cid) {
    const ids = [t.leaderId, ...(t.memberIds || [])];
    return (d.users || []).some(u => u && ids.includes(u.id) && (u.role === 'admin' || (u.cmpIds || []).includes(cid)));
  }
  /* ما اختاره المدير (categories) أولاً، ثم فريق التخصص نفسه، ثم التصنيفات القديمة؛ وفريق الموقع قبل الفريق العام */
  function teamFor(d, cat, cid) {
    const k = teamKind(cat); if (!k) return null;
    const list = (d.teams || []).filter(t => inSite(t, cid) && teamReach(d, t, cid)).sort((a, b) => !!b.compoundId - !!a.compoundId);
    const old = list.filter(t => !Array.isArray(t.categories));
    return list.find(t => Array.isArray(t.categories) && t.categories.includes(k)) || old.find(t => teamKind(t.specialty) === k)
      || old.find(t => (t.autoCategories || []).some(c => teamKind(c) === k)) || null;
  }
  /* توجيه نوع واحد لفريق (أو لا أحد) دون تغيير توجيه بقية الأنواع ولا بقية المواقع */
  function routeTo(d, k, teamId, cid) {
    const scope = (d.teams || []).filter(t => inSite(t, cid)), wide = Object.assign({}, d, { teams: scope.filter(t => !t.compoundId) }), to = scope.find(t => t.id === teamId);
    const now = scope.map(t => Array.isArray(t.categories) ? t.categories
      : KINDS.map(x => x[0]).filter(x => teamFor(d, x, cid) === t || (!t.compoundId && teamFor(wide, x, cid) === t)));
    scope.forEach((t, i) => {
      const keep = t === to || (!!to && !!to.compoundId && !t.compoundId && now[i].includes(k));
      t.categories = now[i].filter(x => x !== k).concat(keep ? [k] : []);
    });
  }

  /* ---------- التواريخ وخطط الصيانة ---------- */
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  function addDays(day, n) { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); }
  /* الأشهر تقويمية: 31 يناير + شهر = آخر فبراير، و12 شهراً = سنة */
  function addMonths(day, n) {
    const d = new Date(day + 'T12:00:00'), dom = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    d.setDate(Math.min(dom, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return iso(d);
  }
  function addInterval(day, p) {
    const n = Math.max(1, Number(p.freqVal) || 1);
    return p.freqUnit === 'days' ? addDays(day, n) : p.freqUnit === 'weeks' ? addDays(day, n * 7) : addMonths(day, n);
  }
  const pmDue = (p, today) => p.nextDue || (p.lastDone ? addInterval(p.lastDone, p) : today);
  /* fixed = من الاستحقاق السابق مع اللحاق بالفائت، float = من تاريخ الإنجاز */
  const pmMode = p => (p.schedMode === 'fixed' || (p.regulatory && p.schedMode !== 'float') ? 'fixed' : 'float');
  function pmNext(p, today) {
    if (pmMode(p) !== 'fixed') return addInterval(today, p);
    let due = pmDue(p, today), guard = 0;
    do { due = addInterval(due, p); guard++; } while (due <= today && guard < 240);
    return due;
  }
  function pmSkip(p, today) {
    let due = pmDue(p, today), guard = 0;
    do { due = addInterval(due, p); guard++; } while (due < today && guard < 240);
    p.nextDue = due;
    return due;
  }

  /* ---------- قراءات العدّاد وفترات التوقف ---------- */
  /* ctx = {who:{id,name,role}, now, today, uid(prefix)} */
  function meterAdd(d, a, r, ctx) {
    if (!a || r.value == null || r.value === '' || !Number.isFinite(+r.value)) return;
    if (!Array.isArray(d.readings)) d.readings = [];
    const g = r.gaugeId || '', last = d.readings.find(x => x.assetId === a.id && (x.gaugeId || '') === g);
    if (last && +last.value === +r.value && ctx.now - last.at < 6e4) return;   /* نفس القراءة قبل لحظات = تكرار */
    d.readings.unshift({ id: ctx.uid('RD'), assetId: a.id, compoundId: a.compoundId || ctx.compoundId || '', value: +r.value,
      unit: r.unit != null ? r.unit : (a.meterUnit || ''), at: ctx.now, by: ctx.who.name || '', byId: ctx.who.id || '', src: r.src || 'manual', ref: r.ref || '', gaugeId: g });
    if (d.readings.length > 20000) d.readings.length = 20000;
  }
  function downtime(d, a, prev, now, ref, ctx) {
    if (!a || prev === now) return;
    if (!Array.isArray(d.downtime)) d.downtime = [];
    const open = d.downtime.find(x => x.assetId === a.id && !x.to);
    if (now === 'down' && !open) {
      d.downtime.unshift({ id: ctx.uid('DT'), assetId: a.id, compoundId: a.compoundId || ctx.compoundId || '', from: ctx.now, to: null, by: ctx.who.name || '', ref: ref || '' });
    } else if (prev === 'down' && now !== 'down' && open) {
      open.to = ctx.now; open.closedBy = ctx.who.name || ''; if (ref && !open.closeRef) open.closeRef = ref;
    }
  }

  /* ---------- الوقت والتكلفة ---------- */
  const labor = w => (Array.isArray(w.labor) ? w.labor : []);
  const laborMins = (e, now) => Math.max(0, e.end ? (+e.mins || Math.round((e.end - e.start) / 6e4)) : Math.round((now - e.start) / 6e4));
  function laborTotals(w, now) {
    let mins = 0, cost = 0;
    labor(w).forEach(e => { const m = laborMins(e, now); mins += m; cost += m / 60 * (+e.rate || 0); });
    return { mins, cost: round2(cost) };
  }
  const round2 = n => Math.round(n * 100) / 100;
  const partsCost = w => (w.parts || []).reduce((s, p) => s + (+p.qty || 0) * (+p.unitCost || 0), 0);
  const extraCost = w => (w.extraCosts || []).reduce((s, x) => s + (+x.amount || 0), 0);
  function timerStop(e, now) { if (e && !e.end) { e.end = now; e.mins = Math.max(0, Math.round((e.end - e.start) / 6e4)); } }
  /* مؤقت واحد لكل مستخدم: البدء على أمر يوقف مؤقته على أي أمر آخر */
  function timerStart(d, w, ctx) {
    const running = [];
    (d.wos || []).forEach(x => labor(x).forEach(e => { if (e.userId === ctx.who.id && !e.end) running.push({ w: x, e }); }));
    if (running.some(r => r.w === w)) return null;
    running.forEach(r => timerStop(r.e, ctx.now));
    if (!Array.isArray(w.labor)) w.labor = [];
    const u = (d.users || []).find(x => x.id === ctx.who.id);
    w.labor.push({ id: ctx.uid('LB'), userId: ctx.who.id, name: ctx.who.name || '', start: ctx.now, end: null, mins: null, rate: Math.max(0, +(u && u.rate) || 0), note: '', src: 'timer' });
    return running[0] ? running[0].w : null;   /* الأمر الذي توقف مؤقته */
  }

  /* ---------- تغييرات الحالة ---------- */
  function start(d, w, ctx) {
    w.status = 'inprog'; if (!w.startedAt) w.startedAt = ctx.now;
    w.updatedAt = ctx.now;
    /* المؤقت باسم من ينفّذ: لا يبدأ باسم المهندس إذا كان الأمر مسنداً لفني */
    return !w.assigneeId || w.assigneeId === ctx.who.id || ctx.who.role === 'tech' ? timerStart(d, w, ctx) : null;
  }
  function wait(w, reason, ctx) {
    const r = String(reason || '').trim();
    if (r.length < 3) return { error: 'REASON' };
    w.status = 'wait'; w.deferReason = r.slice(0, 500); w.deferredAt = ctx.now; w.deferredBy = ctx.who.name || '';
    labor(w).forEach(e => timerStop(e, ctx.now));
    w.updatedAt = ctx.now;
    return { ok: true };
  }
  function assign(d, w, to, ctx) {
    const prev = w.assigneeId || '';
    if (to.userId !== undefined) {
      const u = to.userId ? (d.users || []).find(x => x.id === to.userId) : null;
      if (to.userId && !u) return { error: 'USER' };
      w.assigneeId = u ? u.id : ''; w.assigneeName = u ? u.name || '' : '';
    }
    if (to.teamId !== undefined) {
      const t = to.teamId ? (d.teams || []).find(x => x.id === to.teamId) : null;
      if (to.teamId && !t) return { error: 'TEAM' };
      w.teamId = t ? t.id : ''; w.teamName = t ? t.name || '' : '';
    }
    w.updatedAt = ctx.now;
    return { ok: true, prev };
  }
  function review(w, ctx) { w.review = 'reviewed'; w.reviewedBy = ctx.who.name || ''; w.reviewedAt = ctx.now; w.updatedAt = ctx.now; }
  function approve(w, ctx) { w.status = 'open'; w.approval = 'approved'; w.approvedBy = ctx.who.name || ''; w.approvedAt = ctx.now; w.updatedAt = ctx.now; }
  /* إرجاع للفني: يعود الأمر للتنفيذ، ويبقى ما صُرف وما سُجّل كما هو (انظر close: الآثار التي تقع مرة واحدة) */
  function sendBack(w, reason, ctx) {
    const r = String(reason || '').trim();
    if (r.length < 3) return { error: 'REASON' };
    if (!Array.isArray(w.returns)) w.returns = [];
    w.returns.push({ at: ctx.now, by: ctx.who.name || '', reason: r.slice(0, 500), closedAt: w.closedAt || null, closedBy: w.closedBy || '', notes: w.closeNotes || '' });
    w.status = 'inprog'; w.review = ''; w.closedAt = null; w.integrityHash = ''; w.updatedAt = ctx.now;
    return { ok: true };
  }
  /* آخر إرجاع لم يُغلق الأمر بعده */
  const pendingReturn = w => (w.status !== 'closed' && Array.isArray(w.returns) && w.returns.length ? w.returns[w.returns.length - 1] : null);

  /* ---------- الإغلاق ----------
     inp = {notes, cost?, afterPhotos?, parts:[{id,qty}], checklist:[{value,status,done,photo}], followUp:{on,text}, meter?, assetUp?}
     التحقق كله أولاً: إن رجع خطأ فلم يتغير شيء. */
  function closeCheck(d, w, inp) {
    if (w.status === 'closed') return { error: 'ALREADY_CLOSED' };
    if (!String(inp.notes || '').trim()) return { error: 'NOTES' };
    const after = inp.afterPhotos != null ? inp.afterPhotos : (w.photos || []).filter(p => p && p.tag === 'after').length;
    if (d.woPhotoReq && !after) return { error: 'PHOTO_AFTER' };
    const need = new Map();
    for (const p of inp.parts || []) {
      const q = +p.qty;
      if (!p.id || !(q > 0)) continue;
      const it = (d.inv || []).find(x => x.id === p.id && x.compoundId === w.compoundId);
      if (!it) return { error: 'PART' };
      need.set(it, (need.get(it) || 0) + q);   /* نفس الصنف في سطرين يُجمع قبل مقارنته بالرصيد */
    }
    for (const [it, q] of need) if (q > (+it.qty || 0)) return { error: 'STOCK', item: it.name || '' };
    const cks = Array.isArray(w.checklist) ? w.checklist : [];
    if (cks.length) {
      const rows = cks.map((c, i) => {
        const x = (inp.checklist || [])[i] || {}, type = c.type || 'check';
        const r = Checklist.evaluate(c, x.value, x.status);
        if (type === 'check' && !x.status && !c.status && !x.done && !c.done) r.missing = true;   /* لا يُحسب مطابقاً ما لم يختر أحدٌ حالته */
        return { c, type, x, r, photo: x.photo || c.photo || '' };
      });
      const missing = rows.filter(x => x.r.missing).map(x => x.c.t);
      if (missing.length) return { error: 'CHECKLIST', items: missing };
      const noPhoto = rows.filter(x => x.c.photoReq && !x.photo).map(x => x.c.t);
      if (noPhoto.length) return { error: 'CHECKLIST_PHOTO', items: noPhoto };
      return { ok: true, need, rows };
    }
    return { ok: true, need, rows: [] };
  }
  function close(d, w, inp, ctx) {
    const chk = closeCheck(d, w, inp);
    if (!chk.ok) return chk;
    const { need, rows } = chk, now = ctx.now, who = ctx.who, notes = String(inp.notes).trim();
    /* بنود الفحص */
    rows.forEach(({ c, type, x, r, photo }) => {
      c.status = r.status;
      c.v = type === 'check' ? (x.value != null ? x.value : (c.v || '')) : (r.value != null ? r.value : '');
      c.done = type === 'check' ? (x.done != null ? !!x.done : r.status === 'pass') : r.status === 'pass';
      if (photo) c.photo = photo;
    });
    if (rows.length) w.ckFailed = rows.filter(x => x.c.status === 'fail').length;
    const critical = rows.filter(x => x.c.crit && x.c.status === 'fail').map(x => x.c.t);
    /* القطع: ما صُرف في إغلاق سابق (قبل الإرجاع) يبقى في القائمة ولا يُخصم ثانية */
    if (!Array.isArray(d.moves)) d.moves = [];
    if (!Array.isArray(w.parts)) w.parts = [];
    for (const [it, q] of need) {
      it.qty = (+it.qty || 0) - q;
      d.moves.unshift({ date: ctx.today, item: it.name, invId: it.id, type: 'out', qty: q, ref: w.no, by: who.name || '', compoundId: it.compoundId || w.compoundId });
      w.parts.push({ name: it.name, qty: q, unitCost: +it.unitCost || 0 });   /* سعر الوحدة وقت الصرف */
    }
    labor(w).forEach(e => timerStop(e, now));
    const T = laborTotals(w, now);
    w.closeNotes = notes;
    w.cost = inp.cost != null && inp.cost !== '' && +inp.cost >= 0 ? +inp.cost : T.cost;
    w.laborMins = T.mins; w.laborCost = T.cost; w.partsCost = round2(partsCost(w)); w.extraCost = extraCost(w);
    w.totalCost = round2(w.cost + w.partsCost + w.extraCost);
    w.status = 'closed'; w.closedAt = now; w.closedBy = who.name || ''; if (!w.startedAt) w.startedAt = now;
    /* الأصل: قراءة العدّاد وعودته للعمل */
    const a = w.assetId ? (d.assets || []).find(x => x.id === w.assetId) : null;
    if (a) {
      const m = inp.meter;
      if (m != null && m !== '' && Number.isFinite(+m) && +m >= 0) { a.meter = +m; meterAdd(d, a, { value: +m, src: 'wo', ref: w.no }, ctx); w.meterAtClose = +m; }
      if (inp.assetUp && a.status === 'down') { downtime(d, a, 'down', 'ok', w.no, ctx); a.status = 'ok'; }
    }
    /* خطة الصيانة تتقدم دورة واحدة لكل أمر، حتى لو أُرجع وأُغلق مرة أخرى */
    let pm = null;
    if (w.type === 'pm' && w.pmId && !w.pmDoneAt) {
      pm = (d.pms || []).find(x => x.id === w.pmId) || null;
      if (pm) {
        pm.nextDue = pmNext(pm, ctx.today); pm.lastDone = ctx.today;   /* يُحسب من الموعد القديم قبل تسجيل الإنجاز */
        w.pmDoneAt = now;
        if (a && a.meter != null && a.meter !== '') pm.lastMeter = Number(a.meter);
      }
    }
    /* أمر متابعة: يُفتح إلزامياً عند فشل بند حرج، ومرة واحدة فقط لكل أمر */
    const fu = inp.followUp || {};
    let text = fu.on ? String(fu.text || '').trim() : '';
    if (critical.length && !text) text = String(fu.text || '').trim() || 'بنود حرجة فشلت في الفحص: ' + critical.join('، ');
    let follow = null;
    if (text && !w.followUpNo) {
      d.seq = (d.seq || 0) + 1;
      follow = { id: ctx.uid('W'), no: 'WO-' + ctx.today.slice(0, 4) + '-' + String(d.seq).padStart(4, '0'), type: 'fault', compoundId: w.compoundId,
        title: 'إجراء تصحيحي: ' + text.slice(0, 100), desc: 'أمر تصحيحي ناتج عن ' + w.no + ' — ' + text,
        assetId: w.assetId || '', assetName: w.assetName || '', assetLabel: w.assetLabel || '', bname: w.bname || '', buildingId: w.buildingId || '',
        priority: critical.length ? 'urgent' : 'high', status: 'open', assigneeId: w.assigneeId || '', assigneeName: w.assigneeName || '', teamId: w.teamId || '', teamName: w.teamName || '',
        dueDate: addDays(ctx.today, critical.length ? 1 : 3), projectId: '', unitId: w.unitId || '', unitCode: w.unitCode || '', tenantName: w.tenantName || '',
        cost: 0, closeNotes: '', parts: [], photos: [], sig: '', reportedBy: who.name || '', fromWo: w.no, source: 'corrective',
        createdAt: now, updatedAt: now, startedAt: null, closedAt: null, checklist: [] };
      d.wos.unshift(follow); w.followUpNo = follow.no;
    }
    /* من يملك الاعتماد لا ينتظر مراجعة غيره */
    if (APPR.includes(who.role)) review(w, ctx); else w.review = 'pending';
    w.updatedAt = now;
    return { ok: true, follow, pm };
  }

  return { can, next, mine, isLate, prioRank, decision, compare, teamKind, teamReach, teamFor, routeTo,
    addDays, addMonths, addInterval, pmDue, pmMode, pmNext, pmSkip,
    meterAdd, downtime, laborMins, laborTotals, partsCost, extraCost, timerStop, timerStart,
    start, wait, assign, review, approve, sendBack, pendingReturn, closeCheck, close };
});
