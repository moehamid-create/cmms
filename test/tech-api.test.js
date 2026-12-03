/* اختبار تكاملي: واجهة الفني للجوال (/api/tech/*) و /api/pulse وبقاء الجلسات بعد إعادة التشغيل — العقد في docs/mobile/tech-api.md */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 5600 + Math.floor(Math.random() * 400);
const BASE = 'http://127.0.0.1:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cmms-tech-'));
let fail = 0;
function ok(name, cond, extra) { if (cond) console.log('ok  ', name); else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); } }

let srv;
let log = '';
function startServer() {
  srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: DATA, DATABASE_URL: '',
      PM_SCHEDULER: 'off', NODE_ENV: 'test',
      SESSION_SECRET: 'test-secret-0123456789abcdef0123456789abcdef' }),   /* ثابت ليبقى رمز CSRF صالحاً بعد إعادة التشغيل */
    stdio: ['ignore', 'pipe', 'pipe']
  });
  srv.stdout.on('data', d => { log += d; });
  srv.stderr.on('data', d => { log += d; });
}
startServer();
async function restartServer() {
  const old = srv;
  const exited = new Promise(r => old.once('exit', r));
  old.kill();
  await exited;
  startServer();
  await waitUp();
}
async function waitUp() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(BASE + '/healthz'); if (r.ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start:\n' + log);
}
const DEF = '1234';
const PW = {};
const pw = u => PW[u] || DEF;
async function tryLogin(u, p) {
  const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ u, p }) });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0], csrf: j.csrf, mustChange: !!j.mustChange };
}
async function login(u) {
  const r = await tryLogin(u, pw(u));
  if (r.status !== 200) throw new Error('login ' + u + ' -> ' + r.status);
  if (r.mustChange) {
    const next = 'Test#pass-' + u;
    const c = await fetch(BASE + '/api/password', { method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: r.cookie, 'x-csrf-token': r.csrf },
      body: JSON.stringify({ current: pw(u), next }) });
    if (c.status !== 200) throw new Error('password change ' + u + ' -> ' + c.status);
    PW[u] = next;
  }
  return r;
}
/* طلب JSON عام: s = جلسة {cookie, csrf} أو null */
async function api(s, method, url, body) {
  const h = { 'Content-Type': 'application/json' };
  if (s) { h.cookie = s.cookie; if (method !== 'GET') h['x-csrf-token'] = s.csrf; }
  const r = await fetch(BASE + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const getState = s => api(s, 'GET', '/api/state').then(r => r.body);
/* رفع صورة حقيقية (PNG 1x1) عبر POST /api/uploads */
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
async function upload(s) {
  const r = await api(s, 'POST', '/api/uploads', { data: PNG, name: 't.png' });
  if (r.status !== 200 || !r.body.url) throw new Error('upload -> ' + r.status);
  return r.body.url;
}

(async () => {
  try {
    await waitUp();
    const admin = await login('admin');
    const sami = await login('sami');
    const khalid = await login('khalid');

    /* ---- زرع أوامر الاختبار عبر حفظ المدير ---- */
    let st = await getState(admin);
    const data = JSON.parse(JSON.stringify(st.data));
    const cid = data.compounds[0].id;
    const uid = u => data.users.find(x => x.u === u).id;
    const hvac = data.teams.find(t => t.code === 'TM-HVAC');   /* قائده/عضوه سامي فقط */
    const mk = (id, no, extra) => Object.assign({ id, no, title: 'order ' + no, desc: 'd', status: 'open', priority: 'normal', type: 'fault',
      compoundId: cid, assigneeId: '', teamId: '', dueDate: '2030-01-01', createdAt: Date.now(), photos: [], parts: [], checklist: [] }, extra);
    data.wos.unshift(
      mk('Wsami', 'WO-T-0001', { assigneeId: uid('sami'), priority: 'urgent' }),
      mk('Wteam', 'WO-T-0002', { teamId: hvac.id }),
      mk('Wkhal', 'WO-T-0003', { assigneeId: uid('khalid') }),
      mk('Wpm', 'WO-T-0004', { assigneeId: uid('sami'), pmId: 'PM1' }),
      mk('Wfin', 'WO-T-0005', { assigneeId: uid('sami') }),
      mk('Wnone', 'WO-T-0006', {}));
    const sv = await api(admin, 'POST', '/api/state', { baseVer: st.ver, data });
    ok('seed save 200', sv.status === 200, sv);

    /* ---- الرؤية ---- */
    const l1 = await api(sami, 'GET', '/api/tech/wos');
    ok('sami list 200', l1.status === 200, l1.status);
    const nos = (l1.body.wos || []).map(w => w.no);
    ok('sami sees own + team orders', nos.includes('WO-T-0001') && nos.includes('WO-T-0002'), nos);
    ok('sami does not see khalid/unassigned', !nos.includes('WO-T-0003') && !nos.includes('WO-T-0006'), nos);
    ok('urgent sorted first', nos[0] === 'WO-T-0001', nos);
    ok('me + compounds shape', l1.body.me && l1.body.me.role === 'tech' && Array.isArray(l1.body.compounds) && l1.body.compounds.some(c => c.id === cid));
    const s0 = l1.body.wos[0];
    ok('slim shape', ['id', 'no', 'title', 'status', 'priority', 'dueDate', 'compoundId', 'compoundName', 'source', 'review', 'photoCount', 'updatedAt'].every(k => k in s0), Object.keys(s0));
    ok('khalid 404 on sami order (by no)', (await api(khalid, 'GET', '/api/tech/wos/WO-T-0001')).status === 404);
    ok('khalid 404 on sami order (by id)', (await api(khalid, 'GET', '/api/tech/wos/Wsami')).status === 404);
    ok('khalid cannot start sami order', (await api(khalid, 'POST', '/api/tech/wos/Wsami/start', {})).status === 404);
    const ad = await api(admin, 'GET', '/api/tech/wos');
    ok('admin sees all', (ad.body.wos || []).length >= 6, (ad.body.wos || []).length);
    ok('no session -> 401', (await api(null, 'GET', '/api/tech/wos')).status === 401);
    ok('write w/o csrf -> 403', (await fetch(BASE + '/api/tech/wos/Wsami/start', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: sami.cookie }, body: '{}' })).status === 403);

    /* ---- بدء + ملاحظة + صورة ---- */
    const d1 = await api(sami, 'GET', '/api/tech/wos/WO-T-0001');
    ok('detail shape', d1.status === 200 && 'canFinish' in d1.body.wo && 'fullCloseReason' in d1.body.wo && Array.isArray(d1.body.wo.photos) && Array.isArray(d1.body.wo.techNotes), d1.body);
    const s1 = await api(sami, 'POST', '/api/tech/wos/WO-T-0001/start', {});
    ok('start -> inprog', s1.status === 200 && s1.body.wo.status === 'inprog' && s1.body.wo.startedAt > 0, s1.body);
    const n1 = await api(sami, 'POST', '/api/tech/wos/Wsami/note', { text: 'checked compressor' });
    ok('note added', n1.status === 200 && n1.body.wo.techNotes.length === 1 && n1.body.wo.techNotes[0].text === 'checked compressor', n1.body);
    ok('empty note 400', (await api(sami, 'POST', '/api/tech/wos/Wsami/note', { text: '' })).status === 400);
    ok('long note 400 + field', (await api(sami, 'POST', '/api/tech/wos/Wsami/note', { text: 'x'.repeat(1001) })).body.field === 'text');
    const url = await upload(sami);
    const p1 = await api(sami, 'POST', '/api/tech/wos/Wsami/photo', { url, tag: 'before' });
    ok('photo added', p1.status === 200 && p1.body.wo.photos.length === 1 && p1.body.wo.photos[0].url === url && p1.body.wo.photos[0].tag === 'before' && p1.body.wo.photoCount === 1, p1.body);
    const pb = await api(sami, 'POST', '/api/tech/wos/Wsami/photo', { url: '/api/files/../x', tag: 'before' });
    ok('bad photo url -> 400 BAD_INPUT', pb.status === 400 && pb.body.error === 'BAD_INPUT' && pb.body.field === 'url', pb);
    ok('data: url -> 400', (await api(sami, 'POST', '/api/tech/wos/Wsami/photo', { url: 'data:image/png;base64,AAAA', tag: 'before' })).status === 400);
    ok('unknown file id -> 400', (await api(sami, 'POST', '/api/tech/wos/Wsami/photo', { url: '/api/files/Fdeadbeef', tag: 'before' })).status === 400);
    const pt = await api(sami, 'POST', '/api/tech/wos/Wsami/photo', { url, tag: 'nope' });
    ok('bad tag -> 400 field tag', pt.status === 400 && pt.body.field === 'tag', pt);

    /* التدقيق و updatedAt */
    const stA = await getState(admin);
    const wA = stA.data.wos.find(w => w.id === 'Wsami');
    ok('updatedAt set', wA.updatedAt > 0);
    ok('audit entries', stA.data.audit.some(a => a.ref === 'WO-T-0001' && a.action === 'start' && a.entity === 'wo' && a.byId === uid('sami')));
    ok('photo stored in w.photos with d', wA.photos[0].d === url && /^PH/.test(wA.photos[0].id));

    /* ---- إنهاء ---- */
    const f1 = await api(sami, 'POST', '/api/tech/wos/Wsami/finish', { notes: 'done' });
    ok('finish -> closed + review pending', f1.status === 200 && f1.body.wo.status === 'closed' && f1.body.wo.review === 'pending' && f1.body.wo.closeNotes === 'done' && f1.body.wo.closedAt > 0, f1.body);
    const f2 = await api(sami, 'POST', '/api/tech/wos/Wsami/finish', { notes: 'again' });
    ok('second finish 409 ALREADY_CLOSED', f2.status === 409 && f2.body.error === 'ALREADY_CLOSED', f2);
    const f3 = await api(sami, 'POST', '/api/tech/wos/Wpm/finish', { notes: '' });
    ok('PM order 409 FULL_CLOSE reason pm', f3.status === 409 && f3.body.error === 'FULL_CLOSE' && f3.body.reason === 'pm', f3);
    ok('PM detail canFinish false', (await api(sami, 'GET', '/api/tech/wos/Wpm')).body.wo.fullCloseReason === 'pm');
    ok('finish notes too long 400', (await api(sami, 'POST', '/api/tech/wos/Wfin/finish', { notes: 'x'.repeat(2001) })).status === 400);

    /* ---- بلاغ من الفني ---- */
    const rq = await api(sami, 'POST', '/api/tech/requests', { compoundId: cid, tenantName: 'Ahmed', unit: 'V12', phone: '0501234567', details: 'Leak in kitchen\nunder sink', photos: [url] });
    ok('tech request ok', rq.status === 200 && rq.body.ok && rq.body.id && /^WO-\d{4}-\d{4}$/.test(rq.body.no), rq);
    const stB = await getState(admin);
    const nw = stB.data.wos.find(w => w.no === rq.body.no);
    ok('request source tech/assigned/title', nw && nw.source === 'tech' && nw.assigneeId === uid('sami') && nw.title === 'Leak in kitchen' && nw.status === 'open' && nw.unitCode === 'V12' && nw.requester.name === 'Ahmed' && nw.photos.length === 1, nw);
    ok('request creates notification', stB.data.notifs.some(n => n.text.includes(rq.body.no) && n.read === false && n.tab === 'wos' && n.compoundId === cid));
    ok('request: bad compound 400', (await api(sami, 'POST', '/api/tech/requests', { compoundId: 'nope', details: 'x' })).status === 400);
    ok('request: missing details 400', (await api(sami, 'POST', '/api/tech/requests', { compoundId: cid, details: '' })).body.field === 'details');
    ok('request: bad photo 400', (await api(sami, 'POST', '/api/tech/requests', { compoundId: cid, details: 'x', photos: ['http://evil/x'] })).body.field === 'photos');

    /* ---- طلب من البوابة + النبض ---- */
    const pr = await api(null, 'POST', '/api/public/requests', { compoundId: cid, name: 'Sara', phone: '0555555555', title: 'Portal fault', details: 'x' });
    ok('portal request ok', pr.status === 200 && pr.body.ok, pr);
    const stC = await getState(admin);
    ok('portal request creates notification', stC.data.notifs.some(n => n.text.includes(pr.body.no) && n.tab === 'wos' && n.read === false && n.compoundId === cid));
    const pu = await api(admin, 'GET', '/api/pulse?since=0');
    ok('pulse shape', pu.status === 200 && typeof pu.body.ver === 'number' && typeof pu.body.now === 'number' && Array.isArray(pu.body.items), pu);
    ok('pulse includes portal + tech, newest first', pu.body.items.length >= 2 && pu.body.items[0].no === pr.body.no && pu.body.items.some(i => i.no === rq.body.no && i.source === 'tech') && pu.body.items[0].source === 'portal', pu.body.items);
    ok('pulse since filter', (await api(admin, 'GET', '/api/pulse?since=' + (Date.now() + 100000))).body.items.length === 0);
    ok('pulse bad since 400', (await api(admin, 'GET', '/api/pulse?since=abc')).status === 400);
    const puS = await api(sami, 'GET', '/api/pulse?since=0');
    ok('pulse scoped for tech (own request yes, unassigned portal no)', puS.body.items.some(i => i.no === rq.body.no) && !puS.body.items.some(i => i.no === pr.body.no), puS.body.items);

    /* ---- الجلسة تبقى بعد إعادة تشغيل الخادم ---- */
    await restartServer();
    const afterR = await api(sami, 'GET', '/api/tech/wos');
    ok('session survives restart (same cookie)', afterR.status === 200 && (afterR.body.wos || []).length > 0, afterR.status);
    const csrfR = await api(sami, 'GET', '/api/csrf');
    ok('csrf still matches after restart', csrfR.status === 200 && csrfR.body.csrf === sami.csrf);
    const wr = await api(sami, 'POST', '/api/tech/wos/Wteam/note', { text: 'after restart' });
    ok('write after restart works', wr.status === 200, wr);
    ok('bogus cookie still 401', (await api({ cookie: 'cmms_session=' + 'a'.repeat(64), csrf: 'x' }, 'GET', '/api/tech/wos')).status === 401);

    /* ---- تسجيل الخروج يحذف الجلسة من القاعدة ---- */
    const lo = await api(khalid, 'POST', '/api/logout', {});
    ok('logout 200', lo.status === 200);
    await restartServer();
    ok('logged-out session stays dead after restart', (await api(khalid, 'GET', '/api/tech/wos')).status === 401);

    /* ---- التزامن: حفظ كامل بنسخة قديمة يُرفض ولا يمحو صورة الفني ---- */
    const aSt = await getState(admin);
    const aData = JSON.parse(JSON.stringify(aSt.data));
    const u2 = await upload(sami);
    const cp = await api(sami, 'POST', '/api/tech/wos/Wteam/photo', { url: u2, tag: 'during' });
    ok('tech photo while admin holds stale copy', cp.status === 200, cp);
    const stale = await api(admin, 'POST', '/api/state', { baseVer: aSt.ver, data: aData });
    ok('admin stale full save -> 409', stale.status === 409, stale);
    const re = await getState(admin);
    const wT = re.data.wos.find(w => w.id === 'Wteam');
    ok('photo still there after admin re-GET', wT.photos.some(p => p.d === u2), wT.photos);

    /* ---- المدير يغيّر دور مستخدم أو كلمة مروره: تُلغى جلساته المفتوحة (وجلسة المدير تبقى) ---- */
    const sami2 = await login('sami');
    const khalid2 = await login('khalid');
    ok('fresh sessions work', (await api(sami2, 'GET', '/api/tech/wos')).status === 200 && (await api(khalid2, 'GET', '/api/tech/wos')).status === 200);
    const rv = await getState(admin);
    const rvData = JSON.parse(JSON.stringify(rv.data));
    rvData.users.find(x => x.u === 'sami').role = 'viewer';
    rvData.users.find(x => x.u === 'khalid').p = 'Admin#reset-khalid1';
    const rs = await api(admin, 'POST', '/api/state', { baseVer: rv.ver, data: rvData });
    ok('admin role + password change save 200', rs.status === 200, rs);
    ok('role change revokes every session of that user', (await api(sami, 'GET', '/api/tech/wos')).status === 401 && (await api(sami2, 'GET', '/api/tech/wos')).status === 401);
    ok('password reset revokes that user\'s session', (await api(khalid2, 'GET', '/api/tech/wos')).status === 401);
    ok('admin keeps own session', (await api(admin, 'GET', '/api/tech/wos')).status === 200);
    await restartServer();
    ok('revoked sessions stay dead after restart', (await api(sami2, 'GET', '/api/state')).status === 401 && (await api(khalid2, 'GET', '/api/state')).status === 401);
    PW.khalid = 'Admin#reset-khalid1';
    const k3 = await tryLogin('khalid', PW.khalid);
    ok('user logs in again with the new password', k3.status === 200, k3.status);
    /* حفظ كامل يعيد إرسال نفس كلمة المرور النصية: لا يُعدّ تغييراً ولا يُخرج المستخدم */
    const rv2 = await getState(admin);
    const rv2Data = JSON.parse(JSON.stringify(rv2.data));
    rv2Data.users.find(x => x.u === 'khalid').p = PW.khalid;
    const rs2 = await api(admin, 'POST', '/api/state', { baseVer: rv2.ver, data: rv2Data });
    ok('same plaintext password re-saved 200', rs2.status === 200, rs2);
    ok('same password re-save keeps the session', (await api(k3, 'GET', '/api/tech/wos')).status === 200);

    /* ---- كلمة مرور عيّنها المدير من صفحة المستخدمين (تُشفَّر في المتصفح) يجب أن تعمل عند الدخول ---- */
    const wc = require('crypto').webcrypto;
    const browserHash = async (pw, saltAsText) => {   /* نسخة من hashLocalPw: القديمة (بايتات خام) والجديدة (نص base64) */
      const saltBytes = wc.getRandomValues(new Uint8Array(16));
      const salt = Buffer.from(saltBytes).toString('base64');
      const mat = await wc.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
      const bits = await wc.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltAsText ? new TextEncoder().encode(salt) : saltBytes, iterations: 100000 }, mat, 256);
      return 'pbkdf2$100000$' + salt + '$' + Buffer.from(bits).toString('base64');
    };
    for (const [label, asText] of [['old browser hash', false], ['new browser hash', true]]) {
      const pwB = 'Ui#set-' + (asText ? 'new' : 'old') + '-9';
      const sB = await getState(admin);
      const dB = JSON.parse(JSON.stringify(sB.data));
      dB.users.find(x => x.u === 'khalid').p = await browserHash(pwB, asText);
      const svB = await api(admin, 'POST', '/api/state', { baseVer: sB.ver, data: dB });
      ok(label + ': admin save 200', svB.status === 200, svB);
      ok(label + ': user can log in', (await tryLogin('khalid', pwB)).status === 200);
      ok(label + ': wrong password still refused', (await tryLogin('khalid', pwB + 'x')).status === 401);
    }
  } catch (e) {
    fail++; console.log('FAIL exception', e.message);
  } finally {
    srv.kill();
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {} }, 300);
    console.log(fail ? `\n${fail} failing` : '\nall passed');
    process.exitCode = fail ? 1 : 0;
  }
})();
