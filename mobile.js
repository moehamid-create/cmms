/* ============================================================
   تطبيق الجوال (‎/app): ما يقرؤه وما يرسله — العقد في docs/mobile/tech-api.md
   · GET  /api/tech/sync   كل ما يحتاجه المستخدم للعمل، حتى بلا إنترنت
   · POST /api/tech/act    إجراء واحد (بدء، تأجيل، إغلاق، إسناد، بلاغ جديد…) — الإجراءات في public/wo-acts.js
   · سجل أمر أو مكان، والبحث في الأوامر القديمة، وتنبيهات الجوال
   ============================================================ */
'use strict';
const crypto = require('crypto');
const WoRules = require('./public/wo-rules.js');
const WoActs = require('./public/wo-acts.js');
const Place = require('./public/place.js');
const Push = require('./push.js');
const PushEvents = require('./push-events.js');

const ROLES = ['admin', 'engineer', 'sitemgr', 'supervisor', 'planner', 'tech', 'viewer'];   /* المخزن والمشتريات يعملون من الموقع */
const PHOTO_URL_RE = /^\/api\/files\/F[0-9a-f]+$/;
const DAY = 864e5, CLOSED_DAYS = 14, MAX_CLOSED = 400;
const API_V = 1;   /* يزيد عند تغيير شكل sync حتى يعيد التطبيق تحميل بياناته */

/* حقول الأمر التي يحتاجها الجوال، بأسمائها الأصلية حتى تعمل عليها wo-rules.js داخل التطبيق كما هي */
const KEEP = ['id', 'no', 'cid', 'type', 'compoundId', 'status', 'review', 'approval', 'title', 'desc', 'priority', 'dueDate', 'createdAt', 'updatedAt', 'startedAt', 'closedAt',
  'assigneeId', 'assigneeName', 'teamId', 'teamName', 'bname', 'buildingId', 'unitId', 'unitCode', 'placeGeneral', 'assetId', 'assetName', 'assetLabel', 'tenantName', 'source', 'reportedBy',
  'pmId', 'pmDoneAt', 'gaugeId', 'gaugeName', 'gaugeValue', 'gaugeLimit', 'gaugeSide', 'gaugeUnit', 'gaugeAfter', 'deferReason', 'deferredAt', 'deferredBy', 'returns', 'closeNotes', 'closedBy',
  'reviewedBy', 'reviewedAt', 'approvedBy', 'approvedAt', 'steps', 'tools', 'permits', 'safety', 'skills', 'estMins', 'reqParts', 'partsReady', 'fromWo', 'followUpNo', 'isWarrantyClaim', 'laborMins', 'cids'];
const COST = ['cost', 'laborCost', 'partsCost', 'extraCost', 'totalCost'];

