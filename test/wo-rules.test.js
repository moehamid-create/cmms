/* قواعد أمر الشغل المشتركة — public/wo-rules.js (الموقع وتطبيق الجوال والخادم) */
const R = require('../public/wo-rules.js');
const C = require('../public/checklist.js');
const assert = require('assert');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };
const T0 = new Date('2026-12-20T09:00:00').getTime(), DAY = '2026-12-20';
let k = 0;
const ctx = (role = 'tech', o = {}) => ({ who: { id: o.id || 'U1', name: o.name || 'سامي', role }, now: o.now || T0, today: o.today || DAY, uid: p => p + (++k) });
const who = (role, id = 'U1', teamIds = []) => ({ id, role, teamIds });
const base = () => ({ seq: 10, users: [{ id: 'U1', name: 'سامي', rate: 60 }, { id: 'U2', name: 'خالد', rate: 30 }], teams: [{ id: 'T1', name: 'السباكة' }],
  inv: [{ id: 'I1', name: 'محبس', qty: 5, unitCost: 20, compoundId: 'C1' }, { id: 'I2', name: 'فلتر', qty: 2, unitCost: 10, compoundId: 'C2' }],
  assets: [{ id: 'A1', name: 'مضخة', compoundId: 'C1', status: 'down', meter: 100, meterUnit: 'ساعة' }], downtime: [{ id: 'D1', assetId: 'A1', from: T0 - 36e5, to: null }],
  pms: [{ id: 'P1', name: 'خطة', freqVal: 1, freqUnit: 'months', schedMode: 'fixed', nextDue: '2026-12-18' }], wos: [], moves: [], readings: [] });
const wo = o => Object.assign({ no: 'WO-2026-0001', compoundId: 'C1', status: 'inprog', priority: 'normal', assigneeId: 'U1', assigneeName: 'سامي', startedAt: T0 - 72e5, createdAt: T0 - 9e6, parts: [], photos: [] }, o);

/* الخطوة التالية */
t('one next step per state', () => {
  assert.equal(R.next(wo({ status: 'open' }), who('tech')), 'start');
  assert.equal(R.next(wo(), who('tech')), 'close');
  assert.equal(R.next(wo({ status: 'wait' }), who('tech')), 'resume');
  assert.equal(R.next(wo({ status: 'closed', review: 'pending' }), who('tech')), '');
  assert.equal(R.next(wo({ status: 'closed', review: 'pending' }), who('engineer')), 'review');
  assert.equal(R.next(wo({ status: 'closed', review: 'reviewed' }), who('engineer')), '');
  assert.equal(R.next(wo({ status: 'planned' }), who('supervisor')), 'approve');
  assert.equal(R.next(wo({ status: 'planned' }), who('tech')), '');
});
t('unassigned: engineer assigns, a team technician claims', () => {
  const w = wo({ status: 'open', assigneeId: '', teamId: 'T1' });
  assert.equal(R.next(w, who('engineer')), 'assign');
  assert.equal(R.next(w, who('tech', 'U2', ['T1'])), 'claim');
  assert.equal(R.next(w, who('tech', 'U2', [])), '');
});
t('viewer, store and other people\'s technicians can do nothing', () => {
  for (const r of ['viewer', 'store', 'proc', 'owner']) for (const a of ['start', 'close', 'assign', 'approve', 'wait', 'edit', 'del', 'note']) assert.equal(R.can(a, wo({ status: 'open' }), who(r)), false, r + ' ' + a);
  assert.equal(R.can('close', wo(), who('tech', 'U2')), false);
  assert.equal(R.can('del', wo(), who('supervisor')), false);
  assert.equal(R.can('return', wo({ status: 'closed', review: 'pending' }), who('planner')), false);
});
t('what waits for a decision, most urgent first', () => {
  const e = who('engineer'), d = (o, r) => (R.decision(wo(o), r || e, DAY) || {}).k;
  assert.equal(d({ status: 'open', assigneeId: '' }), 'assign');
  assert.equal(d({ status: 'closed', review: 'pending' }), 'review');
  assert.equal(d({ status: 'planned' }), 'approve');
  assert.equal(d({ status: 'wait' }), 'wait');
  assert.equal(d({ dueDate: '2026-12-19' }), 'late');
  assert.equal(d({ dueDate: DAY }), undefined);
  assert.equal(d({ priority: 'urgent' }), 'urgent');
  assert.equal(d({ status: 'open', assigneeId: '' }, who('tech')), undefined);
  assert.equal(d({ status: 'open', assigneeId: '', teamId: 'T1' }), undefined, 'the team has the rest of the day to take it');
  assert.equal(d({ status: 'open', assigneeId: '', teamId: 'T1', createdAt: T0 - 864e5 }), 'unclaimed', 'nobody took it yesterday');
  assert.ok(R.decision(wo({ status: 'open', assigneeId: '', priority: 'urgent' }), e, DAY).rank < R.decision(wo({ status: 'closed', review: 'pending' }), e, DAY).rank);
});
t('order: open before closed, urgent first, then nearest date', () => {
  const l = [wo({ no: 'a', status: 'closed', closedAt: 5 }), wo({ no: 'b', dueDate: '2026-12-25' }), wo({ no: 'c', dueDate: '2026-12-21' }), wo({ no: 'd', priority: 'urgent', dueDate: '2026-12-30' }), wo({ no: 'e', priority: 'low', dueDate: '2026-12-01' }), wo({ no: 'f', status: 'closed', closedAt: 9 })];
  assert.equal(l.sort(R.compare).map(w => w.no).join(''), 'dcbefa');
});

