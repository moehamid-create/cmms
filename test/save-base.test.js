/* اختبار قاعدة الحفظ (SAVE.base) بعد استبعاد الخادم لمجموعات خارج صلاحيات الدور (RBAC_GUARD=enforce).
   يشغّل كود الحفظ الحقيقي من public/index.html (snapState .. rbacResync) ضد خادم حقيقي مؤقت.
   1) المفاتيح المستبعدة (dropped) لا تُحسب محفوظة: تُعاد في الحفظ التالي حتى لو تخطّى rbacResync بسبب الكتابة،
      وفي النهاية يطابق db نسخة الخادم.
   2) إن حفظ مستخدم آخر بين ردّ 200 وطلب GET في rbacResync فلا يُنقل AUTH.ver/SAVE.base للنسخة الأحدث:
      الحفظ التالي يأخذ 409 (resolveConflict) ولا تُحذف سجلات الآخر. */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const startAt = html.indexOf('const SAVE_REC_KEYS=');
const endAt = html.indexOf('/* ===== تعارض الحفظ (409)', startAt);
if (startAt < 0 || endAt < 0) throw new Error('save code not found in public/index.html');
const clientSrc = html.slice(startAt, endAt);
const factory = new Function('db', 'AUTH', 'SAVE', 'SAVE_RETRY_MS', 'isAdmin', 'mustChangeNow', 'hashLocalPw', 'setSaveState',
  'toast', 'lb', 'saveLocalCopy', 'paintTab', 'render', 'sessionExpired', 'resolveConflict', 'sessionStorage',
  'setTimeout', 'clearTimeout', 'api',
  clientSrc + '\nreturn {setSaveBase, queueSave, rbacResync};');

const PORT = 4700 + Math.floor(Math.random() * 300);
const BASE = 'http://127.0.0.1:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cmms-savebase-'));
let fail = 0;
function ok(name, cond, extra) { if (cond) console.log('ok  ', name); else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); } }

