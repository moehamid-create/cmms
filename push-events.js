/* ما الذي يستحق تنبيهاً على الجوال، ولمن. نقارن الأوامر قبل الحفظ بما بعده، فيصل التنبيه مهما كان
   مصدر التغيير: الموقع أو التطبيق أو بوابة السكان أو مجدول الصيانة. من قام بالتغيير لا يُنبَّه بنفسه. */
'use strict';
const Place = require('./public/place.js');
const { DECIDE, PR_ROLES } = require('./public/wo-acts.js');

/* لقطة صغيرة من الحالة: الكائن نفسه يُعدَّل في مكانه، فلا يصلح للمقارنة بعد الحفظ */
function snap(d) {
  const wos = new Map(), prs = new Map();
  (d.wos || []).forEach(w => { if (w && w.no) wos.set(w.no, [w.assigneeId || '', w.teamId || '', w.status || 'open', w.priority || 'normal', (w.returns || []).length]); });
  (d.prs || []).forEach(p => { if (p && p.no) prs.set(p.no, p.status || ''); });
  return { wos, prs };
}
/* نطاق المستخدم — نفس قاعدة myCmps في الواجهة: عقارات مدير آخر لا تظهر للمدير */
function seesCompound(d, u, cid) {
  if (!u) return false;
  if ((u.cmpIds || []).includes(cid)) return true;
  if (u.role !== 'admin') return false;
  const c = (d.compounds || []).find(x => x.id === cid);
  return !!c && (!c.ownerId || c.ownerId === u.id);
}
/* → Map(userId → [{k, w|pr}]) مرتبة من الأهم */
const RANK = ['urgentNew', 'urgent', 'returned', 'assigned', 'team', 'review', 'new', 'wait', 'approve', 'pr'];
function diff(prev, d, actorId) {
  const out = new Map(), users = d.users || [], actor = users.find(u => u.id === actorId);
  const add = (ids, k, x) => new Set(ids).forEach(id => {
    if (!id || id === actorId || !users.some(u => u.id === id)) return;
    const l = out.get(id) || out.set(id, []).get(id);
    if (!l.some(e => (e.w || e.pr) === (x.w || x.pr))) l.push(Object.assign({ k }, x));   /* تنبيه واحد لكل أمر */
  });
  const team = w => { const t = (d.teams || []).find(x => x.id === w.teamId); return t ? [t.leaderId, ...(t.memberIds || [])] : []; };
  const heads = (cid, roles) => users.filter(u => roles.includes(u.role) && seesCompound(d, u, cid)).map(u => u.id);
  for (const w of d.wos || []) {
    if (!w || !w.no) continue;
    const p = prev.wos.get(w.no), isNew = !p, [pa, pt, ps, pp, pn] = p || ['', '', '', 'normal', 0];
    const st = w.status || 'open', a = w.assigneeId || '', urgent = w.priority === 'urgent';
    if (!isNew && a === pa && (w.teamId || '') === pt && st === ps && (w.priority || 'normal') === pp && (w.returns || []).length === pn) continue;
    if (isNew && st === 'closed') continue;   /* أمر قديم مستورد */
    if (st !== 'closed' && st !== 'planned') {
      const workers = a ? [a] : team(w);
      if (a && (a !== pa || ps === 'planned')) add([a], 'assigned', { w });
      else if (!a && w.teamId && (w.teamId !== pt || ps === 'planned')) add(workers, 'team', { w });
      else if ((w.returns || []).length > pn) add(workers, 'returned', { w });
      else if (urgent && pp !== 'urgent' && !isNew) add(workers, 'urgent', { w });
    }
    if (isNew && st === 'planned') add(heads(w.compoundId, DECIDE), 'approve', { w });
    else if (isNew) { if (!actor || !DECIDE.includes(actor.role)) add(heads(w.compoundId, DECIDE), urgent ? 'urgentNew' : 'new', { w }); }
    else if (st === 'closed' && ps !== 'closed' && w.review === 'pending') add(heads(w.compoundId, DECIDE), 'review', { w });
    else if (st === 'wait' && ps !== 'wait') add(heads(w.compoundId, DECIDE), 'wait', { w });
  }
  for (const pr of d.prs || []) if (pr && pr.no && pr.status === 'pending' && prev.prs.get(pr.no) !== 'pending') add(heads(pr.compoundId, PR_ROLES), 'pr', { pr });
  out.forEach(l => l.sort((x, y) => RANK.indexOf(x.k) - RANK.indexOf(y.k)));
  return out;
}

