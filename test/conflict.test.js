/* تعارض الحفظ (409): دمج تعديلات المتصفح مع نسخة الخادم الأحدث.
   يشغّل الكود الحقيقي من public/index.html (snapState .. resolveConflict) ضد خادم وهمي في الذاكرة.
   الأساس: لا يضيع سجل ولا تعديل من أي طرف، وما لم يغيّره المستخدم يبقى كما على الخادم. */
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const a = html.indexOf('const SAVE_REC_KEYS='), b = html.indexOf('function sessionExpired()', a);
if (a < 0 || b < 0) throw new Error('save code not found in public/index.html');
const make = new Function('db0', 'AUTH', 'SAVE', 'SAVE_RETRY_MS', 'isAdmin', 'mustChangeNow', 'hashLocalPw', 'setSaveState', 'toast', 'lb', 'saveLocalCopy', 'paintTab', 'render',
  'sessionExpired', 'sessionStorage', 'migrate', 'api', 'let db=db0,me=null;' + html.slice(a, b) + '\nreturn {setSaveBase, queueSave, get db(){return db;}};');
const clone = o => JSON.parse(JSON.stringify(o));
let n = 0;
const wo = (no, o) => Object.assign({ no, title: 'أمر ' + no, compoundId: 'C1', status: 'open', createdAt: 1000 + n++, photos: [], techNotes: [] }, o);
/* server: النسخة المخزّنة؛ other(data): ما فعله مستخدم آخر قبل وصول حفظنا؛ mine(db): تعديلنا */
async function run(start, mine, other) {
  const srv = { ver: 1, data: clone(start) }, toasts = [], AUTH = { ver: 1, usersRaw: clone(start.users || []) }, SAVE = { dirt: false, inflight: null, retry: 0, timer: 0 };
  let conflicts = 0;
  const api = async (p, o) => {
    if (!o || !o.method) return { ok: true, status: 200, json: async () => clone({ data: srv.data, ver: srv.ver }) };
    const body = JSON.parse(o.body);
    if (body.baseVer !== srv.ver) { conflicts++; return { ok: false, status: 409, json: async () => ({ ver: srv.ver }) }; }
    srv.data = body.data || applyPatch(srv.data, body.patch); srv.ver++;
    return { ok: true, status: 200, json: async () => ({ ok: true, ver: srv.ver }) };
  };
  const c = make(clone(start), AUTH, SAVE, [1], () => true, () => false, async x => x, () => {}, (t, k) => toasts.push([k, t]), s => s.split('||')[0], () => {}, () => {}, () => {}, () => {}, { getItem: () => null, setItem() {} }, d => d, api);
  c.setSaveBase(clone(start), 1);
  mine(c.db);
  if (other) { other(srv.data); srv.ver++; }
  SAVE.dirt = true;
  await c.queueSave();
  for (let i = 0; i < 50 && (SAVE.inflight || SAVE.dirt); i++) { await SAVE.inflight; await new Promise(r => setTimeout(r, 2)); }
  assert.equal(conflicts, other ? 1 : 0, 'conflict count');
  assert.deepEqual(clone(c.db), srv.data, 'the page and the server hold the same data after the merge');
  return { d: srv.data, toasts };
}
/* تطبيق الفروق كما في الخادم (server.js applyStatePatch) */
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const s0 = src.indexOf('const PATCH_BAD_KEYS'), s1 = src.indexOf('/* ---- حفظ الحالة', s0);
const applyPatch = new Function(src.slice(s0, s1) + '\nreturn applyStatePatch;')();

const base = () => ({ seq: 3, users: [], notifKeys: { a: { at: 1, resolved: false } }, inv: [{ id: 'I1', name: 'محبس', qty: 9 }], moves: [{ date: '2026-12-01', item: 'محبس', qty: 1, ref: 'WO-3' }],
  audit: [], wos: [wo('WO-3'), wo('WO-2', { updatedAt: 5 }), wo('WO-1')] });
const nos = d => d.wos.map(w => w.no).sort().join();
const get = (d, no) => d.wos.find(w => w.no === no);
const t = async (name, fn) => { await fn(); console.log('ok  ', name); };