module.exports = function mobile(app, S) {
  const { auth, csrfToken, getState, setState, serialized, hasFile, boundedHit, hits, gaugeCheck, isoDay, teamIdsOf, normPhone } = S;
  const uid = p => p + crypto.randomBytes(6).toString('hex');

  /* ---------- من هو، وماذا يرى ---------- */
  function ctxOf(d, a) {
    const u = (d.users || []).find(x => x.id === a.session.userId);
    if (!u) return null;
    const cmpIds = Array.isArray(u.cmpIds) ? u.cmpIds : ((d.compounds || [])[0] ? [d.compounds[0].id] : []);
    const role = u.role || 'viewer';
    return { u, role, tech: role === 'tech', cmpIds, teamIds: teamIdsOf(d, u.id), sees: new Map(), d };
  }
  function seesCmp(c, cid) {
    if (!c.sees.has(cid)) c.sees.set(cid, PushEvents.seesCompound(c.d, Object.assign({}, c.u, { cmpIds: c.cmpIds }), cid));
    return c.sees.get(cid);
  }
  /* الفني: أوامره وأوامر فرقه أينما كانت. غيره: أوامر مجمعاته */
  const visible = (w, c) => (c.tech ? w.assigneeId === c.u.id || !!(w.teamId && c.teamIds.includes(w.teamId)) : seesCmp(c, w.compoundId));
  function compounds(d, c) {
    const ids = new Set((d.compounds || []).filter(x => seesCmp(c, x.id)).map(x => x.id));
    if (c.tech) (d.wos || []).forEach(w => { if (visible(w, c)) ids.add(w.compoundId); });
    return (d.compounds || []).filter(x => ids.has(x.id));
  }

  /* ---------- شكل البيانات المرسلة ---------- */
  /* الصور القديمة محفوظة داخل الأمر نفسه: تُرسل كرابط لا كنص طويل */
  function photoUrl(w, d, key) {
    if (typeof d !== 'string') return '';
    if (PHOTO_URL_RE.test(d)) return d;
    return /^data:image\//.test(d) ? '/api/tech/wos/' + encodeURIComponent(w.no) + '/photos/' + encodeURIComponent(key) : '';
  }
  function row(w, c) {
    const o = {};
    KEEP.forEach(k => { const v = w[k]; if (v !== undefined && v !== null && v !== '' && v !== false && !(Array.isArray(v) && !v.length)) o[k] = v; });
    if (w.partsReady === false) o.partsReady = false;
    o.status = w.status || 'open'; o.priority = w.priority || 'normal'; o.title = w.title || '';
    if (w.requester && typeof w.requester === 'object') o.requester = { name: w.requester.name || '', phone: w.requester.phone || '' };
    o.photos = (w.photos || []).map((p, i) => p && ({ id: p.id || '', tag: p.tag || '', d: photoUrl(w, p.d, p.id || '~' + i), at: p.at || 0, by: p.by || '' })).filter(p => p && p.d);
    if ((w.checklist || []).length) o.checklist = w.checklist.map((x, i) => (x.photo ? Object.assign({}, x, { photo: photoUrl(w, x.photo, '~c' + i) }) : x));
    if ((w.parts || []).length) o.parts = w.parts.map(p => (c.tech ? { name: p.name, qty: p.qty } : { name: p.name, qty: p.qty, unitCost: p.unitCost }));
    if ((w.labor || []).length) o.labor = w.labor.map(e => { const x = { id: e.id, userId: e.userId, name: e.name, start: e.start, end: e.end, mins: e.mins }; if (!c.tech) x.rate = e.rate; return x; });
    if ((w.techNotes || []).length) o.techNotes = w.techNotes.slice(-60).map(n => ({ id: n.id || '', text: n.text || '', by: n.by || '', at: n.at || 0 }));
    if (!c.tech) {
      COST.forEach(k => { if (w[k]) o[k] = w[k]; });
      if ((w.extraCosts || []).length) o.extraCosts = w.extraCosts.map(x => ({ desc: x.desc, amount: x.amount }));
    }
    return o;
  }
  function snapshot(d, c) {
    const cmps = compounds(d, c), ids = new Set(cmps.map(x => x.id)), since = Date.now() - CLOSED_DAYS * DAY, boss = WoActs.DECIDE.includes(c.role) || c.role === 'planner';
    const mine = (d.wos || []).filter(w => w && w.no && visible(w, c)), live = mine.filter(w => w.status !== 'closed');
    const closed = mine.filter(w => w.status === 'closed' && ((w.closedAt || 0) >= since || w.review === 'pending'));
    closed.sort((a, b) => (b.review === 'pending') - (a.review === 'pending') || (b.closedAt || 0) - (a.closedAt || 0));
    const wos = live.concat(closed.slice(0, MAX_CLOSED)), used = new Set(wos.map(w => w.assetId).filter(Boolean)), gauges = new Set(wos.map(w => w.gaugeId).filter(Boolean));
    const blds = (d.buildings || []).filter(b => b && ids.has(b.compoundId)), bids = new Set(blds.map(b => b.id));
    return {
      me: { id: c.u.id, name: c.u.name || '', u: c.u.u || '', role: c.role, activeCmp: c.u.activeCmp || '' },
      set: { photoReq: !!d.woPhotoReq },
      compounds: cmps.map(x => ({ id: x.id, name: x.name })),
      wos: wos.map(w => row(w, c)),
      buildings: blds.map(b => ({ id: b.id, name: b.name || '', type: b.type || '', compoundId: b.compoundId })),
      units: (d.units || []).filter(u => u && bids.has(u.buildingId)).map(u => ({ id: u.id, code: u.code || '', buildingId: u.buildingId })),
      assets: (d.assets || []).filter(a => a && used.has(a.id)).map(a => {
        const o = { id: a.id, name: a.name || '', compoundId: a.compoundId || '', building: a.building || '', status: a.status || '' };
        if (a.meter != null && a.meter !== '') { o.meter = a.meter; o.meterUnit = a.meterUnit || ''; }
        const g = (a.gauges || []).filter(x => gauges.has(x.id)); if (g.length) o.gauges = g.map(x => ({ id: x.id, name: x.name, unit: x.unit || '', min: x.min, max: x.max, value: x.value }));
        return o;
      }),
      inv: c.role === 'viewer' ? [] : (d.inv || []).filter(i => i && ids.has(i.compoundId) && +i.qty > 0).map(i => ({ id: i.id, name: i.name || '', unit: i.unit || '', qty: +i.qty, compoundId: i.compoundId })),
      users: boss ? (d.users || []).filter(u => u && ['tech', 'engineer', 'sitemgr', 'supervisor'].includes(u.role) && (u.cmpIds || []).some(x => ids.has(x)))
        .map(u => ({ id: u.id, name: u.name || '', role: u.role, cmpIds: u.cmpIds.filter(x => ids.has(x)), phone: normPhone(u.phone) })) : [],
      teams: (d.teams || []).filter(t => t && (c.tech ? c.teamIds.includes(t.id) : !t.compoundId || ids.has(t.compoundId)))
        .map(t => ({ id: t.id, name: t.name || '', leaderId: t.leaderId || '', memberIds: t.memberIds || [], compoundId: t.compoundId || '', color: t.color || '' })),
      prs: WoActs.PR_ROLES.includes(c.role) ? (d.prs || []).filter(p => p && p.status === 'pending' && ids.has(p.compoundId))
        .map(p => ({ no: p.no, title: p.title || '', by: p.by || '', date: p.date || '', notes: p.notes || '', status: p.status, compoundId: p.compoundId, items: (p.items || []).map(i => ({ desc: i.desc || '', qty: +i.qty || 0, price: +i.price || 0 })) })) : []
    };
  }

  /* ---------- مشغّل مشترك ---------- */
  /* يحدد المستخدم وصلاحيته على نسخة حديثة من الحالة، ويرجع {error,status} عند المنع */
  function enter(d, a) {
    const c = ctxOf(d, a);
    if (!c) return { status: 401, error: 'AUTH' };
    return ROLES.includes(c.role) ? c : { status: 403, error: 'ROLE' };
  }
  const read = fn => async (req, res) => {
    const a = auth(req, res); if (!a) return;
    try {
      const st = await getState(), c = enter(st.data, a);
      res.set('Cache-Control', 'no-store');
      if (c.error) return res.status(c.status).json({ error: c.error });
      const out = await fn(st, c, req, a, res);
      if (out && !res.headersSent) res.status(out.status || 200).json(out.body);
    } catch (e) { console.error('DB error on ' + req.method + ' ' + req.path + ':', e.message); if (!res.headersSent) res.status(500).json({ error: 'DB' }); }
  };
  const bad = field => ({ status: 400, body: { error: 'BAD_INPUT', field } });
  const missing = { status: 404, body: { error: 'NOT_FOUND' } };

  /* رقم النسخة فيه رقم المستخدم ونسخة البيانات: إن لم يتغير فلا شيء تغيّر، حتى صلاحيته، فلا نقرأ البيانات أصلاً */
  const verOf = (ver, a) => [API_V, ver, a.session.userId].join('.');
  /* push = هل ما زال هذا الجوال مسجلاً لاستقبال التنبيهات؟ إن سقط اشتراكه يشترك التطبيق من جديد وحده */
  const head = (ver, a) => ({ ver, now: Date.now(), csrf: csrfToken(a.token), build: S.build(), push: S.subs.has(a.key) });
  const full = read(async (st, c, req, a, res) => { S.keepSession(req, res, a); return { body: Object.assign(head(verOf(st.ver, a), a), snapshot(st.data, c)) }; });
  app.get('/api/tech/sync', async (req, res) => {
    if (!req.query.ver) return full(req, res);
    const a = auth(req, res); if (!a) return;
    try {
      const ver = verOf(await S.stateVer(), a);
      if (ver !== String(req.query.ver)) return full(req, res);
      S.keepSession(req, res, a); res.set('Cache-Control', 'no-store'); res.json(Object.assign(head(ver, a), { same: true }));
    } catch (e) { console.error('DB error on GET /api/tech/sync:', e.message); res.status(500).json({ error: 'DB' }); }
  });

  const slim = (w, c) => { const o = row(w, c); delete o.checklist; delete o.steps; delete o.techNotes; return o; };
  /* البحث في كل الأوامر، ومنها القديمة التي لا تُحفظ على الجوال */
  app.get('/api/tech/wos', read(async (st, c, req) => {
    const q = Place.toks(String(req.query.q || '').slice(0, 80)); if (!q.length) return bad('q');
    const list = (st.data.wos || []).filter(w => {
      if (!w || !w.no || !visible(w, c)) return false;
      const hay = ' ' + Place.toks([w.no, w.title, w.desc, w.bname, w.unitCode, w.assetName, w.tenantName, w.assigneeName, w.teamName].filter(Boolean).join(' ')).join(' ');
      return q.every(t => hay.includes(' ' + t));
    }).sort(WoRules.compare);
    return { body: { total: list.length, wos: list.slice(0, 40).map(w => slim(w, c)) } };
  }));
  app.get('/api/tech/wos/:no', read(async (st, c, req) => {
    const w = WoActs.find(st.data, String(req.params.no).slice(0, 80)); if (!w || !visible(w, c)) return missing;
    const log = (st.data.audit || []).filter(x => x && x.ref === w.no && !(c.tech && x.action === 'cost')).slice(0, 60).map(x => ({ at: x.at || 0, by: x.by || '', k: x.action || '', d: String(x.details || '').slice(0, 160) }));
    return { body: { wo: row(w, c), log } };
  }));
  app.get('/api/tech/wos/:no/photos/:pid', read(async (st, c, req, a, res) => {
    const w = WoActs.find(st.data, String(req.params.no).slice(0, 80)); if (!w || !visible(w, c)) return missing;
    const pid = String(req.params.pid), m = /^~(c?)(\d+)$/.exec(pid);
    const src = m ? (m[1] ? ((w.checklist || [])[+m[2]] || {}).photo : ((w.photos || [])[+m[2]] || {}).d) : ((w.photos || []).find(p => p && p.id === pid) || {}).d;
    const x = /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/i.exec(String(src || '')); if (!x) return missing;
    res.set('Cache-Control', 'private, max-age=86400'); res.type(x[1]).send(Buffer.from(x[2], 'base64'));
  }));
  /* سجل باب واحد: ساكنه وبلاغاته وما صُرف عليه */
  app.get('/api/tech/place', read(async (st, c, req) => {
    const d = st.data, cmp = String(req.query.c || ''), ids = String(req.query.b || '').split(',').slice(0, 12).filter(Boolean);
    if (!compounds(d, c).some(x => x.id === cmp)) return bad('c');
    const ix = Place.index(d, cmp); if (!ids.length || ids.some(x => !ix.b.has(x))) return bad('b');
    const at = w => ids.includes(Place.of(ix, w).buildingId), ws = (d.wos || []).filter(w => w && w.compoundId === cmp && visible(w, c) && at(w)).sort(WoRules.compare);
    const body = { total: ws.length, wos: ws.slice(0, 40).map(w => slim(w, c)) };
    if (!c.tech && c.role !== 'viewer') {
      const no = new Map(ws.map(w => [w.no, 1])), rs = (d.receipts || []).filter(r => r && r.compoundId === cmp && (r.buildingId ? ids.includes(r.buildingId) : r.woNo ? no.has(r.woNo) : ids.includes(Place.inText(ix, r.notes || '').buildingId)));
      const cost = w => (w.status === 'closed' ? +w.cost || 0 : WoRules.laborTotals(w, Date.now()).cost) + WoRules.partsCost(w) + WoRules.extraCost(w);
      body.spend = { orders: Math.round(ws.reduce((s, w) => s + cost(w), 0) * 100) / 100, receipts: Math.round(rs.reduce((s, r) => s + (+r.amount || 0), 0) * 100) / 100, n: rs.length };
      const units = (d.units || []).filter(u => u && ids.includes(u.buildingId));
      body.residents = (d.tenants || []).filter(t => t && units.some(u => u.id === t.unitId || u.tenantId === t.id)).slice(0, 8).map(t => ({ name: t.name || '', phone: normPhone(t.phone) }));
    }
    return { body };
  }));

  /* ---------- الإجراءات ---------- */
  const STATUS = { BAD_INPUT: 400, FORBIDDEN: 403, NOT_FOUND: 404, STATE: 409, TAKEN: 409, ALREADY_CLOSED: 409 };
  /* الأثر الجانبي بنفس صيغة الموقع: سجل التدقيق، ومركز الإشعارات بمفاتيح تمنع التكرار */
  function effects(d, c, now) {
    return {
      audit(action, entity, ref, details, cmp) {
        if (!Array.isArray(d.audit)) d.audit = [];
        d.audit.unshift({ id: uid('L'), at: now, by: c.u.name || '', byId: c.u.id, role: c.role, action, entity, ref, details: String(details || '').slice(0, 200), compoundId: cmp || '', via: 'app' });
        if (d.audit.length > 2000) d.audit.length = 2000;
      },
      notify(text, key, cmp) {
        if (!d.notifKeys || typeof d.notifKeys !== 'object') d.notifKeys = {};
        if (key) {
          if (d.notifKeys[key] && !d.notifKeys[key].resolved) return;
          d.notifKeys[key] = { at: Date.now(), resolved: false };
        }
        S.pushNotif(d, text, cmp, key);
        if (d.notifs.length > 200) { let i = d.notifs.length - 1; while (i > 100 && !d.notifs[i].read && !d.notifs[i].resolved) i--; d.notifs.splice(i > 100 ? i : d.notifs.length - 1, 1); }
      },
      resolve(key, prefix) {
        const hit = k => (prefix ? String(k || '').startsWith(key) : k === key), K = d.notifKeys || {};
        Object.keys(K).forEach(k => { if (hit(k)) K[k].resolved = true; });
        (d.notifs || []).forEach(n => { if (n && n.key && hit(n.key)) n.resolved = true; });
      }
    };
  }
  /* بصمة السجل عند الإغلاق — نفس حساب woComputeIntegrityHash في الموقع */
  function seal(w) {
    const raw = [w.no || '', w.closedAt || w.createdAt || '', w.assigneeName || '', w.cost || 0, (w.parts || []).map(p => (p.name || '') + '*' + (p.qty || 1)).join(';'),
      (w.checklist || []).map(x => (x.t || '') + '=' + (x.status || (x.done ? 'pass' : 'fail'))).join(';'), (w.photos || []).length, w.sig ? w.sig.slice(0, 60) : '', w.clientSig ? w.clientSig.slice(0, 60) : ''].join('|');
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
  }
  /* وقت الإجراء كما حدث على الجوال: «قبل كم» لا ساعة الجوال، فقد تكون غير مضبوطة */
  function moment(op) {
    const now = Date.now() - Math.min(7 * DAY, Math.max(0, Number(op.ago) || 0)), day = String(op.day || '');
    const near = /^\d{4}-\d\d-\d\d$/.test(day) && Math.abs(Date.parse(day + 'T12:00:00Z') - now) < 1.6 * DAY;
    return { now, today: near ? day : isoDay(new Date(now)) };
  }
  app.post('/api/tech/act', async (req, res) => {
    const a = auth(req, res); if (!a) return;
    const op = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    res.set('Cache-Control', 'no-store');
    const reply = (status, body) => res.status(status).json(body);
    if (!WoActs.ACTS.includes(op.act)) return reply(400, { error: 'BAD_INPUT', field: 'act' });
    if (op.cid != null && !/^[\w-]{6,40}$/.test(String(op.cid))) return reply(400, { error: 'BAD_INPUT', field: 'cid' });
    if (!boundedHit(hits, 'act:' + a.session.userId, 3600e3, 900) || (op.act === 'new' && !boundedHit(hits, 'new:' + a.session.userId, 3600e3, 80))) return reply(429, { error: 'TOO_MANY' });
    try {
      /* الصور تُرفع أولاً، ويُتأكد من وجودها قبل حجز دور الحفظ */
      const urls = (Array.isArray(op.photos) ? op.photos : []).map(p => p && p.d).concat((Array.isArray(op.checklist) ? op.checklist : []).map(x => x && x.photo).filter(u => u && !/^\/api\/tech\/wos\//.test(u)));
      if (urls.length > 60) return reply(400, { error: 'BAD_INPUT', field: 'photos' });
      for (const u of new Set(urls)) if (typeof u !== 'string' || !PHOTO_URL_RE.test(u) || !(await hasFile(u.slice('/api/files/'.length)))) return reply(400, { error: 'BAD_INPUT', field: 'photos' });
      const once = () => serialized(async () => {
        const st = await getState(), d = st.data, c = enter(d, a);
        if (c.error) return { status: c.status, body: { error: c.error } };
        if (c.role === 'viewer') return { status: 403, body: { error: 'FORBIDDEN' } };
        const t = moment(op), who = { id: c.u.id, name: c.u.name || '', role: c.role, teamIds: c.teamIds };
        /* ما لا يراه المستخدم يُعامل كأنه غير موجود */
        if (op.act === 'new') { if (!compounds(d, c).some(x => x.id === op.compoundId)) return bad('compoundId'); }
        else if (op.act === 'pr') { const p = (d.prs || []).find(x => x && x.no === op.pr); if (!p || !seesCmp(c, p.compoundId)) return missing; }
        else { const w = WoActs.find(d, op.no); if (!w || !visible(w, c)) return missing; }
        /* صورة بند قديمة أُرسلت لنا كرابط: نعيد الأصل المحفوظ */
        if (op.act === 'close' && Array.isArray(op.checklist)) op.checklist.forEach(x => { if (x && /^\/api\/tech\/wos\//.test(String(x.photo || ''))) x.photo = ''; });
        const r = WoActs.run(d, op, { who, now: t.now, today: t.today, uid, compoundId: '' }, effects(d, c, t.now));
        if (!r.ok) return { status: STATUS[r.error] || 422, body: r };
        const out = { ok: true };
        if (r.dup || r.same) out.same = true;
        else {
          if (op.act === 'new') r.w.sentAt = Date.now();   /* سُجّل بلا إنترنت ووصل الآن */
          if (op.act === 'close') { r.w.integrityHash = seal(r.w); if (r.w.gaugeId) { const n = d.wos.length; gaugeCheck(d); if (d.wos.length > n) out.reopened = d.wos[0].no; } }
          const ver = await setState(d, st.ver); if (ver == null) return null;
        }
        if (r.w) out.wo = row(r.w, c);
        if (r.follow) out.follow = r.follow;
        if (r.other) out.other = r.other;
        return { status: 200, body: out };
      });
      let r = null;
      for (let i = 0; i < 4 && !r; i++) r = await once();   /* حفظ آخر سبقنا في اللحظة نفسها: نعيد على النسخة الأحدث */
      return r ? reply(r.status || 200, r.body) : reply(503, { error: 'BUSY' });
    } catch (e) { console.error('DB error on POST /api/tech/act:', e.message); return reply(500, { error: 'DB' }); }
  });

  /* نبض البلاغات الجديدة (بوابة/فني) ضمن نطاق المستخدم — يستعمله الموقع */
  app.get('/api/pulse', read(async (st, c, req) => {
    const raw = req.query.since, since = raw == null || raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(since) || since < 0) return bad('since');
    const at = w => Math.max(w.createdAt || 0, w.sentAt || 0);
    const items = (st.data.wos || []).filter(w => w && (w.source === 'portal' || w.source === 'tech') && at(w) > since && visible(w, c))
      .sort((x, y) => at(y) - at(x)).slice(0, 20).map(w => ({ id: w.id, no: w.no, title: w.title || '', source: w.source, priority: w.priority || 'normal', compoundId: w.compoundId || '', at: at(w) }));
    return { body: { ver: st.ver, now: Date.now(), items } };
  }));

  /* ---------- تنبيهات الجوال ---------- */
  /* مفتاح الخادم لدى خدمات التوصيل. لو تبدّل لسكتت كل الجوالات حتى يُفتح التطبيق فيها، لذلك:
     لا يُستبدل إن تعذّرت قراءته، ولا يُشفَّر بسرّ مؤقت يضيع حين ينام الخادم ويستيقظ */
  let keys = null;
  const vapid = () => keys || (keys = loadVapid().catch(e => { keys = null; throw e; }));
  async function loadVapid() {
    const raw = await S.readConfig('vapid');
    for (const text of [raw, S.openKey(raw)]) try { const o = JSON.parse(text); if (o && o.pub && o.jwk) return o; } catch (e) {}
    const o = Push.newVapid(), text = JSON.stringify(o);
    if (raw) await S.subs.clear();   /* تغيّر سرّ الخادم: الاشتراكات القديمة لا تعمل مع مفتاح جديد */
    if (!(await S.setConfig('vapid', S.steadySecret ? S.sealKey(text) : text))) throw new Error('vapid key not saved');
    return o;
  }
  async function deliver(jobs) {
    const v = await vapid(), n = { ok: 0, gone: 0, fail: 0 };
    const work = async () => { for (let j; (j = jobs.shift());) { const r = await Push.send(v, j.sub, j.msg, { sub: S.siteUrl(), urgent: j.msg.urgent }); n[r]++; if (r === 'gone') await S.subs.del(j.sub.id); } };
    await Promise.all([...Array(Math.min(6, jobs.length))].map(work));
    return n;
  }
  app.get('/api/tech/push', read(async () => ({ body: { key: (await vapid()).pub } })));
  app.post('/api/tech/push', async (req, res) => {
    const a = auth(req, res); if (!a) return;
    const b = req.body || {}, lang = b.lang === 'en' ? 'en' : 'ar';
    try {
      if (typeof b.off === 'string') { await S.subs.del(S.subs.id(b.off), a.session.userId); return res.json({ ok: true }); }
      const s = b.sub || {}, k = s.keys || {}, sub = { endpoint: s.endpoint, p256dh: k.p256dh, auth: k.auth };
      if (!Push.subOk(sub)) return res.status(400).json({ error: 'BAD_INPUT', field: 'sub' });
      if (!boundedHit(hits, 'push:' + a.session.userId, 3600e3, 60)) return res.status(429).json({ error: 'TOO_MANY' });
      const saved = await S.subs.put(Object.assign(sub, { user_id: a.session.userId, skey: a.key, lang }));
      if (!b.test) return res.json({ ok: true });
      const n = await deliver([{ sub: saved, msg: lang === 'en' ? { t: 'Notifications are on', b: 'New orders will show up here.', tag: 'test', u: '/app', urgent: true } : { t: 'التنبيهات تعمل', b: 'ستصلك الأوامر الجديدة هنا.', tag: 'test', u: '/app', urgent: true } }]);
      res.json({ ok: n.ok > 0, gone: n.gone > 0 });
    } catch (e) { console.error('push subscribe failed:', e.message); res.status(500).json({ error: 'DB' }); }
  });

  /* بعد كل حفظ ناجح. prev = لقطة ما قبل الحفظ */
  function announce(prev, d, actorId) {
    try {
      if (!S.subs.size()) return;
      const ev = PushEvents.diff(prev, d, actorId), jobs = [];
      ev.forEach((l, id) => S.subs.of(id).forEach(sub => PushEvents.messages(d, l, sub.lang).forEach(msg => jobs.push({ sub, msg }))));
      if (jobs.length) setImmediate(() => deliver(jobs).then(n => console.log('[push] ' + JSON.stringify(n))).catch(e => console.error('[push] failed:', e.message)));
    } catch (e) { console.error('[push] failed:', e.message); }
  }
  return { announce };
};
