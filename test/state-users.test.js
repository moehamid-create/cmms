/* اختبار تكاملي: POST /api/state لا يسمح لغير المدير بتغيير كلمات المرور، والمدير يستطيع، والجسم المشوّه يُرفض بـ400. */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 5100 + Math.floor(Math.random() * 400);
const BASE = 'http://127.0.0.1:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cmms-users-'));
let fail = 0;
function ok(name, cond, extra) { if (cond) console.log('ok  ', name); else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); } }

let srv;
let log = '';
function startServer() {
  srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: DATA, DATABASE_URL: process.env.TEST_DATABASE_URL || '',
    PM_SCHEDULER: 'off', NODE_ENV: 'test' }),
  stdio: ['ignore', 'pipe', 'pipe']
  });
  srv.stdout.on('data', d => { log += d; });
  srv.stderr.on('data', d => { log += d; });
}
startServer();
/* حد معدّل تسجيل الدخول 10 لكل 10 دقائق لكل IP في الذاكرة: نعيد تشغيل الخادم (نفس DATA_DIR) قبل المرحلة الثانية */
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
/* كلمة المرور الحالية لكل حساب: الافتراضية حتى يغيّرها login() (الخادم لا يسمح بشيء قبل تغييرها) */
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
async function getState(s) {
  const r = await fetch(BASE + '/api/state', { headers: { cookie: s.cookie } });
  return r.json();
}
async function postRaw(s, body) {
  const r = await fetch(BASE + '/api/state', { method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: s.cookie, 'x-csrf-token': s.csrf },
    body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function save(s, ver, data) { return postRaw(s, { baseVer: ver, data }); }
async function health() { try { return (await fetch(BASE + '/healthz')).status; } catch (e) { return 0; } }

/* يحمّل الحالة الحالية، يطبّق mut على نسخة عميقة، ويحفظ */
async function mutateSave(s, mut) {
  const st = await getState(s);
  const data = JSON.parse(JSON.stringify(st.data));
  mut(data);
  return save(s, st.ver, data);
}
function rec(data, u) { const x = data.users.find(z => z.u === u); if (!x) throw new Error('no user ' + u); return x; }

(async () => {
  try {
    await waitUp();
    const admin = await login('admin');
    const sami = await login('sami');

    /* A1: فني يضع كلمة مرور نصية لسجل المدير */
    await mutateSave(sami, d => { rec(d, 'admin').p = 'NewPlain-Zz9'; });
    ok('A1 admin new plaintext rejected (401)', (await tryLogin('admin', 'NewPlain-Zz9')).status === 401);
    ok('A1 admin original still works (200)', (await tryLogin('admin', pw('admin'))).status === 200);

    /* A2: تجزئة مزوّرة */
    await mutateSave(sami, d => { rec(d, 'admin').p = 'pbkdf2$1$aa$bb'; });
    ok('A2 admin original still works after forged hash (200)', (await tryLogin('admin', pw('admin'))).status === 200);

    /* A3: الفني يغيّر كلمة مروره */
    await mutateSave(sami, d => { rec(d, 'sami').p = 'SamiNew-Qq7'; });
    ok('A3 sami new password rejected (401)', (await tryLogin('sami', 'SamiNew-Qq7')).status === 401);
    ok('A3 sami original still works (200)', (await tryLogin('sami', pw('sami'))).status === 200);

    /* A4: حفظ عادي لا يمس المستخدمين */
    let st = await getState(sami);
    const d4 = JSON.parse(JSON.stringify(st.data));
    d4.wos.unshift({ no: 'WO-U-1', title: 'plain', status: 'open', compoundId: d4.compounds[0].id });
    const r4 = await save(sami, st.ver, d4);
    ok('A4 ordinary save 200', r4.status === 200, r4);
    let all = true;
    for (const u of ['admin', 'sami', 'khalid']) if ((await tryLogin(u, pw(u))).status !== 200) all = false;
    ok('A4 everyone still logs in with original', all);

    await restartServer();
    const admin2 = await login('admin');
    const sami2 = await login('sami');

    /* B: المدير يضع كلمة مرور لخالد */
    const rb = await mutateSave(admin2, d => { rec(d, 'khalid').p = 'KhalidNew-Ww3'; });
    ok('B admin save 200', rb.status === 200, rb);
    ok('B khalid logs in with new password (200)', (await tryLogin('khalid', 'KhalidNew-Ww3')).status === 200);

    /* A5: نفس محاولة الفني لكن عبر الحفظ التفاضلي (patch) — سجل المدير كاملاً مع p جديدة */
    const st5 = await getState(sami2);
    const adm5 = JSON.parse(JSON.stringify(rec(st5.data, 'admin')));
    adm5.p = 'PatchPlain-Xx1';
    await postRaw(sami2, { baseVer: st5.ver, patch: { coll: { users: { key: 'id', up: [adm5] } } } });
    ok('A5 admin password via patch rejected (401)', (await tryLogin('admin', 'PatchPlain-Xx1')).status === 401);
    ok('A5 admin original still works after patch (200)', (await tryLogin('admin', pw('admin'))).status === 200);

    /* C: أجسام مشوّهة */
    async function bad(label, s, mut) {
      const st = await getState(s);
      const data = JSON.parse(JSON.stringify(st.data));
      const body = mut(data) || { baseVer: st.ver, data };
      if (!body.baseVer) body.baseVer = st.ver;
      const r = await postRaw(s, body);
      ok('C ' + label + ' -> 400', r.status === 400, r);
      ok('C ' + label + ' server up', (await health()) === 200);
    }
    await bad('sami users string', sami2, d => { d.users = 'x'; });
    await bad('sami compounds string', sami2, d => { d.compounds = 'x'; });
    await bad('admin users [null]', admin2, d => { d.users = [null]; });
    await bad('admin data array', admin2, () => ({ data: [] }));
    await bad('admin data string', admin2, () => ({ data: 'str' }));
    await bad('sami patch users string', sami2, () => ({ patch: { set: { users: 'x' } } }));
    await bad('sami patch compounds string', sami2, () => ({ patch: { set: { compounds: 'x' } } }));

    const fin = await tryLogin('admin', pw('admin'));
    ok('admin can still log in at end', fin.status === 200, fin.status);
  } catch (e) {
    fail++; console.log('FAIL exception', e.message);
  } finally {
    srv.kill();
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {} }, 300);
    console.log(fail ? `\n${fail} failing` : '\nall passed');
    process.exitCode = fail ? 1 : 0;
  }
})();