(async () => {
  await t('no conflict: saved as is', async () => {
    const { d } = await run(base(), db => { get(db, 'WO-1').status = 'wait'; });
    assert.equal(get(d, 'WO-1').status, 'wait'); assert.equal(nos(d), 'WO-1,WO-2,WO-3');
  });
  await t('a tenant report arriving during a save deletes nothing', async () => {
    /* بلاغ البوابة يحمل id وأوامر الموقع لا تحمله */
    const { d } = await run(base(), db => { get(db, 'WO-1').status = 'wait'; }, s => { s.seq = 4; s.wos.unshift(wo('WO-4', { id: 'Wabc', source: 'portal' })); });
    assert.equal(nos(d), 'WO-1,WO-2,WO-3,WO-4'); assert.equal(get(d, 'WO-1').status, 'wait'); assert.equal(d.wos[0].no, 'WO-4'); assert.equal(d.seq, 4);
  });
  await t('both sides create an order with the same number: both survive', async () => {
    const { d, toasts } = await run(base(), db => {
      db.seq = 4; db.wos.unshift(wo('WO-2026-0004', { title: 'من الموقع' })); get(db, 'WO-1').followUpNo = 'WO-2026-0004'; db.moves.unshift({ date: '2026-12-02', item: 'محبس', qty: 1, ref: 'WO-2026-0004' });
    }, s => { s.seq = 4; s.wos.unshift(wo('WO-2026-0004', { id: 'Wx', title: 'من الساكن', source: 'portal' })); });
    assert.equal(get(d, 'WO-2026-0004').title, 'من الساكن'); assert.equal(get(d, 'WO-2026-0005').title, 'من الموقع'); assert.equal(d.seq, 5);
    assert.equal(get(d, 'WO-1').followUpNo, 'WO-2026-0005', 'links follow the new number'); assert.equal(d.moves[0].ref, 'WO-2026-0005');
    assert.ok(toasts.some(x => /WO-2026-0005/.test(x[1])), 'the person is told the new number');
  });
  await t('our own save that did reach the server is not duplicated', async () => {
    const mine = wo('WO-2026-0004', { title: 'واحد' });
    const { d } = await run(base(), db => { db.seq = 4; db.wos.unshift(clone(mine)); }, s => { s.seq = 4; s.wos.unshift(clone(mine)); });
    assert.equal(d.wos.length, 4); assert.equal(d.seq, 4);
  });
  await t('what the technician changed on the phone is kept', async () => {
    const { d } = await run(base(), db => { get(db, 'WO-1').priority = 'urgent'; db.wos[0].title = 'عنوان معدّل'; }, s => {
      Object.assign(get(s, 'WO-2'), { status: 'closed', closeNotes: 'تم', updatedAt: 9 });
      get(s, 'WO-1').photos.push({ id: 'P1' }); get(s, 'WO-1').status = 'inprog'; });
    assert.equal(get(d, 'WO-2').status, 'closed'); assert.equal(get(d, 'WO-2').closeNotes, 'تم');
    assert.equal(get(d, 'WO-1').status, 'inprog'); assert.equal(get(d, 'WO-1').photos.length, 1); assert.equal(get(d, 'WO-1').priority, 'urgent'); assert.equal(get(d, 'WO-3').title, 'عنوان معدّل');
  });
  await t('lists inside one order are joined, not replaced', async () => {
    const { d } = await run(base(), db => { get(db, 'WO-1').techNotes.push({ text: 'من المهندس' }); get(db, 'WO-1').photos.push({ id: 'P2' }); }, s => { get(s, 'WO-1').techNotes.push({ text: 'من الفني' }); get(s, 'WO-1').photos.push({ id: 'P1' }); });
    assert.deepEqual(get(d, 'WO-1').techNotes.map(x => x.text).sort(), ['من الفني', 'من المهندس'].sort()); assert.deepEqual(get(d, 'WO-1').photos.map(x => x.id).sort(), ['P1', 'P2']);
  });
  await t('deleted stays deleted, on either side', async () => {
    const { d } = await run(base(), db => { db.wos = db.wos.filter(w => w.no !== 'WO-3'); db.wos[0].status = 'wait'; }, s => { s.wos = s.wos.filter(w => w.no !== 'WO-1'); });
    assert.equal(nos(d), 'WO-2'); assert.equal(get(d, 'WO-2').status, 'wait');
  });
  await t('stock movements without ids and flags are joined', async () => {
    const { d } = await run(base(), db => { db.moves.unshift({ item: 'أ', qty: 2 }); db.notifKeys.b = { at: 2 }; }, s => { s.moves.unshift({ item: 'ب', qty: 3 }); s.notifKeys.a.resolved = true; s.notifKeys.c = { at: 3 }; });
    assert.equal(d.moves.length, 3); assert.deepEqual(Object.keys(d.notifKeys).sort(), ['a', 'b', 'c']); assert.equal(d.notifKeys.a.resolved, true);
  });
  await t('stock taken on both sides adds up', async () => {
    const { d } = await run(base(), db => { db.inv[0].qty -= 2; }, s => { s.inv[0].qty -= 3; });
    assert.equal(d.inv[0].qty, 4);
  });
  console.log('\nALL PASS');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