/* الإغلاق */
t('close: stock, cost, timers, review', () => {
  const d = base(), w = wo({ labor: [{ userId: 'U1', start: T0 - 36e5, end: null, rate: 60 }] }); d.wos.push(w);
  const r = R.close(d, w, { notes: ' تم التغيير ', parts: [{ id: 'I1', qty: 2 }] }, ctx());
  assert.ok(r.ok);
  assert.equal(d.inv[0].qty, 3);
  assert.deepEqual(w.parts, [{ name: 'محبس', qty: 2, unitCost: 20 }]);
  assert.equal(d.moves.length, 1); assert.equal(d.moves[0].ref, w.no);
  assert.equal(w.laborMins, 60); assert.equal(w.cost, 60); assert.equal(w.totalCost, 100);
  assert.equal(w.status, 'closed'); assert.equal(w.review, 'pending'); assert.equal(w.closeNotes, 'تم التغيير'); assert.equal(w.closedBy, 'سامي');
  assert.ok(w.labor[0].end);
});
t('close by someone who can approve needs no second review', () => {
  const d = base(), w = wo(); d.wos.push(w);
  R.close(d, w, { notes: 'تم', cost: 75 }, ctx('engineer'));
  assert.equal(w.review, 'reviewed'); assert.equal(w.cost, 75);
});
t('close checks everything before changing anything', () => {
  const bad = (inp, dd, ww, code) => { const d = Object.assign(base(), dd), w = wo(ww); d.wos.push(w); const b = JSON.stringify([d, w]); const r = R.close(d, w, inp, ctx()); assert.equal(r.error, code); assert.equal(JSON.stringify([d, w]), b, code + ' must not change data'); };
  bad({ notes: '  ' }, {}, {}, 'NOTES');
  bad({ notes: 'x', parts: [{ id: 'I1', qty: 6 }] }, {}, {}, 'STOCK');
  bad({ notes: 'x', parts: [{ id: 'I1', qty: 3 }, { id: 'I1', qty: 3 }] }, {}, {}, 'STOCK');   /* سطران لنفس الصنف */
  bad({ notes: 'x', parts: [{ id: 'I2', qty: 1 }] }, {}, {}, 'PART');                             /* مخزون مجمع آخر */
  bad({ notes: 'x' }, { woPhotoReq: true }, {}, 'PHOTO_AFTER');
  bad({ notes: 'x' }, {}, { status: 'closed' }, 'ALREADY_CLOSED');
  bad({ notes: 'x' }, {}, { checklist: C.fromText('ضغط [رقم 2-5 بار]') }, 'CHECKLIST');
  bad({ notes: 'x', checklist: [{ status: 'pass' }] }, {}, { checklist: C.fromText('تسريب [صورة]') }, 'CHECKLIST_PHOTO');
  bad({ notes: 'x', checklist: [{ value: 'ملاحظة' }] }, {}, { checklist: C.fromText('نظافة الفلتر') }, 'CHECKLIST');   /* بند لم يُختر له شيء لا يُعدّ مطابقاً */
});
t('after photo counts from the order or from the form', () => {
  const d = Object.assign(base(), { woPhotoReq: true });
  assert.ok(R.closeCheck(d, wo({ photos: [{ tag: 'after' }] }), { notes: 'x' }).ok);
  assert.ok(R.closeCheck(d, wo(), { notes: 'x', afterPhotos: 1 }).ok);
  assert.equal(R.closeCheck(d, wo({ photos: [{ tag: 'after' }] }), { notes: 'x', afterPhotos: 0 }).error, 'PHOTO_AFTER');
});
t('checklist values are stored; a critical failure opens one urgent follow-up', () => {
  const d = base(), w = wo({ checklist: C.fromText('ضغط [رقم 2-5 بار] [حرج]\nتنظيف') }); d.wos.push(w);
  const r = R.close(d, w, { notes: 'x', checklist: [{ value: '9' }, { status: 'pass', value: 'جيد' }] }, ctx());
  assert.equal(w.ckFailed, 1); assert.equal(w.checklist[0].status, 'fail'); assert.equal(w.checklist[0].v, 9); assert.equal(w.checklist[1].v, 'جيد');
  assert.equal(r.follow.priority, 'urgent'); assert.equal(r.follow.dueDate, '2026-12-21'); assert.equal(r.follow.no, 'WO-2026-0011'); assert.equal(w.followUpNo, r.follow.no);
  assert.ok(/ضغط/.test(r.follow.title)); assert.equal(d.wos.length, 2);
});
t('follow-up only when asked', () => {
  const d = base(), w = wo(); d.wos.push(w);
  assert.equal(R.close(d, w, { notes: 'x', followUp: { on: false, text: 'شيء' } }, ctx()).follow, null);
  const w2 = wo({ no: 'WO-2026-0002' }); d.wos.push(w2);
  const f = R.close(d, w2, { notes: 'x', followUp: { on: true, text: 'تغيير الأنبوب' } }, ctx()).follow;
  assert.equal(f.priority, 'high'); assert.equal(f.dueDate, '2026-12-23');
});
t('asset back in service and meter reading', () => {
  const d = base(), w = wo({ assetId: 'A1' }); d.wos.push(w);
  R.close(d, w, { notes: 'x', meter: '150', assetUp: true }, ctx());
  assert.equal(d.assets[0].meter, 150); assert.equal(d.assets[0].status, 'ok'); assert.equal(d.downtime[0].to, T0); assert.equal(d.downtime[0].closeRef, w.no);
  assert.equal(d.readings.length, 1); assert.equal(d.readings[0].src, 'wo');
});