const T = {
  urgentNew: ['بلاغ عاجل', 'Urgent report', 'بلاغات عاجلة', 'Urgent reports'],
  urgent: ['أمرك صار عاجلاً', 'Your order is now urgent', 'أوامر صارت عاجلة', 'Now urgent'],
  returned: ['أُرجع لك أمر لتكمله', 'An order was sent back to you', 'أوامر أُرجعت لك', 'Sent back to you'],
  assigned: ['أمر جديد لك', 'New order for you', 'أوامر جديدة لك', 'New orders for you'],
  team: ['أمر جديد لفريقك', 'New order for your team', 'أوامر جديدة لفريقك', 'New team orders'],
  review: ['أُغلق أمر وينتظر مراجعتك', 'Closed and waiting for your review', 'أوامر تنتظر مراجعتك', 'Orders to review'],
  new: ['بلاغ جديد', 'New report', 'بلاغات جديدة', 'New reports'],
  wait: ['أُجّل أمر', 'An order was put on hold', 'أوامر مؤجلة', 'On hold'],
  approve: ['أمر صيانة ينتظر اعتمادك', 'Maintenance order to approve', 'أوامر صيانة تنتظر اعتمادك', 'Maintenance orders to approve'],
  pr: ['طلب شراء ينتظر موافقتك', 'Purchase request to approve', 'طلبات شراء تنتظر موافقتك', 'Purchase requests to approve']
};
/* المكان ثم المشكلة. لا نضع اسم الساكن ولا رقمه: التنبيه يظهر على شاشة القفل */
function line(d, e, ix, en) {
  const cm = en ? ', ' : '، ';
  if (e.pr) return [e.pr.title, e.pr.by].filter(Boolean).join(cm);
  const w = e.w, p = Place.of(ix(w.compoundId), w), b = p.buildingId ? (ix(w.compoundId).b.get(p.buildingId) || {}).name : '';
  const title = String(w.title || '').replace(w.type === 'pm' ? /^\s*\[[^\]]*\]\s*/ : /^$/, '');
  const why = e.k === 'returned' ? (w.returns[w.returns.length - 1] || {}).reason : e.k === 'wait' ? w.deferReason : '';
  return [b || w.bname || w.unitCode, title].filter(Boolean).join(cm) + (why ? '\n' + why : '');
}
/* حتى 3 تحديثات: تنبيه لكل أمر. أكثر من ذلك: تنبيه واحد بالأعداد */
function messages(d, l, lang) {
  const en = lang === 'en', cache = new Map(), ix = cid => cache.get(cid) || cache.set(cid, Place.index(d, cid)).get(cid);
  if (l.length > 3) {
    const n = {}; l.forEach(e => { n[e.k] = (n[e.k] || 0) + 1; });
    return [{ t: en ? l.length + ' updates' : 'تحديثات جديدة: ' + l.length, b: Object.keys(n).map(k => T[k][en ? 3 : 2] + ': ' + n[k]).join('\n'), tag: 'many', u: '/app', urgent: l.some(e => /^urgent/.test(e.k)) }];
  }
  return l.map(e => ({ t: T[e.k][en ? 1 : 0], b: line(d, e, ix, en).slice(0, 300), tag: e.pr ? 'pr:' + e.pr.no : 'wo:' + e.w.no,
    u: '/app#' + (e.pr ? '/home' : encodeURIComponent(e.w.no)), urgent: /^urgent|assigned|returned/.test(e.k) }));
}
module.exports = { snap, diff, messages, seesCompound };
