/* اختبار تكاملي لتطبيق الجوال: /api/tech/* والجلسة الطويلة والتنبيهات — العقد في docs/mobile/tech-api.md */
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const PORT = 5600 + Math.floor(Math.random() * 400);
const BASE = 'http://127.0.0.1:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cmms-mob-'));
let fail = 0;
function ok(name, cond, extra) { if (cond) console.log('ok  ', name); else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); } }

let srv, log = '';
function startServer(env) {
  srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: DATA, DATABASE_URL: process.env.TEST_DATABASE_URL || '', PM_SCHEDULER: 'off', NODE_ENV: 'test',
      SESSION_SECRET: 'test-secret-0123456789abcdef0123456789abcdef' }, env), stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
}
async function waitUp() {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/healthz')).ok) return; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start:\n' + log);
}
async function restart(before, env) { const x = new Promise(r => srv.once('exit', r)); srv.kill(); await x; if (before) await before(); startServer(env); await waitUp(); }
/* أمر مباشر على القاعدة والخادم متوقف. TEST_DATABASE_URL = نفس الاختبار على Postgres كما في الموقع الحقيقي */
async function sql(q) {
  if (process.env.TEST_DATABASE_URL) { const c = new (require('pg').Client)({ connectionString: process.env.TEST_DATABASE_URL, ssl: { rejectUnauthorized: false } }); await c.connect(); const r = await c.query(q); await c.end(); return r.rows[0]; }
  const x = new (require('node:sqlite').DatabaseSync)(path.join(DATA, 'cmms.db')), s = x.prepare(q), r = /^select/i.test(q) ? s.get() : s.run(); x.close(); return r;
}
const jar = r => (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map(c => c.split(';')[0]);
const PW = {};
/* web = موقع، app = تطبيق الجوال */
async function login(u, app, p) {
  const h = { 'Content-Type': 'application/json' }; if (app) h['X-App'] = '1';
  const r = await fetch(BASE + '/api/login', { method: 'POST', headers: h, body: JSON.stringify({ u, p: p || PW[u] || '1234' }) }), j = await r.json().catch(() => ({}));
  const s = { status: r.status, app, cookie: jar(r).filter(c => !c.endsWith('=')).join('; '), raw: r.headers.get('set-cookie') || '', csrf: j.csrf, mustChange: j.mustChange };
  if (r.status === 200 && j.mustChange) {
    const next = 'Test#pass-' + u, c = await api(s, 'POST', '/api/password', { current: p || PW[u] || '1234', next });
    if (c.status !== 200) throw new Error('password ' + u + ' ' + c.status); PW[u] = next;
  }
  return s;
}
async function api(s, method, url, body, extra) {
  const h = Object.assign({ 'Content-Type': 'application/json' }, extra);
  if (s) { h.cookie = s.cookie; if (s.app) h['X-App'] = '1'; if (method !== 'GET') h['x-csrf-token'] = s.csrf; }
  const r = await fetch(BASE + url, { method, headers: h, redirect: 'manual', body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) {}
  return { status: r.status, body: j, text: t, headers: r.headers };
}
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const upload = async s => (await api(s, 'POST', '/api/uploads', { data: PNG, name: 't.png' })).body.url;
let cidN = 0;
const act = (s, no, a, x) => api(s, 'POST', '/api/tech/act', Object.assign({ no, act: a, cid: 'test-' + String(++cidN).padStart(6, '0') }, x));

/* ---- خدمة توصيل وهمية: تفك تشفير التنبيه كما يفعل المتصفح ---- */
const hm = (k, ...p) => { const h = crypto.createHmac('sha256', k); p.forEach(x => h.update(x)); return h.digest(); };
const inbox = [];
const pushSrv = http.createServer((req, res) => {
  const b = []; req.on('data', d => b.push(d)); req.on('end', () => {
    const dev = devices[req.url.slice(1)], m = Buffer.concat(b);
    if (dev.gone) { res.statusCode = 410; return res.end(); }
    const as = m.subarray(21, 21 + m[20]), one = Buffer.from([1]);
    const prk = hm(m.subarray(0, 16), hm(hm(dev.secret, dev.ecdh.computeSecret(as)), 'WebPush: info\0', dev.ecdh.getPublicKey(), as, one));
    const c = crypto.createDecipheriv('aes-128-gcm', hm(prk, 'Content-Encoding: aes128gcm\0', one).subarray(0, 16), hm(prk, 'Content-Encoding: nonce\0', one).subarray(0, 12)), body = m.subarray(21 + m[20]);
    c.setAuthTag(body.subarray(-16)); const out = Buffer.concat([c.update(body.subarray(0, -16)), c.final()]);
    inbox.push(Object.assign({ to: dev.name, head: req.headers }, JSON.parse(out.subarray(0, out.lastIndexOf(2)).toString())));
    res.statusCode = 201; res.end();
  });
});
const devices = {};
function device(name) {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys(); const secret = crypto.randomBytes(16);
  devices[name] = { name, ecdh, secret };
  return { endpoint: 'http://127.0.0.1:' + pushSrv.address().port + '/' + name, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: secret.toString('base64url') } };
}
/* ينتظر وصول التنبيهات، ثم يعيد ما وصل */
async function pushed(n) { for (let i = 0; i < 60 && inbox.length < n; i++) await new Promise(r => setTimeout(r, 50)); if (!n) await new Promise(r => setTimeout(r, 250)); return inbox.splice(0); }

/* خادم استيقظ قبل قاعدته: عنوان لا يرد أحد عليه */
let early; function wakeEarly() {
  early = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT: String(PORT + 2000), HOST: '127.0.0.1', DATABASE_URL: 'postgres://x:x@127.0.0.1:1/x', PM_SCHEDULER: 'off', NODE_ENV: 'test' }), stdio: 'ignore' });
  return (async () => { for (let i = 0; i < 100; i++) { try { return (await fetch('http://127.0.0.1:' + (PORT + 2000) + '/api/tech/sync', { headers: { 'X-App': '1', cookie: 'cmms_app=' + 'a'.repeat(64) } })).status; } catch (e) { await new Promise(r => setTimeout(r, 200)); } } return 0; })();
}