/* الإرجاع للفني ثم الإغلاق مرة أخرى */
t('return then close again: stock, plan and follow-up happen once', () => {
  const d = base(), w = wo({ type: 'pm', pmId: 'P1' }); d.wos.push(w);
  R.close(d, w, { notes: 'أول', parts: [{ id: 'I1', qty: 2 }], followUp: { on: true, text: 'متابعة' } }, ctx());
  assert.equal(d.pms[0].nextDue, '2027-01-18'); assert.equal(d.pms[0].lastDone, DAY); assert.equal(d.wos.length, 2);
  assert.equal(R.sendBack(w, 'لا', ctx('engineer')).error, 'REASON');
  assert.ok(R.sendBack(w, 'التسريب ما زال موجوداً', ctx('engineer', { id: 'U9', name: 'المهندس' })).ok);
  assert.equal(w.status, 'inprog'); assert.equal(w.review, ''); assert.equal(w.closedAt, null);
  assert.equal(R.pendingReturn(w).reason, 'التسريب ما زال موجوداً'); assert.equal(R.next(w, who('tech')), 'close');
  R.close(d, w, { notes: 'ثاني', parts: [{ id: 'I1', qty: 1 }], followUp: { on: true, text: 'متابعة' } }, ctx('tech', { now: T0 + 1e6 }));
  assert.equal(d.inv[0].qty, 2, 'only the new part is taken');
  assert.deepEqual(w.parts.map(p => p.qty), [2, 1]); assert.equal(w.partsCost, 60);
  assert.equal(d.pms[0].nextDue, '2027-01-18', 'plan moved one cycle only');
  assert.equal(d.wos.length, 2, 'no second follow-up');
  assert.equal(w.review, 'pending'); assert.equal(w.returns.length, 1); assert.equal(w.returns[0].notes, 'أول'); assert.equal(R.pendingReturn(w), null);
});

