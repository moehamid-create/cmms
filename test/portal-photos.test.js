/* اختبار تكاملي: بوابة المستأجرين — صور البلاغ وخيار «عاجل» والتنبيه */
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
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
(async () => {
  try {
    for (let i = 0; ; i++) { try { if ((await fetch(BASE + '/healthz')).ok) break; } catch (e) {} if (i > 100) throw new Error('no server:\n' + log); await new Promise(r => setTimeout(r, 100)); }
    const l = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ u: 'admin', p: '1234' }) });
    const s = { cookie: l.headers.get('set-cookie').split(';')[0], csrf: (await l.json()).csrf };
    await api(s, 'POST', '/api/password', { current: '1234', next: 'Test#pass-admin' });
    const state = async () => (await api(s, 'GET', '/api/state')).body.data;
    const cid = (await state()).compounds[0].id;
    const base = { compoundId: cid, name: 'Sara', phone: '0555555555', unitCode: '12', title: 'Leak', details: 'x' };
    const send = extra => api(null, 'POST', '/api/public/requests', Object.assign({}, base, extra));
    const find = async no => { const d = await state(); return { d, w: d.wos.find(x => x.no === no) }; };

    let r = await send({});
    let { w } = await find(r.body.no);
    ok('old client: no photos, normal priority', r.status === 200 && w.priority === 'normal' && w.photos.length === 0, r);

    r = await send({ urgent: true, photos: [PNG, PNG] });
    let f = await find(r.body.no); w = f.w;
    ok('urgent with photos accepted', r.status === 200 && w.priority === 'urgent' && w.photos.length === 2, r);
    ok('photos use the "before" tag and file urls', w.photos.every(p => p.tag === 'before' && /^\/api\/files\/F[0-9a-f]+$/.test(p.d)), w.photos);
    ok('urgent is due within a day or so', (new Date(w.dueDate) - Date.now()) < 2 * 864e5, w.dueDate);
    const key = 'urg:' + cid + ':' + w.no;
    ok('one urgent notification under the shared key', f.d.notifs.filter(n => n.key === key).length === 1 && f.d.notifKeys[key] && f.d.notifKeys[key].resolved === false);
    const img = await fetch(BASE + w.photos[0].d, { headers: { cookie: s.cookie } });
    ok('staff can open the photo as png', img.status === 200 && /image\/png/.test(img.headers.get('content-type')), img.status);
    ok('photo is not public', (await fetch(BASE + w.photos[0].d)).status === 401);
    const p = await api(s, 'GET', '/api/pulse?since=0');
    ok('live check carries the priority', p.body.items.find(x => x.no === w.no).priority === 'urgent');

    r = await send({ urgent: 'yes' });
    ok('only true means urgent', (await find(r.body.no)).w.priority === 'normal');

    const count = (await state()).wos.length;
    const b64 = t => Buffer.from(t).toString('base64');
    const bad = {
      'svg refused': ['data:image/svg+xml;base64,' + b64('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>')],
      'html posing as png refused': ['data:image/png;base64,' + b64('<html><script>alert(1)</script></html>')],
      'client-supplied file url refused': [w.photos[0].d],
      'more than 4 refused': [PNG, PNG, PNG, PNG, PNG],
      'over 2 MB refused': ['data:image/png;base64,' + Buffer.concat([Buffer.from(PNG.split(',')[1], 'base64'), Buffer.alloc(2 * 1024 * 1024)]).toString('base64')],
      'not an array refused': 'x',
    };
    for (const k of Object.keys(bad)) { r = await send({ photos: bad[k] }); ok(k, r.status === 400 && r.body.error === 'BAD_PHOTO', r); }
    r = await send({ compoundId: 'nope', photos: [PNG] });
    ok('unknown compound refused', r.status === 400 && r.body.error === 'BAD_COMPOUND', r);
    ok('refused requests create no orders', (await state()).wos.length === count);
    r = await send({ details: 'x'.repeat(13 * 1024 * 1024) });
    ok('anonymous body over 12 MB refused', r.status === 413, r.status);
  } catch (e) { fail++; console.log('FAIL exception', e.stack || e.message); }
  srv.once('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {} console.log(fail ? fail + ' failing' : 'all passed'); process.exit(fail ? 1 : 0); });
  srv.kill();
})();
