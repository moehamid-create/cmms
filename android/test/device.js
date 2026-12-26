/* تجربة التطبيق كاملاً على جهاز أندرويد افتراضي، مع صورة لكل خطوة: node android/test/device.js <مجلد الصور>
   نسخة emu تفتح خادماً محلياً ببيانات تجريبية. وإن وُجد public/amlaki.apk يُثبَّت أيضاً ويُفتح على الموقع الحقيقي.
   LIVE=1 : ينتظر حتى ينشر الموقع ملف الربط، ثم يجب أن يفتح الموقّع بلا شريط عنوان
   LIGHT=1 : لأندرويد القديم: التثبيت والفتح بلا توقف فقط، لأن المتصفح في جهازه الافتراضي أقدم من أن يشغّل الصفحة */
'use strict';
const { spawn, spawnSync, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), https = require('https');
const out = process.argv[2] || 'shots', ROOT = path.join(__dirname, '../..'), PORT = +process.env.EMU_PORT || 3922, INNER = PORT + 1, SITE = 'http://127.0.0.1:' + INNER, HERE = 'https://localhost:' + PORT;
const LIVE_SITE = 'https://' + /site = '([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8'))[1], SIGNED = path.join(ROOT, 'public/amlaki.apk'), TEST_APK = path.join(ROOT, 'out/amlaki-emu.apk');
const EMU = 'com.amlaki.maintenance.emu', APP = 'com.amlaki.maintenance', LIB = '/com.google.androidbrowserhelper.trusted.', ACT = LIB + 'LauncherActivity', CHROME = 'com.android.chrome';
fs.mkdirSync(out, { recursive: true });
const log = []; let fail = 0, n = 0;
const say = (...a) => { const t = a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(t); log.push(t); };
const ok = (name, c, x) => { say(c ? 'ok  ' : 'FAIL', name, c || x === undefined ? '' : x); if (!c) fail++; return !!c; };
const note = (name, c, x) => say(c ? 'ok  ' : 'note', name, c || x === undefined ? '' : x);   /* يعتمد على خدمات Google في الجهاز الافتراضي: يُسجَّل ولا يُسقط التجربة */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => { const r = spawnSync('adb', a, { encoding: 'utf8', timeout: 90000, maxBuffer: 1 << 27 }); return (r.stdout || '') + (r.stderr || ''); }, sh = c => adb('shell', c);
const pic = name => { const r = spawnSync('adb', ['exec-out', 'screencap', '-p'], { timeout: 30000, maxBuffer: 1 << 28 }); fs.writeFileSync(path.join(out, String(++n).padStart(2, '0') + '-' + name + '.png'), r.stdout || ''); };
const until = async (f, ms = 15000, every = 400) => { for (const t = Date.now(); Date.now() - t < ms;) { try { const v = await f(); if (v) return v; } catch (e) {} await sleep(every); } return null; };
/* ما على الشاشة كما يراه نظام أندرويد نفسه. ورسالة «التطبيق لا يستجيب» لبرنامج آخر في الجهاز الافتراضي البطيء تُغلق أولاً */
function ui() {
  for (let i = 0; ; i++) {
    const l = look(), b = l.find(v => /\baerr_(wait|close|restart)$/.test(v.id)); if (!b || i > 3) return l;
    const t = (l.find(v => /alertTitle$/.test(v.id)) || {}).text || '?'; say('system message closed:', t); if (/أملاكي|Amlaki/.test(t)) ok('our app keeps responding', false, t); tap(b); sh('sleep 1');
  }
}
function look() {
  let x = ''; for (let i = 0; i < 4 && !x.includes('<hierarchy'); i++) { sh('uiautomator dump /sdcard/ui.xml'); x = adb('exec-out', 'cat', '/sdcard/ui.xml'); }
  return [...x.matchAll(/<node [^>]*>/g)].map(m => { const g = k => (new RegExp(' ' + k + '="([^"]*)"').exec(m[0]) || [])[1] || '', b = (/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(g('bounds')) || []).slice(1).map(Number); return { id: g('resource-id'), text: g('text') || g('content-desc'), pkg: g('package'), cls: g('class'), x: (b[0] + b[2]) >> 1, y: (b[1] + b[3]) >> 1, top: b[1], bottom: b[3] }; });
}
const tap = v => { if (v) sh(`input tap ${v.x} ${v.y}`); return !!v; }, bar = l => l.filter(v => /:id\/(url_bar|title_url\w*|custom_tabs_toolbar|toolbar_container|close_button)$/.test(v.id)).map(v => v.id.split('/').pop() + '=' + v.text);
const resumed = () => (/(?:topResumedActivity|mResumedActivity)[^\n]*/.exec(sh('dumpsys activity activities')) || [''])[0].trim();
const notes = pkg => sh('dumpsys notification --noredact').split(/\n(?=\s*NotificationRecord\()/).filter(b => b.includes('pkg=' + pkg)).map(b => (/android\.title=\w+ \(([^\n]*)\)/.exec(b) || [])[1]).filter(Boolean);
const start = (pkg, extra, act) => sh(`am start -W -n ${pkg}${act || ACT} ${extra || ''}`).match(/Status: \w+|TotalTime: \d+|Error[^\n]*/g);
const crashes = () => sh('logcat -b crash -d').split(/(?=^.*FATAL EXCEPTION|^.*\*\*\* \*\*\*)/m).filter(b => /Process: com\.(amlaki|android\.chrome)|>>> com\.(amlaki|android\.chrome)/.test(b)).join('\n');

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
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { PORT: String(INNER), HOST: '127.0.0.1', DATA_DIR: DATA, DATABASE_URL: '', PM_SCHEDULER: 'off', NODE_ENV: 'test', SESSION_SECRET: 'emulator-only-secret-0123456789abcdef0123456789' }) });
  const keep = d => fs.appendFileSync(path.join(out, 'server.log'), d); srv.stdout.on('data', keep); srv.stderr.on('data', keep);
}
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'emu-'));
/* المكتبة لا تقبل إلا روابط https، فنضع أمام الخادم واجهة https بشهادة مؤقتة يثق بها هذا الجهاز الافتراضي وحده */
let front; function secure() {
  const f = x => path.join(DATA, x), run = (...a) => execFileSync('openssl', a, { cwd: DATA, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  fs.writeFileSync(f('ca.cnf'), '[req]\ndistinguished_name=dn\nx509_extensions=ca\nprompt=no\n[dn]\nCN=device test\n[ca]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\nsubjectKeyIdentifier=hash\n');
  fs.writeFileSync(f('leaf.cnf'), '[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=localhost\n'); fs.writeFileSync(f('leaf.ext'), 'subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=critical,CA:FALSE\n');
  run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-config', 'ca.cnf', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '3');
  run('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-config', 'leaf.cnf', '-keyout', 'leaf.key', '-out', 'leaf.csr');
  run('x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '3', '-extfile', 'leaf.ext', '-out', 'leaf.crt');
  front = https.createServer({ key: fs.readFileSync(f('leaf.key')), cert: fs.readFileSync(f('leaf.crt'), 'utf8') + fs.readFileSync(f('ca.crt'), 'utf8') }, (q, r) => {
    const u = http.request({ host: '127.0.0.1', port: INNER, method: q.method, path: q.url, headers: Object.assign({}, q.headers, { 'x-forwarded-proto': 'https' }) }, x => { r.writeHead(x.statusCode, x.headers); x.pipe(r); });
    u.on('error', () => r.destroy()); q.pipe(u);
  }); front.listen(PORT, '127.0.0.1');
  return () => { const d = '/data/misc/user/0/cacerts-added', c = d + '/' + run('x509', '-in', 'ca.crt', '-noout', '-subject_hash_old').trim() + '.0'; sh('mkdir -p ' + d); adb('push', f('ca.crt'), c); sh(`chown -R system:system ${d}; chmod 755 ${d}; chmod 644 ${c}; restorecon -R ${d}`); };
}
async function call(s, method, url, body) {
  const r = await fetch(SITE + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, !s.web && { 'X-App': '1' }, s.cookie && { cookie: s.cookie }, s.csrf && { 'x-csrf-token': s.csrf }), body: body && JSON.stringify(body) });
  const c = (r.headers.getSetCookie() || []).map(x => x.split(';')[0]).filter(x => !x.endsWith('=')); if (c.length) s.cookie = c.join('; '); const j = await r.json(); if (j.csrf) s.csrf = j.csrf; if (!r.ok) throw new Error(url + ' ' + r.status + ' ' + JSON.stringify(j)); return j;
}
async function user(u, web) { const s = { web }; await call(s, 'POST', '/api/login', { u, p: '1234' }); await call(s, 'POST', '/api/password', { current: '1234', next: PW }); return s; }
/* خادم جديد فيه مجمع واحد وفلل: ثلاثة أوامر للفني */
async function fill() {
  const a = await user('admin', true), { data: d, ver } = await call(a, 'GET', '/api/state'), cid = d.compounds[0].id, sami = d.users.find(u => u.u === 'sami'), day = x => new Date(Date.now() + x * 864e5).toISOString().slice(0, 10);
  [['انقطاع الكهرباء عن الملحق', 'فيلا 21', 'urgent', -1], ['سخان الماء لا يعمل', 'فيلا 8', 'high', 0], ['صوت من مروحة المطبخ', 'فيلا 33', 'normal', 3]].forEach(([title, b, priority, x], i) => d.wos.unshift({ id: 'Wemu' + i, no: 'WO-T-000' + (i + 1), title, desc: '', status: 'open', priority, type: 'fault', compoundId: cid, buildingId: (d.buildings.find(y => y.name === b) || {}).id || '', bname: b, assigneeId: sami.id, assigneeName: sami.name, teamId: '', dueDate: day(x), createdAt: Date.now() - 36e5 * (i + 2), photos: [], parts: [], checklist: [] }));
  await call(a, 'POST', '/api/state', { baseVer: ver, data: d });
}
let seq = 0; const order = (e, snap, title) => call(e, 'POST', '/api/tech/act', { act: 'new', cid: 'emu-' + Date.now() + '-' + (++seq), compoundId: snap.compounds[0].id, placeId: 'b:' + snap.buildings.find(b => b.compoundId === snap.compounds[0].id).id, title, priority: 'urgent', assign: { kind: 'u', id: snap.users.find(u => u.role === 'tech' && /سامي/.test(u.name)).id } });

/* الفتح من الأيقونة ومن رابط ومن الاختصار */
async function light() {
  for (const [file, pkg, url] of [[TEST_APK, EMU, HERE], [SIGNED, APP, LIVE_SITE]].filter(x => fs.existsSync(x[0]))) {
    const r = adb('install', '-r', '-t', file), v = `-a android.intent.action.VIEW -d '${url}/app#`; ok(pkg + ' installs', /Success/.test(r), r.slice(0, 300));
    for (const [name, extra, act] of [['icon'], ['link', v + "WO-1'"], ['shortcut', '-f 0x10008000 ' + v + "/new'", LIB + 'ShortcutTrampolineActivity']]) {
      sh('input keyevent 3'); await sleep(1500); say('start', name, start(pkg, extra, act)); ok('it opens from the ' + name, await until(() => resumed().includes(CHROME), 60000, 1000), resumed()); await sleep(3000); pic(pkg.split('.')[3] ? 'test-' + name : 'signed-' + name);
      if (pkg === EMU && name === 'icon') { const p = await page(/\/app/, 30000); ok('a browser that is too old says what to do', p && await p.until(`document.querySelector('form[data-form=login]')||getComputedStyle(document.querySelector('.late')).visibility==='visible'`, 30000)); await sleep(800); pic('old-browser'); if (p) p.close(); }
    }
  }
  const c = crashes(); ok('nothing crashed', !c, c.slice(0, 3000));
}

(async () => {
  const trust = secure(); server(); await until(async () => (await fetch(SITE + '/healthz')).ok, 30000);
  await fill(); const eng = await user('eng'); await user('sami'); const snap = await call(eng, 'GET', '/api/tech/sync'), first = (await order(eng, snap, 'تسريب تحت المغسلة')).wo.no;
  adb('wait-for-device'); adb('root'); await sleep(2500); adb('wait-for-device'); adb('reverse', 'tcp:' + PORT, 'tcp:' + PORT); trust();
  const f = path.join(os.tmpdir(), 'chrome-command-line'); fs.writeFileSync(f, `chrome --disable-fre --no-first-run --no-default-browser-check --test-type --ignore-certificate-errors --remote-allow-origins=* --disable-digital-asset-link-verification-for-url=${HERE}\n`);
  adb('push', f, '/data/local/tmp/chrome-command-line'); sh('chmod 644 /data/local/tmp/chrome-command-line; am set-debug-app --persistent ' + CHROME + '; settings put secure show_ime_with_hard_keyboard 1; am force-stop ' + CHROME);
  sh('settings put global hide_error_dialogs 1; cmd uimode night yes; cmd uimode night no; am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS; logcat -b crash -c'); ui();   /* رسائل برامج الجهاز الافتراضي نفسه */
  say('android', sh('getprop ro.build.version.release').trim(), 'chrome', (/versionName=(\S+)/.exec(sh('dumpsys package ' + CHROME)) || [])[1] || 'missing', sh('wm size').trim());

  if (process.env.LIGHT) return light();

  /* 1. التثبيت والفتح */
  ok('test build installs', /Success/.test(adb('install', '-r', '-t', TEST_APK)));
  say('start', start(EMU)); for (let i = 0; i < 3; i++) { pic('opening'); await sleep(300); }
  let p = await page(/\/app/, 120000); if (!ok('the app opens the site', !!p, resumed())) throw new Error('no page');
  ok('sign-in page is shown', await p.until(`document.querySelector('form[data-form=login]')`, 20000)); await sleep(1500); pic('sign-in');
  let l = ui(); ok('full screen, no address bar', !bar(l).length, bar(l)); ok('chrome does not offer to translate it', await p.ev(`return document.documentElement.translate===false&&!!document.querySelector('meta[name=google][content=notranslate]')`) && !l.some(v => /translate/i.test(v.id)), l.filter(v => /translate/i.test(v.id)).map(v => v.id)); ok('it runs as an app', await p.ev(`return matchMedia('(display-mode:standalone)').matches`)); say('page', await p.ev(`return {w:innerWidth,h:innerHeight,screen:screen.height,dpr:devicePixelRatio,ref:document.referrer,lang:navigator.language}`), resumed());
  const got = l.find(v => /^(got it|ok|حسنًا|حسناً|موافق)$/i.test(v.text)); if (got) { say('chrome message:', l.filter(v => v.pkg === CHROME && v.text && v.cls === 'android.widget.TextView').map(v => v.text).slice(-3)); tap(got); }

  /* 2. الدخول */
  await p.ev(`const f=document.querySelector('form[data-form=login]');f.elements.u.value='sami';f.elements.p.value=${JSON.stringify(PW)};f.requestSubmit()`);
  ok('signed in, my work is listed', await p.until(`document.querySelector('#tabs a')&&document.querySelector('.rows .row')`, 20000), (await p.text()).slice(0, 300)); await sleep(1200); pic('home');

  /* 3. التنبيهات: الإذن باسم التطبيق، ثم تنبيه حقيقي عبر Google */
  const offer = () => p.until(`document.querySelector('[data-a=push]')`, 5000), allow = l => l.find(v => /permission_allow_button$/.test(v.id)), dialog = ms => until(() => { l = ui(); return allow(l); }, ms, 500);
  const onScreen = () => [l.filter(v => v.text).map(v => v.text).slice(0, 8), resumed()], reply = async ms => { await until(async () => /التنبيهات|تعذّر|لم تُشغّل|شُغّلت|لا يوجد/.test(await p.ev(`return (document.querySelector('#toast.on')||{}).innerText||''`)), ms, 200); return p.ev(`return document.querySelector('#toast').innerText`); };
  /* يُغلق كما يغلقه الناس: زر الشاشة الرئيسية، ثم يُسحب من التطبيقات المفتوحة */
  const reopen = async () => {
    await p.ev('window.old=1').catch(() => {}); const task = (/ t(\d+)\}/.exec(resumed()) || [])[1]; sh('input keyevent 3'); await sleep(4000); sh('am stack remove ' + task); await sleep(1500); start(EMU);
    for (let i = 0; i < 15; i++) { const q = await page(/\/app/, 5000); if (q && await q.ev('return !window.old')) { p = q; break; } await sleep(1000); }
    if (!ok('closed and opened again, still signed in', await p.until(`!window.old&&document.querySelector('.rows .row')`, 20000), [task, resumed()])) throw new Error('no page');
  };
  /* أندرويد نفسه قد يغلق السؤال قبل أن يجيب أحد: جهاز جديد يعيد تشغيل برنامج الأذونات في دقائقه الأولى. يجب أن يُسأل ثانية عند الفتح التالي */
  const CUT = /(Killing \d+:\S*permissioncontroller|permissioncontroller \(pid \d+\) has died)/; let answer = '', offered = await offer(); note('the home page offers notifications', offered);
  for (let turn = 0; turn <= 3 && offered; turn++) {
    const from = sh("date '+%m-%d %H:%M:%S.000'").trim(), system = () => adb('logcat', '-d', '-v', 'time', '-T', from);
    p.ev(`document.querySelector('[data-a=push]').click()`).catch(() => {}); let yes = await dialog(15000);
    if (!turn) { note('android asks in the name of the app', !!yes && l.some(v => /أملاكي|Amlaki/.test(v.text) && /permission/.test(v.id)), onScreen()); pic('ask'); sh('kill -9 $(pidof com.google.android.permissioncontroller com.android.permissioncontroller)'); yes = await dialog(3000); }
    else if (yes) { sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1'); await sleep(2500); yes = await dialog(6000); pic('ask-turned'); if (yes || !CUT.test(system())) ok('turning the phone keeps the question open', !!yes, onScreen()); sh('settings put system user_rotation 0'); await sleep(2000); yes = await dialog(6000); }
    tap(yes); answer = await reply(yes ? 45000 : 4000); say('answer:', answer); pic('answer'); fs.writeFileSync(path.join(out, `ask-logcat-${turn}.txt`), system());
    if (!/ممنوعة|blocked/.test(answer) || !CUT.test(system())) break;
    say('android closed the question by itself'); await reopen(); offered = await offer(); ok('and the app offers notifications again', offered);
  }
  if (/تعمل|are on|شُغّلت|Turned on/.test(answer)) {
    note('the test notification is under the app’s own name', await until(() => notes(EMU).length, 25000), { app: notes(EMU), chrome: notes(CHROME) });
    /* أمر جديد يصل تنبيهاً. وإن سقط اشتراك الجوال عند خدمة التوصيل فأول تحديث للتطبيق يعيده وحده (دقيقتان على الأقل بين محاولتين: نقدّم الساعة) */
    const told = async title => {
      for (let i = 1; i <= 4; i++) {
        const n = notes(EMU).length + notes(CHROME).length, w = (await order(eng, snap, title + ' ' + i)).wo; if (await until(() => notes(EMU).length + notes(CHROME).length > n, 20000)) return { i, no: w.no };
        await p.ev(`localStorage.setItem('app_pushAt','1');document.querySelector('[data-a=sync]').click()`); await until(() => p.ev(`return +localStorage.getItem('app_pushAt')>1`), 15000, 500); await sleep(2000);
      }
    };
    const first = await told('المكيف يسرّب في غرفة النوم'); note('a new order arrives as a notification', !!first, [first, { app: notes(EMU), chrome: notes(CHROME) }]);
    sh('cmd statusbar expand-notifications'); await sleep(1800); pic('shade'); l = ui(); const line = l.find(v => /المكيف يسر/.test(v.text));
    if (line && first) { tap(line); await sleep(3000); note('pressing it opens that order', await p.until(`decodeURIComponent(location.hash).includes(${JSON.stringify(first.no)})`, 8000), await p.ev('return location.hash')); pic('from-notification'); await p.ev(`location.hash='#/home'`); await sleep(1000); } else sh('cmd statusbar collapse');
    await p.ev(`const s=await (await navigator.serviceWorker.ready).pushManager.getSubscription();return !!s&&s.unsubscribe()`); const again = await told('باب الملحق لا يُغلق'); note('a phone the delivery service forgot signs up again by itself', !!again && again.i > 1, again);
  }

  /* 4. رابط أمر من واتساب، وزر الرجوع */
  say('link', start(EMU, `-a android.intent.action.VIEW -d '${HERE}/app#${first}'`)); await sleep(2500);
  p = await page(/\/app/) || p; ok('a link opens its order', await p.until(`decodeURIComponent(location.hash).includes(${JSON.stringify(first)})&&/تسريب تحت المغسلة/.test(document.body.innerText)`, 15000), [p.url, await p.ev('return location.hash')]); pic('order');
  sh('input keyevent 4'); await sleep(1500); say('after back:', await p.ev('return location.hash').catch(() => '-'), resumed()); pic('after-back');

  /* 5. الكتابة بلوحة المفاتيح */
  await p.ev('window.stillHere=1');   /* كما يرسله أندرويد من اختصار الأيقونة: NEW_TASK + CLEAR_TASK */
  say('shortcut', start(EMU, `-f 0x10008000 -a android.intent.action.VIEW -d '${HERE}/app#/new'`, LIB + 'ShortcutTrampolineActivity')); await sleep(2500); p = await page(/#\/new/, 20000) || await page(/\/app/) || p; ok('the icon’s shortcut opens a new report', await p.until(`document.querySelector('#n-title')`, 10000), await p.ev('return location.href')); note('without closing what was open', await p.ev('return window.stillHere===1')); await p.ev(`document.querySelector('#n-title').scrollIntoView({block:'center'})`); await sleep(500);
  const box = await p.ev(`const r=document.querySelector('#n-title').getBoundingClientRect();return {x:(r.left+r.width/2)*devicePixelRatio,y:(r.top+r.height/2)*devicePixelRatio}`), web = ui().find(v => /webkit\.WebView|web\.ContentView/.test(v.cls) || /compositor_view_holder/.test(v.id)); sh(`input tap ${Math.round(box.x)} ${Math.round(box.y + (web ? web.top : 0))}`); await sleep(2500); sh('input text Leak'); await sleep(800); pic('keyboard');
  const kb = await p.ev(`const r=document.querySelector('#n-title').getBoundingClientRect(),b=document.querySelector('[data-a=submit]'),c=b&&b.getBoundingClientRect();return {typed:document.querySelector('#n-title').value,field:[Math.round(r.top),Math.round(r.bottom)],button:c&&[Math.round(c.top),Math.round(c.bottom)],visible:Math.round(visualViewport.height),inner:innerHeight}`); ok('typing works, and the field stays visible above the button and the keyboard', /leak/i.test(kb.typed) && kb.field[0] >= 0 && kb.field[1] <= Math.min(kb.visible, kb.button ? kb.button[0] : 1e9), kb); say('keyboard', kb); sh('input keyevent 111'); await sleep(600);

  /* صورة بكاميرا الجوال: الإذن، ثم برنامج الكاميرا، ثم تظهر الصورة في البلاغ */
  const taken = async () => { try { return +(await p.ev(`return document.querySelectorAll('[data-shots] .shot img').length`)) || 0; } catch (e) { return 0; } }; let seen = '';
  p.ev(`document.querySelector('[data-a=addShot][data-cam="1"]').click()`).catch(() => {}); await sleep(3000);
  for (let i = 0; i < 10 && !(await taken()); i++) {
    l = ui(); const b = [/permission_allow(_foreground_only|_one_time)?_button$/, /\bdone_button$/, /shutter_button$/].map(re => l.find(v => re.test(v.id))).find(Boolean) || l.find(v => /camera/i.test(v.pkg) && /^(next|no thanks|got it|ok|skip)$/i.test(v.text)), at = b ? b.id || b.text : resumed();
    if (at !== seen) { pic('camera'); say('camera:', at); seen = at; } tap(b); await sleep(2500);
  }
  for (let i = 0; i < 4 && !resumed().includes(CHROME); i++) { sh('input keyevent 4'); await sleep(1200); }
  note('a photo from the camera is added to the report', await taken()); await sleep(600); pic('photo');

  /* 6. المظهر الداكن، ثم الفتح والخادم متوقف */
  sh('cmd uimode night yes; am force-stop ' + CHROME); await sleep(800); srv.kill(); front.close(); front.closeAllConnections(); await sleep(800); say('start, dark, server off', start(EMU)); pic('opening-dark'); p = await page(/\/app/); ok('opens without a connection, with my orders', !!p && await p.until(`document.querySelector('.rows .row')`, 15000), p && (await p.text()).slice(0, 200)); await sleep(1500); pic('offline-dark'); sh('cmd uimode night no');
  if (p) ok('no errors in the page', !p.errs.length, p.errs);

  /* 7. الملف الموقّع نفسه، على الموقع الحقيقي */
  if (fs.existsSync(SIGNED)) {
    const links = x => JSON.stringify(x), want = links(JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assetlinks.json'), 'utf8')));
    const linked = () => fetch(LIVE_SITE + '/.well-known/assetlinks.json').then(r => r.json()).then(j => links(j) === want); if (process.env.LIVE) ok('the site publishes its link to the app', await until(linked, 600000, 15000)); else await linked().catch(() => {});
    const r = adb('install', '-r', SIGNED); ok('the signed file installs', /Success/.test(r), r.slice(0, 300)); sh('am force-stop ' + CHROME); say('start', start(APP)); await sleep(2500); pic('signed-opening');
    const q = await page(/onrender\.com/, 90000); ok('the signed app opens the live site', !!q, resumed()); if (process.env.LIVE) ok('and shows its sign-in page', q && await q.until(`document.querySelector('form[data-form=login]')`, 60000)); await sleep(6000); pic('signed'); l = ui(); const b = bar(l); (process.env.LIVE ? ok : note)('live site: full screen, no address bar', !b.length, b);
    sh(`pm verify-app-links --re-verify ${APP}`); await sleep(8000); say(sh(`pm get-app-links ${APP}`).trim()); say(sh(`cmd shortcut get-shortcuts --flags 1 ${APP}`).slice(0, 600));
  }
  sh('input keyevent 3'); await sleep(1200); sh('input swipe 540 1900 540 500 250'); await sleep(2000); pic('icons');
  const c = crashes(); ok('nothing crashed', !c, c.slice(0, 3000));
})().catch(e => { say('FAIL stopped:', e.stack); fail++; pic('stopped'); try { say(crashes().slice(0, 4000) || 'no crash recorded', resumed()); } catch (x) {} }).finally(() => {
  try { fs.writeFileSync(path.join(out, 'logcat.txt'), adb('logcat', '-d', '-v', 'time').split('\n').filter(x => /TWA|OriginVerif|DigitalAsset|amlaki|CustomTab|chromium|AndroidRuntime|push|GCM|ActivityTaskManager|ActivityManager|Permission|one set of|config/i.test(x)).slice(-4000).join('\n')); } catch (e) {}
  say(fail ? fail + ' FAILED' : 'ALL OK'); fs.writeFileSync(path.join(out, 'report.txt'), log.join('\n') + '\n'); try { srv.kill(); } catch (e) {} try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {} process.exit(fail ? 1 : 0);
});
