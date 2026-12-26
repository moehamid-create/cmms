/* منطق تطبيق الجوال: ما يظهر لكل دور، وما يُعرض قبل أن يصل للخادم (public/app-model.js مع wo-acts.js) */
const M = require('../public/app-model.js'), A = require('../public/wo-acts.js');
let fail = 0;
const ok = (n, c, x) => { if (c) console.log('ok  ', n); else { fail++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x).slice(0, 500)); } };
const DAY = 864e5, now = Date.parse('2026-12-20T09:00:00Z'), today = '2026-12-20', nos = l => l.map(w => w.no).join(',');
const B = (id, name, c) => ({ id, name, type: 'villa', compoundId: c || 'C1' });
const W = (no, o) => Object.assign({ no, title: 'أمر ' + no, status: 'open', priority: 'normal', compoundId: 'C1', createdAt: now - DAY, dueDate: '2026-12-25' }, o);
const snap = (me, x) => Object.assign({
  me, set: {}, compounds: [{ id: 'C1', name: 'مجمع 1' }, { id: 'C2', name: 'مجمع 2' }],
  buildings: [B('b14', 'فيلا 14'), B('b14e', 'villa 14'), B('b114', 'فيلا 114'), B('b3', 'فيلا 3'), B('x1', 'فيلا 1', 'C2')],
  units: [{ id: 'u1', code: 'V-14', buildingId: 'b14' }, { id: 'u31', code: 'شقة 1', buildingId: 'b3' }, { id: 'u32', code: 'شقة 2', buildingId: 'b3' }],
  assets: [], inv: [{ id: 'i1', name: 'محبس', unit: 'حبة', qty: 3, compoundId: 'C1' }], prs: [],
  users: [{ id: 'T1', name: 'سامي', role: 'tech', cmpIds: ['C1'] }, { id: 'T2', name: 'خالد', role: 'tech', cmpIds: ['C1'] }, { id: 'T3', name: 'فهد', role: 'tech', cmpIds: ['C2'] }],
  teams: [{ id: 'P', name: 'السباكة', leaderId: '', memberIds: ['T2'], compoundId: 'C1' }], wos: []
}, x);
const tech = { id: 'T1', name: 'سامي', role: 'tech' }, boss = { id: 'E', name: 'مهندس', role: 'engineer' }, sup = { id: 'S', name: 'مشرف', role: 'supervisor' };
const op = (act, no, x) => Object.assign({ cid: 'c-' + act + '-' + (no || 'new'), act, no, at: now, day: today }, x);

