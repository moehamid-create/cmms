/* منطق تطبيق الجوال بلا واجهة: ما الذي يظهر في كل شاشة، وبأي ترتيب.
   ما يُعرض = آخر نسخة وصلت من الخادم + ما سُجّل على الجوال ولم يُرسل بعد، مطبّقاً بنفس إجراءات الخادم (wo-acts.js). */
(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./wo-rules.js'), require('./wo-acts.js'), require('./place.js'));
  else root.AppModel = make(root.WoRules, root.WoActs, root.Place);
})(typeof self !== 'undefined' ? self : this, function (R, A, Place) {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const dayOf = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const list = v => (Array.isArray(v) ? v : []);

  /* ---------- الحالة المعروضة ---------- */
  function prepare(snap, lang) {
    const d = JSON.parse(JSON.stringify(snap || {})), me = d.me || {};
    ['wos', 'buildings', 'units', 'assets', 'inv', 'users', 'teams', 'prs', 'compounds'].forEach(k => { d[k] = list(d[k]); });
    d.pms = []; d.tenants = []; d.lang = lang || 'ar'; d.seq = 9e6; d.woPhotoReq = !!(d.set && d.set.photoReq);
    if (me.id && !d.users.some(u => u.id === me.id)) d.users.push({ id: me.id, name: me.name, role: me.role, cmpIds: d.compounds.map(c => c.id) });
    d.who = { id: me.id, name: me.name || '', role: me.role || 'viewer', teamIds: d.teams.filter(t => t.leaderId === me.id || list(t.memberIds).includes(me.id)).map(t => t.id) };
    return d;
  }
  /* op = {cid, act, no, at, day, …حقول الإجراء كما يستقبلها الخادم}. المعرّفات ثابتة لنفس الإجراء فلا تتبدل الصور بين عرض وآخر */
  function apply(d, op) {
    let n = 0;
    const r = A.run(d, op, { who: d.who, now: op.at, today: op.day, uid: p => p + '-' + op.cid + '-' + (++n), no: () => 'cid:' + op.cid });
    if (r.ok && r.follow) {   /* أمر المتابعة يأخذ رقمه من الخادم: لا نعرض رقماً مؤقتاً */
      d.wos = d.wos.filter(x => x.no !== r.follow); r.w.followUpNo = ''; r.follow = ''; r.opensFollowUp = true;
    }
    return r;
  }
  function replay(snap, ops, lang) {
    const d = prepare(snap, lang);
    list(ops).forEach(op => { if (op.failed) return; const r = apply(d, op); if (r.ok && r.w) r.w.unsent = true; });
    return d;
  }

  /* ---------- المكان ---------- */
  const IX = new WeakMap(), AT = new WeakMap();
  function index(d, cid) {
    let m = IX.get(d); if (!m) IX.set(d, m = new Map());
    if (!m.has(cid)) m.set(cid, Place.index(d, cid));
    return m.get(cid);
  }
  function placeOf(d, w) { let p = AT.get(w); if (!p || p.d !== d) AT.set(w, p = Object.assign({ d }, Place.of(index(d, w.compoundId), w))); return p; }
  const forget = w => AT.delete(w);
  const building = (d, id) => (id ? d.buildings.find(b => b.id === id) : null) || null;
  /* «فيلا 14، شقة 2» — نفس صياغة الموقع */
  function placeText(d, w, sep, whole) {
    const p = placeOf(d, w), ix = index(d, w.compoundId), b = p.buildingId ? (building(d, p.buildingId) || {}).name || '' : '', typed = String(w.bname || '').trim();
    const u = p.unitId ? (d.units.find(x => x.id === p.unitId) || {}).code : w.unitCode, one = p.buildingId && (ix.unitsOf.get(p.buildingId) || []).length < 2;
    const extra = b && typed && typed !== b && Place.resolve(ix, typed).buildingId !== p.buildingId ? typed : '';
    return [b || typed || (w.placeGeneral ? whole : ''), u && !(b && one) && u !== typed && u !== b ? u : '', extra].filter(Boolean).join(sep);
  }
  const title = w => { const t = String(w.title || ''); return w.type === 'pm' ? t.replace(/^\s*\[[^\]]*\]\s*/, '') || t : t; };
  const plateState = w => (w.status === 'closed' ? 'closed' : w.status === 'planned' ? 'planned' : w.priority === 'urgent' ? 'urgent' : w.status === 'wait' ? 'wait' : 'open');

  /* ---------- الشاشات ---------- */
  const live = w => w.status !== 'closed' && w.status !== 'planned';
  const timer = (w, id) => list(w.labor).find(e => e.userId === id && !e.end) || null;
  const running = d => { for (const w of d.wos) { const e = timer(w, d.who.id); if (e) return { w, e }; } return null; };
  function mine(d) {
    const me = d.who, run = running(d), g = { run, back: [], todo: [], hold: [], take: [], planned: [], reported: [], done: [] };
    d.wos.slice().sort(R.compare).forEach(w => {
      if (run && w === run.w) return;
      const own = w.assigneeId === me.id;
      if (w.status === 'closed') { if (own || w.closedBy === me.name) g.done.push(w); }
      else if (w.status === 'planned') { if (own) g.planned.push(w); }
      else if (R.can('claim', w, me)) g.take.push(w);
      else if (!own) { if (w.unsent && w.cid) g.reported.push(w); }   /* بلاغ سجّله للمشرف ولم يُرسل بعد */
      else if (R.pendingReturn(w)) g.back.push(w);
      else if (w.status === 'wait') g.hold.push(w);
      else g.todo.push(w);
    });
    return g;
  }
  const inScope = cmp => x => !cmp || x.compoundId === cmp;
  /* ما ينتظر قرار المدير أو المهندس أو المشرف، الأهم أولاً */
  function decisions(d, cmp, today) {
    const out = d.wos.filter(inScope(cmp)).map(w => { const x = R.decision(w, d.who, today); return x && { w, k: x.k, rank: x.rank }; }).filter(Boolean);
    d.prs.filter(inScope(cmp)).forEach(pr => { if (pr.status === 'pending') out.push({ pr, k: 'pr', rank: 3 }); });
    return out.sort((a, b) => a.rank - b.rank || (a.w && b.w ? R.compare(a.w, b.w) : !!a.pr - !!b.pr));
  }
  /* أنواع القرارات للتصفية: «لم يستلمه أحد» إسناد أيضاً، والعاجل المسند يُتابَع مع المتأخر */
  const KIND = { assign: 'assign', unclaimed: 'assign', review: 'review', approve: 'approve', pr: 'pr', wait: 'wait', late: 'watch', urgent: 'watch' };
  const VIEWS = {
    open: w => live(w), unassigned: w => w.status === 'open' && !w.assigneeId && !w.teamId, urgent: w => live(w) && w.priority === 'urgent',
    late: (w, d, t) => live(w) && R.isLate(w, t), hold: w => w.status === 'wait', approve: w => w.status === 'planned',
    review: w => w.status === 'closed' && w.review === 'pending', closed: w => w.status === 'closed'
  };
  const HAY = new WeakMap();
  function hay(d, w) {
    if (!HAY.has(w)) HAY.set(w, ' ' + Place.toks([w.no, w.title, w.desc, placeText(d, w, ' ', ''), w.assetName, w.tenantName, w.assigneeName, w.teamName].filter(Boolean).join(' ')).join(' '));
    return HAY.get(w);
  }
  function search(d, l, q) {
    const t = Place.toks(q); if (!t.length) return l;
    return l.filter(w => { const h = hay(d, w); return t.every(x => h.includes(' ' + x)); });
  }
  const orders = (d, cmp, view, q, today) => search(d, d.wos.filter(w => inScope(cmp)(w) && (q ? true : VIEWS[view](w, d, today))), q).sort(R.compare);
  /* أبواب المجمع: الباب المسجّل باسمين يظهر مرة واحدة */
  function board(d, cmp) {
    const RANK = { calm: 0, planned: 1, open: 2, wait: 3, urgent: 4 }, G = new Map(), of = new Map();
    d.buildings.filter(b => b.compoundId === cmp).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar', { numeric: true })).forEach(b => {
      const k = Place.key(b.name) || b.id; let g = G.get(k); if (!g) G.set(k, g = { ids: [], name: b.name, type: b.type, n: 0, st: 'calm' });
      g.ids.push(b.id); of.set(b.id, g);
    });
    d.wos.forEach(w => {
      if (w.compoundId !== cmp || w.status === 'closed') return;
      const g = of.get(placeOf(d, w).buildingId); if (!g) return;
      const s = plateState(w); if (s !== 'planned') g.n++; if (RANK[s] > RANK[g.st]) g.st = s;
    });
    const all = [...G.values()].map(g => Object.assign(g, { code: Place.plate(g.name) }));
    all.forEach(g => { g.wide = !g.code || all.some(x => x !== g && x.code === g.code); });
    return all;
  }
  /* الفنيون: من يعمل على ماذا، وكم أمراً عند كل واحد */
  function crew(d, cmp, today) {
    const op = d.wos.filter(w => live(w) && inScope(cmp)(w));
    return d.users.filter(u => u.role === 'tech' && (!cmp || list(u.cmpIds).includes(cmp))).map(u => {
      const l = op.filter(w => w.assigneeId === u.id); let e = null; const w = op.find(x => (e = timer(x, u.id)));
      return { u, w: w || null, e: w ? e : null, n: l.length, late: l.filter(x => R.isLate(x, today)).length };
    }).sort((a, b) => !!b.w - !!a.w || b.n - a.n);
  }
  /* لمن يُسند هذا الأمر: أعضاء فريقه أولاً، ثم الأقل انشغالاً */
  function candidates(d, w, today) {
    const t = w.teamId ? d.teams.find(x => x.id === w.teamId) : null, inT = u => !!t && (t.leaderId === u.id || list(t.memberIds).includes(u.id));
    const people = crew(d, w.compoundId, today).map(c => Object.assign(c, { inTeam: inT(c.u) })).sort((a, b) => b.inTeam - a.inTeam || a.n - b.n);
    const teams = d.teams.filter(x => !x.compoundId || x.compoundId === w.compoundId).map(x => ({ t: x, n: d.wos.filter(y => live(y) && y.teamId === x.id && !y.assigneeId).length }));
    return { people, teams };
  }
  const compoundsOf = (d, l) => new Set(l.map(w => w.compoundId)).size;

  return { dayOf, prepare, apply, replay, index, placeOf, placeText, forget, building, title, plateState, live, timer, running, mine, decisions, KIND, VIEWS, orders, board, crew, candidates, compoundsOf };
});
