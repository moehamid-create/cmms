/* تنبيهات الجوال: التشفير بقيم المعيار RFC 8291 نفسها، والعناوين المسموحة، ومن يُنبَّه بماذا */
const crypto = require('crypto');
const Push = require('../push.js');
const Ev = require('../push-events.js');
let fail = 0;
const ok = (n, c, x) => { if (c) console.log('ok  ', n); else { fail++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
const b = s => Buffer.from(s, 'base64url');

/* RFC 8291 — الملحق A */
const e = crypto.createECDH('prime256v1'); e.setPrivateKey(b('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'));
const out = Push.encrypt('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', { ecdh: e, salt: b('DGv6ra1nlYgDCS1FRnbzlw') });
ok('encryption equals the standard\'s example', out.toString('base64url') === 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
const v = Push.newVapid(), h = Push.vapidAuth(v, 'https://fcm.googleapis.com/fcm/send/x', 'https://site.example', Date.UTC(2026, 11, 26));
const [hd, bd, sg] = /t=([^,]+)/.exec(h)[1].split('.'), cl = JSON.parse(b(bd));
const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: v.jwk.x, y: v.jwk.y }, format: 'jwk' });
ok('server identity is signed and expires within a day', crypto.verify('sha256', Buffer.from(hd + '.' + bd), { key: pub, dsaEncoding: 'ieee-p1363' }, b(sg)) && cl.aud === 'https://fcm.googleapis.com' && cl.exp - Date.UTC(2026, 11, 26) / 1000 === 43200 && h.endsWith('k=' + v.pub));
ok('only known delivery services', JSON.stringify(['https://fcm.googleapis.com/x', 'https://web.push.apple.com/a', 'https://updates.push.services.mozilla.com/w', 'https://wns2-par02p.notify.windows.com/w', 'https://evil.com/x', 'https://fcm.googleapis.com.evil.com/', 'http://fcm.googleapis.com/', 'https://127.0.0.1/', 'https://a@fcm.googleapis.com/', 'https://fcm.googleapis.com:8443/', 'x']
  .map(Push.endpointOk)) === JSON.stringify([true, true, true, true, false, false, false, false, false, false, false]));

/* من يُنبَّه */
const base = () => ({ compounds: [{ id: 'C1' }, { id: 'C2', ownerId: 'a2' }], buildings: [{ id: 'B1', name: 'فيلا 7', compoundId: 'C1' }], units: [], assets: [],
  users: [{ id: 'a1', role: 'admin', cmpIds: [] }, { id: 'a2', role: 'admin', cmpIds: [] }, { id: 'e1', role: 'engineer', cmpIds: ['C1'] }, { id: 's1', role: 'supervisor', cmpIds: ['C2'] }, { id: 't1', role: 'tech', cmpIds: ['C1'] }, { id: 't2', role: 'tech', cmpIds: ['C1'] }, { id: 'm1', role: 'supplier', cmpIds: ['C1'] }],
  teams: [{ id: 'T1', leaderId: 't1', memberIds: ['t1', 't2'] }], prs: [], wos: [{ no: 'W1', compoundId: 'C1', status: 'open', title: 'تسريب', buildingId: 'B1', assigneeId: 't1' }] });
const run = (edit, actor) => { const d = base(), p = Ev.snap(d); edit(d); const m = Ev.diff(p, d, actor); return { d, m, who: k => [...m].filter(([, l]) => l.some(x => x.k === k)).map(x => x[0]).sort().join() }; };
ok('no change, nobody', run(() => {}).m.size === 0);
ok('reassigned: only the new person', run(d => { d.wos[0].assigneeId = 't2'; }, 'e1').m.size === 1 && run(d => { d.wos[0].assigneeId = 't2'; }, 'e1').who('assigned') === 't2');
ok('taking an order myself: nobody', run(d => { d.wos[0].assigneeId = 't2'; }, 't2').m.size === 0);
const nw = (x, actor) => run(d => d.wos.unshift(Object.assign({ no: 'W2', compoundId: 'C1', status: 'open', title: 'x' }, x)), actor);
ok('resident report: every manager who sees the compound', nw({}).who('new') === 'a1,a2,e1');
ok('compound of another admin: not the first admin', nw({ compoundId: 'C2' }).who('new') === 'a2,s1');
ok('report written by a manager: other managers are left alone', nw({ assigneeId: 't1' }, 'e1').m.size === 1);
ok('team report goes to the whole team', nw({ teamId: 'T1' }).who('team') === 't1,t2');
ok('planned order: managers approve, technician is not told yet', nw({ status: 'planned', assigneeId: 't1' }).who('approve') === 'a1,a2,e1' && nw({ status: 'planned', assigneeId: 't1' }).who('assigned') === '');
ok('imported closed orders are silent', nw({ status: 'closed', review: 'pending' }).m.size === 0);
ok('closed: managers review', run(d => { Object.assign(d.wos[0], { status: 'closed', review: 'pending' }); }, 't1').who('review') === 'a1,a2,e1');
ok('sent back: technician', run(d => { d.wos[0].returns = [{ reason: 'صورة' }]; }, 'e1').who('returned') === 't1');
ok('purchase request: not the supervisor or supplier', run(d => d.prs.push({ no: 'P1', status: 'pending', compoundId: 'C1', title: 'قطع' })).who('pr') === 'a1,a2,e1');
/* النص */
const r = run(d => { d.wos[0].status = 'wait'; d.wos[0].deferReason = 'بانتظار قطعة'; }, 't1'), m = Ev.messages(r.d, r.m.get('e1'), 'ar')[0];
ok('message says where, what and why', m.t === 'أُجّل أمر' && m.b === 'فيلا 7، تسريب\nبانتظار قطعة' && m.u === '/app#W1' && m.tag === 'wo:W1', m);
const big = run(d => { for (let i = 0; i < 9; i++) d.wos.push({ no: 'N' + i, compoundId: 'C1', status: 'planned', title: 'x' }); });
ok('more than three: one summary', Ev.messages(big.d, big.m.get('e1'), 'ar').length === 1 && Ev.messages(big.d, big.m.get('e1'), 'ar')[0].b === 'أوامر صيانة تنتظر اعتمادك: 9');
console.log(fail ? `\n${fail} failing` : '\nall passed'); process.exitCode = fail ? 1 : 0;