/* توزيع بلاغات السكان على الفرق */
const site = () => ({ users: [{ id: 'U1', role: 'tech', cmpIds: ['C1'] }, { id: 'U2', role: 'tech', cmpIds: ['C1', 'C2'] }, { id: 'U3', role: 'tech', cmpIds: ['C2'] }], teams: [
  { id: 'OPS', specialty: 'general', memberIds: ['U1'], autoCategories: ['أخرى', 'بوابة أوتوماتيكية'] },
  { id: 'AC', specialty: 'hvac', leaderId: 'U2', memberIds: [], autoCategories: ['تكييف سبليت'] },
  { id: 'EL', specialty: 'electrical', memberIds: ['U1'], autoCategories: ['لوحة كهرباء', 'كاشف دخان'] },
  { id: 'PL', specialty: 'plumbing', memberIds: ['U2'], autoCategories: ['سباكة وصنابير', 'شبكة إطفاء / رشاشات'] },
  { id: 'EM', specialty: 'emergency', memberIds: ['U1'], autoCategories: ['طفاية حريق', 'مصعد'] }] });
const to = (d, c, cid = 'C1') => (R.teamFor(d, c, cid) || {}).id || '';
t('a resident\'s report reaches the team of its type', () => {
  const d = site();
  assert.deepEqual(['سباكة', 'كهرباء', 'تكييف', 'مصعد', 'نظافة', 'أخرى', '', 'xyz'].map(c => to(d, c)), ['PL', 'EL', 'AC', 'EM', 'OPS', 'OPS', '', '']);
  assert.equal(to(d, 'fire'), 'EL', 'the first team that covers it');
  d.teams[3].memberIds = []; assert.equal(to(d, 'سباكة'), '', 'a team without members gets nothing');
  d.teams[3].memberIds = ['U3']; assert.equal(to(d, 'سباكة'), '', 'nor a team whose members cannot see the site');
});
t('changing one route leaves the others and other sites alone', () => {
  const d = site(), all = () => ['plumb', 'elec', 'hvac', 'elevator', 'civil', 'fire', 'emergency', 'general'].map(k => to(d, k));
  assert.deepEqual(all(), ['PL', 'EL', 'AC', 'EM', '', 'EL', 'EM', 'OPS']);
  R.routeTo(d, 'civil', 'OPS', 'C1'); assert.deepEqual(all(), ['PL', 'EL', 'AC', 'EM', 'OPS', 'EL', 'EM', 'OPS']);
  R.routeTo(d, 'elec', 'PL', 'C1'); assert.deepEqual(all(), ['PL', 'PL', 'AC', 'EM', 'OPS', 'EL', 'EM', 'OPS']);
  R.routeTo(d, 'elec', '', 'C1'); assert.deepEqual(all(), ['PL', '', 'AC', 'EM', 'OPS', 'EL', 'EM', 'OPS'], 'nobody: the engineer assigns it');
  d.teams.push({ id: 'P2', specialty: 'plumbing', compoundId: 'C2', memberIds: ['U3'], categories: [] });
  R.routeTo(d, 'plumb', 'P2', 'C2'); assert.equal(to(d, 'plumb', 'C2'), 'P2'); assert.equal(to(d, 'plumb'), 'PL', 'the other site keeps its team');
});

