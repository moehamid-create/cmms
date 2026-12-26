/* تجربة التطبيق كاملاً على جهاز أندرويد افتراضي، مع صورة لكل خطوة: node android/test/device.js <مجلد الصور>
   نسخة emu تفتح خادماً محلياً ببيانات تجريبية. وإن وُجد public/amlaki.apk يُثبَّت أيضاً ويُفتح على الموقع الحقيقي.
   LIVE=1 : يجب أن يفتح الموقّع بلا شريط عنوان (بعد نشر /app و assetlinks.json) */
'use strict';
const { spawn, spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const out = process.argv[2] || 'shots', ROOT = path.join(__dirname, '../..'), PORT = +process.env.EMU_PORT || 3922, SITE = 'http://127.0.0.1:' + PORT, HERE = 'http://localhost:' + PORT;
const EMU = 'com.amlaki.maintenance.emu', APP = 'com.amlaki.maintenance', ACT = '/com.google.androidbrowserhelper.trusted.LauncherActivity', CHROME = 'com.android.chrome';
fs.mkdirSync(out, { recursive: true });
const log = []; let fail = 0, n = 0;
const say = (...a) => { const t = a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(t); log.push(t); };
const ok = (name, c, x) => { say(c ? 'ok  ' : 'FAIL', name, c || x === undefined ? '' : x); if (!c) fail++; return !!c; };
const note = (name, c, x) => say(c ? 'ok  ' : 'note', name, c || x === undefined ? '' : x);   /* يعتمد على خدمات Google في الجهاز الافتراضي: يُسجَّل ولا يُسقط التجربة */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => { const r = spawnSync('adb', a, { encoding: 'utf8', timeout: 90000, maxBuffer: 1 << 27 }); return (r.stdout || '') + (r.stderr || ''); }, sh = c => adb('shell', c);
const pic = name => { const r = spawnSync('adb', ['exec-out', 'screencap', '-p'], { timeout: 30000, maxBuffer: 1 << 28 }); fs.writeFileSync(path.join(out, String(++n).padStart(2, '0') + '-' + name + '.png'), r.stdout || ''); };
const until = async (f, ms = 15000, every = 400) => { for (const t = Date.now(); Date.now() - t < ms;) { try { const v = await f(); if (v) return v; } catch (e) {} await sleep(every); } return null; };
/* ما على الشاشة كما يراه نظام أندرويد نفسه */
function ui() {
  let x = ''; for (let i = 0; i < 4 && !x.includes('<hierarchy'); i++) { sh('uiautomator dump /sdcard/ui.xml'); x = adb('exec-out', 'cat', '/sdcard/ui.xml'); }
  return [...x.matchAll(/<node [^>]*>/g)].map(m => { const g = k => (new RegExp(' ' + k + '="([^"]*)"').exec(m[0]) || [])[1] || '', b = (/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(g('bounds')) || []).slice(1).map(Number); return { id: g('resource-id'), text: g('text') || g('content-desc'), pkg: g('package'), cls: g('class'), x: (b[0] + b[2]) >> 1, y: (b[1] + b[3]) >> 1, top: b[1], bottom: b[3] }; });
}
const tap = v => { if (v) sh(`input tap ${v.x} ${v.y}`); return !!v; }, bar = l => l.filter(v => /url_bar|title_url|custom_tabs_toolbar|toolbar_container|close_button/.test(v.id)).map(v => v.id.split('/').pop() + '=' + v.text);
const resumed = () => (/(?:topResumedActivity|mResumedActivity)[^\n]*/.exec(sh('dumpsys activity activities')) || [''])[0].trim();
const notes = pkg => sh('dumpsys notification --noredact').split(/\n(?=\s*NotificationRecord\()/).filter(b => b.includes('pkg=' + pkg)).map(b => (/android\.title=\w+ \(([^\n]*)\)/.exec(b) || [])[1]).filter(Boolean);
const start = (pkg, extra) => sh(`am start -W -n ${pkg}${ACT} ${extra || ''}`).match(/Status: \w+|TotalTime: \d+|Error[^\n]*/g);

/* الصفحة داخل Chrome، بنفس منفذ أدوات المطور */
async function page(re, ms = 40000) {
  adb('forward', 'tcp:9333', 'localabstract:chrome_devtools_remote');
  const t = await until(async () => (await (await fetch('http://127.0.0.1:9333/json')).json()).find(p => p.type === 'page' && re.test(p.url)), ms); if (!t) return null;
  const ws = new WebSocket(t.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, 'ws://127.0.0.1:9333')), wait = new Map(), errs = []; let id = 0;
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('devtools')); });
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const w = wait.get(d.id); wait.delete(d.id); if (w) w(d); } else if (d.method === 'Runtime.exceptionThrown') errs.push(((d.params.exceptionDetails.exception || {}).description || d.params.exceptionDetails.text).slice(0, 300)); };
  const send = (method, params) => new Promise(r => { const k = ++id; wait.set(k, r); setTimeout(() => { if (wait.delete(k)) r({}); }, 20000); ws.send(JSON.stringify({ id: k, method, params })); });
  await send('Runtime.enable');
  const ev = async c => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${c}})()`, awaitPromise: true, returnByValue: true, userGesture: true }), x = r.result || {}; if (x.exceptionDetails) throw new Error((x.exceptionDetails.exception || {}).description || x.exceptionDetails.text); return x.result && x.result.value; };
  return { ev, errs, url: t.url, close: () => ws.close(), text: () => ev('return document.body.innerText'), until: (c, ms) => until(() => ev(`return !!(${c})`), ms) };
}

/* الخادم المحلي وحسابان */
let srv; const PW = 'Emu#pass-1234';
function server() {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: DATA, DATABASE_URL: '', PM_SCHEDULER: 'off', NODE_ENV: 'test', SESSION_SECRET: 'emulator-only-secret-0123456789abcdef0123456789' }) });
  const keep = d => fs.appendFileSync(path.join(out, 'server.log'), d); srv.stdout.on('data', keep); srv.stderr.on('data', keep);
}
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'emu-'));
async function call(s, method, url, body) {
  const r = await fetch(SITE + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, !s.web && { 'X-App': '1' }, s.cookie && { cookie: s.cookie }, s.csrf && { 'x-csrf-token': s.csrf }), body: body && JSON.stringify(body) });
  const c = (r.headers.getSetCookie() || []).map(x => x.split(';')[0]).filter(x => !x.endsWith('=')); if (c.length) s.cookie = c.join('; '); const j = await r.json(); if (j.csrf) s.csrf = j.csrf; if (!r.ok) throw new Error(url + ' ' + r.status + ' ' + JSON.stringify(j)); return j;
}
async function user(u, web) { const s = { web }; await call(s, 'POST', '/api/login', { u, p: '1234' }); await call(s, 'POST', '/api/password', { current: '1234', next: PW }); return s; }
/* خادم جديد فيه مجمع واحد وفلل، والمستخدمون غير مربوطين به بعد */
async function fill() {
  const a = await user('admin', true), { data: d, ver } = await call(a, 'GET', '/api/state'), cid = d.compounds[0].id, sami = d.users.find(u => u.u === 'sami'), day = x => new Date(Date.now() + x * 864e5).toISOString().slice(0, 10);
  d.users.forEach(u => { if (u.role !== 'admin') u.cmpIds = [cid]; });
  [['انقطاع الكهرباء عن الملحق', 'فيلا 21', 'urgent', -1], ['سخان الماء لا يعمل', 'فيلا 8', 'high', 0], ['صوت من مروحة المطبخ', 'فيلا 33', 'normal', 3]].forEach(([title, b, priority, x], i) => d.wos.unshift({ id: 'Wemu' + i, no: 'WO-T-000' + (i + 1), title, desc: '', status: 'open', priority, type: 'fault', compoundId: cid, buildingId: (d.buildings.find(y => y.name === b) || {}).id || '', bname: b, assigneeId: sami.id, assigneeName: sami.name, teamId: '', dueDate: day(x), createdAt: Date.now() - 36e5 * (i + 2), photos: [], parts: [], checklist: [] }));
  await call(a, 'POST', '/api/state', { baseVer: ver, data: d });
}
let seq = 0; const order = (e, snap, title) => call(e, 'POST', '/api/tech/act', { act: 'new', cid: 'emu-' + Date.now() + '-' + (++seq), compoundId: snap.compounds[0].id, placeId: 'b:' + snap.buildings.find(b => b.compoundId === snap.compounds[0].id).id, title, priority: 'urgent', assign: { kind: 'u', id: snap.users.find(u => u.role === 'tech' && /سامي/.test(u.name)).id } });

(async () => {
  server(); await until(async () => (await fetch(SITE + '/healthz')).ok, 30000);
  await fill(); const eng = await user('eng'); await user('sami'); const snap = await call(eng, 'GET', '/api/tech/sync'), first = (await order(eng, snap, 'تسريب تحت المغسلة')).wo.no;
  adb('wait-for-device'); adb('root'); await sleep(2500); adb('wait-for-device'); adb('reverse', 'tcp:' + PORT, 'tcp:' + PORT);
  const f = path.join(os.tmpdir(), 'chrome-command-line'); fs.writeFileSync(f, `chrome --disable-fre --no-first-run --no-default-browser-check --remote-allow-origins=* --disable-digital-asset-link-verification-for-url=${HERE}\n`);
  adb('push', f, '/data/local/tmp/chrome-command-line'); sh('chmod 644 /data/local/tmp/chrome-command-line; am set-debug-app --persistent ' + CHROME + '; settings put secure show_ime_with_hard_keyboard 1; am force-stop ' + CHROME);
  say('android', sh('getprop ro.build.version.release').trim(), 'chrome', (/versionName=(\S+)/.exec(sh('dumpsys package ' + CHROME)) || [])[1] || 'missing', sh('wm size').trim());

  /* 1. التثبيت والفتح */
  ok('test build installs', /Success/.test(adb('install', '-r', '-t', path.join(ROOT, 'out/amlaki-emu.apk'))));
  say('start', start(EMU)); for (let i = 0; i < 3; i++) { pic('opening'); await sleep(300); }
  let p = await page(/\/app/); if (!ok('the app opens the site', !!p, resumed())) throw new Error('no page');
  ok('sign-in page is shown', await p.until(`document.querySelector('form[data-form=login]')`, 20000)); await sleep(1500); pic('sign-in');
  let l = ui(); ok('full screen, no address bar', !bar(l).length, bar(l)); ok('it runs as an app', await p.ev(`return matchMedia('(display-mode:standalone)').matches`)); say('page', await p.ev(`return {w:innerWidth,h:innerHeight,screen:screen.height,dpr:devicePixelRatio,ref:document.referrer,lang:navigator.language}`), resumed());
  const got = l.find(v => /^(got it|ok|حسنًا|حسناً|موافق)$/i.test(v.text)); if (got) { say('chrome message:', l.filter(v => v.pkg === CHROME && v.text && v.cls === 'android.widget.TextView').map(v => v.text).slice(-3)); tap(got); }

  /* 2. الدخول */
  await p.ev(`const f=document.querySelector('form[data-form=login]');f.elements.u.value='sami';f.elements.p.value=${JSON.stringify(PW)};f.requestSubmit()`);
  ok('signed in, my work is listed', await p.until(`document.querySelector('#tabs a')&&document.querySelector('.rows .row')`, 20000), (await p.text()).slice(0, 300)); await sleep(1200); pic('home');

  /* 3. التنبيهات: الإذن باسم التطبيق، ثم تنبيه حقيقي عبر Google */
  if (note('the home page offers notifications', await p.until(`document.querySelector('[data-a=push]')`, 5000)), await p.ev(`return !!document.querySelector('[data-a=push]')`)) {
    p.ev(`document.querySelector('[data-a=push]').click()`).catch(() => {}); await sleep(3500); pic('ask'); l = ui();
    const yes = l.find(v => /permission_allow_button$/.test(v.id)); note('android asks in the name of the app', !!yes && l.some(v => /أملاكي|Amlaki/.test(v.text) && /permission/.test(v.id)), l.filter(v => v.text).map(v => v.text).slice(0, 8)); tap(yes);
    await until(async () => /التنبيهات|تعذّر|لم تُشغّل|شُغّلت|لا يوجد/.test(await p.ev(`return (document.querySelector('#toast.on')||{}).innerText||''`)), 45000, 200); const answer = await p.ev(`return document.querySelector('#toast').innerText`); say('answer:', answer); pic('notifications-on');
    if (/تعمل|are on/.test(answer)) {
    note('the test notification is under the app’s own name', await until(() => notes(EMU).length, 25000), { app: notes(EMU), chrome: notes(CHROME) });
    const w = (await order(eng, snap, 'المكيف يسرّب في غرفة النوم')).wo; const hit = await until(() => notes(EMU).concat(notes(CHROME)).find(t => /المكيف|عاجل|أمر/.test(t)), 25000); note('a new order arrives as a notification', !!hit, { app: notes(EMU), chrome: notes(CHROME) });
    sh('cmd statusbar expand-notifications'); await sleep(1800); pic('shade'); l = ui(); const line = l.find(v => /المكيف يسر/.test(v.text));
    if (line) { tap(line); await sleep(3000); note('pressing it opens that order', await p.until(`decodeURIComponent(location.hash).includes(${JSON.stringify(w.no)})`, 8000), await p.ev('return location.hash')); pic('from-notification'); } else sh('cmd statusbar collapse');
    }
  }

  /* 4. رابط أمر من واتساب، وزر الرجوع */
  say('link', start(EMU, `-a android.intent.action.VIEW -d '${HERE}/app#${first}'`)); await sleep(2500);
  p = await page(/\/app/) || p; ok('a link opens its order', await p.until(`decodeURIComponent(location.hash).includes(${JSON.stringify(first)})&&/تسريب تحت المغسلة/.test(document.body.innerText)`, 15000), [p.url, await p.ev('return location.hash')]); pic('order');
  sh('input keyevent 4'); await sleep(1500); say('after back:', await p.ev('return location.hash').catch(() => '-'), resumed()); pic('after-back');

  /* 5. الكتابة بلوحة المفاتيح */
  say('new', start(EMU, `-a android.intent.action.VIEW -d '${HERE}/app#/new'`)); await sleep(2500); p = await page(/\/app/) || p; await p.until(`document.querySelector('#n-title')`, 10000); await p.ev(`document.querySelector('#n-title').scrollIntoView({block:'center'})`); await sleep(500);
  const box = await p.ev(`const r=document.querySelector('#n-title').getBoundingClientRect();return {x:(r.left+r.width/2)*devicePixelRatio,y:(r.top+r.height/2)*devicePixelRatio}`), web = ui().find(v => /webkit\.WebView|web\.ContentView/.test(v.cls) || /compositor_view_holder/.test(v.id)); sh(`input tap ${Math.round(box.x)} ${Math.round(box.y + (web ? web.top : 0))}`); await sleep(2500); sh('input text Leak'); await sleep(800); pic('keyboard');
  const kb = await p.ev(`const r=document.querySelector('#n-title').getBoundingClientRect(),b=document.querySelector('[data-a=submit]'),c=b&&b.getBoundingClientRect();return {typed:document.querySelector('#n-title').value,field:[Math.round(r.top),Math.round(r.bottom)],button:c&&[Math.round(c.top),Math.round(c.bottom)],visible:Math.round(visualViewport.height),inner:innerHeight}`); ok('typing works and the field stays visible above the keyboard', /leak/i.test(kb.typed) && kb.field[0] >= 0 && kb.field[1] <= kb.visible, kb); say('keyboard', kb); sh('input keyevent 111'); await sleep(600);
  await p.ev(`const b=[...document.querySelectorAll('.shot-add,[data-a=shoot],label')].find(x=>/تصوير|Take a photo/.test(x.innerText)&&x.getClientRects().length);if(b)b.click()`).catch(() => {}); await sleep(3500); pic('camera'); say('camera:', resumed()); l = ui(); const cam = l.find(v => /permission_allow(_foreground_only)?_button$/.test(v.id)); if (cam) { tap(cam); await sleep(4000); pic('camera-allowed'); say('camera:', resumed()); } sh('input keyevent 4'); await sleep(800);

  /* 6. المظهر الداكن، ثم الفتح والخادم متوقف */
  sh('cmd uimode night yes; am force-stop ' + CHROME); await sleep(800); srv.kill(); await sleep(800); say('start, dark, server off', start(EMU)); pic('opening-dark'); p = await page(/\/app/); ok('opens without a connection, with my orders', !!p && await p.until(`document.querySelector('.rows .row')`, 15000), p && (await p.text()).slice(0, 200)); await sleep(1500); pic('offline-dark'); sh('cmd uimode night no');
  if (p) ok('no errors in the page', !p.errs.length, p.errs);

  /* 7. الملف الموقّع نفسه، على الموقع الحقيقي */
  const apk = path.join(ROOT, 'public/amlaki.apk');
  if (fs.existsSync(apk)) {
    sh('logcat -b crash -c'); const r = adb('install', '-r', apk); ok('the signed file installs', /Success/.test(r), r.slice(0, 300)); sh('am force-stop ' + CHROME); say('start', start(APP)); await sleep(2500); pic('signed-opening');
    const q = await page(/onrender\.com/, 90000); ok('the signed app opens the live site', !!q, resumed()); await sleep(6000); pic('signed'); l = ui(); const b = bar(l); (process.env.LIVE ? ok : note)('live site: full screen, no address bar', !b.length, b);
    sh(`pm verify-app-links --re-verify ${APP}`); await sleep(8000); say(sh(`pm get-app-links ${APP}`).trim()); say(sh(`cmd shortcut get-shortcuts --flags 1 ${APP}`).slice(0, 600));
  }
  sh('input keyevent 3'); await sleep(1200); sh('input swipe 540 1900 540 500 250'); await sleep(2000); pic('icons');
  const crash = sh('logcat -b crash -d'); ok('nothing crashed', !/amlaki|FATAL EXCEPTION/.test(crash), crash.slice(0, 1500));
})().catch(e => { say('FAIL stopped:', e.stack); fail++; pic('stopped'); }).finally(() => {
  try { fs.writeFileSync(path.join(out, 'logcat.txt'), adb('logcat', '-d', '-v', 'time').split('\n').filter(x => /TWA|OriginVerif|DigitalAsset|amlaki|CustomTab|chromium|push|GCM/i.test(x)).slice(-1500).join('\n')); } catch (e) {}
  say(fail ? fail + ' FAILED' : 'ALL OK'); fs.writeFileSync(path.join(out, 'report.txt'), log.join('\n') + '\n'); try { srv.kill(); } catch (e) {} process.exit(fail ? 1 : 0);
});