const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: DATA, DATABASE_URL: process.env.TEST_DATABASE_URL || '',
    PM_SCHEDULER: 'off', NODE_ENV: 'test', RBAC_GUARD: 'enforce' }),
  stdio: ['ignore', 'pipe', 'pipe']
});
let log = '';
srv.stdout.on('data', d => { log += d; });
srv.stderr.on('data', d => { log += d; });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const clone = o => JSON.parse(JSON.stringify(o));
async function waitUp() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(BASE + '/healthz'); if (r.ok) return; } catch (e) {}
    await sleep(100);
  }
  throw new Error('server did not start:\n' + log);
}
async function login(u) {
  const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ u, p: '1234' }) });
  if (r.status !== 200) throw new Error('login ' + u + ' -> ' + r.status);
  const j = await r.json();
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  if (j.mustChange) {
    const pw = await fetch(BASE + '/api/password', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie, 'X-CSRF-Token': j.csrf },
      body: JSON.stringify({ current: '1234', next: 'Test#pass-' + u }) });
    if (pw.status !== 200) throw new Error('password change ' + u + ' -> ' + pw.status);
  }
  return { cookie, csrf: j.csrf };
}
async function getState(s) {
  return (await fetch(BASE + '/api/state', { headers: { cookie: s.cookie } })).json();
}
async function post(s, body) {
  const r = await fetch(BASE + '/api/state', { method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: s.cookie, 'x-csrf-token': s.csrf }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

/* عميل المتصفح المحاكى للفني */
async function makeClient(tech) {
  const st = await getState(tech);
  const db = clone(st.data);
  const AUTH = { ver: st.ver, csrf: tech.csrf, usersRaw: clone(st.data.users) };
  const SAVE = { dirt: false, inflight: null, retry: 0, timer: null, base: null, usersIntent: false };
  const c = { db, AUTH, SAVE, posts: [], conflicts: 0, hook: null, lastVer: null };
  const api = async (p, opts) => {
    opts = opts || {};
    const method = opts.method || 'GET';
    if (p === '/state' && method === 'GET' && c.hook) { const h = c.hook; c.hook = null; await h(); }
    if (method === 'POST') c.posts.push(JSON.parse(opts.body));
    const r = await fetch(BASE + '/api' + p, { method, body: opts.body,
      headers: { 'Content-Type': 'application/json', cookie: tech.cookie, 'x-csrf-token': tech.csrf } });
    return r;
  };
  const store = {};
  const fns = factory(db, AUTH, SAVE, [50, 100], () => false, () => false, async s => s, () => {},
    () => {}, s => s, () => {}, () => {}, () => {}, () => {}, async () => { c.conflicts++; },
    { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    setTimeout, clearTimeout, api);
  Object.assign(c, fns);
  c.setSaveBase(st.data, st.ver);
  return c;
}
async function settle(c) {
  for (let i = 0; i < 60; i++) {
    while (c.SAVE.inflight) await c.SAVE.inflight;
    if (!c.SAVE.timer || !c.SAVE.retry) { await sleep(30); if (!c.SAVE.inflight) return; } else await sleep(30);
  }
}
async function save(c) { c.SAVE.dirt = true; await c.queueSave(); await settle(c); }

(async () => {
  try {
    await waitUp();
    const admin = await login('admin');
    const tech = await login('sami');

    /* التأكد من وجود عقد */
    let st = await getState(admin);
    if (!st.data.contracts || !st.data.contracts.length) {
      const r = await post(admin, { baseVer: st.ver, patch: { coll: { contracts: { key: 'id', head: ['CT-SB'], up: [{ id: 'CT-SB', vendor: 'seed' }] } } } });
      if (r.status !== 200) throw new Error('could not seed a contract: ' + r.status);
    }

    st = await getState(admin);
    if (!st.data.wos || st.data.wos.length < 2) {
      const up = ['WO-SB-S1', 'WO-SB-S2'].map(no => ({ no, title: 'seed', status: 'open', compoundId: (st.data.compounds[0] || {}).id }));
      const r = await post(admin, { baseVer: st.ver, patch: { coll: { wos: { key: 'no', head: up.map(w => w.no), up } } } });
      if (r.status !== 200) throw new Error('could not seed work orders: ' + r.status);
    }

    /* ===== 1: المفاتيح المستبعدة تُعاد ===== */
    {
      const c = await makeClient(tech);
      c.db.contracts[0].qaProbe = 'tech-edit';
      c.db.wos[0].title = 'WO edited by tech ' + Date.now();
      const woTitle = c.db.wos[0].title, woNo = c.db.wos[0].no;
      c.hook = async () => { c.SAVE.dirt = true; };   /* المستخدم ما زال يكتب عند وصول rbacResync لفحص dirt */
      await save(c);
      const second = c.posts[1];
      ok('1a: first save sent (contracts + wo)', c.posts.length >= 1 && c.posts[0].patch && c.posts[0].patch.coll && c.posts[0].patch.coll.wos, c.posts[0]);
      const sentContracts = second && ((second.patch && second.patch.set && second.patch.set.contracts) || (second.patch && second.patch.coll && second.patch.coll.contracts) || (second.data && second.data.contracts));
      ok('1b: dropped contracts re-sent in the next save', !!sentContracts, { posts: c.posts.length, second });
      /* مرحلة التوقف عن الكتابة */
      await save(c);
      await save(c);
      const srvState = await getState(admin);
      ok('1c: client contracts equal server contracts after the user pauses',
        JSON.stringify(c.db.contracts) === JSON.stringify(srvState.data.contracts), { local: c.db.contracts[0], server: srvState.data.contracts[0] });
      const w = srvState.data.wos.find(x => x.no === woNo);
      ok('1d: work order change persisted on the server', !!w && w.title === woTitle, w);
      ok('1e: tech contract edit did not reach the server', !JSON.stringify(srvState.data.contracts).includes('tech-edit'));
    }

    /* ===== 2: حفظ مستخدم آخر بين 200 و GET ===== */
    {
      const c = await makeClient(tech);
      c.db.contracts[0].qaProbe2 = 'tech-edit-2';
      c.db.wos[0].priority = 'qa-' + Date.now();
      const uniq = 'WO-SB-' + Date.now();
      let adminVer = null;
      c.hook = async () => {
        const s = await getState(admin);
        const r = await post(admin, { baseVer: s.ver, patch: { coll: { wos: { key: 'no', head: [uniq], up: [{ no: uniq, title: 'by admin', status: 'open', compoundId: (s.data.compounds[0] || {}).id }] } } } });
        if (r.status !== 200) throw new Error('admin save failed ' + r.status);
        adminVer = r.body.ver;
      };
      /* نلتقط ver الذي أعاده حفظنا */
      const origFetch = c.api;
      let ourVer = null;
      const verBefore = c.AUTH.ver;
      await save(c);
      const nowSrv = await getState(admin);
      ok('2a: other user\'s save happened between our 200 and the GET', adminVer !== null && adminVer > verBefore, { adminVer, verBefore });
      /* ver الذي أرجعه حفظنا = نسخة الخادم قبل حفظ المدير */
      ourVer = adminVer - 1;
      ok('2b: AUTH.ver stays at the version our own save returned', c.AUTH.ver === ourVer, { auth: c.AUTH.ver, ours: ourVer, adminVer });
      ok('2c: SAVE.base not moved to the newer version', !c.SAVE.base || c.SAVE.base.ver === ourVer, c.SAVE.base && c.SAVE.base.ver);
      const k0 = c.conflicts;
      const other = c.db.wos.find(w => w.no !== uniq && w.no !== c.db.wos[0].no) || c.db.wos[0];
      other.title = 'second edit ' + Date.now();
      await save(c);
      ok('2d: next save got 409 (resolveConflict called)', c.conflicts > k0, { before: k0, after: c.conflicts });
      const fin = await getState(admin);
      ok('2e: other user\'s work order still on the server', fin.data.wos.some(w => w.no === uniq), fin.data.wos.length);
      void origFetch; void nowSrv;
    }
  } catch (e) {
    fail++; console.log('FAIL exception', e.stack || e.message);
  } finally {
    srv.kill();
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {} }, 300);
    console.log(fail ? `\n${fail} failing` : '\nall passed');
    process.exitCode = fail ? 1 : 0;
  }
})();