(async () => {
  const asleep = wakeEarly();
  try {
    startServer(); await waitUp(); await new Promise(r => pushSrv.listen(0, '127.0.0.1', r));
    /* تركيب جديد لم يُحفظ فيه شيء من الموقع بعد */
    const e0 = await login('eng', true), n0 = (await api(e0, 'GET', '/api/tech/sync')).body, t0 = n0.users.find(u => u.role === 'tech');
    ok('a new installation: the engineer can already assign', !!t0 && (await api(e0, 'POST', '/api/tech/act', { act: 'new', cid: 'first-000001', compoundId: n0.compounds[0].id, placeId: 'b:' + n0.buildings[0].id, title: 'first', priority: 'normal', assign: { kind: 'u', id: t0.id } })).status === 200, n0.users);
    const admin = await login('admin'), W = await api(admin, 'GET', '/api/state'), data = JSON.parse(JSON.stringify(W.body.data));
    const cid = data.compounds[0].id, uid = u => data.users.find(x => x.u === u).id, bld = n => data.buildings.find(b => b.name === 'فيلا ' + n).id;
    const hvac = data.teams.find(t => t.code === 'TM-HVAC'), other = 'Cother';
    data.compounds.push({ id: other, name: 'مجمع مدير آخر', ownerId: 'someone' });
    data.users.push({ id: 'Uowner2', u: 'boss2', name: 'مدير ثان', role: 'admin', p: 'Boss#2-pass', cmpIds: [], phone: '', email: '' });
    data.users.forEach(u => { if (u.role !== 'admin') u.cmpIds = [cid]; });
    data.units.push({ id: 'UN1', code: '14-A', buildingId: bld(14), tenantId: 'TN1' });
    data.tenants.push({ id: 'TN1', name: 'سارة الساكنة', phone: '0555000111', unitId: 'UN1' });
    data.inv.push({ id: 'I1', name: 'محبس', unit: 'حبة', qty: 5, unitCost: 20, compoundId: cid }, { id: 'I2', name: 'فلتر', qty: 0, unitCost: 9, compoundId: cid });
    data.assets.push({ id: 'A1', name: 'مضخة', compoundId: cid, building: bld(3), status: 'down', meter: 100, meterUnit: 'ساعة', gauges: [{ id: 'G1', name: 'ضغط', min: 2, max: 5, value: 9, at: 1, unit: 'بار' }] });
    data.pms.push({ id: 'PM1', name: 'فحص المضخة', compoundId: cid, assetId: 'A1', freqVal: 1, freqUnit: 'months', nextDue: '2026-01-10', active: true });
    data.prs.push({ no: 'PR-2026-0001', title: 'قطع سباكة', by: 'سامي', date: '2026-12-01', status: 'pending', compoundId: cid, items: [{ desc: 'محبس', qty: 2, price: 20 }] },
      { no: 'PR-2026-0002', title: 'مجمع آخر', by: 'x', status: 'pending', compoundId: other, items: [] });
    const now = Date.now(), mk = (no, x) => Object.assign({ no, title: 'order ' + no, desc: 'd', status: 'open', priority: 'normal', type: 'fault', compoundId: cid, assigneeId: '', teamId: '', dueDate: '2030-01-01', createdAt: now, photos: [], parts: [], checklist: [] }, x);
    data.wos.unshift(
      mk('WO-T-0001', { assigneeId: uid('sami'), assigneeName: 'سامي', priority: 'urgent', buildingId: bld(14), cost: 55 }),
      mk('WO-T-0002', { teamId: hvac.id, teamName: hvac.name, id: 'Wteam' }),
      mk('WO-T-0003', { assigneeId: uid('khalid'), assigneeName: 'خالد' }),
      mk('WO-T-0004', { assigneeId: uid('sami'), type: 'pm', pmId: 'PM1', assetId: 'A1', title: '[صيانة دورية] فحص المضخة', checklist: [{ t: 'ضغط', type: 'number', min: 2, max: 5, crit: true }, { t: 'تنظيف', type: 'check' }] }),
      mk('WO-T-0005', { status: 'planned', approval: 'pending', type: 'pm', pmId: 'PM1', assigneeId: uid('sami') }),
      mk('WO-T-0006', {}),
      mk('WO-T-0007', { compoundId: other }),
      mk('WO-T-0008', { status: 'closed', closedAt: now - 40 * 864e5, closeNotes: 'قديم', cost: 300, buildingId: bld(14) }),
      mk('WO-T-0009', { status: 'closed', closedAt: now - 40 * 864e5, review: 'pending' }),
      mk('WO-T-0010', { gaugeId: 'G1', assetId: 'A1', assigneeId: uid('sami') }),
      mk('WO-T-0011', { photos: [{ id: 'PHold', tag: 'before', d: PNG, at: 1, by: 'x' }, { tag: 'after', d: PNG }, { tag: 'after', d: 'javascript:alert(1)' }] }));
    const sv = await api(admin, 'POST', '/api/state', { baseVer: W.body.ver, data });
    ok('seed save 200', sv.status === 200, sv.body);
    const db = async () => (await api(admin, 'GET', '/api/state')).body.data, wo = async no => (await db()).wos.find(w => w.no === no);

    /* ---- الدخول من التطبيق: كوكي منفصلة لمدة 30 يوماً ---- */
    const sami = await login('sami', true), eng = await login('eng', true), kh = await login('khalid', true), boss = await login('admin', true), boss2 = await login('boss2', true, 'Boss#2-pass');
    ok('app login sets its own 30-day cookie', /^cmms_app=/.test(sami.cookie) && /Max-Age=2592000/.test(sami.raw) && /HttpOnly/i.test(sami.raw) && /SameSite=Lax/i.test(sami.raw), sami.raw);
    ok('app cookie does not open the website', (await api({ cookie: sami.cookie }, 'GET', '/api/state')).status === 401);
    ok('website cookie does not open the app', (await api({ cookie: admin.cookie, app: true }, 'GET', '/api/tech/sync')).status === 401);
    const both = { cookie: admin.cookie + '; ' + sami.cookie };
    ok('two users in one browser never mix', (await api(Object.assign({ app: true }, both), 'GET', '/api/tech/sync')).body.me.u === 'sami' && (await api(both, 'GET', '/api/state')).body.userId === uid('admin'));
    ok('no session 401', (await api(null, 'GET', '/api/tech/sync')).status === 401);
    ok('write without csrf 403', (await api(Object.assign({}, sami, { csrf: 'x' }), 'POST', '/api/tech/act', { act: 'start', no: 'WO-T-0001' })).body.error === 'CSRF');

    /* ---- ما يراه كل دور ---- */
    const s1 = (await api(sami, 'GET', '/api/tech/sync')).body, nos = b => b.wos.map(w => w.no);
    ok('tech sees own and team orders only', ['WO-T-0001', 'WO-T-0002', 'WO-T-0004', 'WO-T-0005', 'WO-T-0010'].every(n => nos(s1).includes(n)) && !nos(s1).includes('WO-T-0003') && !nos(s1).includes('WO-T-0006'), nos(s1));
    ok('tech gets no money, no people, no purchases', !JSON.stringify(s1).includes('unitCost') && !('cost' in s1.wos.find(w => w.no === 'WO-T-0001')) && !s1.users.length && !s1.prs.length);
    ok('stock on hand only, resident names not sent', s1.inv.length === 1 && s1.inv[0].id === 'I1' && !JSON.stringify(s1).includes('سارة'));
    ok('sync carries csrf, places and asset meter', s1.csrf === sami.csrf && s1.buildings.length > 30 && s1.units.length === 1 && s1.assets[0].meter === 100 && s1.assets[0].gauges[0].id === 'G1');
    ok('same version is a short answer', (b => b.same === true && !b.wos)((await api(sami, 'GET', '/api/tech/sync?ver=' + s1.ver)).body));
    ok('another user never gets "same" for my version', !(await api(kh, 'GET', '/api/tech/sync?ver=' + s1.ver)).body.same);
    const e1 = (await api(eng, 'GET', '/api/tech/sync')).body;
    ok('engineer sees the compound, people and pending purchase', nos(e1).includes('WO-T-0006') && !nos(e1).includes('WO-T-0007') && e1.users.some(u => u.id === uid('sami')) && e1.prs.length === 1 && e1.prs[0].no === 'PR-2026-0001', nos(e1));
    ok('old closed orders stay on the server unless waiting for review', !nos(e1).includes('WO-T-0008') && nos(e1).includes('WO-T-0009'));
    ok('admin does not see another admin\'s compound', !nos((await api(boss, 'GET', '/api/tech/sync')).body).includes('WO-T-0007') && (await api(boss, 'GET', '/api/tech/wos/WO-T-0007')).status === 404);
    ok('second admin does not see it either (owner is someone else)', !nos((await api(boss2, 'GET', '/api/tech/sync')).body).includes('WO-T-0007'));
    const store = await login('store', true);
    ok('store keeper is told the app is not for this role', (b => b.status === 403 && b.body.error === 'ROLE')(await api(store, 'GET', '/api/tech/sync')));
    const p11 = e1.wos.find(w => w.no === 'WO-T-0011').photos;
    ok('embedded photos become links, bad ones are dropped', p11.length === 2 && p11.every(p => p.d.startsWith('/api/tech/wos/WO-T-0011/photos/')), p11);
    const im = await fetch(BASE + p11[1].d, { headers: { cookie: eng.cookie } });
    ok('photo link works from an <img> (no header)', im.status === 200 && im.headers.get('content-type') === 'image/png' && (await fetch(BASE + p11[1].d, { headers: { cookie: kh.cookie } })).status === 404);

    /* ---- التنبيهات: الاشتراك ---- */
    const key = (await api(sami, 'GET', '/api/tech/push')).body.key;
    ok('push key is a P-256 point', Buffer.from(key || '', 'base64url').length === 65);
    ok('push address outside the known services is refused', (await api(sami, 'POST', '/api/tech/push', { sub: { endpoint: 'https://evil.example/x', keys: device('evil').keys } })).status === 400);
    for (const [n, s, lang] of [['sami', sami], ['khalid', kh], ['eng', eng], ['admin', boss, 'en']]) await api(s, 'POST', '/api/tech/push', { sub: device(n), lang });
    ok('test message reaches the device', (await api(eng, 'POST', '/api/tech/push', { sub: device('eng'), test: true })).body.ok === true && (await pushed(1))[0].t === 'التنبيهات تعمل');
    const listed = async s => { const b = (await api(s, 'GET', '/api/tech/sync')).body, c = (await api(s, 'GET', '/api/tech/sync?ver=' + b.ver)).body; return c.same === true && b.push === c.push ? b.push : 'mixed'; };
    ok('sync says whether this phone is registered', await listed(eng) === true && await listed(await login('eng', true)) === false);

    /* ---- بدء، تأجيل، استئناف ---- */
    const t1 = await act(sami, 'WO-T-0001', 'start', { ago: 30 * 6e4 });
    ok('start 30 minutes ago', t1.status === 200 && t1.body.wo.status === 'inprog' && Math.abs(Date.now() - 30 * 6e4 - t1.body.wo.startedAt) < 5000 && t1.body.wo.labor.length === 1, t1.body);
    ok('starting my own order notifies nobody', (await pushed(0)).length === 0);
    ok('khalid cannot touch it (hidden, not forbidden)', (await act(kh, 'WO-T-0001', 'start')).status === 404);
    const w1 = await act(sami, 'WO-T-0001', 'wait', { text: 'بانتظار قطعة غيار' }), p1 = await pushed(2);
    ok('hold: reason saved, timer stopped at 30 min', w1.body.wo.status === 'wait' && w1.body.wo.deferReason === 'بانتظار قطعة غيار' && w1.body.wo.labor[0].mins === 30, w1.body);
    ok('managers are told, in their own language', p1.length === 2 && p1.some(m => m.to === 'eng' && m.t === 'أُجّل أمر' && m.b === 'فيلا 14، order WO-T-0001\nبانتظار قطعة غيار' && m.u === '/app#WO-T-0001') && p1.some(m => m.to === 'admin' && m.t === 'An order was put on hold'), p1);
    ok('hold without a reason 422', (await act(sami, 'WO-T-0002', 'wait', { text: 'x' })).status === 422);
    ok('resume', (await act(sami, 'WO-T-0001', 'resume')).body.wo.status === 'inprog');

    /* ---- نفس الطلب مرتين لا يُنفَّذ مرتين ---- */
    const n1 = { no: 'WO-T-0001', act: 'note', text: 'فحصت المحبس', cid: 'dup-000001' };
    await api(sami, 'POST', '/api/tech/act', n1); const n2 = await api(sami, 'POST', '/api/tech/act', n1);
    ok('repeated request is applied once', n2.status === 200 && n2.body.same && n2.body.wo.techNotes.length === 1, n2.body);
    const url = await upload(sami);
    ok('photo added', (b => b.status === 200 && b.body.wo.photos[0].d === url)(await act(sami, 'WO-T-0001', 'photo', { photos: [{ d: url, tag: 'before' }] })));
    ok('photo address must be an uploaded file', (await act(sami, 'WO-T-0001', 'photo', { photos: [{ d: 'https://evil/x.png', tag: 'before' }] })).status === 400 && (await act(sami, 'WO-T-0001', 'photo', { photos: [{ d: '/api/files/Fdeadbeef', tag: 'before' }] })).status === 400);
    const pid = (await wo('WO-T-0001')).photos[0].id;
    ok('own photo can be removed', (await act(sami, 'WO-T-0001', 'unphoto', { pid })).body.wo.photos.length === 0);

    /* ---- الإغلاق: نفس قواعد الموقع ---- */
    ok('close needs notes', (await act(sami, 'WO-T-0001', 'close', { notes: ' ' })).body.error === 'NOTES');
    ok('close: not enough stock names the item', (r => r.status === 422 && r.body.item === 'محبس')(await act(sami, 'WO-T-0001', 'close', { notes: 'تم', parts: [{ id: 'I1', qty: 9 }] })));
    ok('nothing changed after a refused close', (await wo('WO-T-0001')).status === 'inprog' && (await db()).inv.find(i => i.id === 'I1').qty === 5);
    inbox.length = 0;
    const c1 = await act(sami, 'WO-T-0001', 'close', { notes: 'استبدلت المحبس', cost: 999, parts: [{ id: 'I1', qty: 2 }], photos: [{ d: url, tag: 'after' }] }), d1 = await db(), W1 = d1.wos.find(w => w.no === 'WO-T-0001'), p2 = await pushed(2);
    ok('closed, waiting for review', c1.status === 200 && W1.status === 'closed' && W1.review === 'pending' && W1.photos[0].tag === 'after' && W1.closedBy === d1.users.find(u => u.u === 'sami').name, c1.body);
    ok('stock and movement recorded', d1.inv.find(i => i.id === 'I1').qty === 3 && d1.moves[0].qty === 2 && d1.moves[0].ref === 'WO-T-0001');
    ok('technician cannot set the cost', W1.cost !== 999);
    ok('proof fingerprint matches the website formula', W1.integrityHash === crypto.createHash('sha256').update(['WO-T-0001', W1.closedAt, W1.assigneeName, W1.cost || 0, 'محبس*2', '', 1, '', ''].join('|')).digest('hex'));
    ok('site notification and audit as on the website', d1.notifs.some(n => n.key === 'done:' + cid + ':WO-T-0001') && d1.audit.some(a => a.ref === 'WO-T-0001' && a.action === 'close' && a.byId === uid('sami')));
    ok('managers are asked to review', p2.filter(m => /مراجعتك|your review/.test(m.t)).length === 2, p2);
    ok('closing again says who closed it', (r => r.status === 409 && r.body.error === 'ALREADY_CLOSED' && r.body.by)(await act(sami, 'WO-T-0001', 'close', { notes: 'x y z' })));
    const late = await act(sami, 'WO-T-0001', 'photo', { photos: [{ d: url, tag: 'after' }] });
    ok('a photo that arrives after closing is kept', late.status === 200 && late.body.wo.photos.length === 2);

    /* ---- المراجعة والإرجاع ---- */
    ok('technician cannot approve', (await act(sami, 'WO-T-0001', 'review')).status === 403);
    inbox.length = 0;
    const r1 = await act(eng, 'WO-T-0001', 'return', { text: 'الصورة غير واضحة' }), p3 = await pushed(1);
    ok('sent back', r1.body.wo.status === 'inprog' && r1.body.wo.returns.length === 1);
    ok('technician is told what is missing', p3.length === 1 && p3[0].to === 'sami' && p3[0].b.endsWith('\nالصورة غير واضحة') && p3[0].head.urgency === 'high' && /^vapid t=/.test(p3[0].head.authorization), p3);
    await act(sami, 'WO-T-0001', 'close', { notes: 'صورة أوضح' });
    ok('stock is not deducted twice', (await db()).inv.find(i => i.id === 'I1').qty === 3);
    ok('review', (await act(eng, 'WO-T-0001', 'review')).body.wo.review === 'reviewed' && (await act(boss, 'WO-T-0001', 'review')).body.same === true);

    /* ---- استلام أمر الفريق ---- */
    inbox.length = 0;
    ok('claim', (await act(sami, 'WO-T-0002', 'claim')).body.wo.assigneeId === uid('sami'));
    /* ---- الإسناد ---- */
    ok('technician cannot assign', (await act(sami, 'WO-T-0002', 'assign', { kind: 'u', id: uid('khalid') })).status === 403);
    const as = await act(eng, 'WO-T-0006', 'assign', { kind: 'u', id: uid('khalid') }), p4 = await pushed(1);
    ok('assign notifies the technician', as.body.wo.assigneeId === uid('khalid') && p4.length === 1 && p4[0].to === 'khalid' && p4[0].t === 'أمر جديد لك', p4);
    ok('site notification for the assignee', (await db()).notifKeys['asg:' + cid + ':WO-T-0006:' + uid('khalid')].resolved === false);
    ok('assign to a team clears an assignee outside it', (b => b.teamId === hvac.id && !b.assigneeId)((await act(eng, 'WO-T-0006', 'assign', { kind: 't', id: hvac.id })).body.wo));
    ok('team members are told', (await pushed(1)).some(m => m.to === 'sami' && m.t === 'أمر جديد لفريقك'));
    ok('unknown person 422', (await act(eng, 'WO-T-0006', 'assign', { kind: 'u', id: 'nobody' })).body.error === 'USER');
    ok('unassign', (b => !b.teamId && !b.assigneeId)((await act(eng, 'WO-T-0006', 'assign', { kind: '' })).body.wo));

    /* ---- اعتماد ورفض أوامر الجدول ---- */
    ok('planned order cannot be started', (r => r.status === 409 && r.body.error === 'STATE')(await act(sami, 'WO-T-0005', 'start')));
    inbox.length = 0;
    ok('approve', (await act(eng, 'WO-T-0005', 'approve')).body.wo.status === 'open' && (await pushed(1))[0].to === 'sami');
    ok('approve twice is harmless', (await act(boss, 'WO-T-0005', 'approve')).body.same === true);

    /* ---- إغلاق صيانة دورية بقائمة فحص: بند حرج فاشل يفتح متابعة، والخطة تتقدم ---- */
    await act(sami, 'WO-T-0004', 'start');
    ok('checklist must be complete', (await act(sami, 'WO-T-0004', 'close', { notes: 'فحص', checklist: [{ value: '3' }, {}] })).body.error === 'CHECKLIST');
    const c4 = await act(sami, 'WO-T-0004', 'close', { notes: 'فحص', meter: 150, assetUp: true, checklist: [{ value: '9' }, { status: 'pass' }] }), d4 = await db();
    ok('failed critical item opens an urgent follow-up', c4.status === 200 && (f => f && f.priority === 'urgent' && f.fromWo === 'WO-T-0004')(d4.wos.find(w => w.no === c4.body.follow)), c4.body);
    ok('plan moved on, asset running, meter saved', (p => p.lastDone && p.nextDue > p.lastDone)(d4.pms[0]) && d4.assets[0].status === 'ok' && d4.assets[0].meter === 150 && d4.readings.some(r => r.value === 150));

    /* ---- أمر مؤشر الحالة: القراءة بعد الإصلاح ---- */
    const g1 = await act(sami, 'WO-T-0010', 'close', { notes: 'ضبطت الضغط', gauge: 8 });
    ok('reading still out of limits opens a new order', g1.status === 200 && (await db()).wos.some(w => w.no === g1.body.reopened && w.gaugeId === 'G1' && w.status === 'open'), g1.body);

    /* ---- بلاغ جديد، ومنه ما سُجّل بلا إنترنت ثم أُكمل ---- */
    inbox.length = 0;
    const nw = await api(sami, 'POST', '/api/tech/act', { act: 'new', cid: 'off-000001', ago: 2 * 3600e3, compoundId: cid, title: 'تسريب تحت المغسلة', placeId: 'b:' + bld(14), priority: 'high', photos: [{ d: url, tag: 'before' }], assign: { kind: 'u', id: uid('sami') } });
    const p5 = await pushed(2), N = nw.body.wo;
    ok('new report', nw.status === 200 && /^WO-\d{4}-\d{4}$/.test(N.no) && N.unitCode === '14-A' && N.assigneeId === uid('sami') && N.photos.length === 1 && Math.abs(Date.now() - 2 * 3600e3 - N.createdAt) < 5000, nw.body);
    ok('resident name is filled on the server', (await wo(N.no)).tenantName === 'سارة الساكنة' && (await wo(N.no)).source === 'tech');
    ok('managers hear about it, the technician does not', p5.length === 2 && p5.every(m => m.to !== 'sami') && p5.some(m => m.t === 'بلاغ جديد'), p5);
    ok('sent twice, created once', (await api(sami, 'POST', '/api/tech/act', { act: 'new', cid: 'off-000001', compoundId: cid, title: 'تسريب تحت المغسلة' })).body.wo.no === N.no);
    ok('later steps can use the phone\'s own id', (await act(sami, 'cid:off-000001', 'start')).body.wo.no === N.no);
    ok('website is told although it was written 2 hours ago', (await api(admin, 'GET', '/api/pulse?since=' + (Date.now() - 6e4))).body.items.some(i => i.no === N.no));
    ok('technician cannot report into another compound', (await act(sami, '', 'new', { compoundId: other, title: 'x' })).body.field === 'compoundId');
    ok('technician cannot assign others', (await act(sami, '', 'new', { compoundId: cid, title: 'x', assign: { kind: 'u', id: uid('khalid') } })).status === 403);
    ok('title is required', (await act(sami, '', 'new', { compoundId: cid, title: '' })).body.field === 'title');

    /* ---- الأولوية والمكان ---- */
    ok('priority moves the due date', (b => b.priority === 'urgent' && b.dueDate < '2030')((await act(eng, 'WO-T-0003', 'priority', { priority: 'urgent' })).body.wo));
    ok('place', (b => b.buildingId === bld(3) && b.bname === 'فيلا 3')((await act(eng, 'WO-T-0003', 'place', { placeId: 'b:' + bld(3) })).body.wo));
    ok('unknown place 400', (await act(eng, 'WO-T-0003', 'place', { placeId: 'b:nope' })).status === 400);

    /* ---- طلبات الشراء ---- */
    const sup = JSON.parse(JSON.stringify(await db())); sup.users.push({ id: 'Usup', u: 'sup', name: 'مشرف', role: 'supervisor', p: 'Sup#-pass1', cmpIds: [cid], phone: '', email: '' });
    await api(admin, 'POST', '/api/state', { baseVer: (await api(admin, 'GET', '/api/state')).body.ver, data: sup });
    const su = await login('sup', true, 'Sup#-pass1');
    ok('supervisor cannot approve purchases', (await act(su, '', 'pr', { pr: 'PR-2026-0001', ok: true })).status === 403);
    ok('purchase in another compound is hidden', (await act(boss, '', 'pr', { pr: 'PR-2026-0002', ok: true })).status === 404);
    ok('purchase approved', (await act(eng, '', 'pr', { pr: 'PR-2026-0001', ok: true })).status === 200 && (p => p.status === 'approved' && p.approver)((await db()).prs[0]));
    ok('changing the decision later is refused with the state', (await act(eng, '', 'pr', { pr: 'PR-2026-0001', ok: false })).body.status === 'approved');

    /* ---- السجل والبحث ---- */
    const h = await api(eng, 'GET', '/api/tech/wos/WO-T-0001');
    ok('order history', h.body.log.some(x => x.k === 'return') && h.body.wo.no === 'WO-T-0001' && (await api(kh, 'GET', '/api/tech/wos/WO-T-0001')).status === 404);
    ok('search finds old orders with Arabic digits', (b => b.wos.some(w => w.no === 'WO-T-0008'))((await api(eng, 'GET', '/api/tech/wos?q=' + encodeURIComponent('٠٠٠٨'))).body));
    const pl = (await api(eng, 'GET', '/api/tech/place?c=' + cid + '&b=' + bld(14))).body;
    ok('door history: orders, spend and resident', pl.wos.some(w => w.no === 'WO-T-0008') && pl.spend.orders >= 340 && pl.residents[0].name === 'سارة الساكنة', pl.spend);
    ok('door history hides money and residents from technicians', (b => !b.spend && !b.residents && !b.wos.some(w => w.no === 'WO-T-0008'))((await api(sami, 'GET', '/api/tech/place?c=' + cid + '&b=' + bld(14))).body));

    /* ---- بوابة السكان والموقع يرسلان تنبيهات أيضاً ---- */
    inbox.length = 0;
    await api(null, 'POST', '/api/public/requests', { compoundId: cid, name: 'Sara', phone: '0555555555', title: 'المكيف لا يبرد', cat: 'تكييف', urgent: true });
    const p6 = await pushed(3);
    ok('resident report: managers and the team', p6.filter(m => /بلاغ عاجل|Urgent report/.test(m.t)).length === 2 && p6.some(m => m.to === 'sami' && m.t === 'أمر جديد لفريقك') && !JSON.stringify(p6).includes('Sara'), p6);
    const S2 = (await api(admin, 'GET', '/api/state')).body, many = S2.data; for (let i = 0; i < 6; i++) many.wos.unshift(mk('WO-M-' + i, { assigneeId: uid('khalid') }));
    await api(admin, 'POST', '/api/state', { baseVer: S2.ver, data: many });
    const p7 = await pushed(1);
    ok('many changes in one save: one summary each', p7.length === 1 && p7[0].to === 'khalid' && p7[0].t === 'تحديثات جديدة: 6' && p7[0].b === 'أوامر جديدة لك: 6', p7);

    /* ---- فتح الموقع من التطبيق ---- */
    const hand = await fetch(BASE + '/api/tech/web', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App': '1', cookie: sami.cookie, 'x-csrf-token': sami.csrf }, body: '{}' });
    const webCk = jar(hand).join('; ');
    ok('open the full website without a second password', hand.status === 200 && /^cmms_session=/.test(webCk) && (await api({ cookie: webCk }, 'GET', '/api/state')).body.userId === uid('sami'));
    ok('does not replace another person on the website silently', (r => r.status === 409 && r.body.error === 'OTHER_USER')(await api(Object.assign({}, sami, { cookie: sami.cookie + '; ' + admin.cookie }), 'POST', '/api/tech/web', {})) && (await api(admin, 'GET', '/api/csrf')).status === 200);

    /* ---- إعادة التشغيل: الجلسة والتنبيهات باقية ---- */
    await restart();
    ok('app session survives a restart', (await api(sami, 'GET', '/api/tech/sync')).status === 200);
    inbox.length = 0; await act(eng, 'WO-T-0006', 'assign', { kind: 'u', id: uid('khalid') });
    ok('push keys and devices survive a restart', (await pushed(1)).some(m => m.to === 'khalid') && (await api(sami, 'GET', '/api/tech/push')).body.key === key);
    devices.khalid.gone = true; await act(eng, 'WO-T-0006', 'assign', { kind: '' }); await act(eng, 'WO-T-0006', 'assign', { kind: 'u', id: uid('khalid') }); await pushed(0);
    devices.khalid.gone = false; await act(eng, 'WO-T-0006', 'assign', { kind: '' }); await act(eng, 'WO-T-0006', 'assign', { kind: 'u', id: uid('khalid') });
    ok('a device that is gone is forgotten', (await pushed(0)).length === 0);
    ok('and the app is told, so it signs up again', await listed(kh) === false && (await api(kh, 'POST', '/api/tech/push', { sub: device('khalid'), test: true })).body.ok === true && await listed(kh) === true && (await pushed(1)).length === 1);
    const lost = device('lost'); devices.lost.gone = true; const rg = (await api(kh, 'POST', '/api/tech/push', { sub: lost, test: true })).body;
    ok('a test message to a device that is gone says so', rg.ok === false && rg.gone === true && await listed(kh) === false, rg);
    for (const n of ['khalid', 'khalid2']) await api(kh, 'POST', '/api/tech/push', { sub: device(n) });
    await act(eng, 'WO-T-0006', 'assign', { kind: '' }); await act(eng, 'WO-T-0006', 'assign', { kind: 'u', id: uid('khalid') }); const p9 = await pushed(1); await new Promise(r => setTimeout(r, 200));
    ok('a new subscription replaces the old one of the same phone', p9.concat(inbox.splice(0)).map(m => m.to).join() === 'khalid2', p9.map(m => m.to));

    /* ---- خادم بلا سرّ ثابت في إعداداته ينام ويستيقظ: مفتاح التنبيهات والأجهزة باقية ---- */
    const nap = async env => { await restart(null, env || { SESSION_SECRET: '' }); for (const s of [kh, eng]) s.csrf = (await api(s, 'GET', '/api/csrf')).body.csrf; }, keyNow = async () => (await api(kh, 'GET', '/api/tech/push')).body.key;
    await nap(); const key2 = await keyNow();
    ok('the server lost its secret: new key, and the phone is told to sign up again', !!key2 && key2 !== key && await listed(kh) === false, [key, key2]);
    await api(kh, 'POST', '/api/tech/push', { sub: device('khalid') }); await nap(); inbox.length = 0;
    await act(eng, 'WO-T-0006', 'assign', { kind: '' }); await act(eng, 'WO-T-0006', 'assign', { kind: 'u', id: uid('khalid') });
    ok('without a fixed secret, notifications still arrive after every restart', (await pushed(1)).some(m => m.to === 'khalid') && await keyNow() === key2 && await listed(kh) === true);
    await nap(); await sql('ALTER TABLE appconfig RENAME TO appconfig_away'); const e5 = await api(kh, 'GET', '/api/tech/push'); await sql('ALTER TABLE appconfig_away RENAME TO appconfig');
    ok('a key that cannot be read is never replaced', e5.status === 500 && await keyNow() === key2 && await listed(kh) === true, e5);
    await nap({}); ok('and it stays when a secret is set later', await keyNow() === key2 && await listed(kh) === true);
    ok('a database that does not answer yet is not a sign-out', await asleep === 503, await asleep);

    /* ---- الخروج وتغيير كلمة المرور يوقفان الجهاز ---- */
    const lo = await fetch(BASE + '/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App': '1', cookie: sami.cookie + '; ' + webCk, 'x-csrf-token': sami.csrf }, body: '{}' });
    ok('app sign-out also closes the website it opened', lo.status === 200 && (await api({ cookie: webCk }, 'GET', '/api/state')).status === 401 && (await api(sami, 'GET', '/api/tech/sync')).status === 401);
    inbox.length = 0; await act(eng, 'WO-T-0006', 'assign', { kind: 't', id: hvac.id });
    ok('no notifications after sign-out', !(await pushed(0)).some(m => m.to === 'sami'));
    const e2 = await login('eng');
    ok('changing the password signs out the other devices', (await api(e2, 'POST', '/api/password', { current: PW.eng, next: 'New#eng-pass1' })).status === 200 && (await api(eng, 'GET', '/api/tech/sync')).status === 401 && (await api(e2, 'GET', '/api/state')).status === 200);
    PW.eng = 'New#eng-pass1';

    /* ---- المدير يغيّر دوراً أو كلمة مرور: تُلغى جلسات ذلك المستخدم ---- */
    const sm = await login('sami', true), k2 = await login('khalid', true), rv = (await api(admin, 'GET', '/api/state')).body;
    rv.data.users.find(x => x.u === 'sami').role = 'viewer'; rv.data.users.find(x => x.u === 'khalid').p = 'Admin#reset-1';
    ok('admin edits users', (await api(admin, 'POST', '/api/state', { baseVer: rv.ver, data: rv.data })).status === 200);
    ok('their sessions end, the admin\'s stays', (await api(sm, 'GET', '/api/tech/sync')).status === 401 && (await api(k2, 'GET', '/api/tech/sync')).status === 401 && (await api(admin, 'GET', '/api/csrf')).status === 200);
    const vw = await login('sami', true);
    ok('viewer reads but cannot write', (await api(vw, 'GET', '/api/tech/sync')).status === 200 && (await act(vw, 'WO-T-0003', 'note', { text: 'abc' })).status === 403);

    /* ---- الصفحات ---- */
    const pg = await api(null, 'GET', '/app');
    ok('app page: strict policy, no inline code', pg.status === 200 && /script-src 'self';/.test(pg.headers.get('content-security-policy')) && pg.headers.get('x-app-shell') && !/<script>|onclick=|style="/.test(pg.text), pg.headers.get('content-security-policy'));
    const sw = await api(null, 'GET', '/app-sw.js');
    ok('service worker carries the build id and file list', sw.status === 200 && sw.text.includes(pg.headers.get('x-app-shell')) && sw.text.includes('"/wo-acts.js"') && !/__BUILD__|__SHELL__/.test(sw.text));
    ok('the Android link file is plain JSON at its fixed address', (r => r.status === 200 && /^application\/json/.test(r.headers.get('content-type')) && r.body[0].target.package_name === 'com.amlaki.maintenance')(await api(null, 'GET', '/.well-known/assetlinks.json')));
    ok('old technician link leads to the app', (r => r.status === 302 && r.headers.get('location') === '/app')(await api(null, 'GET', '/tech')));
    ok('old worker removes itself', /unregister/.test((await api(null, 'GET', '/tech-sw.js')).text));

    /* ---- بيانات لا تُقرأ: خطأ، ولا تُمسح ---- */
    await restart(() => sql('UPDATE appstate SET data=substr(data,1,500) WHERE id=1'));
    ok('unreadable data answers 500', (await api(admin, 'GET', '/api/state')).status === 500 && (await login('admin')).status === 500);
    srv.kill(); await new Promise(r => setTimeout(r, 300));
    const left = (await sql('SELECT length(data) AS n FROM appstate')).n;
    ok('and is never overwritten with sample data', left === 500, left);
  } catch (e) {
    fail++; console.log('FAIL exception', e.stack, log.slice(-1500));
  } finally {
    srv.kill(); early.kill(); pushSrv.close();
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {} }, 300);
    console.log(fail ? `\n${fail} failing` : '\nall passed');
    process.exitCode = fail ? 1 : 0;
  }
})();
