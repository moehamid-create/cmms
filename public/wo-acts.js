/* إجراءات أمر الشغل من الجوال: من يحق له، وماذا يتغيّر، وما يتبعه من سجل وتنبيه.
   الملف نفسه على الخادم (/api/tech/act) وداخل التطبيق بلا إنترنت، فما يراه الفني قبل الإرسال هو ما يُحفظ بعده.
   قواعد الأمر في wo-rules.js. هذا الملف يفهم الطلب ويطبّقه فقط، والحفظ على من يستدعيه. */
(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./wo-rules.js'));
  else root.WoActs = make(root.WoRules);
})(typeof self !== 'undefined' ? self : this, function (R) {
  'use strict';
  const PRIO_DAYS = { urgent: 0, high: 2, normal: 7, low: 14 };
  const TAGS = ['before', 'during', 'after'];
  const PR_ROLES = ['admin', 'engineer', 'sitemgr'];                       /* الخادم لا يقبل من المشرف تعديل المشتريات */
  const DECIDE = ['admin', 'engineer', 'sitemgr', 'supervisor'];
  const NOFX = { audit() {}, notify() {}, resolve() {} };
  const MAX_CIDS = 30, MAX_PHOTOS = 60;

  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const list = v => (Array.isArray(v) ? v : []);
  const L = (d, ar, en) => (d.lang === 'en' ? en : ar);
  const FORBIDDEN = { error: 'FORBIDDEN' };
  const bad = field => ({ error: 'BAD_INPUT', field });
  /* الأمر تغيّر منذ أن رآه المستخدم: نخبره بحالته الآن بدل رفض مبهم */
  const stale = w => (w.status === 'closed' ? { error: 'ALREADY_CLOSED', by: w.closedBy || '', at: w.closedAt || 0 } : { error: 'STATE', status: w.status });

  /* «cid:…» = أمر سُجّل على الجوال قبل أن يأخذ رقماً من الخادم */
  function find(d, no) {
    const s = String(no == null ? '' : no);
    if (!s) return null;
    return list(d.wos).find(w => (s.startsWith('cid:') ? w.cid === s.slice(4) : w.no === s)) || null;
  }
  function photos(v) {
    const l = list(v);
    if (l.length > 12 || l.some(p => !p || typeof p.d !== 'string' || !p.d || !TAGS.includes(p.tag))) return null;
    return l;
  }
  function addPhotos(w, l, c) {
    if (!Array.isArray(w.photos)) w.photos = [];
    l.forEach(p => w.photos.push({ id: c.uid('PH'), tag: p.tag, d: p.d, n: '', at: c.now, by: c.who.name || '' }));
  }
  function resolveWo(w, fx) {
    const k = (w.compoundId || '') + ':' + w.no;
    ['urg', 'plan', 'rev', 'over', 'done'].forEach(x => fx.resolve(x + ':' + k));
    fx.resolve('asg:' + k + ':', true);
  }
  function assigned(d, w, prev, fx) {
    const k = 'asg:' + (w.compoundId || '') + ':' + w.no + ':';
    if (prev) fx.resolve(k, true);
    if (w.assigneeId) fx.notify(L(d, 'إسناد أمر: ', 'Work order assigned: ') + w.no + ' — ' + w.title, k + w.assigneeId, w.compoundId);
  }
  /* المكان: general = ليس لفيلا محددة، أو b:<مبنى>، أو u:<وحدة> */
  function setPlace(d, w, pid) {
    if (pid === 'general') { w.placeGeneral = true; w.buildingId = ''; w.unitId = ''; return true; }
    const m = /^([bu]):(.+)$/.exec(String(pid || '')); if (!m) return false;
    const own = id => list(d.buildings).find(b => b.id === id && b.compoundId === w.compoundId);
    let u = null, b = null;
    if (m[1] === 'u') { u = list(d.units).find(x => x.id === m[2]); b = u && own(u.buildingId); }
    else { b = own(m[2]); const us = b ? list(d.units).filter(x => x.buildingId === b.id) : []; if (us.length === 1) u = us[0]; }
    if (!b) return false;
    w.placeGeneral = false; w.buildingId = b.id; w.unitId = u ? u.id : ''; if (u) w.unitCode = u.code || ''; w.bname = b.name || '';
    return true;
  }
  /* من يصلح أن يُسند إليه أمر في هذا المجمع */
  const canTake = (u, cid) => !!u && ['tech', 'engineer', 'sitemgr', 'supervisor', 'planner', 'admin'].includes(u.role) && (u.role === 'admin' || list(u.cmpIds).includes(cid));
  function target(d, w, to) {
    const id = str(to && to.id, 80), kind = to && to.kind;
    if (kind === 'u') return canTake(list(d.users).find(x => x.id === id), w.compoundId) ? { userId: id } : { error: 'USER' };
    if (kind === 't') {
      const t = list(d.teams).find(x => x.id === id);
      if (!t || (t.compoundId && t.compoundId !== w.compoundId)) return { error: 'TEAM' };
      /* عضو الفريق يبقى مسؤولاً، وغيره يترك الأمر للفريق */
      return list(t.memberIds).includes(w.assigneeId) || t.leaderId === w.assigneeId ? { teamId: id } : { teamId: id, userId: '' };
    }
    if (kind === '') return { userId: '', teamId: '' };
    return bad('kind');
  }
  const myTimer = (w, c) => list(w.labor).find(e => e.userId === c.who.id && !e.end);
  function timerOn(d, w, c, fx) {
    /* المؤقت باسم من ينفّذ فقط */
    if (myTimer(w, c) || (w.assigneeId && w.assigneeId !== c.who.id && c.who.role !== 'tech')) return { ok: true, same: true };
    const other = R.timerStart(d, w, c); w.updatedAt = c.now;
    fx.audit('labor', 'wo', w.no, L(d, 'تشغيل المؤقت', 'timer start'), w.compoundId);
    return { ok: true, other: other ? other.no : '' };
  }

  const works = (w, c) => R.can('note', w, c.who);
  const decides = c => DECIDE.includes(c.who.role);

  const DO = {
    start(d, w, op, c, fx) {
      if (!works(w, c)) return FORBIDDEN;
      if (w.status === 'inprog') return timerOn(d, w, c, fx);
      if (!R.can('start', w, c.who) && !R.can('resume', w, c.who)) return stale(w);
      const other = R.start(d, w, c);
      fx.audit('status', 'wo', w.no, 'inprog', w.compoundId);
      return { ok: true, other: other ? other.no : '' };
    },
    timer(d, w, op, c, fx) {
      if (!works(w, c)) return FORBIDDEN;
      if (op.on) return w.status === 'inprog' ? timerOn(d, w, c, fx) : stale(w);
      const e = myTimer(w, c); if (!e) return { ok: true, same: true };
      R.timerStop(e, c.now); w.updatedAt = c.now;
      fx.audit('labor', 'wo', w.no, L(d, 'إيقاف المؤقت', 'timer stop'), w.compoundId);
      return { ok: true };
    },
    wait(d, w, op, c, fx) {
      if (!works(w, c)) return FORBIDDEN;
      if (!R.can('wait', w, c.who)) return stale(w);
      const r = R.wait(w, op.text, c); if (r.error) return r;
      fx.audit('defer', 'wo', w.no, w.deferReason, w.compoundId);
      return { ok: true };
    },
    close(d, w, op, c, fx) {
      if (!works(w, c)) return FORBIDDEN;
      if (!R.can('close', w, c.who)) return stale(w);
      const ph = photos(op.photos); if (!ph) return bad('photos');
      const inp = {
        notes: str(op.notes, 4000), meter: op.meter, assetUp: !!op.assetUp,
        afterPhotos: list(w.photos).filter(p => p && p.tag === 'after').length + ph.filter(p => p.tag === 'after').length,
        parts: list(op.parts).slice(0, 40).filter(p => p && p.id).map(p => ({ id: String(p.id), qty: +p.qty || 0 })),
        checklist: list(op.checklist).slice(0, 200).map(x => (x && typeof x === 'object' ? {
          value: x.value == null ? '' : String(x.value).slice(0, 500), status: ['pass', 'flagged', 'fail'].includes(x.status) ? x.status : '', photo: typeof x.photo === 'string' ? x.photo : '' } : {})),
        followUp: { on: !!(op.followUp && op.followUp.on), text: str(op.followUp && op.followUp.text, 1000) } };
      if (c.who.role !== 'tech' && op.cost != null && op.cost !== '') inp.cost = op.cost;
      const r = R.close(d, w, inp, c); if (!r.ok) return r;
      addPhotos(w, ph, c);
      /* قراءة التحقق لمؤشر الحالة. إن بقيت خارج الحد يفتح الخادم أمراً جديداً */
      const a = w.assetId ? list(d.assets).find(x => x.id === w.assetId) : null, g = w.gaugeId && a ? list(a.gauges).find(x => x.id === w.gaugeId) : null;
      if (g && op.gauge != null && op.gauge !== '' && Number.isFinite(+op.gauge)) {
        g.value = +op.gauge; g.at = c.now; w.gaugeAfter = g.value;
        R.meterAdd(d, a, { value: g.value, gaugeId: g.id, unit: g.unit || '', src: 'wo', ref: w.no }, c);
      }
      if (r.pm) ['late', 'soon'].forEach(x => fx.resolve('pm:' + (r.pm.compoundId || w.compoundId || '') + ':' + r.pm.id + ':' + x));
      if (r.follow) fx.audit('create', 'wo', r.follow.no, L(d, 'متابعة لـ ', 'follow-up to ') + w.no, w.compoundId);
      fx.audit('close', 'wo', w.no, inp.notes.slice(0, 80), w.compoundId);
      resolveWo(w, fx);
      fx.notify(L(d, 'اكتمل أمر: ', 'Work order completed: ') + w.no, 'done:' + (w.compoundId || '') + ':' + w.no, w.compoundId);
      return { ok: true, follow: r.follow ? r.follow.no : '' };
    },
    note(d, w, op, c, fx) {
      if (!works(w, c)) return FORBIDDEN;
      const text = str(op.text, 2000); if (!text) return bad('text');
      if (!Array.isArray(w.techNotes)) w.techNotes = [];
      w.techNotes.push({ id: c.uid('NT'), text, by: c.who.name || '', at: c.now }); w.updatedAt = c.now;
      fx.audit('note', 'wo', w.no, text.slice(0, 80), w.compoundId);
      return { ok: true };
    },
    /* تُقبل الصورة حتى لو أُغلق الأمر من جهاز آخر: ما صوّره الفني لا يضيع */
    photo(d, w, op, c, fx) {
      if (!works(w, c)) return FORBIDDEN;
      const ph = photos(op.photos); if (!ph || !ph.length) return bad('photos');
      if (list(w.photos).length + ph.length > MAX_PHOTOS) return bad('photos');
      addPhotos(w, ph, c); w.updatedAt = c.now;
      fx.audit('photo', 'wo', w.no, ph.length > 1 ? String(ph.length) : '', w.compoundId);
      return { ok: true };
    },
    unphoto(d, w, op, c, fx) {
      const p = list(w.photos).find(x => x && x.id && x.id === op.pid);
      if (!p) return { ok: true, same: true };
      if (!works(w, c) || (c.who.role === 'tech' && p.by !== c.who.name)) return FORBIDDEN;
      if (w.status === 'closed') return stale(w);
      w.photos = w.photos.filter(x => x !== p); w.updatedAt = c.now;
      fx.audit('update', 'wo', w.no, L(d, 'حذف صورة', 'photo removed'), w.compoundId);
      return { ok: true };
    },
    assign(d, w, op, c, fx) {
      if (!decides(c) && c.who.role !== 'planner') return FORBIDDEN;
      if (!R.can('assign', w, c.who)) return stale(w);
      const to = target(d, w, op); if (to.error) return to;
      const r = R.assign(d, w, to, c); if (r.error) return r;
      if (r.prev !== w.assigneeId) assigned(d, w, r.prev, fx);
      fx.audit('assign', 'wo', w.no, w.assigneeName || w.teamName || L(d, 'إلغاء الإسناد', 'unassigned'), w.compoundId);
      return { ok: true };
    },
    claim(d, w, op, c, fx) {
      if (w.assigneeId === c.who.id) return { ok: true, same: true };
      if (!works(w, c)) return FORBIDDEN;
      if (w.assigneeId) return { error: 'TAKEN', by: w.assigneeName || '' };
      if (!R.can('claim', w, c.who)) return stale(w);
      R.assign(d, w, { userId: c.who.id }, c);
      fx.audit('claim', 'wo', w.no, c.who.name || '', w.compoundId);
      return { ok: true };
    },
    approve(d, w, op, c, fx) {
      if (!decides(c)) return FORBIDDEN;
      if (w.approval === 'approved' && w.status !== 'planned') return { ok: true, same: true };
      if (!R.can('approve', w, c.who)) return stale(w);
      R.approve(w, c); resolveWo(w, fx);
      fx.audit('approve', 'wo', w.no, '', w.compoundId);
      return { ok: true };
    },
    reject(d, w, op, c, fx) {
      if (!decides(c)) return FORBIDDEN;
      if (w.approval === 'rejected') return { ok: true, same: true };
      if (!R.can('reject', w, c.who)) return stale(w);
      const text = str(op.text, 500); if (text.length < 3) return { error: 'REASON' };
      w.status = 'closed'; w.approval = 'rejected'; w.closedAt = c.now; w.closedBy = c.who.name || ''; w.review = ''; w.updatedAt = c.now;
      w.closeNotes = (w.closeNotes ? w.closeNotes + ' — ' : '') + L(d, 'مرفوض من الجدولة: ', 'Rejected from schedule: ') + text;
      const p = w.type === 'pm' && w.pmId ? list(d.pms).find(x => x.id === w.pmId) : null;
      if (p) fx.audit('skip', 'pm', p.name || '', L(d, 'تخطي دورة، الاستحقاق القادم ', 'cycle skipped, next due ') + R.pmSkip(p, c.today), w.compoundId);
      resolveWo(w, fx);
      fx.audit('dismiss', 'wo', w.no, text, w.compoundId);
      return { ok: true };
    },
    review(d, w, op, c, fx) {
      if (!decides(c)) return FORBIDDEN;
      if (w.status === 'closed' && w.review === 'reviewed') return { ok: true, same: true };
      if (!R.can('review', w, c.who)) return { error: 'STATE', status: w.status };
      R.review(w, c); resolveWo(w, fx);
      fx.audit('review', 'wo', w.no, L(d, 'اعتماد الإغلاق', 'Closing approved'), w.compoundId);
      return { ok: true };
    },
    return(d, w, op, c, fx) {
      if (!decides(c)) return FORBIDDEN;
      if (!R.can('return', w, c.who)) return { error: 'STATE', status: w.status };
      const r = R.sendBack(w, op.text, c); if (r.error) return r;
      const text = w.returns[w.returns.length - 1].reason;
      resolveWo(w, fx);
      fx.audit('return', 'wo', w.no, text, w.compoundId);
      fx.notify(L(d, 'أُرجع للفني: ', 'Sent back: ') + w.no + ' — ' + text, 'ret:' + (w.compoundId || '') + ':' + w.no + ':' + w.returns.length, w.compoundId);
      return { ok: true };
    },
    place(d, w, op, c, fx) {
      if (!R.can('place', w, c.who)) return FORBIDDEN;
      if (!setPlace(d, w, op.placeId)) return bad('placeId');
      w.updatedAt = c.now;
      fx.audit('update', 'wo', w.no, 'place', w.compoundId);
      return { ok: true };
    },
    priority(d, w, op, c, fx) {
      if (!R.can('priority', w, c.who)) return FORBIDDEN;
      if (PRIO_DAYS[op.priority] == null) return bad('priority');
      if (w.status === 'closed') return stale(w);
      if (w.priority === op.priority) return { ok: true, same: true };
      w.priority = op.priority; w.dueDate = R.addDays(c.today, PRIO_DAYS[op.priority]); w.updatedAt = c.now;
      fx.audit('update', 'wo', w.no, 'priority: ' + op.priority, w.compoundId);
      return { ok: true };
    }
  };
  DO.resume = DO.start;

  function create(d, op, c, fx) {
    const who = c.who, cmp = str(op.compoundId, 80), title = str(op.title, 140);
    if (who.role === 'viewer') return FORBIDDEN;
    if (op.cid) { const old = find(d, 'cid:' + op.cid); if (old) return { ok: true, w: old, dup: true }; }
    if (!list(d.compounds).some(x => x.id === cmp)) return bad('compoundId');
    if (!title) return bad('title');
    const ph = photos(op.photos); if (!ph) return bad('photos');
    const p = PRIO_DAYS[op.priority] != null ? op.priority : 'normal';
    const w = { id: c.uid('W'), no: '', type: 'fault', compoundId: cmp, status: 'open', title, desc: str(op.desc, 2000),
      assetId: '', assetName: '', assetLabel: '', bname: '', buildingId: '', unitId: '', unitCode: '', priority: p,
      assigneeId: '', assigneeName: '', teamId: '', teamName: '', dueDate: R.addDays(c.today, PRIO_DAYS[p]), projectId: '', tenantName: '',
      source: who.role === 'tech' ? 'tech' : '', reportedBy: who.name || '', createdAt: c.now, updatedAt: c.now, startedAt: null, closedAt: null,
      cost: 0, closeNotes: '', parts: [], sig: '', techNotes: [], photos: [] };
    if (op.cid) w.cid = op.cid;
    if (op.placeId) { if (!setPlace(d, w, op.placeId)) return bad('placeId'); } else w.bname = str(op.placeText, 80);
    /* الفني يسجّل البلاغ لنفسه أو يتركه للمشرف؛ ومن يملك الإسناد يختار من يشاء */
    const to = op.assign && op.assign.kind ? op.assign : null;
    let t = null;
    if (to) {
      if (!decides(c) && who.role !== 'planner' && !(to.kind === 'u' && to.id === who.id)) return FORBIDDEN;
      t = who.role === 'tech' ? { userId: who.id } : target(d, w, to); if (t.error) return t;
    }
    const un = w.unitId && list(d.units).find(x => x.id === w.unitId), res = un && un.tenantId && list(d.tenants).find(x => x.id === un.tenantId);
    if (res) w.tenantName = res.name || '';
    d.seq = (+d.seq || 0) + 1;
    w.no = c.no ? c.no(w) : 'WO-' + c.today.slice(0, 4) + '-' + String(d.seq).padStart(4, '0');
    addPhotos(w, ph, c);
    if (t) R.assign(d, w, t, c);
    if (!Array.isArray(d.wos)) d.wos = [];
    d.wos.unshift(w);
    fx.notify((who.role === 'tech' ? L(d, 'بلاغ جديد من الفني ', 'New report from technician ') + (who.name || '') + ' — ' : L(d, 'بلاغ جديد: ', 'New report: ')) + title + ' (' + w.no + ')',
      p === 'urgent' ? 'urg:' + cmp + ':' + w.no : '', cmp);
    fx.audit('create', 'wo', w.no, '', cmp);
    if (w.assigneeId && w.assigneeId !== who.id) assigned(d, w, '', fx);
    return { ok: true, w };
  }
  function purchase(d, op, c, fx) {
    if (!PR_ROLES.includes(c.who.role)) return FORBIDDEN;
    const pr = list(d.prs).find(x => x && x.no === op.pr); if (!pr) return { error: 'NOT_FOUND' };
    const to = op.ok ? 'approved' : 'rejected';
    if (pr.status === to) return { ok: true, pr, same: true };
    if (pr.status !== 'pending') return { error: 'STATE', status: pr.status, by: pr.approver || '' };
    pr.status = to; pr.approver = c.who.name || ''; pr.approverDate = c.today;
    fx.resolve('pr:' + (pr.compoundId || '') + ':' + pr.no);
    fx.audit(op.ok ? 'approve' : 'reject', 'pr', pr.no, pr.title || '', pr.compoundId);
    return { ok: true, pr };
  }

  /* c = {who:{id,name,role,teamIds}, now, today, uid(prefix), no?(w)}
     fx = {audit(action, entity, ref, details, compoundId), notify(text, key, compoundId), resolve(key, isPrefix)}
     الناتج: {ok, w|pr, same?, dup?, other?, follow?} أو {error, …}. same/dup = لا شيء يُحفظ */
  function run(d, op, c, fx) {
    fx = fx || NOFX;
    if (op.act === 'new') return create(d, op, c, fx);
    if (op.act === 'pr') return purchase(d, op, c, fx);
    if (!Object.prototype.hasOwnProperty.call(DO, op.act)) return bad('act');
    const w = find(d, op.no); if (!w) return { error: 'NOT_FOUND' };
    /* أُرسل الطلب مرتين (انقطع الاتصال قبل وصول الرد): لا يُنفَّذ ثانية */
    if (op.cid && list(w.cids).includes(op.cid)) return { ok: true, w, dup: true };
    const r = DO[op.act](d, w, op, c, fx);
    if (r.ok) { r.w = w; if (op.cid && !r.same) w.cids = list(w.cids).concat(op.cid).slice(-MAX_CIDS); }
    return r;
  }
  const ACTS = Object.keys(DO).concat('new', 'pr');
  return { run, find, setPlace, canTake, ACTS, PRIO_DAYS, PR_ROLES, DECIDE };
});