{ /* شاشة الفني */
  const s = snap(tech, { teams: [{ id: 'P', name: 'السباكة', leaderId: '', memberIds: ['T1'], compoundId: 'C1' }], wos: [
    W('1', { assigneeId: 'T1' }), W('2', { assigneeId: 'T1', priority: 'urgent' }), W('3', { teamId: 'P' }), W('4', { assigneeId: 'T1', status: 'wait' }), W('5', { assigneeId: 'T1', status: 'planned' }),
    W('6', { assigneeId: 'T1', status: 'closed', closedAt: now }), W('7', { assigneeId: 'T1', status: 'inprog', labor: [{ id: 'L', userId: 'T1', start: now - 6e4 }] }),
    W('8', { assigneeId: 'T2' }), W('9', { assigneeId: 'T1', returns: [{ at: now, reason: 'الصور غير واضحة' }], status: 'open' })] });
  const g = M.mine(M.prepare(s));
  ok('the order being worked on is on top, once', g.run && g.run.w.no === '7' && !/7/.test(nos(g.todo)), nos(g.todo));
  ok('urgent comes first', nos(g.todo).startsWith('2') && /1/.test(nos(g.todo)), nos(g.todo));
  ok('team order nobody took', nos(g.take) === '3', nos(g.take)); ok('on hold', nos(g.hold) === '4'); ok('waiting for approval', nos(g.planned) === '5'); ok('closed', nos(g.done) === '6');
  ok('another technician’s order is not listed', ![g.back, g.todo, g.take, g.hold, g.done].some(l => /8/.test(nos(l))));
}
{ /* شاشة المدير */
  const wos = [W('1'), W('2', { priority: 'urgent' }), W('3', { status: 'closed', review: 'pending', closedAt: now, assigneeId: 'T1' }), W('4', { status: 'planned', type: 'pm' }), W('5', { assigneeId: 'T1', dueDate: '2026-12-18' }), W('6', { assigneeId: 'T1' }), W('7', { compoundId: 'C2' })];
  const prs = [{ no: 'PR-1', status: 'pending', compoundId: 'C1', items: [] }], d = M.prepare(snap(boss, { wos, prs })), l = M.decisions(d, '', today), kinds = l.map(x => M.KIND[x.k] + ':' + (x.w || x.pr).no);
  ok('decisions list everything that waits', ['assign:1', 'assign:2', 'review:3', 'approve:4', 'watch:5', 'pr:PR-1', 'assign:7'].every(k => kinds.includes(k)) && !kinds.some(k => k.endsWith(':6')), kinds);
  ok('the urgent unassigned order is first', kinds[0] === 'assign:2', kinds); ok('one compound only', M.decisions(d, 'C2', today).length === 1);
  ok('viewer decides nothing', M.decisions(M.prepare(snap({ id: 'V', name: 'v', role: 'viewer' }, { wos })), '', today).length === 0);
  ok('supervisor assigns too', M.decisions(M.prepare(snap(sup, { wos })), '', today).some(x => M.KIND[x.k] === 'assign'));
  const c = M.crew(d, 'C1', today); ok('crew counts open and late orders', c[0].u.id === 'T1' && c[0].n === 2 && c[0].late === 1 && !c.some(x => x.u.id === 'T3'), c.map(x => [x.u.id, x.n, x.late]));
  const k = M.candidates(d, W('9', { teamId: 'P' }), today); ok('team members are offered first', k.people[0].u.id === 'T2' && k.people[0].inTeam && k.people.length === 2, k.people.map(x => x.u.id));
}
{ /* المكان والبحث */
  const d = M.prepare(snap(boss, { wos: [W('1', { bname: 'فيلا 14' }), W('2', { bname: 'villa 14', priority: 'urgent' }), W('3', { buildingId: 'b114', bname: 'فيلا 114' }), W('4', { buildingId: 'b3', unitId: 'u32', unitCode: 'شقة 2', bname: 'فيلا 3' }), W('5', { bname: 'خلف المسجد' }), W('6', { placeGeneral: true })] }));
  const f = q => nos(M.orders(d, '', 'open', q, today)).split(',').sort().join(',');
  ok('typing 14 finds villa 14 under both names, not 114', f('14') === '1,2', f('14')); ok('Arabic digits work', f('١٤') === '1,2', f('١٤')); ok('order number works', /3/.test(f('114')));
  const b = M.board(d, 'C1'), g = b.filter(x => x.code === '14'); ok('a villa saved under two names is one door', g.length === 1 && g[0].ids.length === 2 && g[0].n === 2 && g[0].st === 'urgent', b.map(x => [x.code, x.n, x.st]));
  const t = no => M.placeText(d, d.wos.find(w => w.no === no), '، ', 'المجمع كله'); ok('place text', t('1') === 'فيلا 14' && t('4') === 'فيلا 3، شقة 2' && t('5') === 'خلف المسجد' && t('6') === 'المجمع كله', ['1', '4', '5', '6'].map(t));
}
{ /* ما سُجّل بلا إنترنت يظهر حالاً، وبنفس نتيجة الخادم */
  const base = snap(tech, { wos: [W('1', { assigneeId: 'T1' })] });
  const ops = [op('start', '1'), op('note', '1', { text: 'وصلت الموقع' }), op('close', '1', { notes: 'بدّلت المحبس', photos: [], parts: [{ id: 'i1', qty: 2 }], checklist: [], assetUp: true, followUp: { on: true, text: 'دهان' } })];
  const d = M.replay(base, ops), w = d.wos.find(x => x.no === '1');
  const srv = M.prepare(base); let n = 0; srv.seq = 40; ops.forEach(o => A.run(srv, o, { who: srv.who, now, today, uid: p => p + (++n), no: () => 'WO-41' })); const v = srv.wos.find(x => x.no === '1');
  ok('same result on the phone and the server', w.status === 'closed' && ['status', 'review', 'closeNotes', 'closedAt', 'startedAt'].every(k => JSON.stringify(w[k]) === JSON.stringify(v[k])) && w.parts[0].qty === v.parts[0].qty, [w, v]);
  ok('marked as not sent', w.unsent === true); ok('stock on the phone goes down', d.inv[0].qty === 1, d.inv); ok('the follow-up order gets no made-up number', d.wos.length === 1 && !w.followUpNo && srv.wos.length === 2, d.wos.map(x => x.no));
  ok('the stored copy itself is untouched', base.wos[0].status === 'open' && base.inv[0].qty === 3);
  ok('a refused change is not shown as done', M.replay(base, [Object.assign(op('start', '1'), { failed: 'ALREADY_CLOSED' })]).wos[0].status === 'open');
  ok('a technician cannot start somebody else’s order', M.replay(snap(tech, { wos: [W('1', { assigneeId: 'T2' })] }), [op('start', '1')]).wos[0].status === 'open');
  const r = M.replay(base, [op('new', '', { compoundId: 'C1', placeId: 'b:b3', title: 'تسريب', priority: 'high', photos: [], assign: null })]), nw = r.wos.find(x => x.no.startsWith('cid:')); ok('a new report appears before it is sent', nw && nw.unsent && nw.title === 'تسريب' && nos(M.mine(r).reported) === nw.no, r.wos.map(x => x.no));
}
console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