/* التأجيل والمؤقت والإسناد */
t('waiting needs a reason and stops the clock', () => {
  const w = wo({ labor: [{ userId: 'U1', start: T0 - 6e5, end: null }] });
  assert.equal(R.wait(w, ' ', ctx()).error, 'REASON'); assert.equal(w.status, 'inprog');
  assert.ok(R.wait(w, 'بانتظار محبس', ctx()).ok); assert.equal(w.status, 'wait'); assert.equal(w.labor[0].mins, 10);
});
t('start: one running timer per person, never in the engineer\'s name for a technician\'s job', () => {
  const d = base(), a = wo({ no: 'a', status: 'open', startedAt: null }), b = wo({ no: 'b', status: 'open' }); d.wos.push(a, b);
  R.start(d, a, ctx()); assert.equal(a.status, 'inprog'); assert.equal(a.startedAt, T0); assert.equal(a.labor.length, 1); assert.equal(a.labor[0].rate, 60);
  assert.equal(R.start(d, b, ctx('tech', { now: T0 + 6e5 })), a); assert.equal(a.labor[0].mins, 10); assert.equal(b.labor.length, 1);
  R.start(d, b, ctx('tech')); assert.equal(b.labor.length, 1, 'starting twice adds nothing');
  const c = wo({ no: 'c', status: 'open' }); d.wos.push(c); R.start(d, c, ctx('engineer', { id: 'U9' })); assert.equal((c.labor || []).length, 0);
});
t('assign keeps names in step and refuses unknown people', () => {
  const d = base(), w = wo({ assigneeId: '', assigneeName: '' });
  assert.equal(R.assign(d, w, { userId: 'U2', teamId: 'T1' }, ctx()).prev, ''); assert.equal(w.assigneeName, 'خالد'); assert.equal(w.teamName, 'السباكة');
  assert.equal(R.assign(d, w, { userId: 'X' }, ctx()).error, 'USER'); assert.equal(w.assigneeId, 'U2');
  R.assign(d, w, { userId: '' }, ctx()); assert.equal(w.assigneeId, ''); assert.equal(w.teamId, 'T1');
});

/* خطط الصيانة */
t('plan dates', () => {
  assert.equal(R.addMonths('2026-01-31', 1), '2026-02-28'); assert.equal(R.addMonths('2026-03-15', 12), '2027-03-15'); assert.equal(R.addDays('2026-12-30', 3), '2027-01-02');
  const fixed = { freqVal: 1, freqUnit: 'months', schedMode: 'fixed', nextDue: '2026-09-10' };
  assert.equal(R.pmNext(fixed, DAY), '2027-01-10', 'catches up with missed cycles');
  assert.equal(R.pmNext({ freqVal: 2, freqUnit: 'weeks', nextDue: '2026-09-10' }, DAY), '2027-01-03', 'floating plans count from today');
  assert.equal(R.pmNext({ freqVal: 7, freqUnit: 'days', schedMode: 'fixed', nextDue: '2026-12-25' }, DAY), '2027-01-01', 'done early keeps the calendar');
  const s = { freqVal: 1, freqUnit: 'months', nextDue: '2026-12-10' }; assert.equal(R.pmSkip(s, DAY), '2027-01-10'); assert.equal(s.nextDue, '2027-01-10');
});
console.log(`\nALL PASS (${n})`);
