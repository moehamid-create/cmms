/* اختبار تكاملي: بوابة المستأجرين — ربط البلاغ بالفيلا من القائمة أو النص */
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const PORT = 6100 + Math.floor(Math.random() * 300), BASE = 'http://127.0.0.1:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cmms-portal-'));
let fail = 0, log = '';
function ok(name, cond, extra) { if (cond) console.log('ok  ', name); else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); } }
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: DATA, DATABASE_URL: process.env.TEST_DATABASE_URL || '', PM_SCHEDULER: 'off', NODE_ENV: 'test',
    SESSION_SECRET: 'test-secret-0123456789abcdef0123456789abcdef' }), stdio: ['ignore', 'pipe', 'pipe'] });
srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
async function api(s, method, url, body) {
  const h = { 'Content-Type': 'application/json' };
  if (s) { h.cookie = s.cookie; h['x-csrf-token'] = s.csrf; }
  const r = await fetch(BASE + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
(async () => {
  try {
    for (let i = 0; ; i++) { try { if ((await fetch(BASE + '/healthz')).ok) break; } catch (e) {} if (i > 100) throw new Error('no server:\n' + log); await new Promise(r => setTimeout(r, 100)); }
    const l = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ u: 'admin', p: '1234' }) });
    const s = { cookie: l.headers.get('set-cookie').split(';')[0], csrf: (await l.json()).csrf };
    await api(s, 'POST', '/api/password', { current: '1234', next: 'Test#pass-admin' });
    let st = (await api(s, 'GET', '/api/state')).body, d = st.data;
    const cid = d.compounds[0].id;
    d.compounds.push({ id: 'C-OTHER', name: 'other' });
    d.buildings = [{ id: 'B1', name: 'فيلا 1', type: 'villa', floors: 1, compoundId: cid }, { id: 'B2', name: 'فيلا 2', type: 'villa', floors: 1, compoundId: cid }, { id: 'B7', name: 'فيلا 7', type: 'villa', floors: 1, compoundId: cid }, { id: 'BX', name: 'سري', type: 'villa', floors: 1, compoundId: 'C-OTHER' }];
    d.units = [{ id: 'U7A', code: 'شقة 1', buildingId: 'B7' }, { id: 'U7B', code: 'شقة 2', buildingId: 'B7' }, { id: 'U2', code: 'V-2', buildingId: 'B2', tenantId: 'T1' }];
    d.tenants = [{ id: 'T1', name: 'مستأجر سري', phone: '0500000001', unitId: 'U2' }];
    const sv = await api(s, 'POST', '/api/state', { data: d, baseVer: st.ver }); ok('seed saved', sv.status === 200, sv);
    const pl = await api(null, 'GET', '/api/public/places?c=' + encodeURIComponent(cid));
    ok('list shows villas and units in order', JSON.stringify(pl.body.map(x => x.label)) === JSON.stringify(['فيلا 1', 'فيلا 2', 'فيلا 7 — شقة 1', 'فيلا 7 — شقة 2']), pl.body);
    ok('list carries only id and label', pl.body.every(x => Object.keys(x).join() === 'id,label') && !/سري|0500000001/.test(JSON.stringify(pl.body)), pl.body);
    ok('unknown compound gives an empty list', JSON.stringify((await api(null, 'GET', '/api/public/places?c=nope')).body) === '[]');
    const send = extra => api(null, 'POST', '/api/public/requests', Object.assign({ compoundId: cid, name: 'Sara', phone: '0555555555', title: 'Leak', details: 'x' }, extra));
    const check = async (name, extra, want) => { const r = await send(extra), w = ((await api(s, 'GET', '/api/state')).body.data.wos || []).find(x => x.no === r.body.no) || {}; const got = [w.buildingId, w.unitId, w.bname, w.unitCode].join('|'); ok(name, got === want, { got, r: r.body }); };
    await check('picked villa', { placeId: 'b:B2' }, 'B2|U2|فيلا 2|V-2');
    await check('picked unit', { placeId: 'u:U7B' }, 'B7|U7B|فيلا 7|شقة 2');
    await check('typed text is matched', { unitCode: 'فيلا ١' }, 'B1||فيلا 1|');
    await check('typed number is matched', { unitCode: '07' }, 'B7||فيلا 7|');
    await check('ambiguous number is not guessed', { unitCode: '2' }, '|||2');
    await check('unknown text is kept for review', { unitCode: 'فيلا 88' }, '|||فيلا 88');
    await check('another compound cannot be picked', { placeId: 'b:BX', unitCode: 'zz' }, '|||zz');
    /* نوع البلاغ يحدد الفريق الذي يستلمه */
    st = (await api(s, 'GET', '/api/state')).body; d = st.data;
    const plumb = d.teams.find(t => t.code === 'TM-PLUMB'), lead = d.users.find(u => u.id === (plumb.leaderId || plumb.memberIds[0]));
    if (!(lead.cmpIds || []).includes(cid)) { lead.cmpIds = [...(lead.cmpIds || []), cid]; await api(s, 'POST', '/api/state', { data: d, baseVer: st.ver }); }
    const team = async cat => { const r = await send({ cat }); return (((await api(s, 'GET', '/api/state')).body.data.wos || []).find(x => x.no === r.body.no) || {}).teamName; };
    const got = [await team('سباكة'), await team('')];
    ok('a plumbing report goes to the plumbing team, a general one waits for the engineer', got[0] === plumb.name && got[1] === '', got);
  } catch (e) { fail++; console.log('FAIL exception', e.stack || e.message); }
  srv.once('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {} console.log(fail ? fail + ' failing' : 'all passed'); process.exit(fail ? 1 : 0); });
  srv.kill();
})();
