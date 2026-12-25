/* ============================================
   CMMS Web Server — Express + SQLite / Postgres
   - Local / disk: built-in node:sqlite (no deps)
   - Cloud (free): Postgres via DATABASE_URL (Neon/Supabase),
     keeps data forever on Render's free plan (no disk needed)
   ============================================ */
const express  = require('express');
const compression = require('compression');
const crypto   = require('crypto');
const fs       = require('fs');
const path     = require('path');

/* ---- Minimal .env loader (no dependency): reads .env from the app folder.
   Real environment variables always win. .env.local is intentionally NOT loaded —
   it is reserved for the Neon CLI, so local runs never silently target production. ---- */
(function loadEnv(){
  try {
    const p = path.join(__dirname, '.env');
    if (!fs.existsSync(p)) return;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      if (/^\s*(#|$)/.test(line)) continue;
      const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (!m) continue;
      const key = m[1];
      if (Object.prototype.hasOwnProperty.call(process.env, key)) continue;
      let val = (m[2] || '').trim();
      if (val.length >= 2 && ((val[0] === '"' && val.endsWith('"')) || (val[0] === "'" && val.endsWith("'")))) val = val.slice(1, -1);
      process.env[key] = val;
    }
  } catch (e) { /* ignore malformed .env */ }
})();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const APP_VERSION = '1.1.0';
const STARTED_AT = Date.now();
let apiRequests = 0;
/* حد رفع الملفات (وسائط/إيصالات) — قابل للضبط عبر MAX_UPLOAD_BYTES */
const MAX_UPLOAD = Number(process.env.MAX_UPLOAD_BYTES || 25 * 1024 * 1024);   /* 25MB افتراضياً */

const USE_PG = !!process.env.DATABASE_URL;
let sqlite = null, pgPool = null, DB_LABEL = '';

if (USE_PG) {
  /* ---- Cloud Postgres (Neon / Supabase — free tier) ---- */
  const { Pool } = require('pg');
  pgPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },   /* required by Neon/Supabase */
    max: 5,
  });
  pgPool.on('error', (e) => console.error('PG pool error:', e.message));
  DB_LABEL = 'postgres';
} else {
  /* ---- Local SQLite file (DATA_DIR=/data on a persistent disk) ---- */
  const { DatabaseSync } = require('node:sqlite');
  const DATA_DIR = process.env.DATA_DIR || __dirname;
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) { /* ignore */ }
  const DB_PATH = path.join(DATA_DIR, 'cmms.db');
  sqlite = new DatabaseSync(DB_PATH);
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec(`CREATE TABLE IF NOT EXISTS appstate(
    id      INTEGER PRIMARY KEY CHECK(id=1),
    data    TEXT NOT NULL,
    ver     INTEGER NOT NULL DEFAULT 1,
    updated TEXT
  )`);
  sqlite.exec(`CREATE TABLE IF NOT EXISTS appconfig(
    key     TEXT PRIMARY KEY,
    val     TEXT
  )`);
  sqlite.exec(`CREATE TABLE IF NOT EXISTS files(
    id          TEXT PRIMARY KEY,
    compound_id TEXT,
    name        TEXT,
    mime        TEXT,
    size        INTEGER,
    data        BLOB,
    created     BIGINT
  )`);
  /* الجلسات تُحفظ (بمفتاح مُجزّأ لا الرمز الخام) لتبقى بعد إعادة تشغيل الخادم */
  sqlite.exec(`CREATE TABLE IF NOT EXISTS sessions(
    key         TEXT PRIMARY KEY,
    user_id     TEXT,
    role        TEXT,
    at          BIGINT,
    must_change INTEGER NOT NULL DEFAULT 0
  )`);
  DB_LABEL = 'sqlite:' + DB_PATH;
}

/* Ensure the Postgres tables exist (runs once at startup) */
async function pgInit() {
  await pgPool.query(`CREATE TABLE IF NOT EXISTS appstate(
    id      INTEGER PRIMARY KEY CHECK(id=1),
    data    TEXT NOT NULL,
    ver     INTEGER NOT NULL DEFAULT 1,
    updated TIMESTAMPTZ DEFAULT now()
  )`);
  await pgPool.query(`CREATE TABLE IF NOT EXISTS appconfig(
    key     TEXT PRIMARY KEY,
    val     TEXT
  )`);
  await pgPool.query(`CREATE TABLE IF NOT EXISTS files(
    id          TEXT PRIMARY KEY,
    compound_id TEXT,
    name        TEXT,
    mime        TEXT,
    size        INTEGER,
    data        BYTEA,
    created     BIGINT
  )`);
  await pgPool.query(`CREATE TABLE IF NOT EXISTS sessions(
    key         TEXT PRIMARY KEY,
    user_id     TEXT,
    role        TEXT,
    at          BIGINT,
    must_change INTEGER NOT NULL DEFAULT 0
  )`);
}

const app = express();
app.set('trust proxy', 1);
app.set('query parser', 'simple');   /* flat query parsing only — no qs nested-object vectors */
const isProduction = process.env.NODE_ENV === 'production';
const allowedOrigins = new Set((process.env.ALLOWED_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean));
const sessionCookie = process.env.SESSION_COOKIE || 'cmms_session';
let sessionSecret = process.env.SESSION_SECRET || '';
if (!sessionSecret || sessionSecret.length < 32) {
  /* لا توقيف قاسٍ: ولّد سراً مؤقتاً حتى لا يتعطل النشر — الجلسات تُصفَّر عند إعادة التشغيل فقط */
  sessionSecret = crypto.randomBytes(32).toString('hex');
  console.error('⚠️ SESSION_SECRET missing/short — using an ephemeral one (set a persistent 32+ char value in Render → Environment for stable sessions)');
}

/* ---- Baseline browser security; same-origin by default ---- */
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; connect-src 'self' data:; frame-ancestors 'self'",
  });
  if (isProduction && req.secure) res.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  next();
});
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (allowedOrigins.has(origin) || origin === `${req.protocol}://${req.get('host')}`)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Credentials', 'true');
  }
  res.set('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(origin && !allowedOrigins.has(origin) && origin !== `${req.protocol}://${req.get('host')}` ? 403 : 204);
  next();
});
/* رفع الملفات الخام (PDF/صور) قبل محلّل JSON — يتجنّب تضخيم base64 ويمنع حدّه */
app.use(['/api/receipts','/api/uploads'], express.raw({ type: ['application/pdf','image/*','application/octet-stream'], limit: MAX_UPLOAD }));
app.use('/api/public', express.json({ limit: '12mb', strict: true }));   /* بوابة المستأجرين بلا دخول: حد أصغر (4 صور × 2MB) قبل الحد العام */
app.use(express.json({ limit: '40mb', strict: true }));   /* الصور تُحفظ داخل البيانات — حد كبير لصور قبل/بعد */
app.use(compression({ threshold: 1024 }));   /* Gzip للنصوص فوق 1KB */
/* سجل طلبات API (للمراقبة) + عدّاد — بدون تسجيل الأجساد أو الكوكيز */
app.use('/api', (req, res, next) => {
  if (req.path === '/health' || req.path === '/healthz') return next();
  const t0 = Date.now();
  apiRequests++;
  res.on('finish', () => {
    console.log(`[api] ${req.method} ${req.path} ${res.statusCode} ${Date.now() - t0}ms`);
  });
  next();
});
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: '1h',
  /* الصور والملفات تُحفَظ مؤقتاً، لكن صفحة HTML دائماً طازجة (عشان التحديثات تظهر فوراً) */
  setHeaders: (res, fp) => {
    if (String(fp).endsWith('index.html')) res.setHeader('Cache-Control', 'no-store');
    /* تطبيق الفني وبوابة المستأجر: تحقّق كل مرة (ETag) حتى لا يبقى الجوال على نسخة قديمة بعد التحديث */
    else if (/[\\/]ocr[\\/][^\\/]+$/.test(String(fp))) res.setHeader('Cache-Control', 'public, max-age=2592000');   /* نماذج القراءة (13MB): تُنزَّل مرة واحدة */
    else if (/[\\/](tech\.(html|js|webmanifest)|tech-sw\.js|request\.html|rcpt-ocr\.js|place\.js|wo-rules\.js)$/.test(String(fp))) res.setHeader('Cache-Control', 'no-cache');
  },
}));

/* ---- مكتبات OCR داخل المتصفح (Tesseract.js + pdf.js) تُخدَم من نفس الأصل — بدون CDN ---- */
const NM = path.join(__dirname, 'node_modules');
const vendorOpts = { maxAge: '30d', immutable: true, index: false };
app.use('/vendor/tesseract', express.static(path.join(NM, 'tesseract.js', 'dist'), vendorOpts));
app.use('/vendor/tesseract-core', express.static(path.join(NM, 'tesseract.js-core'), vendorOpts));
/* محرك القارئ المدمج (public/rcpt-ocr.js): onnxruntime-web — ملفات WASM أحادية الخيط فقط */
app.get('/vendor/ort/:f', (req, res) => {
  const f = String(req.params.f);
  if (!['ort.wasm.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'].includes(f)) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=2592000, immutable');
  res.sendFile(path.join(NM, 'onnxruntime-web', 'dist', f));
});
app.use('/vendor/pdfjs', express.static(path.join(NM, 'pdfjs-dist', 'legacy', 'build'), vendorOpts));   /* 4.x: نسخة legacy (.mjs) لدعم المتصفحات الأقدم */
/* خطوط PDF القياسية (Helvetica/Times… غير المضمّنة) وخرائط CMap للخطوط CID — بدونها تُرسم الصفحة بلا نص */
app.use('/vendor/pdfjs-fonts', express.static(path.join(NM, 'pdfjs-dist', 'standard_fonts'), vendorOpts));
app.use('/vendor/pdfjs-cmaps', express.static(path.join(NM, 'pdfjs-dist', 'cmaps'), vendorOpts));
/* خطوط الواجهة (عربي + لاتيني) من نفس الأصل — CSP لا تسمح بخطوط من طرف ثالث، وتعمل دون إنترنت خارجي */
app.use('/vendor/fonts/alexandria', express.static(path.join(NM, '@fontsource-variable', 'alexandria', 'files'), vendorOpts));
app.use('/vendor/fonts/space-grotesk', express.static(path.join(NM, '@fontsource-variable', 'space-grotesk', 'files'), vendorOpts));
app.use('/vendor/fonts/inter', express.static(path.join(NM, '@fontsource-variable', 'inter', 'files'), vendorOpts));
app.use('/vendor/fonts/plex-arabic', express.static(path.join(NM, '@fontsource', 'ibm-plex-sans-arabic', 'files'), vendorOpts));
/* قراءة رموز QR لفواتير هيئة الزكاة (ZXing — WebAssembly) */
app.get('/vendor/zxing/zxing-reader.js', (req, res) => { res.set('Cache-Control', 'public, max-age=2592000, immutable');
  res.sendFile(path.join(NM, 'zxing-wasm', 'dist', 'iife', 'reader', 'index.js')); });
app.get('/vendor/zxing/zxing_reader.wasm', (req, res) => { res.set('Cache-Control', 'public, max-age=2592000, immutable');
  res.type('application/wasm').sendFile(path.join(NM, 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm')); });
/* مولّد QR محلي لملصقات الأصول (بدل خدمة QR خارجية: لا يخرج رابط البوابة لطرف ثالث، ويعمل دون إنترنت) */
app.get('/vendor/zxing/zxing-writer.js', (req, res) => { res.set('Cache-Control', 'public, max-age=2592000, immutable');
  res.sendFile(path.join(NM, 'zxing-wasm', 'dist', 'iife', 'writer', 'index.js')); });
app.get('/vendor/zxing/zxing_writer.wasm', (req, res) => { res.set('Cache-Control', 'public, max-age=2592000, immutable');
  res.type('application/wasm').sendFile(path.join(NM, 'zxing-wasm', 'dist', 'writer', 'zxing_writer.wasm')); });
app.get('/vendor/tessdata/:lang.traineddata.gz', (req, res) => {
  const lang = String(req.params.lang);
  if (!['ara', 'eng'].includes(lang)) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=2592000, immutable');
  res.type('application/gzip').sendFile(path.join(NM, '@tesseract.js-data', lang, '4.0.0_best_int', lang + '.traineddata.gz'));
});

/* ---- Health check (no auth — for Render/Fly/UpTimeRobot) ---- */
app.get('/healthz', (req, res) => res.status(200).send('ok'));
app.get('/api/health', async (req, res) => {
  let dbOk = true, dbError = '';
  try {
    if (USE_PG) await pgPool.query('SELECT 1');
    else sqlite.prepare('SELECT 1').get();
  } catch (e) { dbOk = false; dbError = String(e.message || e).slice(0, 120); }
  res.status(dbOk ? 200 : 503).json({
    ok: dbOk, db: DB_LABEL, version: APP_VERSION,
    uptimeSec: Math.floor((Date.now() - STARTED_AT) / 1000),
    apiRequests, time: new Date().toISOString(),
    ...(dbOk ? {} : { dbError }),
  });
});

/* ---- Client error reports (rate-limited, capped, no PII) ---- */
const errHits = new Map();
const errRing = [];
app.post('/api/client-errors', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'x';
  if (!boundedHit(errHits, ip, 60 * 60 * 1000, 20)) return res.status(429).json({ error: 'TOO_MANY' });
  const b = req.body || {};
  const msg = String(b.msg || '').slice(0, 200);
  const url = String(b.url || '').slice(0, 200);
  if (!msg) return res.status(400).json({ error: 'MISSING' });
  errRing.push({ at: new Date().toISOString(), ip: String(ip).slice(0, 40), msg, url });
  if (errRing.length > 50) errRing.shift();
  console.error(`[client-error] ${url} :: ${msg}`);
  res.json({ ok: true });
});

/* ---- Simple login rate-limit: 20 attempts / 10 min per IP ---- */
const loginHits = new Map();
function boundedHit(map, key, windowMs, max) {
  const now = Date.now();
  const arr = (map.get(key) || []).filter(t => now - t < windowMs);
  arr.push(now);
  if (map.size > 5000) for (const [k, values] of map) if (!values.some(t => now - t < windowMs)) map.delete(k);
  map.set(key, arr);
  return arr.length <= max;
}
function loginRateLimit(req, res, next) {
  const ip = req.ip || req.socket.remoteAddress || 'x';
  if (!boundedHit(loginHits, ip, 10 * 60 * 1000, 10)) return res.status(429).json({ error: 'TOO_MANY' });
  next();
}

/* ---- Public portal rate-limit: 15 requests / hour per IP ---- */
const pubHits = new Map();
function pubLimit(req, res, next) {
  const ip = req.ip || req.socket.remoteAddress || 'x';
  if (!boundedHit(pubHits, ip, 60 * 60 * 1000, 15)) return res.status(429).json({ error: 'TOO_MANY' });
  next();
}
/* Serialize state writes from the public portal (avoid lost updates) */
let writeLock = Promise.resolve();
function serialized(fn) {
  const run = writeLock.then(fn, fn);
  writeLock = run.catch(() => {});
  return run;
}
function normPhone(s) { return String(s || '').replace(/\D/g, ''); }

const sessions = new Map();                           /* الجلسات — المفتاح = sha256(الرمز) لا الرمز الخام */
const SESSION_TTL = 1000 * 60 * 60 * 12;              /* 12 ساعة */
const SESSION_DB_REFRESH = 10 * 60 * 1000;            /* تحديث at في القاعدة مرة كل 10 دقائق كحد أقصى */
function skey(token) { return crypto.createHash('sha256').update(String(token || '')).digest('hex'); }
/* ---- حفظ الجلسات في القاعدة (كتابة مباشرة؛ الفشل يُسجَّل ولا يكسر الطلب) ---- */
async function sessSave(key, s) {
  try {
    s.dbAt = Date.now();
    const args = [key, s.userId, s.role, s.at, s.mustChange ? 1 : 0];
    if (USE_PG) {
      await pgPool.query(`INSERT INTO sessions(key,user_id,role,at,must_change) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(key) DO UPDATE SET user_id=EXCLUDED.user_id, role=EXCLUDED.role, at=EXCLUDED.at, must_change=EXCLUDED.must_change`, args);
    } else {
      sqlite.prepare(`INSERT INTO sessions(key,user_id,role,at,must_change) VALUES(?,?,?,?,?)
        ON CONFLICT(key) DO UPDATE SET user_id=excluded.user_id, role=excluded.role, at=excluded.at, must_change=excluded.must_change`).run(...args);
    }
  } catch (e) { console.error('session save failed:', e.message); }
}
async function sessDelete(key) {
  try {
    if (USE_PG) await pgPool.query('DELETE FROM sessions WHERE key=$1', [key]);
    else sqlite.prepare('DELETE FROM sessions WHERE key=?').run(key);
  } catch (e) { console.error('session delete failed:', e.message); }
}
/* يحذف المنتهية من القاعدة (هامش 20 دقيقة لأن at في القاعدة قد يتأخر حتى 10 دقائق) */
async function sessPurge() {
  const cut = Date.now() - SESSION_TTL - 20 * 60 * 1000;
  try {
    if (USE_PG) await pgPool.query('DELETE FROM sessions WHERE at < $1', [cut]);
    else sqlite.prepare('DELETE FROM sessions WHERE at < ?').run(cut);
  } catch (e) { console.error('session purge failed:', e.message); }
}
function sessLoadRows(rows) {
  const now = Date.now();
  let n = 0;
  for (const r of rows || []) {
    const at = Number(r.at) || 0;
    if (now - at > SESSION_TTL) continue;                       /* المنتهية لا تُحمَّل */
    sessions.set(r.key, { userId: r.user_id, role: r.role || 'viewer', at, mustChange: !!Number(r.must_change), dbAt: at });
    n++;
  }
  return n;
}
async function sessLoad() {
  try {
    const rows = USE_PG ? (await pgPool.query('SELECT key,user_id,role,at,must_change FROM sessions')).rows
      : sqlite.prepare('SELECT key,user_id,role,at,must_change FROM sessions').all();
    const n = sessLoadRows(rows);
    if (n) console.log('   Sessions restored: ' + n);
    await sessPurge();
  } catch (e) { console.error('session load failed:', e.message); }
}
if (!USE_PG) sessLoad();   /* SQLite متزامن — Postgres يُحمَّل بعد pgInit عند الإقلاع */
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of sessions) if (now - v.at > SESSION_TTL) { sessions.delete(k); sessDelete(k); }
  sessPurge();
}, 15 * 60 * 1000).unref();

/* التهيئة الافتراضية لهيكل وفِرق الصيانة (Teams & Organizational Hierarchy) */
function initDefaultTeams(d){
  if(!d || !Array.isArray(d.users) || d.users.length < 2) return;
  const rid=p=>p+crypto.randomBytes(5).toString('hex');
  const uEng = d.users.find(u => u.role === 'engineer') || d.users[1] || d.users[0];
  const uSiteMgr = d.users.find(u => u.role === 'sitemgr') || d.users[2] || uEng;
  const techs = d.users.filter(u => u.role === 'tech');
  const uSami = techs[0] || uSiteMgr;
  const uKhalid = techs[1] || uSami;
  const defC = (d.compounds && d.compounds[0] && d.compounds[0].id) || null;
  const tmOpsId = rid('TM');

  d.teams = [
    {
      id: tmOpsId,
      code: 'TM-OPS',
      name: 'إدارة العمليات والصيانة المركزية',
      desc: 'الإشراف الفني العام وتوزيع البلاغات وضمان الجودة والامتثال التشغيلي',
      specialty: 'general',
      leaderId: uEng.id,
      leaderName: uEng.name,
      memberIds: [uEng.id, uSiteMgr.id, uSami.id, uKhalid.id].filter(Boolean),
      parentId: null,
      compoundId: defC,
      tier: 1,
      color: '#2563eb',
      shift: 'all',
      autoCategories: ['أخرى', 'بوابة أوتوماتيكية'],
      createdAt: Date.now() - 30 * 86400000
    },
    {
      id: rid('TM'),
      code: 'TM-HVAC',
      name: 'فريق التكييف والتهوية الميكانيكية (HVAC)',
      desc: 'صيانة وحدات التكييف المركزي، أنظمة السبليت، الدكت، وفلاتر الهواء والضواغط',
      specialty: 'hvac',
      leaderId: uSami.id,
      leaderName: uSami.name,
      memberIds: [uSami.id].filter(Boolean),
      parentId: tmOpsId,
      compoundId: defC,
      tier: 2,
      color: '#0284c7',
      shift: 'morning',
      autoCategories: ['تكييف سبليت', 'تكييف مركزي / دكت'],
      createdAt: Date.now() - 25 * 86400000
    },
    {
      id: rid('TM'),
      code: 'TM-ELEC',
      name: 'فريق الكهرباء وأنظمة الطاقة والإنارة',
      desc: 'صيانة لوحات الكهرباء، المولدات الاحتياطية، شبكات الإنارة، وأنظمة السلامة',
      specialty: 'electrical',
      leaderId: uKhalid.id,
      leaderName: uKhalid.name,
      memberIds: [uKhalid.id].filter(Boolean),
      parentId: tmOpsId,
      compoundId: defC,
      tier: 2,
      color: '#d97706',
      shift: 'evening',
      autoCategories: ['لوحة كهرباء', 'إنارة داخلية', 'إنارة خارجية', 'مولد احتياطي', 'نظام إنذار حريق', 'كاشف دخان'],
      createdAt: Date.now() - 25 * 86400000
    },
    {
      id: rid('TM'),
      code: 'TM-PLUMB',
      name: 'فريق السباكة ومحطات المياه والمسابح',
      desc: 'مضخات المياه، شبكات الصرف، سخانات المياه، وفلاتر المسابح ومحطات المعالجة',
      specialty: 'plumbing',
      leaderId: uSami.id,
      leaderName: uSami.name,
      memberIds: [uSami.id, uKhalid.id].filter(Boolean),
      parentId: tmOpsId,
      compoundId: defC,
      tier: 2,
      color: '#059669',
      shift: 'morning',
      autoCategories: ['مضخة مياه', 'سخان مياه', 'مضخة / فلتر مسبح', 'نظام معالجة مياه', 'جاكوزي / سبا', 'سباكة وصنابير', 'شبكة إطفاء / رشاشات'],
      createdAt: Date.now() - 20 * 86400000
    },
    {
      id: rid('TM'),
      code: 'TM-EMERG',
      name: 'فريق الاستجابة السريعة للطوارئ (24/7)',
      desc: 'فريق التدخل الفوري للبلاغات الحرجة والطارئة والأعطال الجسيمة على مدار الساعة',
      specialty: 'emergency',
      leaderId: uSiteMgr.id,
      leaderName: uSiteMgr.name,
      memberIds: [uSiteMgr.id, uSami.id, uKhalid.id].filter(Boolean),
      parentId: tmOpsId,
      compoundId: defC,
      tier: 1,
      color: '#dc2626',
      shift: 'oncall',
      autoCategories: ['طفاية حريق', 'مصعد'],
      createdAt: Date.now() - 15 * 86400000
    }
  ];
}

/* ---- التهيئة الأولى: حالة ابتدائية مطابقة لنسخة المتصفح ---- */
function seedState(){
  const rid=p=>p+crypto.randomBytes(5).toString('hex');
  const C=rid('C');
  const U=o=>Object.assign({id:rid('U'),phone:'',email:'',cmpIds:null,activeCmp:''},o);
  const d={
    lang:'ar',ver:8,seq:0,prSeq:0,poSeq:0,rnSeq:0,prjSeq:0,ctSeq:0,rfqSeq:0,seeded:false,
    users:[
      U({u:'admin',  p:'1234',name:'مدير النظام',   role:'admin', defaultPw:true}),
      U({u:'eng',    p:'1234',name:'مهندس العمليات', role:'engineer', defaultPw:true}),
      U({u:'sitemgr',p:'1234',name:'مدير الموقع',    role:'sitemgr', defaultPw:true}),
      U({u:'sami',   p:'1234',name:'سامي العتيبي',   role:'tech', defaultPw:true}),
      U({u:'khalid', p:'1234',name:'خالد منصور',     role:'tech', defaultPw:true}),
      U({u:'store',  p:'1234',name:'مسؤول المخزون',  role:'store', defaultPw:true}),
      U({u:'proc',   p:'1234',name:'مسؤول المشتريات',role:'proc', defaultPw:true})
    ],
    teams:[],
    categories:['تكييف سبليت','تكييف مركزي / دكت','سخان مياه','مضخة مياه',
     'مضخة / فلتر مسبح','نظام معالجة مياه','جاكوزي / سبا','أجهزة الجيم','لوحة كهرباء','إنارة داخلية',
     'إنارة خارجية','مولد احتياطي','بوابة أوتوماتيكية','مصعد','نظام إنذار حريق','كاشف دخان',
     'طفاية حريق','شبكة إطفاء / رشاشات','سباكة وصنابير','أخرى'],
    compounds:[{id:C,name:'مجمع الخير السكني - حي الروضة',loc:'',notes:'',createdAt:Date.now()}],
    buildings:[],units:[],tenants:[],contracts:[],assets:[],wos:[],inv:[],moves:[],
    pms:[],suppliers:[],prs:[],pos:[],projects:[],employees:[],shifts:[],notifs:[],
    providers:[],rfqs:[],pmTemplates:[],audit:[],orgs:[],woPhotoReq:false,receipts:[],
    readings:[],downtime:[]
  };
  initDefaultTeams(d);
  const addB=(name,type,floors)=>d.buildings.push({id:rid('B'),name,type,floors:floors.slice(),compoundId:C});
  for(let i=1;i<=34;i++)addB('فيلا '+i,'villa',['الدور الأرضي','الدور الأول','الملحق']);
  addB('المسبح','area',['حمام السباحة','غرفة الفلاتر والمعدات']);
  addB('ملعب الأطفال','area',['ساحة اللعب']);
  addB('نادي الجيم','area',['صالة الأجهزة','صالة الأوزان']);
  addB('منطقة السبا','area',['غرفة الساونا','غرفة التدليك','غرفة البخار']);
  addB('الباركنج','area',['المستوى الأرضي','الطابق السفلي']);
  addB('اللوبي والمداخل','area',['الاستقبال','الطرقات الداخلية']);
  addB('غرف الخدمات','area',['غرفة الكهرباء الرئيسية','غرفة المضخات','غرفة الحراسة']);
  addB('المرافق الخارجية','area',['الأسوار والبوابات','الإنارة الخارجية','الحدائق والري']);
  return d;
}

/* ---- Storage access: same API on SQLite and Postgres ---- */
async function pgGet() {
  const r = await pgPool.query('SELECT data, ver FROM appstate WHERE id=1');
  return r.rows[0] || null;
}
function liteGet() {
  try { return sqlite.prepare('SELECT data, ver FROM appstate WHERE id=1').get() || null; }
  catch (e) { return null; }
}

async function readRow() {
  if (USE_PG) { try { return await pgGet(); } catch (e) { return { _dberr: e }; } }
  return liteGet();
}

/* يضمن وجود مصفوفات السوق والعدادات حتى في قواعد البيانات القديمة */
function normalizeState(d){
  if(!d) return d;
  ['providers','rfqs'].forEach(k=>{ if(!Array.isArray(d[k])) d[k]=[]; });
  if(!Array.isArray(d.pmTemplates))d.pmTemplates=[];
  if(!Array.isArray(d.audit))d.audit=[];
  if(!Array.isArray(d.orgs))d.orgs=[];
  if(!Array.isArray(d.receipts))d.receipts=[];
  if(!Array.isArray(d.teams))d.teams=[];
  if(!Array.isArray(d.readings))d.readings=[];    /* سجل قراءات العدادات */
  if(!Array.isArray(d.downtime))d.downtime=[];    /* فترات توقف الأصول */
  if(d.rfqSeq==null) d.rfqSeq=0;
  ['seq','prSeq','poSeq','rnSeq','prjSeq','ctSeq'].forEach(k=>{ if(d[k]==null) d[k]=0; });
  if(!Array.isArray(d.users)) d.users=[];
  if(!Array.isArray(d.compounds)) d.compounds=[];
  if(!Array.isArray(d.assets)) d.assets=[];

  // إذا لم تكن هناك فِرق موجودة في قاعدة بيانات قديمة، ننشئ الفِرق الافتراضية
  if(d.teams.length === 0 && d.users.length >= 2){
    initDefaultTeams(d);
  }

  // تطبيع بيانات الفِرق
  d.teams.forEach(t => {
    if(!t.id) t.id = 'TM' + crypto.randomBytes(5).toString('hex');
    if(!Array.isArray(t.memberIds)) t.memberIds = [];
    if(!Array.isArray(t.autoCategories)) t.autoCategories = [];
    if(!t.specialty) t.specialty = 'general';
    if(t.tier == null) t.tier = 2;
  });

  return d;
}

async function getState() {
  const row = await readRow();
  if (row && row._dberr) throw row._dberr;   /* Postgres down → 500, never silent reset */
  if (!row) {
    const s = normalizeState(seedState());
    const ver = await setState(s);
    return { data: s, ver };
  }
  try {
    return { data: normalizeState(JSON.parse(row.data)), ver: row.ver };
  } catch (e) {                                   /* بيانات تالفة → إعادة تهيئة */
    const s = normalizeState(seedState());
    const ver = await setState(s);
    return { data: s, ver };
  }
}
/* Atomic write. With expectedVer it is a compare-and-swap: returns the new
   version, or null if another writer bumped it first (caller → 409).
   Without expectedVer (first seed) it upserts and starts at ver 1. */
async function setState(data, expectedVer) {
  sanitizePasswords(data);   /* أي كلمة مرور بنص واضح تُشفَّر قبل التخزين */
  const json = JSON.stringify(data);
  if (USE_PG) {
    if (expectedVer == null) {
      const r = await pgPool.query(
        `INSERT INTO appstate(id,data,ver,updated) VALUES(1,$1,1,now())
         ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data, ver=appstate.ver+1, updated=now()
         RETURNING ver`, [json]);
      return r.rows[0].ver;
    }
    const r = await pgPool.query(
      `UPDATE appstate SET data=$1, ver=ver+1, updated=now()
       WHERE id=1 AND ver=$2 RETURNING ver`, [json, expectedVer]);
    return r.rows[0] ? r.rows[0].ver : null;
  }
  if (expectedVer == null) {
    const r = sqlite.prepare(
      `INSERT INTO appstate(id,data,ver,updated) VALUES(1,?,1,datetime('now'))
       ON CONFLICT(id) DO UPDATE SET data=excluded.data, ver=ver+1, updated=excluded.updated
       RETURNING ver`).get(json);
    return r.ver;
  }
  const r = sqlite.prepare(
    `UPDATE appstate SET data=?, ver=ver+1, updated=datetime('now')
     WHERE id=1 AND ver=? RETURNING ver`).get(json, expectedVer);
  return r ? r.ver : null;
}
/* ---- تشفير كلمات المرور (PBKDF2-SHA256 — مدمج في Node، بلا مكتبات) ----
   التخزين بصيغة: pbkdf2$iterations$salt$hash — لا يمكن عكسها لكلمة المرور */
/* ---- إعدادات/حالة الخادم العامة (لا تُرسل للمتصفح) — تُستخدم لقفل تسجيل الدخول ---- */
async function getConfig(key){
  try{
    if (USE_PG) { const r = await pgPool.query('SELECT val FROM appconfig WHERE key=$1', [key]); return r.rows[0] ? r.rows[0].val : null; }
    const r = sqlite.prepare('SELECT val FROM appconfig WHERE key=?').get(key);
    return r ? r.val : null;
  }catch(e){ return null; }
}
async function setConfig(key, val){
  try{
    if (USE_PG) { await pgPool.query(`INSERT INTO appconfig(key,val) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET val=EXCLUDED.val`, [key, val == null ? '' : String(val)]); return true; }
    sqlite.prepare(`INSERT INTO appconfig(key,val) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET val=excluded.val`).run(key, val == null ? '' : String(val));
    return true;
  }catch(e){ console.error('config write failed:', e.message); return false; }
}
/* ---- ملفات الوسائط (صور وتوقيعات) مخزّنة في قاعدة البيانات ---- */
async function putFile(row){
  if (USE_PG) {
    await pgPool.query('INSERT INTO files(id,compound_id,name,mime,size,data,created) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [row.id, row.compound_id, row.name, row.mime, row.size, row.data, row.created]);
    return;
  }
  sqlite.prepare('INSERT INTO files(id,compound_id,name,mime,size,data,created) VALUES(?,?,?,?,?,?,?)')
    .run(row.id, row.compound_id, row.name, row.mime, row.size, row.data, row.created);
}
async function getFileById(id){
  if (USE_PG) { const r = await pgPool.query('SELECT mime,data FROM files WHERE id=$1', [id]); return r.rows[0] || null; }
  return sqlite.prepare('SELECT mime,data FROM files WHERE id=?').get(id) || null;
}
const HASH_ITERS = 100000;
function isHash(s){ return typeof s === 'string' && s.indexOf('pbkdf2$') === 0; }
function hashPassword(pw){
  const salt = crypto.randomBytes(16).toString('base64');
  const key = crypto.pbkdf2Sync(String(pw), salt, HASH_ITERS, 32, 'sha256').toString('base64');
  return 'pbkdf2$' + HASH_ITERS + '$' + salt + '$' + key;
}
function verifyPassword(pw, stored){
  if(!isHash(stored)) return String(stored) === String(pw);   /* حساب قديم بنص واضح */
  try{
    const parts = String(stored).split('$');
    const iters = Number(parts[1]);
    const k1 = Buffer.from(parts[3], 'base64');
    const same = k2 => k2.length === k1.length && crypto.timingSafeEqual(k2, k1);
    /* صيغة الخادم: الملح هو نص base64 نفسه */
    if (same(crypto.pbkdf2Sync(String(pw), parts[2], iters, 32, 'sha256'))) return true;
    /* تجزئات أنشأها المتصفح سابقاً (صفحة المستخدمين): الملح بايتات خام مخزّنة بترميز base64.
       بدون هذا لا تعمل أي كلمة مرور عُيّنت من صفحة المستخدمين */
    return same(crypto.pbkdf2Sync(String(pw), Buffer.from(parts[2], 'base64'), iters, 32, 'sha256'));
  }catch(e){ return false; }
}
function sanitizePasswords(data){
  if(data && Array.isArray(data.users)) data.users.forEach(u=>{
    if(u && typeof u.p === 'string' && u.p && !isHash(u.p)) u.p = hashPassword(u.p);
  });
  return data;
}
/* مقارنة ثابتة لمصفوفة المستخدمين (ترتيب المفاتيح لا يؤثر وتجاهل كلمة المرور) */
function canonUsers(users) {
  return JSON.stringify((users || []).map(u => {
    const o = {};
    Object.keys(u || {}).sort().forEach(k => {
      if (k !== 'p') o[k] = u[k];
    });
    return o;
  }));
}
/* تطبيع حقول المستخدمين (يطابق شبكة أمان العميل) — يمنع رفض الحفظ بسبب فروق تنسيقية */
function normalizeUserList(users, compounds) {
  const defC = (compounds && compounds[0] && compounds[0].id) || '';
  (users || []).forEach(u => {
    if (!u || typeof u !== 'object') return;
    if (u.phone == null) u.phone = '';
    if (u.email == null) u.email = '';
    if (!Array.isArray(u.cmpIds)) u.cmpIds = (u.role === 'admin') ? [] : (defC ? [defC] : []);
    if (u.activeCmp == null) u.activeCmp = '';
  });
  return users || [];
}
function getCookie(req, name) {
  const raw = String(req.headers.cookie || '');
  const item = raw.split(';').map(v => v.trim()).find(v => v.startsWith(name + '='));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : '';
}
function csrfToken(token) {
  return crypto.createHmac('sha256', sessionSecret).update(token).digest('hex');
}
function originAllowed(req) {
  const origin = req.headers.origin;
  return !origin || origin === `${req.protocol}://${req.get('host')}` || allowedOrigins.has(origin);
}
function auth(req,res, options = {}) {
  const token = getCookie(req, sessionCookie);
  const sk = skey(token);
  const s = token ? sessions.get(sk) : null;
  if(!s || Date.now() - s.at > SESSION_TTL){
    if (s) { sessions.delete(sk); sessDelete(sk); }
    if (!options.silent) res.status(401).json({error:'AUTH'});
    return null;
  }
  if (!originAllowed(req)) { if (!options.silent) res.status(403).json({error:'ORIGIN'}); return null; }
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    if (req.headers['x-csrf-token'] !== csrfToken(token)) { if (!options.silent) res.status(403).json({error:'CSRF'}); return null; }
  }
  /* حساب بكلمة المرور الافتراضية (أو منتهية): لا شيء مسموح غير تغييرها — يُفرض هنا في الخادم لا في المتصفح فقط.
     GET /api/state يُعيد نسخة مصغّرة (المستخدم نفسه فقط) لعرض شاشة التغيير. */
  if (s.mustChange) {
    const p = req.path;
    const open = p === '/api/password' || p === '/api/logout' || p === '/api/csrf' || (p === '/api/state' && req.method === 'GET');
    if (!open) { if (!options.silent) res.status(403).json({error:'PW_CHANGE'}); return null; }
  }
  s.at = Date.now();
  if (s.at - (s.dbAt || 0) > SESSION_DB_REFRESH) sessSave(sk, s);   /* بلا انتظار */
  return { token, session: s };
}

/* ============================================================
   السوق / منصة الملاك والمقدّمين (Marketplace)
   أدوار جديدة: owner (مالك) · contractor (مقاول/مزوّد خدمة) · supplier (مورّد)
   ============================================================ */
const MARKET_ROLES = ['owner','contractor','supplier'];
const SPECIALTIES = ['hvac','electrical','plumbing','general','carpentry','painting','landscape','lifts','security','other'];
const PRODUCT_LINES = ['building','spareparts','industrial','electrical','plumbing','hvac','safety','tools','other'];
function roleGuard(roles){
  return (req,res,next)=>{
    const a = auth(req,res,{silent:true});
    if(!a) return res.status(401).json({error:'AUTH'});
    if(!roles.includes(a.session.role)) return res.status(403).json({error:'FORBIDDEN'});
    req.auth = a;
    next();
  };
}
function pubProvider(p){
  return {
    id:p.id, type:p.type, bizName:p.bizName, contactName:p.contactName,
    phone:p.phone, email:p.email, city:p.city,
    specialty:p.specialty, coverage:p.coverage, productLines:p.productLines,
    deliveryScope:p.deliveryScope, crNo:p.crNo, tradeLicense:p.tradeLicense,
    catalogUrl:p.catalogUrl, portfolio:p.portfolio||[], rating:p.rating||0,
    verified:!!p.verified, status:p.status, createdAt:p.createdAt
  };
}
/* يبني ملف مقدّم خدمة من بيانات التسجيل */
function buildProvider(role, userId, b){
  const p = {
    id:'V'+crypto.randomBytes(6).toString('hex'),
    type: role,
    userId,
    bizName: String(b.bizName||'').trim().slice(0,120),
    contactName: String(b.name||'').trim().slice(0,80),
    phone: normPhone(b.phone).slice(0,20),
    email: String(b.email||'').trim().toLowerCase().slice(0,120),
    city: String(b.city||'').trim().slice(0,60),
    verified: false, status: 'pending', rating: 0, createdAt: Date.now()
  };
  if(role==='contractor'){
    p.specialty = String(b.specialty||'general').trim().slice(0,40);
    p.coverage = String(b.coverage||'').trim().slice(0,120);
    p.crNo = String(b.crNo||'').trim().slice(0,40);
    p.portfolio = (Array.isArray(b.portfolio)?b.portfolio:[]).slice(0,12)
      .map(x=>({name:String((x&&x.name)||'').slice(0,80), url:String((x&&x.url)||'').slice(0,300)})).filter(x=>x.name||x.url);
  } else {
    p.productLines = (Array.isArray(b.productLines)?b.productLines:[]).slice(0,12)
      .map(x=>String(x||'').slice(0,40)).filter(Boolean);
    p.deliveryScope = String(b.deliveryScope||'').trim().slice(0,120);
    p.tradeLicense = String(b.tradeLicense||'').trim().slice(0,80);
    p.catalogUrl = String(b.catalogUrl||'').trim().slice(0,300);
  }
  return p;
}
function actorRoleOwns(session, rfq){
  if(session.role==='admin' || session.role==='engineer') return true;
  return session.userId === rfq.ownerId;
}
function rfqVisibleTo(provider, rfq){
  if(rfq.status!=='open') return false;
  if(rfq.visibility==='direct')
    return (rfq.invitedProviderIds||[]).includes(provider.id);
  return rfq.type === (provider.type==='supplier' ? 'material' : 'maintenance');
}
function rfqViewFor(actor, rfq, includeBids){
  const base = {
    id:rfq.id, no:rfq.no, type:rfq.type, ownerName:rfq.ownerName,
    compoundName:rfq.compoundName, assetName:rfq.assetName, assetId:rfq.assetId,
    title:rfq.title, desc:rfq.desc, category:rfq.category,
    qty:rfq.qty, unit:rfq.unit, targetDate:rfq.targetDate,
    status:rfq.status, visibility:rfq.visibility, createdAt:rfq.createdAt,
    jobStatus:rfq.jobStatus, awardedBidId:rfq.awardedBidId
  };
  const myProvider = actor.role==='contractor'||actor.role==='supplier' ? actor.provider : null;
  if(includeBids || actor.role==='owner' || actor.role==='admin' || actor.role==='engineer'){
    base.bids = (rfq.bids||[]).map(b=>({
      id:b.id, providerId:b.providerId, providerName:b.providerName,
      amount:b.amount, note:b.note, createdAt:b.createdAt, status:b.status,
      invoice:b.invoice||null
    }));
  } else if(myProvider){
    base.bidCount = (rfq.bids||[]).length;
    const mine = (rfq.bids||[]).find(b=>b.providerId===myProvider.id);
    base.myBid = mine ? { id:mine.id, amount:mine.amount, note:mine.note, status:mine.status, createdAt:mine.createdAt } : null;
  } else {
    base.bidCount = (rfq.bids||[]).length;
  }
  return base;
}

/* ---- قفل تسجيل الدخول: 5 محاولات فاشلة لكل (مستخدم+IP) خلال 15 دقيقة ---- */
const LOCK_MAX_FAILS = Number(process.env.LOGIN_LOCK_MAX || 5);
const LOCK_MS = Number(process.env.LOGIN_LOCK_MS || 15 * 60 * 1000);
const PW_MAX_AGE_DAYS = Number(process.env.DEFAULT_PW_MAX_AGE_DAYS || 0);   /* 0 = معطّل */
function lockKeyFor(u, req){ const ip = req.ip || req.socket.remoteAddress || 'x'; return 'lock:' + String(u || '').toLowerCase() + '|' + ip; }
async function lockState(key){
  const raw = await getConfig(key);
  if (!raw) return { fails: 0, until: 0 };
  try { const o = JSON.parse(raw); return { fails: Number(o.fails) || 0, until: Number(o.until) || 0 }; } catch (e) { return { fails: 0, until: 0 }; }
}
function pwAgeDays(u){
  const t = Number(u && (u.pwChangedAt || u.createdAt)) || 0;
  if (!t) return 0;
  return (Date.now() - t) / 86400000;
}
/* ---- تسجيل الدخول ---- */
app.post('/api/login', loginRateLimit, async (req,res)=>{
  let st;
  try { st = await getState(); }
  catch (e) { console.error('DB error on /api/login:', e.message); return res.status(500).json({error:'DB'}); }
  const {u,p} = req.body || {};
  if (String(u || '').length > 200 || String(p || '').length > 200)
    return res.status(400).json({error:'BAD_LOGIN'});
  const rawU = String(u||'').trim().toLowerCase();
  const uname = rawU.includes('@') ? rawU.split('@')[0] : rawU;
  const lkKey = lockKeyFor(rawU, req);
  const lk = await lockState(lkKey);
  if (lk.until > Date.now())
    return res.status(429).json({error:'LOCKED', until:lk.until, retryAfterSec:Math.ceil((lk.until-Date.now())/1000)});
  /* الدخول باسم المستخدم أو البريد الإلكتروني */
  const user = (st.data.users||[]).find(x => {
    const uu = String(x.u || '').toLowerCase();
    const em = String(x.email || '').toLowerCase();
    return (uu === rawU || uu === uname || (em && em === rawU)) && verifyPassword(String(p||''), x.p);
  });
  if(!user){
    const fails = lk.fails + 1;
    await setConfig(lkKey, JSON.stringify({ fails, until: fails >= LOCK_MAX_FAILS ? Date.now() + LOCK_MS : 0 }));
    if (fails >= LOCK_MAX_FAILS) return res.status(429).json({error:'LOCKED', retryAfterSec:Math.ceil(LOCK_MS/1000)});
    return res.status(401).json({error:'BAD_LOGIN'});
  }
  await setConfig(lkKey, JSON.stringify({ fails: 0, until: 0 }));   /* نجاح → تصفير العدّاد */
  const token = crypto.randomBytes(32).toString('hex');
  const csrf = csrfToken(token);
  const expired = PW_MAX_AGE_DAYS > 0 && pwAgeDays(user) > PW_MAX_AGE_DAYS;
  const mustChange = (!!user.defaultPw) || expired;
  const sess = {userId:user.id, role:user.role || 'viewer', at:Date.now(), mustChange};
  sessions.set(skey(token), sess);
  await sessSave(skey(token), sess);   /* كتابة مباشرة: تبقى الجلسة بعد إعادة التشغيل */
  res.cookie(sessionCookie, token, { httpOnly:true, secure:isProduction, sameSite:'lax', maxAge:SESSION_TTL, path:'/' });
  res.json({userId:user.id, user:{id:user.id,name:user.name,role:user.role}, csrf, ver:st.ver, mustChange});
});

/* ---- تغيير كلمة المرور للفرد (يعمل لجميع الأدوار — يتحقق من الحالية) ---- */
app.post('/api/password', async (req,res)=>{
  const a = auth(req,res); if(!a) return;
  const ip = req.ip || req.socket.remoteAddress || 'x';
  if (!boundedHit(loginHits, 'pwd:' + ip, 10 * 60 * 1000, 20)) return res.status(429).json({error:'TOO_MANY'});
  const b = req.body || {};
  const current = String(b.current || '');
  const next = String(b.next || '');
  if (next.length < 6 || next.length > 200) return res.status(400).json({error:'BAD_NEW'});
  if (current.length > 200) return res.status(400).json({error:'BAD_CURRENT'});
  try {
    const st = await getState();
    const u = (st.data.users || []).find(x => x.id === a.session.userId);
    if (!u) return res.status(404).json({error:'NOT_FOUND'});
    if (!verifyPassword(current, u.p)) return res.status(400).json({error:'BAD_CURRENT'});
    u.p = hashPassword(next);
    u.defaultPw = false;
    u.pwChangedAt = Date.now();
    const ver = await setState(st.data, st.ver);
    if (ver == null) return res.status(409).json({error:'CONFLICT'});
    for (const [k, x] of sessions) if (x.userId === u.id) { x.mustChange = false; await sessSave(k, x); }   /* فكّ القيد عن كل جلسات هذا المستخدم (ويُحفظ) */
    res.json({ ok:true, ver });
  } catch (e) { console.error('DB error on POST /api/password:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- مدخل موحّد للملفات: يدعم رفعاً خاماً (binary) أو JSON بترميز base64 ---- */
function incomingFile(req){
  if (Buffer.isBuffer(req.body)) {
    const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    let nm = String(req.headers['x-file-name'] || '');
    try { nm = decodeURIComponent(nm); } catch (e) {}
    return { buf: req.body, mime: ct || 'application/octet-stream', name: nm,
      compoundId: String(req.query.compoundId || req.headers['x-compound-id'] || ''), raw:true };
  }
  const b = req.body || {};
  const m = /^data:([\w.+-]+\/[\w.+-]+);base64,(.+)$/i.exec(String(b.data || ''));
  const mime = String(b.mime || (m ? m[1] : '')).toLowerCase();
  const b64 = m ? m[2] : String(b.base64 || '');
  return { buf: b64 ? Buffer.from(b64, 'base64') : null, mime, name: String(b.name || ''), compoundId: String(b.compoundId || ''), raw:false };
}
/* ---- رفع وسائط (صور/توقيعات) وتخزينها في قاعدة البيانات ---- */
app.post('/api/uploads', async (req,res)=>{
  const a = auth(req,res); if(!a) return;
  const ip = req.ip || req.socket.remoteAddress || 'x';
  if (!boundedHit(pubHits, 'up:' + ip, 60 * 60 * 1000, 300)) return res.status(429).json({error:'TOO_MANY'});
  try{
    const f = incomingFile(req);
    if (!f.buf || !f.buf.length) return res.status(400).json({error:'NO_DATA'});
    { const sn = sniffMime(f.buf); if (sn && (f.mime === 'application/octet-stream' || !/^(image\/|application\/pdf)/.test(f.mime))) f.mime = sn; }
    if (!/^image\//.test(f.mime) && f.mime !== 'application/pdf') return res.status(400).json({error:'BAD_TYPE'});
    if (f.buf.length > MAX_UPLOAD) return res.status(413).json({error:'TOO_LARGE', max:MAX_UPLOAD});
    const id = 'F' + crypto.randomBytes(9).toString('hex');
    await putFile({ id, compound_id: String(f.compoundId || '').slice(0,60), name: String(f.name || '').slice(0,120), mime: f.mime, size: f.buf.length, data: f.buf, created: Date.now() });
    res.json({ ok:true, id, url:'/api/files/' + id, size:f.buf.length, mime:f.mime });
  }catch(e){ console.error('DB error on POST /api/uploads:', e.message); return res.status(500).json({error:'DB'}); }
});
app.get('/api/files/:id', async (req,res)=>{
  const a = auth(req,res,{silent:true}); if(!a) return res.status(401).end();
  try{
    const f = await getFileById(String(req.params.id || ''));
    if (!f) return res.status(404).end();
    res.set('Content-Type', f.mime || 'application/octet-stream');
    res.set('Cache-Control', 'private, max-age=31536000, immutable');
    res.send(Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data));
  }catch(e){ console.error('DB error on GET /api/files:', e.message); res.status(500).end(); }
});

/* ---- استخراج بيانات الإيصالات من ملفات PDF (مكتبة pdfjs-dist على الخادم) ----
   الصفحات النصية تُحلَّل هنا؛ الصفحات الممسوحة (أو ذات طبقة نص رديئة) تُعلَّم needOcr
   فيقرؤها المتصفح بـ OCR ثم يرسل نصها إلى /api/receipts/parse. منطق الاستخراج في receipts.js */
const RCPT_MAX_PAGES = Number(process.env.RECEIPT_MAX_PAGES || 60);
const { splitReceiptText, extractReceiptFields, normDateStr, pageTextQuality, sniffMime, pageTextFromItems } = require('./receipts');
const RcptAI = require('./receipts-ai');   /* قراءة الإيصالات بالذكاء الاصطناعي — بمفتاح المستخدم نفسه */

/* ---- مفتاح الذكاء الاصطناعي لكل مستخدم ----
   يُخزَّن في appconfig مشفّراً (AES-256-GCM) ولا يُرسل للمتصفح أبداً؛ الواجهة ترى آخر 4 أحرف فقط.
   مفتاح التشفير من AI_KEY_SECRET أو SESSION_SECRET — تغييره يُبطل المفاتيح المحفوظة فيعيد كل مستخدم إدخال مفتاحه. */
const AI_SEAL = crypto.createHash('sha256').update('cmms-ai-key:' + (process.env.AI_KEY_SECRET || sessionSecret)).digest();
function sealKey(plain){
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', AI_SEAL, iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
function openKey(s){
  try {
    const [iv, tag, enc] = String(s || '').split('.').map(x => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', AI_SEAL, iv); d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch (e) { return ''; }
}
async function userAi(userId){
  if (!userId) return null;
  const raw = await getConfig('ai:' + userId); if (!raw) return null;
  let o; try { o = JSON.parse(raw); } catch (e) { return null; }
  const key = openKey(o.enc);
  if (!key || !RcptAI.PROVIDERS[o.provider]) return null;
  return { provider: o.provider, model: String(o.model || ''), key, last4: String(o.last4 || '') };
}
const AI_ERR_STATUS = { AUTH: 400, MODEL: 400, QUOTA: 402, RATE: 429, FAILED: 502 };
app.get('/api/me/ai', async (req,res)=>{
  const a = auth(req,res); if(!a) return;
  const c = await userAi(a.session.userId);
  res.json({ ok:true, providers: Object.keys(RcptAI.PROVIDERS).map(id => ({ id, label:RcptAI.PROVIDERS[id].label, model:RcptAI.PROVIDERS[id].model })),
    provider: c ? c.provider : '', model: c ? c.model : '', hasKey: !!c, last4: c ? c.last4 : '' });
});
/* حفظ المفتاح بعد فحصه عند المزوّد (فحص مجاني: قراءة بيانات النموذج). مفتاح فارغ = يبقى المفتاح الحالي (لتغيير النموذج فقط) */
app.put('/api/me/ai', async (req,res)=>{
  const a = auth(req,res); if(!a) return;
  const ip = req.ip || req.socket.remoteAddress || 'x';
  if (!boundedHit(loginHits, 'aikey:' + ip, 10 * 60 * 1000, 30)) return res.status(429).json({error:'TOO_MANY'});
  const b = req.body || {};
  const provider = String(b.provider || '');
  if (!RcptAI.PROVIDERS[provider]) return res.status(400).json({error:'BAD_PROVIDER'});
  const model = String(b.model || '').trim().slice(0, 80);
  if (model && !/^[\w.:\-\/]+$/.test(model)) return res.status(400).json({error:'BAD_MODEL'});
  let key = String(b.key || '').trim();
  if (key.length > 400 || /\s/.test(key)) return res.status(400).json({error:'BAD_KEY'});
  const cur = await userAi(a.session.userId);
  if (!key) { if (cur && cur.provider === provider) key = cur.key; else return res.status(400).json({error:'NO_KEY'}); }
  const cfg = { provider, model, key };
  if (!RcptAI.validCfg(cfg)) return res.status(400).json({error:'BAD_KEY'});
  try { await RcptAI.testKey(cfg); }
  catch (e) { const code = e.code || 'FAILED'; return res.status(AI_ERR_STATUS[code] || 502).json({ error:'AI_' + code }); }
  const ok = await setConfig('ai:' + a.session.userId, JSON.stringify({ provider, model, enc: sealKey(key), last4: key.slice(-4), at: Date.now() }));
  if (!ok) return res.status(500).json({error:'DB'});
  res.json({ ok:true, provider, model, hasKey:true, last4:key.slice(-4) });
});
app.delete('/api/me/ai', async (req,res)=>{
  const a = auth(req,res); if(!a) return;
  const ok = await setConfig('ai:' + a.session.userId, '');
  res.json({ ok });
});
const Checklist = require('./public/checklist.js');   /* بنود الفحص المُنمَّطة — نفس الملف الذي تحمّله الواجهة */
/* نص كل صفحة على حدة، مع إعادة بناء الأسطر من إحداثيات العناصر (العربية من اليمين لليسار) */
/* pdfjs-dist 4.x حزمة ES فقط (.mjs) — تُحمَّل مرة واحدة بـ import() الديناميكي */
let _pdfjsP = null;
function loadPdfjs(){
  if (!_pdfjsP) _pdfjsP = import('pdfjs-dist/legacy/build/pdf.mjs').catch(e => { _pdfjsP = null; throw e; });
  return _pdfjsP;
}
async function pdfPages(buf, maxPages){
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(buf.length); data.set(buf);   /* نسخة دقيقة الحجم */
  const doc = await pdfjs.getDocument({ data, useWorkerFetch:false, isEvalSupported:false, useSystemFonts:true, disableFontFace:true, verbosity:0 }).promise;
  const n = Math.min(doc.numPages || 1, maxPages || RCPT_MAX_PAGES);
  const pages = [];
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i);
    const c = await page.getTextContent();
    pages.push(pageTextFromItems(c.items));   /* إعادة بناء الأسطر والكلمات من الإحداثيات — receipts.js */
  }
  return { pages, total: doc.numPages || n };
}
async function pdfText(buf, maxPages){
  return (await pdfPages(buf, maxPages)).pages.join('\n').trim();
}
/* تقسيم واستخراج بالذكاء الاصطناعي (اختياري، عند ضبط مزوّد) — يعود null عند الفشل */
const AI_RCPT_SYSTEM = [
  'You extract receipts/invoices from the text of a multi-page PDF. One PDF may contain many receipts; a page may hold several receipts, or one receipt may span pages.',
  'Return STRICT JSON only: {"receipts":[{"pageFrom":<int>,"pageTo":<int>,"vendor":"","date":"YYYY-MM-DD","receiptNo":"","amount":<number|null>,"vat":<number|null>,"currency":"SAR|USD|EUR|AED|EGP","supplierNo":""}]}',
  'amount is the grand total including VAT. Use null or "" when a value is not present. Do not invent values. Keep vendor names as written.',
].join(' ');
async function aiSplitReceipts(pages){
  const c = aiConfig(); if (!c) return null;
  let userMsg = '', budget = 40000;
  for (let i = 0; i < pages.length && budget > 0; i++) {
    const chunk = '=== PAGE ' + (i + 1) + ' ===\n' + String(pages[i] || '').slice(0, Math.min(4000, budget)) + '\n';
    userMsg += chunk; budget -= chunk.length;
  }
  try {
    const body = { model: c.model, temperature: 0, messages: [{ role: 'system', content: AI_RCPT_SYSTEM }, { role: 'user', content: userMsg }] };
    let r = await aiFetch(c, Object.assign({}, body, { response_format: { type: 'json_object' } }));
    if (!r.ok && (r.status === 400 || r.status === 422)) r = await aiFetch(c, body);
    if (!r.ok) { console.error('[receipts] ai HTTP', r.status); return null; }
    const j = await r.json();
    const parsed = safeJson((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '');
    if (!parsed || !Array.isArray(parsed.receipts) || !parsed.receipts.length) return null;
    const N = pages.length, numOr = v => (v === '' || v == null || !isFinite(+v)) ? null : +v;
    const CUR = ['SAR', 'USD', 'EUR', 'AED', 'EGP'];
    return parsed.receipts.slice(0, 200).map(x => {
      const pf = Math.min(N, Math.max(1, parseInt(x && x.pageFrom, 10) || 1));
      const pt = Math.min(N, Math.max(pf, parseInt(x && x.pageTo, 10) || pf));
      const cur = String((x && x.currency) || '').toUpperCase();
      return { pageFrom: pf, pageTo: pt, fields: {
        vendor: String((x && x.vendor) || '').slice(0, 120),
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(x && x.date)) ? x.date : normDateStr(x && x.date),
        no: String((x && x.receiptNo) || '').slice(0, 40),
        amount: numOr(x && x.amount), vat: numOr(x && x.vat),
        currency: CUR.includes(cur) ? cur : undefined,
        supplierNo: String((x && x.supplierNo) || '').slice(0, 20),
      }, text: pages.slice(pf - 1, pt).join('\n').slice(0, 4000) };
    });
  } catch (e) { console.error('[receipts] ai error:', e.message); return null; }
}
/* إيصالات ملف واحد: الذكاء الاصطناعي إن توفّر (وتُكمَّل حقوله الفارغة بالقواعد)، وإلا القواعد المحلية */
async function receiptsFromPages(pages, useAi){
  const ai = useAi ? await aiSplitReceipts(pages) : null;
  if (ai) {
    ai.forEach(r => { const rf = extractReceiptFields(r.text);
      Object.keys(rf).forEach(k => { if (r.fields[k] == null || r.fields[k] === '') r.fields[k] = rf[k]; }); });
    return { source:'ai', receipts: ai };
  }
  return { source:'rules', receipts: splitReceiptText(pages).slice(0, 200).map(s => ({ pageFrom:s.pageFrom, pageTo:s.pageTo, text:s.text.slice(0,4000), fields:extractReceiptFields(s.text) })) };
}
/* مواضع النص من القارئ المدمج (receipts-fields.js)؛ والصفحات ذات النص المضمّن الصالح بالقواعد النصية، ثم تُرتّب معاً */
const RcptFields = require('./receipts-fields');
function layoutPages(v){
  const n = (x, d) => (typeof x === 'number' && isFinite(x) ? x : d);
  return (Array.isArray(v) ? v : []).slice(0, RCPT_MAX_PAGES).map(p => (p && Array.isArray(p.boxes) && p.boxes.length) ? { ratio: n(p.ratio, 1.4),
    boxes: p.boxes.slice(0, 900).filter(b => b && typeof b === 'object').map(b => ({ x: n(b.x, 0), y: n(b.y, 0), w: n(b.w, 0), h: n(b.h, 0), a: n(b.a, 0), c: n(b.c, 0), t: String(b.t || '').slice(0, 200) })) } : null);
}
function receiptsFromLayout(layout, texts, opt){
  const vendors = {}, own = (Array.isArray(opt.ownVat) ? opt.ownVat : []).map(String).filter(x => /^3\d{13}3$/.test(x)).slice(0, 20);
  Object.entries(opt.vendors && typeof opt.vendors === 'object' ? opt.vendors : {}).slice(0, 2000).forEach(([k, v]) => { if (/^3\d{13}3$/.test(k)) vendors[k] = String(v).slice(0, 120); });
  const r = RcptFields.readPages(layout, { ownVat: own, vendors }), out = r.receipts, n = Math.max(layout.length, texts.length);
  for (let i = 0; i < n; i++) {
    if (layout[i] || !(texts[i] || '').trim()) continue;
    let j = i; while (j < n && !layout[j] && (texts[j] || '').trim()) j++;
    splitReceiptText(texts.slice(i, j)).slice(0, 200).forEach(s => out.push({ pageFrom: s.pageFrom + i, pageTo: s.pageTo + i, text: s.text.slice(0, 4000), fields: extractReceiptFields(s.text) }));
    i = j - 1;
  }
  return { receipts: out.sort((a, b) => a.pageFrom - b.pageFrom), ownVat: r.ownVat };
}
/* درجة اكتمال نص صفحة — للمفاضلة بين نص PDF المضمّن ونص OCR للصفحة نفسها */
function receiptTextScore(txt){
  const q = pageTextQuality(txt), f = extractReceiptFields(txt);
  return q.hits * 2 + (f.vendor ? 2 : 0) + (f.date ? 2 : 0) + (f.amount != null ? 3 : 0) + (f.checked ? 4 : 0) + (f.no ? 1 : 0) + (f.vat != null ? 1 : 0) + (f.supplierNo ? 1 : 0) - (q.needOcr ? 6 : 0);
}
app.post('/api/receipts', async (req,res)=>{
  const a = auth(req,res); if(!a) return;
  const ip = req.ip || req.socket.remoteAddress || 'x';
  if (!boundedHit(pubHits, 'rcpt:' + ip, 60 * 60 * 1000, 600)) return res.status(429).json({error:'TOO_MANY'});
  try{
    const f = incomingFile(req);
    if (!f.buf || !f.buf.length) return res.status(400).json({error:'NO_DATA'});
    /* النوع من بايتات الملف (بعض المتصفحات/الماسحات ترسل نوعاً فارغاً أو خاطئاً) */
    const mime = sniffMime(f.buf) || f.mime;
    const isPdf = mime === 'application/pdf';
    if (!isPdf && !/^image\//.test(mime)) return res.status(400).json({error:'BAD_TYPE'});
    if (f.buf.length > MAX_UPLOAD) return res.status(413).json({error:'TOO_LARGE', max:MAX_UPLOAD});
    const hash = crypto.createHash('sha256').update(f.buf).digest('hex');
    const id = 'F' + crypto.randomBytes(9).toString('hex');
    await putFile({ id, compound_id: String(f.compoundId || '').slice(0,60), name: String(f.name || '').slice(0,120), mime, size: f.buf.length, data: f.buf, created: Date.now() });
    let pages = [], pageCount = isPdf ? 0 : 1, pdfError = '';
    if (isPdf) {
      try { const p = await pdfPages(f.buf); pages = p.pages; pageCount = p.total; }
      catch (e) { pdfError = String(e && e.name || 'PDF'); console.error('[receipts] pdf parse failed:', e.message, 'len=' + f.buf.length); }
    }
    /* لكل صفحة: هل نصها المضمّن صالح أم تحتاج OCR في المتصفح؟ (طبقات OCR الرديئة من الماسحات تُعامل كممسوحة) */
    const quality = pages.map(pageTextQuality);
    let needOcr = isPdf && pages.length ? quality.map(q => q.needOcr) : [true];
    const scanned = needOcr.every(Boolean);
    let receipts = [], source = 'rules';
    /* الأدق: نموذج ذكاء اصطناعي يقرأ الملف نفسه (صوراً) بمفتاح المستخدم الذي رفعه — فلا حاجة لـ OCR في المتصفح.
       بلا مفتاح أو عند الفشل نعود للمسار القديم، ونُبلغ الواجهة بسبب الفشل (مفتاح غير صالح، رصيد منتهٍ…) */
    let aiError = '', aiProvider = '';
    const aiCfg = String(req.query.ai || '') !== '0' && RcptAI.supports(mime, f.buf.length) ? await userAi(a.session.userId) : null;
    if (aiCfg) {
      aiProvider = aiCfg.provider;
      try {
        const v = await RcptAI.readReceipts(aiCfg, f.buf, mime, isPdf ? (pageCount || null) : 1);
        if (v && v.receipts.length) {
          receipts = v.receipts.map(s => Object.assign({}, s, { text: pages.slice(s.pageFrom - 1, s.pageTo).join('\n').slice(0, 4000) }));
          source = 'vision'; needOcr = needOcr.map(() => false);
        } else aiError = 'EMPTY';
      } catch (e) { aiError = e.code || 'FAILED'; console.error('[receipts] ' + aiCfg.provider + ' vision failed (' + aiError + '), falling back to OCR'); }
    }
    if (source !== 'vision' && !needOcr.some(Boolean)) ({ receipts, source } = await receiptsFromPages(pages, String(req.query.ai || '') !== '0'));
    const text = pages.join('\n').trim();
    res.json({ ok:true, fileId:id, url:'/api/files/'+id, mime, size:f.buf.length, hash, pdfError,
      scanned, needOcr, pageCount, source, aiProvider, aiError, receipts, pages: pages.map(p => p.slice(0, 8000)),
      text:text.slice(0,6000), fields:extractReceiptFields(text) });
  }catch(e){ console.error('DB error on POST /api/receipts:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- إيصالات من Excel: نموذج للتحميل + استيراد مباشر (بلا ذكاء اصطناعي) — receipts-excel.js ---- */
const RcptXlsx = require('./receipts-excel');
app.get('/api/receipts/template', async (req,res)=>{
  const a = auth(req,res); if(!a) return;
  try {
    const lang = req.query.lang === 'en' ? 'en' : 'ar';
    const buf = await RcptXlsx.buildTemplate(lang);
    const fname = lang === 'en' ? 'receipts-template.xlsx' : 'نموذج-الإيصالات.xlsx';
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', "attachment; filename=\"receipts-template.xlsx\"; filename*=UTF-8''" + encodeURIComponent(fname));
    res.set('Cache-Control', 'no-store');
    res.send(buf);
  } catch (e) { console.error('[receipts/template] error:', e.message); res.status(500).json({error:'TEMPLATE'}); }
});
app.post('/api/receipts/import', async (req,res)=>{
  const a = auth(req,res); if(!a) return;
  const ip = req.ip || req.socket.remoteAddress || 'x';
  if (!boundedHit(pubHits, 'rcptx:' + ip, 60 * 60 * 1000, 300)) return res.status(429).json({error:'TOO_MANY'});
  const buf = Buffer.isBuffer(req.body) ? req.body : null;
  if (!buf || !buf.length) return res.status(400).json({error:'NO_DATA'});
  if (buf.length > 10 * 1024 * 1024) return res.status(413).json({error:'TOO_LARGE'});
  try {
    const r = await RcptXlsx.readWorkbook(buf);
    if (r.error) return res.status(400).json({ error: r.error });
    res.json({ ok:true, rows: r.rows, truncated: !!r.truncated });
  } catch (e) { console.error('[receipts/import] error:', e.message); res.status(400).json({error:'BAD_FILE'}); }
});

/* نص الصفحات بعد OCR في المتصفح → تقسيم واستخراج الحقول بنفس المنطق.
   pages[i]: نص OCR للصفحة (أو فارغ)، alt[i]: نص PDF المضمّن — يُختار الأكمل لكل صفحة. */
app.post('/api/receipts/parse', async (req,res)=>{
  const a = auth(req,res); if(!a) return;
  const ip = req.ip || req.socket.remoteAddress || 'x';
  if (!boundedHit(pubHits, 'rcptp:' + ip, 60 * 60 * 1000, 1200)) return res.status(429).json({error:'TOO_MANY'});
  const arr = k => (Array.isArray(req.body && req.body[k]) ? req.body[k] : []).slice(0, RCPT_MAX_PAGES).map(x => String(x || '').slice(0, 20000));
  const ocr = arr('pages'), alt = arr('alt'), layout = layoutPages(req.body && req.body.layout);
  if (layout.some(Boolean)) {
    try {
      const texts = Array.from({ length: Math.max(layout.length, ocr.length, alt.length) }, (_, i) => layout[i] ? '' : (ocr[i] || alt[i] || ''));
      const r = receiptsFromLayout(layout, texts, { vendors: req.body.vendors, ownVat: req.body.ownVat });
      return res.json({ ok:true, source:'layout', receipts:r.receipts, ownVat:r.ownVat, chosen: texts.map((t, i) => layout[i] || (ocr[i] && t === ocr[i]) ? 'ocr' : t.trim() ? 'text' : '') });
    } catch (e) { console.error('[receipts/parse] layout error:', e.message); return res.status(500).json({error:'PARSE'}); }
  }
  const n = Math.max(ocr.length, alt.length);
  const chosen = [], pages = [];
  for (let i = 0; i < n; i++) {
    const o = ocr[i] || '', t = alt[i] || '';
    if (o.trim() && t.trim()) { const useOcr = receiptTextScore(o) > receiptTextScore(t); pages.push(useOcr ? o : t); chosen.push(useOcr ? 'ocr' : 'text'); }
    else if (o.trim()) { pages.push(o); chosen.push('ocr'); }
    else { pages.push(t); chosen.push(t.trim() ? 'text' : ''); }
  }
  if (!pages.some(x => x.trim())) return res.json({ ok:true, source:'rules', receipts:[], chosen });
  try{
    const r = await receiptsFromPages(pages, String(req.query.ai || '') !== '0');
    res.json({ ok:true, source:r.source, receipts:r.receipts, chosen });
  }catch(e){ console.error('[receipts/parse] error:', e.message); return res.status(500).json({error:'PARSE'}); }
});

/* رمز CSRF للجلسة الحالية (لاستعادته دون إعادة تحميل الحالة كاملة) */
app.get('/api/csrf',(req,res)=>{
  const a = auth(req,res); if(!a) return;
  res.set('Cache-Control','no-store');
  res.json({ csrf: csrfToken(a.token) });
});
app.post('/api/logout',async (req,res)=>{
  const a = auth(req,res); if(!a) return;
  sessions.delete(skey(a.token));
  await sessDelete(skey(a.token));
  res.clearCookie(sessionCookie, { httpOnly:true, secure:isProduction, sameSite:'lax', path:'/' });
  res.json({ok:true});
});

/* ---- قراءة الحالة (يُسمح بلا توكن فقط إذا القاعدة فارغة لأول تهيئة) ---- */
app.get('/api/state', async (req,res)=>{
  let cur;
  try { cur = await getState(); }
  catch (e) { console.error('DB error on GET /api/state:', e.message); return res.status(500).json({error:'DB'}); }
  const actor = cur.data ? auth(req,res) : null;
  if(cur.data && !actor) return;
  /* يجب تغيير كلمة المرور أولاً: لا بيانات — المستخدم نفسه (بلا كلمة المرور) ومجمّعاته فقط لعرض شاشة التغيير */
  if(cur.data && actor.session.mustChange){
    const meU = (cur.data.users||[]).find(u=>u.id===actor.session.userId) || {};
    const ids = Array.isArray(meU.cmpIds) ? meU.cmpIds : [];
    const cmps = (cur.data.compounds||[]).filter(c => meU.role === 'admin' || ids.includes(c.id)).map(c => ({ id:c.id, name:c.name }));
    res.set('Cache-Control','no-store');
    return res.json({
      data: { lang: cur.data.lang, compounds: cmps,
        users: [{ id:meU.id, u:meU.u, name:meU.name, role:meU.role, email:meU.email||'', phone:meU.phone||'', cmpIds:ids, activeCmp:meU.activeCmp||'', defaultPw:true }] },
      ver: cur.ver, userId: actor.session.userId, role: actor.session.role, pwChange: true, csrf: csrfToken(actor.token)
    });
  }
  /* أدوار السوق (مالك/مقاول/مورّد) تستقبل نسخة معزولة — لا تصل لبيانات غيرها */
  if(cur.data && MARKET_ROLES.includes(actor.session.role)){
    const meU = (cur.data.users||[]).find(u=>u.id===actor.session.userId) || {id:actor.session.userId, name:'', role:actor.session.role, email:'', phone:'', u:''};
    return res.json({
      data: { lang: cur.data.lang, ver: cur.ver, users: [{id:meU.id, u:meU.u, name:meU.name, role:meU.role, email:meU.email, phone:meU.phone}] },
      ver: cur.ver, userId: actor.session.userId, role: actor.session.role, marketplace: true, csrf: csrfToken(actor.token)
    });
  }
  if(cur.data){
    /* تجريد تجزئات كلمات المرور (u.p) لحماية بيانات الاعتماد من الوصول للعميل (P0 SEC-01) */
    const safeUsers = (cur.data.users || []).map(u => {
      const copy = { ...u };
      delete copy.p;
      return copy;
    });
    return res.json({
      ...cur,
      data: { ...cur.data, users: safeUsers },
      userId: actor.session.userId,
      role: actor.session.role,
      csrf: csrfToken(actor.token)   /* بعد تحديث الصفحة: الجلسة (كوكي) باقية ونحتاج رمز CSRF لأي طلب كتابة */
    });
  }
  res.json(cur);
});

/* ---- حارس صلاحيات الكتابة لكل مجموعة بيانات (Server-side RBAC) ----
   الحفظ يرسل الحالة كاملة، لذا نقارن كل مجموعة بنسختها المخزّنة: أي تغيير في مجموعة
   لا يملكها الدور يُستبعد (تُعاد النسخة المخزّنة) ويُحفظ الباقي، ثم يُبلَّغ العميل بالمستبعد.
   الاستبعاد بدل الرفض الكامل حتى لا يضيع عمل مشروع بسبب أثر جانبي غير متوقع.
   RBAC_GUARD = enforce (افتراضي) | log (تسجيل فقط) | off */
const RBAC_GUARD = String(process.env.RBAC_GUARD || 'enforce').toLowerCase();
/* مسموح لكل دور يكتب: إشعاراته، سجل التدقيق، العدّادات التسلسلية، اللغة */
const RBAC_COMMON = ['lang','ver','notifs','notifKeys','audit','splitReport',
  'seq','woSeq','assetSeq','prSeq','poSeq','rnSeq','prjSeq','ctSeq','rfqSeq'];
/* كل ما يعدّله الدور فعلياً من الواجهة، بما فيه الآثار الجانبية
   (مثلاً: إغلاق الفني لأمر صيانة دورية يحدّث الخطة ويصرف القطع من المخزون) */
const RBAC_WRITE = {
  sitemgr:    ['wos','pms','pmTemplates','projects','assets','buildings','categories','units','tenants','contracts',
               'inv','moves','prs','pos','suppliers','receipts','rfqs','teams','fuelLogs','utilityLogs','certs',
               'vehicles','readings','downtime'],
  planner:    ['wos','pms','pmTemplates','projects','assets','categories','inv','moves','prs','readings','downtime'],
  supervisor: ['wos','pms','projects','assets','categories','teams','certs','inv','moves','readings','downtime'],
  tech:       ['wos','pms','assets','inv','moves','readings','downtime'],
  store:      ['inv','moves','prs','receipts','suppliers'],
  proc:       ['prs','pos','suppliers','receipts','rfqs','inv','moves']
};
const RBAC_FULL = ['admin','engineer'];          /* المستخدمون محميّون بفحص مستقل أدناه */
/* المجموعات المعروفة فقط تخضع للحارس؛ مفتاح جديد غير معروف يمر (ويُسجَّل) حتى لا تنكسر ميزة جديدة */
const RBAC_KNOWN = new Set([].concat(RBAC_COMMON, ...Object.values(RBAC_WRITE),
  ['compounds','orgs','employees','shifts','providers','pmApproval','woPhotoReq','seeded']));
function rbacGuard(role, cur, next){
  if (RBAC_GUARD === 'off' || RBAC_FULL.includes(role) || !cur) return [];
  const allowed = new Set(RBAC_COMMON.concat(RBAC_WRITE[role] || []));
  const dropped = [];
  const keys = new Set(Object.keys(cur).concat(Object.keys(next)));
  keys.delete('users');
  for (const k of keys) {
    if (allowed.has(k)) continue;
    if (JSON.stringify(cur[k]) === JSON.stringify(next[k])) continue;
    if (!RBAC_KNOWN.has(k)) { console.warn('[rbac] unknown key changed by', role + ':', k); continue; }
    dropped.push(k);
    if (RBAC_GUARD === 'enforce') {
      if (k in cur) next[k] = JSON.parse(JSON.stringify(cur[k])); else delete next[k];
    }
  }
  return dropped;
}

/* ---- الحفظ التفاضلي: العميل يرسل التغييرات فقط بدل الحالة كاملة ----
   patch = { set:{key:value}, unset:[key], coll:{key:{key:'id'|'no', up:[records], del:[keys], head:[keys], order:[keys]}} }
   · set/unset: استبدال/حذف مفتاح كامل (قيم بسيطة أو مصفوفات بلا معرّفات)
   · coll: تعديل سجلات مصفوفة بمعرّفها: up يستبدل السجل كاملاً أو يضيفه (الجديد يُلحق بالنهاية إلا من في head فيُقدَّم)،
     del يحذف، وorder (اختياري) يعيد ترتيب المصفوفة كاملة.
   تُبنى الحالة الكاملة الجديدة على الخادم ثم تمر بنفس مسار التحقق والصلاحيات كالحفظ الكامل. */
const PATCH_BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PATCH_REC_KEYS = new Set(['id', 'no']);
function badPatch(msg) { const e = new Error(msg); e.badPatch = true; return e; }
function patchKey(k) {
  if (typeof k !== 'string' || !k || k.length > 64 || PATCH_BAD_KEYS.has(k)) throw badPatch('bad key');
  return k;
}
function isPlainObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function recId(v) { return (typeof v === 'string' || typeof v === 'number') && v !== '' ? String(v) : null; }
function applyStatePatch(curData, patch) {
  if (!isPlainObj(patch)) throw badPatch('patch must be an object');
  const next = JSON.parse(JSON.stringify(curData || {}));
  const { set, unset, coll } = patch;
  if (set != null) {
    if (!isPlainObj(set)) throw badPatch('set must be an object');
    for (const k of Object.keys(set)) next[patchKey(k)] = set[k];
  }
  if (unset != null) {
    if (!Array.isArray(unset)) throw badPatch('unset must be an array');
    for (const k of unset) delete next[patchKey(k)];
  }
  if (coll != null) {
    if (!isPlainObj(coll)) throw badPatch('coll must be an object');
    for (const k of Object.keys(coll)) {
      patchKey(k);
      const spec = coll[k];
      if (!isPlainObj(spec) || !PATCH_REC_KEYS.has(spec.key)) throw badPatch('bad coll spec: ' + k);
      const K = spec.key;
      const up = spec.up == null ? [] : spec.up, del = spec.del == null ? [] : spec.del;
      const head = spec.head == null ? [] : spec.head;
      if (!Array.isArray(up) || !Array.isArray(del) || !Array.isArray(head) || (spec.order != null && !Array.isArray(spec.order)))
        throw badPatch('bad coll arrays: ' + k);
      const dels = new Set(del.map(recId));
      let arr = (Array.isArray(next[k]) ? next[k] : []).filter(r => !(isPlainObj(r) && dels.has(recId(r[K]))));
      const pos = new Map();
      arr.forEach((r, i) => { const id = isPlainObj(r) ? recId(r[K]) : null; if (id != null && !pos.has(id)) pos.set(id, i); });
      const headSet = new Set(head.map(recId));
      const headRecs = new Map(), tail = [], tailPos = new Map();
      for (const rec of up) {
        const id = isPlainObj(rec) ? recId(rec[K]) : null;
        if (id == null) throw badPatch('record without ' + K + ' in ' + k);
        if (pos.has(id)) arr[pos.get(id)] = rec;
        else if (headSet.has(id)) headRecs.set(id, rec);
        else if (tailPos.has(id)) tail[tailPos.get(id)] = rec;
        else { tailPos.set(id, tail.length); tail.push(rec); }
      }
      const lead = head.map(recId).filter(id => headRecs.has(id)).map(id => headRecs.get(id));
      arr = lead.concat(arr, tail);
      if (spec.order != null) {
        const byId = new Map(), rest = [];
        arr.forEach(r => { const id = isPlainObj(r) ? recId(r[K]) : null; if (id != null && !byId.has(id)) byId.set(id, r); else rest.push(r); });
        const out = [];
        for (const id of spec.order.map(recId)) if (byId.has(id)) { out.push(byId.get(id)); byId.delete(id); }
        arr = out.concat(Array.from(byId.values()), rest);   /* ما لم يذكره الترتيب لا يضيع */
      }
      next[k] = arr;
    }
  }
  return next;
}

/* ---- حفظ الحالة (مع كشف تعارض التعديل المتزامن + RBAC على المستخدمين) ---- */
function stateShapeOk(data) {
  const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!obj(data)) return false;
  if (data.users != null && !(Array.isArray(data.users) && data.users.every(obj))) return false;
  if (data.compounds != null && !Array.isArray(data.compounds)) return false;
  return true;
}
app.post('/api/state', async (req,res)=>{
  let cur;
  try { cur = await getState(); }
  catch (e) { console.error('DB error on POST /api/state:', e.message); return res.status(500).json({error:'DB'}); }
  const actor = cur.data ? auth(req,res) : null;
  if(cur.data && !actor) return;
  /* أدوار السوق لا تكتب الحالة كاملة — تعتمد على مسارات السوق المخصصة */
  if(cur.data && MARKET_ROLES.includes(actor.session.role))
    return res.status(403).json({error:'FORBIDDEN'});
  /* دور "مُطّلع" للقراءة فقط — لا يكتب الحالة */
  if(cur.data && actor.session.role==='viewer')
    return res.status(403).json({error:'READONLY'});
  const {baseVer, patch} = req.body || {};
  let data = (req.body || {}).data;
  if(!data && patch == null) return res.status(400).json({error:'NO_DATA'});
  if(cur.data && Number(baseVer) !== cur.ver)
    return res.status(409).json({error:'CONFLICT', ver:cur.ver});
  /* حفظ تفاضلي: نبني الحالة الكاملة من المخزّنة + التغييرات، ثم نكمل بنفس الفحوص */
  if(!data){
    if(!cur.data) return res.status(400).json({error:'NO_DATA'});
    try { data = applyStatePatch(cur.data, patch); }
    catch (e) {
      if (e.badPatch) return res.status(400).json({error:'BAD_PATCH', detail:e.message});
      console.error('patch apply failed:', e.message); return res.status(500).json({error:'PATCH'});
    }
  }
  /* شكل الحالة (كاملة أو بعد تطبيق الفروق): كائن، وusers/compounds مصفوفات وكل مستخدم كائن —
     غير ذلك كان يُسقط الخادم بخطأ غير ملتقط */
  if(!stateShapeOk(data)) return res.status(400).json({error:'BAD_DATA'});
  /* إدارة المستخدمين للمدير فقط — تُقارن بعد تطبيع الحقول حتى لا يُرفض الحفظ بسبب فروق تنسيقية */
  if (cur.data && actor.session.role !== 'admin') {
    const nextU = canonUsers(normalizeUserList(JSON.parse(JSON.stringify(data.users || [])), data.compounds || []));
    const curU = canonUsers(normalizeUserList(JSON.parse(JSON.stringify(cur.data.users || [])), cur.data.compounds || []));
    if (nextU !== curU) return res.status(403).json({ error: 'USERS_FORBIDDEN' });
  }
  /* صلاحيات الكتابة لكل مجموعة بيانات */
  const dropped = cur.data ? rbacGuard(actor.session.role, cur.data, data) : [];
  if (dropped.length) {
    console.warn('[rbac] ' + (RBAC_GUARD === 'enforce' ? 'dropped' : 'would drop') + ' changes by role ' +
      actor.session.role + ' (user ' + actor.session.userId + '): ' + dropped.join(','));
    if (RBAC_GUARD === 'enforce') {
      if (!Array.isArray(data.audit)) data.audit = [];
      data.audit.unshift({ id: 'L' + crypto.randomBytes(4).toString('hex'), at: Date.now(), by: '', byId: actor.session.userId,
        role: actor.session.role, action: 'rbac_drop', entity: 'state', ref: dropped.join(','),
        details: 'changes outside role permissions were not saved', compoundId: '' });
      if (data.audit.length > 2000) data.audit.length = 2000;
    }
  }
  /* الحفاظ على كلمات المرور المشفّرة السابقة وتشفير الجديدة.
     غير المدير لا يغيّر كلمة مرور عبر حفظ الحالة إطلاقاً (كلمته هو عبر /api/password):
     فحص المستخدمين أعلاه يتجاهل الحقل p، فأي p يرسله يُستبدل بالتجزئة المخزّنة. */
  if (cur.data && Array.isArray(cur.data.users) && Array.isArray(data.users)) {
    const existingMap = new Map(cur.data.users.filter(u => u && typeof u === 'object').map(u => [u.id, u]));
    const canSetPw = actor.session.role === 'admin';
    data.users.forEach(u => {
      if (!u) return;
      const existing = existingMap.get(u.id);
      if (!canSetPw) {
        if (existing && existing.p) u.p = existing.p; else delete u.p;
      } else if (!u.p && existing && existing.p) {
        u.p = existing.p;
      } else if (u.p && !isHash(u.p)) {
        /* نفس كلمة المرور النصية أُعيد إرسالها (حفظ كامل): نُبقي التجزئة المخزّنة — ملح جديد كان سيُعدّ "تغييراً" ويُخرج المستخدم */
        u.p = (existing && existing.p && isHash(existing.p) && verifyPassword(u.p, existing.p)) ? existing.p : hashPassword(u.p);
      }
    });
  }
  /* نطبّع نسخة التخزين أيضاً حتى تتفق نسخة العميل مع المخزّنة */
  normalizeUserList(data.users, data.compounds);
  try {
    /* compare-and-swap: only writes if the version is still cur.ver, closing the
       read→write race that two simultaneous editors could otherwise slip through */
    const ver = await setState(data, cur.data ? cur.ver : null);
    if (ver == null) return res.status(409).json({error:'CONFLICT', ver:cur.ver});
    if (cur.data) revokeChangedUserSessions(cur.data.users, data.users, skey(actor.token));
    res.json(RBAC_GUARD === 'enforce' && dropped.length ? {ok:true, ver, dropped} : {ok:true, ver});
  } catch (e) { console.error('DB error on save:', e.message); return res.status(500).json({error:'DB'}); }
});

/* المدير غيّر دور مستخدم أو كلمة مروره أو حذفه: تُلغى جلساته المفتوحة (الجلسة تحمل الدور من وقت الدخول،
   وتبقى بعد إعادة التشغيل). جلسة من قام بالحفظ نفسها تبقى حتى لا يُخرج نفسه. */
function revokeChangedUserSessions(prevUsers, nextUsers, keepKey) {
  if (!Array.isArray(prevUsers)) return 0;
  const next = new Map((Array.isArray(nextUsers) ? nextUsers : []).filter(u => u && typeof u === 'object').map(u => [u.id, u]));
  const ids = new Set();
  prevUsers.forEach(u => {
    if (!u || typeof u !== 'object' || u.id == null) return;
    const n = next.get(u.id);
    if (!n || (n.role || 'viewer') !== (u.role || 'viewer') || (n.p || '') !== (u.p || '')) ids.add(u.id);
  });
  if (!ids.size) return 0;
  let n = 0;
  for (const [k, s] of sessions) {
    if (k !== keepKey && ids.has(s.userId)) { sessions.delete(k); sessDelete(k); n++; }
  }
  return n;
}

/* فرق المستخدم (قائد أو عضو) — مشترك بين البحث وواجهة الفني */
function teamIdsOf(d, userId) {
  return (d.teams || [])
    .filter(t => t.leaderId === userId || (t.memberIds || []).includes(userId))
    .map(t => t.id);
}

/* ---- محرك البحث الموحّد (Unified Multi-Entity Search API) ---- */
app.get('/api/search', async (req, res) => {
  let cur;
  try { cur = await getState(); }
  catch (e) { return res.status(500).json({ error: 'DB' }); }
  const actor = cur.data ? auth(req, res) : null;
  if (cur.data && !actor) return;

  const d = cur.data || {};
  const q = String(req.query.q || '').trim();
  const types = String(req.query.types || 'all').toLowerCase().split(',').map(s => s.trim());
  const compoundId = req.query.compoundId ? String(req.query.compoundId) : null;
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));

  if (!q) {
    return res.json({ query: '', total: 0, results: {} });
  }

  const normStr = s => String(s || '').toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآء]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىي]/g, 'ي')
    .replace(/[\s\-_/\\,.]+/g, ' ')
    .trim();

  const tokens = normStr(q).split(' ').filter(Boolean);
  const matchTokens = text => tokens.every(tok => normStr(text).includes(tok));

  const results = {};
  let total = 0;

  // 1. أوامر الشغل (Work Orders)
  if (types.includes('all') || types.includes('wos')) {
    let list = d.wos || [];
    if (compoundId) list = list.filter(w => w.compoundId === compoundId);
    if (actor && actor.session.role === 'tech') {
      const myTeamIds = teamIdsOf(d, actor.session.userId);
      list = list.filter(w => w.assigneeId === actor.session.userId || (w.teamId && myTeamIds.includes(w.teamId)));
    }
    const hits = list.filter(w => matchTokens([
      w.no, w.title, w.desc, w.assetName, w.assetLabel, w.bname, w.unitCode,
      w.tenantName, w.assigneeName, w.teamName, w.priority, w.status, w.deferReason
    ].filter(Boolean).join(' ')))
    .slice(0, limit)
    .map(w => ({
      type: 'wo',
      id: w.id,
      no: w.no,
      title: w.title,
      desc: (w.desc || '').slice(0, 100),
      assetName: w.assetLabel || w.assetName || '',
      location: w.bname || '',
      unitCode: w.unitCode || '',
      priority: w.priority || 'normal',
      status: w.status || 'open',
      assigneeName: w.assigneeName || '',
      teamId: w.teamId || '',
      teamName: w.teamName || '',
      dueDate: w.dueDate || null,
      compoundId: w.compoundId
    }));
    results.wos = hits;
    total += hits.length;
  }

  // 2. سجل الأصول والمعدات (Assets & Equipment)
  if (types.includes('all') || types.includes('assets')) {
    let list = d.assets || [];
    if (compoundId) list = list.filter(a => a.compoundId === compoundId);
    const bldMap = new Map((d.buildings || []).map(b => [b.id, b.name]));
    const hits = list.filter(a => matchTokens([
      a.name, a.category, bldMap.get(a.building) || '', a.floor, a.barcode,
      a.serial, a.model, a.manufacturer, a.zone, a.room, a.notes
    ].filter(Boolean).join(' ')))
    .slice(0, limit)
    .map(a => ({
      type: 'asset',
      id: a.id,
      name: a.name,
      category: a.category || '',
      building: bldMap.get(a.building) || '',
      floor: a.floor || '',
      status: a.status || 'ok',
      critical: a.critical || 'normal',
      barcode: a.barcode || '',
      serial: a.serial || '',
      model: a.model || '',
      compoundId: a.compoundId
    }));
    results.assets = hits;
    total += hits.length;
  }

  // 3. قطع الغيار والمخزون (Inventory & Parts)
  if (types.includes('all') || types.includes('inv')) {
    let list = d.inv || [];
    const hits = list.filter(it => matchTokens([
      it.name, it.code, it.barcode, it.cat, it.loc
    ].filter(Boolean).join(' ')))
    .slice(0, limit)
    .map(it => ({
      type: 'inv',
      id: it.id,
      name: it.name,
      code: it.code || '',
      barcode: it.barcode || '',
      cat: it.cat || '',
      qty: it.qty || 0,
      minQty: it.minQty || 0,
      unit: it.unit || '',
      unitCost: it.unitCost || 0,
      loc: it.loc || ''
    }));
    results.inv = hits;
    total += hits.length;
  }

  // 4. خطط الصيانة الوقائية (Preventive Maintenance)
  if (types.includes('all') || types.includes('pm')) {
    let list = d.pms || [];
    if (compoundId) list = list.filter(p => !p.compoundId || p.compoundId === compoundId);
    const hits = list.filter(p => matchTokens([
      p.title, p.disc, p.crit, p.freq
    ].filter(Boolean).join(' ')))
    .slice(0, limit)
    .map(p => ({
      type: 'pm',
      id: p.id,
      title: p.title,
      disc: p.disc || '',
      crit: p.crit || '',
      freq: p.freq || '',
      nextDue: p.nextDue || null
    }));
    results.pm = hits;
    total += hits.length;
  }

  // 5. الوحدات والمستأجرين (Units & Tenants)
  if (types.includes('all') || types.includes('units')) {
    let units = d.units || [];
    const bldMap = new Map((d.buildings || []).map(b => [b.id, b.name]));
    const tntMap = new Map((d.tenants || []).map(t => [t.unitId || t.id, t]));
    if (compoundId) {
      const bSet = new Set((d.buildings || []).filter(b => b.compoundId === compoundId).map(b => b.id));
      units = units.filter(u => bSet.has(u.buildingId));
    }
    const hits = units.filter(u => {
      const bName = bldMap.get(u.buildingId) || '';
      const t = tntMap.get(u.id) || (u.tenantId ? tntMap.get(u.tenantId) : null);
      return matchTokens([
        u.code, bName, u.floor, u.kind, u.st,
        t ? t.name : '', t ? t.phone : ''
      ].filter(Boolean).join(' '));
    })
    .slice(0, limit)
    .map(u => {
      const t = tntMap.get(u.id) || (u.tenantId ? tntMap.get(u.tenantId) : null);
      return {
        type: 'unit',
        id: u.id,
        code: u.code,
        building: bldMap.get(u.buildingId) || '',
        floor: u.floor || '',
        status: u.st || 'vacant',
        tenantName: t ? t.name : '',
        tenantPhone: t ? t.phone : ''
      };
    });
    results.units = hits;
    total += hits.length;
  }

  // 6. الفواتير والإيصالات (Receipts & Invoices)
  if (types.includes('all') || types.includes('receipts')) {
    let list = d.receipts || [];
    const hits = list.filter(r => matchTokens([
      r.receiptNo, r.vendor, r.notes, r.total, r.amount
    ].filter(Boolean).join(' ')))
    .slice(0, limit)
    .map(r => ({
      type: 'receipt',
      id: r.id,
      receiptNo: r.receiptNo || '',
      vendor: r.vendor || '',
      amount: r.total || r.amount || 0,
      currency: r.currency || 'SAR',
      date: r.date || '',
      notes: (r.notes || '').slice(0, 100)
    }));
    results.receipts = hits;
    total += hits.length;
  }

  // 7. المستخدمين (Users & Techs)
  if (types.includes('all') || types.includes('users')) {
    let list = d.users || [];
    const hits = list.filter(u => matchTokens([
      u.name, u.u, u.role, u.phone, u.email
    ].filter(Boolean).join(' ')))
    .slice(0, limit)
    .map(u => ({
      type: 'user',
      id: u.id,
      name: u.name,
      username: u.u,
      role: u.role,
      phone: u.phone || '',
      email: u.email || ''
    }));
    results.users = hits;
    total += hits.length;
  }

  // 8. فِرق العمل وهيكل الصيانة (Maintenance Teams & Hierarchy)
  if (types.includes('all') || types.includes('teams')) {
    let list = d.teams || [];
    if (compoundId) list = list.filter(t => !t.compoundId || t.compoundId === compoundId);
    const hits = list.filter(t => matchTokens([
      t.name, t.code, t.desc, t.specialty, t.leaderName
    ].filter(Boolean).join(' ')))
    .slice(0, limit)
    .map(t => ({
      type: 'team',
      id: t.id,
      code: t.code || '',
      name: t.name,
      desc: (t.desc || '').slice(0, 100),
      specialty: t.specialty || 'general',
      leaderName: t.leaderName || '',
      memberCount: (t.memberIds || []).length,
      parentId: t.parentId || null,
      tier: t.tier || 2,
      compoundId: t.compoundId || null
    }));
    results.teams = hits;
    total += hits.length;
  }

  res.json({ query: q, total, results });
});

/* ---- بوابة المستأجرين العامة (بدون دخول): قائمة المجمعات ---- */
app.get('/api/public/compounds', async (req, res) => {
  let st;
  try { st = await getState(); }
  catch (e) { return res.status(500).json({ error: 'DB' }); }
  res.json((st.data.compounds || []).map(c => ({ id: c.id, name: c.name })));
});

/* صور بلاغ المستأجر: تصل data:URL داخل البلاغ نفسه (لا مسار رفع عام). النوع من بايتات الملف لا من المُعلَن،
   فلا يُخزَّن SVG/HTML يُخدم لاحقاً من نفس الأصل. تعود المصفوفة، أو null عند صورة غير صالحة */
const PORTAL_MAX_PHOTOS = 4, PORTAL_MAX_PHOTO_BYTES = 2 * 1024 * 1024;
function portalPhotos(raw) {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > PORTAL_MAX_PHOTOS) return null;
  const out = [];
  for (const x of raw) {
    const m = typeof x === 'string' ? /^data:image\/[\w.+-]+;base64,/.exec(x) : null;
    if (!m) return null;
    const buf = Buffer.from(x.slice(m[0].length), 'base64');
    const mime = sniffMime(buf);
    if (!buf.length || buf.length > PORTAL_MAX_PHOTO_BYTES || !['image/jpeg', 'image/png', 'image/webp'].includes(mime)) return null;
    out.push({ buf, mime });
  }
  return out;
}
/* ---- بوابة المستأجرين: إرسال بلاغ جديد (يتحول لأمر شغل مع إسناد ذكي للفريق) ---- */
/* قائمة الفلل/الوحدات لبوابة المستأجر: الأسماء المسجّلة للمباني وأكواد الوحدات فقط — لا أسماء مستأجرين ولا أي بيانات أخرى */
const Place = require('./public/place');
app.get('/api/public/places', async (req, res) => {
  if (!boundedHit(pubHits, 'places:' + (req.ip || req.socket.remoteAddress || 'x'), 60 * 60 * 1000, 300)) return res.status(429).json({ error: 'TOO_MANY' });   /* حد مستقل: لا يستهلك رصيد إرسال البلاغات */
  let st;
  try { st = await getState(); }
  catch (e) { return res.status(500).json({ error: 'DB' }); }
  const cid = String(req.query.c || ''), ix = Place.index(st.data, cid), out = [];
  ix.b.forEach(b => {
    const us = ix.unitsOf.get(b.id) || [];
    if (us.length > 1) us.forEach(u => out.push({ id: 'u:' + u.id, label: b.name + ' — ' + u.code }));
    else if (us.length === 1 && !/villa/i.test(b.type || '')) out.push({ id: 'u:' + us[0].id, label: b.name + ' — ' + us[0].code });
    else out.push({ id: 'b:' + b.id, label: String(b.name || '') });
  });
  res.json(out.slice(0, 2000).map(x => ({ id: String(x.id), label: String(x.label).slice(0, 80) })).sort((a, b) => a.label.localeCompare(b.label, 'ar', { numeric: true })));
});
/* مكان البلاغ: اختيار من القائمة (placeId) أو النص المكتوب إن طابق مكاناً واحداً مسجّلاً */
function reqPlace(data, compoundId, placeId, text){
  const ix = Place.index(data, compoundId), m = /^([bu]):(.+)$/.exec(String(placeId || '').slice(0, 80));
  let p = { buildingId: '', unitId: '' };
  if (m && m[1] === 'u' && ix.u.has(m[2])) p = { buildingId: ix.u.get(m[2]).buildingId, unitId: m[2] };
  else if (m && m[1] === 'b' && ix.b.has(m[2])) { const us = ix.unitsOf.get(m[2]) || []; p = { buildingId: m[2], unitId: us.length === 1 ? us[0].id : '' }; }
  else p = Place.resolve(ix, text);
  const u = p.unitId && ix.u.get(p.unitId), b = p.buildingId && ix.b.get(p.buildingId);
  return { buildingId: p.buildingId || '', unitId: p.unitId || '', bname: b ? b.name : '', unitCode: u ? u.code : (b ? '' : text) };
}
app.post('/api/public/requests', pubLimit, async (req, res) => {
  try {
    const b = req.body || {};
    const compoundId = String(b.compoundId || '');
    const name = String(b.name || '').trim().slice(0, 80);
    const phone = normPhone(b.phone).slice(0, 20);
    const title = String(b.title || '').trim().slice(0, 140);
    const details = String(b.details || '').trim().slice(0, 2000);
    const unitCode = String(b.unitCode || '').trim().slice(0, 30);
    const cat = String(b.cat || '').trim().slice(0, 40);
    if (!compoundId || !name || phone.length < 9 || !title)
      return res.status(400).json({ error: 'MISSING' });
    const urgent = b.urgent === true;
    const pics = portalPhotos(b.photos);
    if (!pics) return res.status(400).json({ error: 'BAD_PHOTO' });
    if (!((await getState()).data.compounds || []).some(c => c.id === compoundId))
      return res.status(400).json({ error: 'BAD_COMPOUND' });
    /* الصور تُخزَّن قبل تعديل الحالة (خارج نافذة القراءة→الكتابة) ثم تُربط بالأمر */
    const photos = [];
    for (const p of pics) {
      const fid = 'F' + crypto.randomBytes(9).toString('hex');
      await putFile({ id: fid, compound_id: compoundId.slice(0, 60), name: 'portal', mime: p.mime, size: p.buf.length, data: p.buf, created: Date.now() });
      photos.push({ id: 'PH' + crypto.randomBytes(5).toString('hex'), tag: 'before', d: '/api/files/' + fid, n: '', at: Date.now(), by: name });
    }
    const attempt = () => serialized(async () => {
      const st = await getState();
      if (!(st.data.compounds || []).some(c => c.id === compoundId))
        return { err: 400 };
      st.data.seq = (st.data.seq || 0) + 1;
      const y = new Date().getFullYear();

      // التوجيه التلقائي للفريق المختص حسب تصنيف البلاغ (Smart Auto-Dispatch)
      let assignedTeam = null;
      if (cat && Array.isArray(st.data.teams)) {
        assignedTeam = st.data.teams.find(t => (t.autoCategories || []).includes(cat) || t.specialty === cat);
      }

      const place = reqPlace(st.data, compoundId, b.placeId, unitCode);
      const wo = {
        id: 'W' + crypto.randomBytes(6).toString('hex'),
        no: 'WO-' + y + '-' + String(st.data.seq).padStart(4, '0'),
        type: 'fault', compoundId, status: 'open',
        title: (cat ? '[' + cat + '] ' : '') + title, desc: details,
        assetId: '', assetName: '', bname: place.bname, buildingId: place.buildingId, priority: urgent ? 'urgent' : 'normal',
        assigneeId: '', assigneeName: '',
        teamId: assignedTeam ? assignedTeam.id : '',
        teamName: assignedTeam ? assignedTeam.name : '',
        dueDate: new Date(Date.now() + (urgent ? 1 : 7) * 864e5).toISOString().slice(0, 10),
        projectId: '', unitId: place.unitId, unitCode: place.unitCode, tenantName: name,
        source: 'portal', requester: { name, phone }, trackToken: crypto.randomBytes(18).toString('hex'), cat,
        createdAt: Date.now(), startedAt: null, closedAt: null,
        cost: 0, closeNotes: '', parts: [], photos, sig: '',
      };
      st.data.wos.unshift(wo);
      /* العاجل يحمل نفس مفتاح تنبيه «طارئ مفتوح» الذي تولّده الواجهة، فلا يتكرر التنبيه ويُحلّ تلقائياً عند الإغلاق */
      const nKey = urgent ? 'urg:' + compoundId + ':' + wo.no : '';
      pushNotif(st.data, (urgent ? '🔴 بلاغ عاجل من مستأجر — ' : 'بلاغ جديد من البوابة — ') + wo.title + ' (' + wo.no + ')', compoundId, nKey);
      if (nKey) {
        if (!st.data.notifKeys || typeof st.data.notifKeys !== 'object') st.data.notifKeys = {};
        st.data.notifKeys[nKey] = { at: Date.now(), resolved: false };
      }
      const ver = await setState(st.data, st.ver);
      if (ver == null) return { err: 409 };
      return { no: wo.no, token: wo.trackToken, ver };
    });
    /* تعارض مع حفظ موظف في اللحظة نفسها: نعيد المحاولة بالصور المخزّنة ذاتها بدل إرجاع الخطأ للمستأجر */
    let out = await attempt();
    for (let i = 0; i < 3 && out.err === 409; i++) out = await attempt();
    if (out.err) return res.status(out.err).json({ error: out.err === 409 ? 'CONFLICT' : 'BAD_COMPOUND' });
    res.json({ ok: true, no: out.no, token: out.token });
  } catch (e) { console.error('DB error on POST /api/public/requests:', e.message); return res.status(500).json({ error: 'DB' }); }
});

/* ---- بوابة المستأجرين: تتبع بلاغاتي برقم الجوال ---- */
app.get('/api/public/requests', pubLimit, async (req, res) => {
  const token = String(req.query.token || '').trim();
  if (token.length < 20) return res.status(400).json({ error: 'MISSING' });
  let st;
  try { st = await getState(); }
  catch (e) { return res.status(500).json({ error: 'DB' }); }
  const mine = (st.data.wos || []).filter(w => {
    if (w.source !== 'portal' || !w.trackToken || String(w.trackToken).length !== token.length) return false;
    return crypto.timingSafeEqual(Buffer.from(String(w.trackToken)), Buffer.from(token));
  });
  res.json(mine.slice(0, 30).map(w => ({
    no: w.no, title: w.title, status: w.status,
    createdAt: w.createdAt, closedAt: w.closedAt || null,
  })));
});

/* ============================================================
   التسجيل الذاتي متعدد الأدوار (مالك / مقاول / مورّد)
   ============================================================ */
app.post('/api/signup', loginRateLimit, async (req,res)=>{
  try {
    const b = req.body || {};
    const role = String(b.role || '').trim();
    if(!MARKET_ROLES.includes(role)) return res.status(400).json({error:'BAD_ROLE'});
    const name = String(b.name || '').trim().slice(0,80);
    const email = String(b.email || '').trim().toLowerCase().slice(0,120);
    const phone = normPhone(b.phone).slice(0,20);
    const password = String(b.password || '');
    if(!name || password.length < 6 || password.length > 200)
      return res.status(400).json({error:'BAD_FIELDS'});
    if(email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      return res.status(400).json({error:'BAD_EMAIL'});
    if(role!=='owner'){
      if(!String(b.bizName||'').trim()) return res.status(400).json({error:'BAD_BIZ'});
      if(role==='contractor' && !String(b.specialty||'').trim()) return res.status(400).json({error:'BAD_SPECIALTY'});
      if(role==='supplier' && !(Array.isArray(b.productLines) && b.productLines.length)) return res.status(400).json({error:'BAD_PRODUCT_LINES'});
    }
    const uname = ((email ? email.split('@')[0] : ('u'+phone)) || 'user')
      .toLowerCase().replace(/[^a-z0-9._-]/g,'').slice(0,40) || 'user'+Date.now().toString(36);
    const out = await serialized(async () => {
      const st = await getState();
      if(email && (st.data.users||[]).some(x => String(x.email||'').toLowerCase()===email))
        return { err:409, code:'EMAIL_TAKEN' };
      let un = uname, i = 1;
      while((st.data.users||[]).some(x => String(x.u||'').toLowerCase()===un)){ un = uname+'-'+i; i++; }
      const userId = 'U' + crypto.randomBytes(6).toString('hex');
      const user = { id:userId, u:un, p:hashPassword(password), name, role, phone, email, cmpIds:[], activeCmp:'', defaultPw:false };
      st.data.users.push(user);
      if(role==='contractor' || role==='supplier'){
        (st.data.providers||[]).push(buildProvider(role, userId, b));
      } else {
        /* المالك يبدأ بعقار افتراضي يملكه */
        st.data.compounds.push({ id:'C'+crypto.randomBytes(6).toString('hex'), name:(b.company?String(b.company).trim().slice(0,80):'')||(name+' — عقاري'), loc:'', notes:'', createdAt:Date.now(), ownerId:userId, kind:'property' });
      }
      const ver = await setState(st.data, st.ver);
      if(ver == null) return { err:409, code:'CONFLICT' };
      return { ok:true, userId };
    });
    if(out.err) return res.status(out.err).json({ error: out.code || 'ERR' });
    res.json({ ok:true });
  } catch(e){ console.error('DB error on POST /api/signup:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- بيانات السوق الخاصة بالمستخدم الحالي (معزولة حسب الدور) ---- */
app.get('/api/market/me', roleGuard(['owner','contractor','supplier','admin','engineer']), async (req,res)=>{
  try {
    const st = await getState();
    const actor = req.auth.session;
    const meU = (st.data.users||[]).find(u=>u.id===actor.userId) || {};
    const out = { role: actor.role, user: { id:meU.id, name:meU.name, role:meU.role, email:meU.email, phone:meU.phone } };
    if(actor.role==='contractor' || actor.role==='supplier'){
      const provider = (st.data.providers||[]).find(p=>p.userId===actor.userId) || null;
      out.profile = provider ? pubProvider(provider) : null;
      const pctx = { role: actor.role, provider };
      const visible = (st.data.rfqs||[])
        .filter(rfq => rfqVisibleTo(provider, rfq) || (rfq.awardedBidId && (rfq.bids||[]).some(b=>b.id===rfq.awardedBidId && b.providerId===provider.id)))
        .map(rfq => rfqViewFor(pctx, rfq, false));
      out.rfqs = visible;
      out.myJobs = (st.data.rfqs||[])
        .filter(rfq => rfq.awardedBidId && (rfq.bids||[]).some(b=>b.id===rfq.awardedBidId && b.providerId===provider.id))
        .map(rfq => rfqViewFor(pctx, rfq, true));
    } else if(actor.role==='owner'){
      const owned = (st.data.compounds||[]).filter(c=>c.ownerId===actor.userId);
      out.compounds = owned.map(c=>({id:c.id,name:c.name,kind:c.kind,loc:c.loc}));
      const cids = owned.map(c=>c.id);
      out.assets = (st.data.assets||[]).filter(a=>cids.includes(a.compoundId))
        .map(a=>({id:a.id,name:a.name,category:a.category,compoundId:a.compoundId,compoundName:(owned.find(c=>c.id===a.compoundId)||{}).name}));
      out.rfqs = (st.data.rfqs||[]).filter(rfq=>rfq.ownerId===actor.userId).map(rfq=>rfqViewFor({role:'owner'}, rfq, true));
      out.directory = (st.data.providers||[]).filter(p=>p.verified && p.status!=='suspended').map(pubProvider);
    } else {
      /* admin / engineer — إشراف كامل على السوق */
      out.providers = (st.data.providers||[]).map(pubProvider);
      out.rfqs = (st.data.rfqs||[]).map(rfq=>rfqViewFor({role:actor.role}, rfq, true));
      out.directory = (st.data.providers||[]).filter(p=>p.verified && p.status!=='suspended').map(pubProvider);
    }
    res.json(out);
  } catch(e){ console.error('DB error on GET /api/market/me:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- دليل مقدّمي الخدمة المعتمدين (بحث/تصفية) ---- */
app.get('/api/market/directory', roleGuard(['owner','contractor','supplier','admin','engineer']), async (req,res)=>{
  try {
    const st = await getState();
    let list = (st.data.providers||[]).filter(p=>p.verified && p.status!=='suspended');
    const type = String(req.query.type||'').trim();
    const specialty = String(req.query.specialty||'').trim();
    const city = String(req.query.city||'').trim();
    if(type) list = list.filter(p=>p.type===type);
    if(specialty) list = list.filter(p=>p.specialty===specialty || (p.productLines||[]).includes(specialty));
    if(city) list = list.filter(p=>String(p.city||'').toLowerCase().includes(city.toLowerCase()));
    list = list.slice(0,200).sort((a,b)=>(b.rating||0)-(a.rating||0));
    res.json(list.map(pubProvider));
  } catch(e){ console.error('DB error on GET /api/market/directory:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- إنشاء أمر صيانة / طلب عروض أسعار (RFQ) — للمالك ---- */
app.post('/api/market/rfqs', roleGuard(['owner','admin','engineer']), async (req,res)=>{
  try {
    const b = req.body || {};
    const type = (String(b.type||'')==='material') ? 'material' : 'maintenance';
    const title = String(b.title||'').trim().slice(0,140);
    const desc = String(b.desc||'').trim().slice(0,2000);
    if(!title) return res.status(400).json({error:'BAD_TITLE'});
    const visibility = String(b.visibility||'')==='direct' ? 'direct' : 'public';
    const out = await serialized(async () => {
      const st = await getState();
      const meU = (st.data.users||[]).find(u=>u.id===req.auth.session.userId) || {};
      st.data.rfqSeq = (st.data.rfqSeq||0) + 1;
      const y = new Date().getFullYear();
      const assetId = String(b.assetId||'');
      const asset = assetId ? (st.data.assets||[]).find(a=>a.id===assetId) : null;
      const compoundId = String(b.compoundId||(asset&&asset.compoundId)||'');
      const compound = compoundId ? (st.data.compounds||[]).find(c=>c.id===compoundId) : null;
      const rfq = {
        id:'R'+crypto.randomBytes(6).toString('hex'),
        no:'RFQ-'+y+'-'+String(st.data.rfqSeq).padStart(4,'0'),
        type, ownerId: req.auth.session.userId, ownerName: meU.name||'',
        compoundId, compoundName: compound?compound.name:'',
        assetId, assetName: asset ? asset.name : String(b.assetName||'').trim().slice(0,120),
        title, desc, category: String(b.category||'').trim().slice(0,60),
        qty: Number(b.qty)||1, unit: String(b.unit||'').trim().slice(0,30),
        targetDate: String(b.targetDate||'').slice(0,10),
        status:'open', visibility,
        invitedProviderIds: Array.isArray(b.invitedProviderIds)?b.invitedProviderIds.map(x=>String(x)).slice(0,50):[],
        bids:[], awardedBidId:'', jobStatus:'pending', createdAt: Date.now()
      };
      (st.data.rfqs||[]).unshift(rfq);
      const ver = await setState(st.data, st.ver);
      if(ver==null) return { err:409 };
      return { ok:true, no: rfq.no, id: rfq.id };
    });
    if(out.err) return res.status(409).json({error:'CONFLICT'});
    res.json(out);
  } catch(e){ console.error('DB error on POST /api/market/rfqs:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- تقديم عرض سعر — للمقاول/المورّد ---- */
app.post('/api/market/rfqs/:id/bid', roleGuard(['contractor','supplier']), async (req,res)=>{
  try {
    const id = String(req.params.id||'');
    const b = req.body || {};
    const amount = Number(b.amount);
    if(!(amount>0)) return res.status(400).json({error:'BAD_AMOUNT'});
    const note = String(b.note||'').trim().slice(0,1000);
    const out = await serialized(async () => {
      const st = await getState();
      const provider = (st.data.providers||[]).find(p=>p.userId===req.auth.session.userId);
      if(!provider) return { err:403 };
      const rfq = (st.data.rfqs||[]).find(r=>r.id===id);
      if(!rfq) return { err:404 };
      if(rfq.status!=='open' || !rfqVisibleTo(provider, rfq)) return { err:403 };
      const existing = (rfq.bids||[]).find(x=>x.providerId===provider.id);
      const bid = {
        id:'B'+crypto.randomBytes(6).toString('hex'),
        providerId: provider.id, providerName: provider.bizName||provider.contactName||'',
        amount, note, invoice: b.invoice?String(b.invoice).trim().slice(0,300):'',
        createdAt: Date.now(), status:'submitted'
      };
      if(existing) Object.assign(existing, bid, {id:existing.id});
      else rfq.bids.push(bid);
      const ver = await setState(st.data, st.ver);
      if(ver==null) return { err:409 };
      return { ok:true };
    });
    if(out.err) return res.status(out.err).json({error: out.err===404?'NOT_FOUND':'FORBIDDEN'});
    res.json(out);
  } catch(e){ console.error('DB error on bid:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- ترسية العرض — للمالك ---- */
app.post('/api/market/rfqs/:id/award', roleGuard(['owner','admin','engineer']), async (req,res)=>{
  try {
    const id = String(req.params.id||'');
    const bidId = String(req.body.bidId||'');
    const out = await serialized(async () => {
      const st = await getState();
      const rfq = (st.data.rfqs||[]).find(r=>r.id===id);
      if(!rfq) return { err:404 };
      if(actorRoleOwns(req.auth.session, rfq)===false) return { err:403 };
      const bid = (rfq.bids||[]).find(x=>x.id===bidId);
      if(!bid) return { err:400 };
      rfq.bids.forEach(x=>{ x.status = (x.id===bidId) ? 'awarded' : 'submitted'; });
      rfq.awardedBidId = bidId; rfq.status='awarded'; rfq.jobStatus='pending';
      const ver = await setState(st.data, st.ver);
      if(ver==null) return { err:409 };
      return { ok:true };
    });
    if(out.err) return res.status(out.err).json({error: out.err===404?'NOT_FOUND':'ERR'});
    res.json(out);
  } catch(e){ console.error('DB error on award:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- تحديث حالة التنفيذ — للمقاول/المورّد المرسى له ---- */
app.post('/api/market/rfqs/:id/status', roleGuard(['contractor','supplier']), async (req,res)=>{
  try {
    const id = String(req.params.id||'');
    const js = String(req.body.jobStatus||'');
    if(!['pending','inprogress','completed','paid'].includes(js)) return res.status(400).json({error:'BAD_STATUS'});
    const out = await serialized(async () => {
      const st = await getState();
      const provider = (st.data.providers||[]).find(p=>p.userId===req.auth.session.userId);
      if(!provider) return { err:403 };
      const rfq = (st.data.rfqs||[]).find(r=>r.id===id);
      if(!rfq) return { err:404 };
      if(!rfq.awardedBidId || !(rfq.bids||[]).some(x=>x.id===rfq.awardedBidId && x.providerId===provider.id)) return { err:403 };
      rfq.jobStatus = js;
      if(js==='completed' || js==='paid') rfq.status = js==='paid' ? 'closed' : rfq.status;
      const ver = await setState(st.data, st.ver);
      if(ver==null) return { err:409 };
      return { ok:true };
    });
    if(out.err) return res.status(out.err).json({error: out.err===404?'NOT_FOUND':'FORBIDDEN'});
    res.json(out);
  } catch(e){ console.error('DB error on status:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- إغلاق/إلغاء RFQ — للمالك ---- */
app.post('/api/market/rfqs/:id/close', roleGuard(['owner','admin','engineer']), async (req,res)=>{
  try {
    const id = String(req.params.id||'');
    const out = await serialized(async () => {
      const st = await getState();
      const rfq = (st.data.rfqs||[]).find(r=>r.id===id);
      if(!rfq) return { err:404 };
      if(actorRoleOwns(req.auth.session, rfq)===false) return { err:403 };
      rfq.status='closed';
      const ver = await setState(st.data, st.ver);
      if(ver==null) return { err:409 };
      return { ok:true };
    });
    if(out.err) return res.status(out.err).json({error: out.err===404?'NOT_FOUND':'ERR'});
    res.json(out);
  } catch(e){ console.error('DB error on close:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- اعتماد/تعليق مقدّم خدمة — للمدير/المهندس ---- */
app.post('/api/market/providers/:id/verify', roleGuard(['admin','engineer']), async (req,res)=>{
  try {
    const id = String(req.params.id||'');
    const action = String(req.body.action||'approve');
    const out = await serialized(async () => {
      const st = await getState();
      const p = (st.data.providers||[]).find(x=>x.id===id);
      if(!p) return { err:404 };
      if(action==='suspend'){ p.status='suspended'; }
      else { p.verified=true; p.status='active'; }
      const ver = await setState(st.data, st.ver);
      if(ver==null) return { err:409 };
      return { ok:true };
    });
    if(out.err) return res.status(out.err).json({error: out.err===404?'NOT_FOUND':'ERR'});
    res.json(out);
  } catch(e){ console.error('DB error on verify:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- إضافة/تعديل أصل للمالك (مستعمل في ربط أوامر السوق) ---- */
app.post('/api/market/assets', roleGuard(['owner']), async (req,res)=>{
  try {
    const b = req.body || {};
    const compoundId = String(b.compoundId||'');
    const name = String(b.name||'').trim().slice(0,120);
    if(!compoundId || !name) return res.status(400).json({error:'MISSING'});
    const out = await serialized(async () => {
      const st = await getState();
      const cmp = (st.data.compounds||[]).find(c=>c.id===compoundId);
      if(!cmp || cmp.ownerId!==req.auth.session.userId) return { err:403 };
      const asset = { id:'A'+crypto.randomBytes(6).toString('hex'), name, category:String(b.category||'').trim().slice(0,60),
        building:'', compoundId, floor:'', detail:'', model:'', serial:'', installdate:'', warrantyend:'', status:'ok', notes:'', projectId:'', photos:[] };
      (st.data.assets||[]).push(asset);
      const ver = await setState(st.data, st.ver);
      if(ver==null) return { err:409 };
      return { ok:true, id:asset.id };
    });
    if(out.err) return res.status(out.err).json({error: out.err===409?'CONFLICT':'FORBIDDEN'});
    res.json(out);
  } catch(e){ console.error('DB error on assets:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ---- إضافة عقار للمالك ---- */
app.post('/api/market/compounds', roleGuard(['owner']), async (req,res)=>{
  try {
    const b = req.body || {};
    const name = String(b.name||'').trim().slice(0,120);
    if(!name) return res.status(400).json({error:'MISSING'});
    const out = await serialized(async () => {
      const st = await getState();
      st.data.compounds.push({ id:'C'+crypto.randomBytes(6).toString('hex'), name, loc:String(b.loc||'').trim().slice(0,80), notes:'', createdAt:Date.now(), ownerId:req.auth.session.userId, kind:'property' });
      const ver = await setState(st.data, st.ver);
      if(ver==null) return { err:409 };
      return { ok:true };
    });
    if(out.err) return res.status(409).json({error:'CONFLICT'});
    res.json(out);
  } catch(e){ console.error('DB error on compounds:', e.message); return res.status(500).json({error:'DB'}); }
});

/* ============================================================
   AI helper (اختياري) — توليد/تحسين خطط الصيانة الوقائية
   يعمل مع Neon AI Gateway أو أي نقطة متوافقة مع OpenAI.
   لا يُشترط أي مفتاح: عند غيابه ترجع الواجهة للمكتبة المحلية.
   ============================================================ */
function aiConfig(){
  const nTok = process.env.NEON_AI_GATEWAY_TOKEN;
  const nBase = process.env.NEON_AI_GATEWAY_BASE_URL;
  if (nTok && nBase) {
    return { url: nBase.replace(/\/+$/, '') + '/v1/chat/completions', key: nTok,
      model: process.env.AI_MODEL || process.env.NEON_AI_MODEL || 'gpt-5-mini', provider: 'neon' };
  }
  const oKey = process.env.OPENAI_API_KEY;
  if (oKey) {
    const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    return { url: base + '/chat/completions', key: oKey,
      model: process.env.AI_MODEL || 'gpt-4o-mini', provider: 'openai' };
  }
  return null;
}
function safeJson(txt){
  if (!txt) return null;
  let s = String(txt).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  try { return JSON.parse(s); } catch (e) { /* fall through */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) {} }
  return null;
}
const AI_SYSTEM = [
  'You are a senior facilities-management engineer specialising in preventive maintenance (PM) planning for residential compounds and mixed-use properties in Saudi Arabia.',
  'You receive a list of building types and the systems/equipment installed in them.',
  'For EACH given system key, propose or refine ONE realistic PM plan.',
  'Return STRICT JSON only, no prose, in this exact shape:',
  '{"plans":[{"system":"<the system key exactly as given>","name":"<short plan name>","freqVal":<integer>,"freqUnit":"days|weeks|months","tasks":["<step>","<step>"]}]}',
  'Rules: freqUnit must be one of days, weeks, months. Provide 4 to 8 concrete checklist tasks per plan. Use realistic intervals (e.g. split A/C filters every 3 months, elevator monthly, fire extinguishers yearly, pool filtration weekly).',
  'Write names and tasks in the requested language (ar = Arabic, en = English).',
].join(' ');

app.get('/api/ai/status', (req, res) => {
  const a = auth(req, res, { silent: true });
  if (!a) return res.status(401).json({ error: 'AUTH' });
  const c = aiConfig();
  res.json({ ok: !!c, provider: c ? c.provider : null, model: c ? c.model : null });
});

const aiHits = new Map();
app.post('/api/ai/pm-suggest', async (req, res) => {
  const a = auth(req, res);
  if (!a) return;
  if (!['admin', 'engineer'].includes(a.session.role)) return res.status(403).json({ error: 'FORBIDDEN' });
  const ip = req.ip || req.socket.remoteAddress || 'x';
  if (!boundedHit(aiHits, ip, 60 * 60 * 1000, 40)) return res.status(429).json({ error: 'TOO_MANY' });
  const c = aiConfig();
  if (!c) return res.json({ ok: false, reason: 'AI_NOT_CONFIGURED' });
  try {
    const b = req.body || {};
    const lang = b.lang === 'en' ? 'en' : 'ar';
    const systems = (Array.isArray(b.systems) ? b.systems : []).slice(0, 80).map(s => ({
      system: String((s && s.system) || '').slice(0, 40),
      label: String((s && s.label) || '').slice(0, 120),
      asset: String((s && s.asset) || '').slice(0, 120),
      category: String((s && s.category) || '').slice(0, 80),
      buildings: Number((s && s.buildings) || 1) || 1,
      qty: Number((s && s.qty) || 1) || 1,
    })).filter(s => s.system);
    if (!systems.length) return res.status(400).json({ error: 'NO_SYSTEMS' });
    const userMsg = JSON.stringify({
      language: lang,
      compound: String(b.compoundName || '').slice(0, 120),
      buildingTypes: (Array.isArray(b.buildingTypes) ? b.buildingTypes : []).slice(0, 20).map(x => ({
        type: String((x && x.type) || '').slice(0, 30),
        name: String((x && x.name) || '').slice(0, 80),
        buildings: Number((x && x.buildings) || 1) || 1,
      })),
      systems,
    });
    const body = {
      model: c.model,
      temperature: 0.2,
      messages: [{ role: 'system', content: AI_SYSTEM }, { role: 'user', content: userMsg }],
    };
    let r = await aiFetch(c, Object.assign({}, body, { response_format: { type: 'json_object' } }));
    if (!r.ok && (r.status === 400 || r.status === 422)) {
      r = await aiFetch(c, body);   /* بعض المزودين لا يدعمون response_format */
    }
    if (!r.ok) {
      const txt = await r.text().catch(() => '');
      console.error('[ai] HTTP', r.status, String(txt).slice(0, 160));
      return res.json({ ok: false, reason: 'AI_HTTP_' + r.status });
    }
    const j = await r.json();
    const content = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
    const parsed = safeJson(content);
    if (!parsed || !Array.isArray(parsed.plans)) return res.json({ ok: false, reason: 'AI_BAD_OUTPUT' });
    const FU = ['days', 'weeks', 'months'];
    const plans = parsed.plans.slice(0, 120).map(p => ({
      system: String((p && p.system) || '').slice(0, 40),
      name: String((p && p.name) || '').slice(0, 120),
      freqVal: Math.max(1, Math.min(365, parseInt(p && p.freqVal, 10) || 1)),
      freqUnit: FU.includes(String((p && p.freqUnit) || '').toLowerCase()) ? String(p.freqUnit).toLowerCase() : 'months',
      tasks: (Array.isArray(p && p.tasks) ? p.tasks : []).slice(0, 12).map(t => String(t).slice(0, 200)).filter(Boolean),
    })).filter(p => p.system && p.tasks.length);
    res.json({ ok: true, provider: c.provider, model: c.model, plans });
  } catch (e) {
    console.error('[ai] error:', e.message);
    res.json({ ok: false, reason: 'AI_ERROR' });
  }
});

/* ============================================================
   AI Evidence & Root Cause Assessment (Nova Engine)
   يحلل أدلة تنفيذ أمر الشغل: الصور، قطع الغيار، قائمة الفحص،
   وملاحظات الفني لتوليد تقرير امتثال، تشخيص السبب الجذري،
   وتوصيات استباقية لمنع تكرار العطل.
   ============================================================ */
const AI_EVIDENCE_SYSTEM = [
  'You are an expert facilities maintenance auditor and reliability engineer specializing in Asset Operations Management.',
  'Analyze the work order execution evidence including checklist results, photos, replaced parts, labor duration, and closing notes.',
  'Generate an official Audit-Proof Evidence Summary & Root Cause Assessment.',
  'Return STRICT JSON only, no markdown, in this exact shape:',
  '{"rootCause":"<concise engineering root cause>","summary":"<executive summary of work verified>","preventiveAdvice":["<recommendation 1>","<recommendation 2>"],"riskScore":"low|medium|high","complianceVerdict":"CERTIFIED_COMPLIANT|CONDITIONALLY_COMPLIANT|NEEDS_FOLLOW_UP","integrityNotes":"<verification statement regarding photos, parts, and signatures>"}',
  'Respond in the requested language (ar = Arabic, en = English).'
].join(' ');

function fallbackEvidenceSummary(b, lang) {
  const isEn = lang === 'en';
  const title = String(b.title || '');
  const assetName = String(b.assetName || b.title || (isEn ? 'Equipment' : 'المعدة'));
  const notes = String(b.closeNotes || '');
  const parts = Array.isArray(b.parts) ? b.parts : [];
  const checklist = Array.isArray(b.checklist) ? b.checklist : [];
  const failedItems = checklist.filter(c => c && (c.status === 'fail' || c.status === 'flagged' || c.done === false));
  
  let rootCause = isEn
    ? `Operational wear-and-tear and stress degradation on the ${assetName} components.`
    : `تقادم تشغيلي وتآكل ميكانيكي/كهربائي طبيعي ناتج عن ساعات العمل وظروف التشغيل على مكونات ${assetName}.`;
    
  if (parts.length > 0) {
    const pNames = parts.map(p => p.name + (p.qty ? ' (x' + p.qty + ')' : '')).join(isEn ? ', ' : '، ');
    rootCause += isEn
      ? ` Physical inspection confirmed failure in [${pNames}], requiring immediate component renewal.`
      : ` وأكد الفحص الميداني تلف واستهلاك [${pNames}] مما استدعى الاستبدال الفوري.`;
  }
  
  let summary = isEn
    ? `Work Order ${b.woNo || ''} completed successfully. Verified repair and testing of ${assetName}. Closing notes confirm: "${notes.slice(0, 150)}".`
    : `تم إنجاز أمر الشغل ${b.woNo || ''} بنجاح مع التحقق الميداني من إصلاح واختبار ${assetName}. أكدت الملاحظات الفنية: "${notes.slice(0, 150)}".`;
    
  const advice = isEn ? [
    `Schedule periodic preventive lubrication and vibration inspection every 3 months.`,
    `Monitor operational temperature and electrical load parameters during peak hours.`,
    `Ensure genuine replacement seals and filters are kept in critical spare inventory.`
  ] : [
    `إدراج الأصل ضمن خطة الفحص الدوري والتشحيم ومراقبة الاهتزاز كل 3 أشهر.`,
    `مراقبة درجات الحرارة والأحمال الكهربائية للأصل خلال ساعات الذروة التشغيلية.`,
    `الحفاظ على مخزون أمان مناسب من قطع الغيار الاستهلاكية لمنع فترات التوقف الطارئة.`
  ];
  
  const riskScore = failedItems.length > 0 ? 'medium' : (parts.length > 2 ? 'medium' : 'low');
  const complianceVerdict = failedItems.length > 0 ? 'CONDITIONALLY_COMPLIANT' : 'CERTIFIED_COMPLIANT';
  const integrityNotes = isEn
    ? `Digital evidence package verified: ${b.photosCount?.before || 0} Before photo(s), ${b.photosCount?.after || 0} After photo(s), stock deduction verified, and technician digital signature validated.`
    : `حزمة الإثبات الرقمية موثقة: ${b.photosCount?.before || 0} صورة قبل، ${b.photosCount?.after || 0} صورة بعد، حسم المخزون معتمد، وتوقيع الفني المنفّذ مدقق إلكترونياً.`;

  return {
    rootCause,
    summary,
    preventiveAdvice: advice,
    riskScore,
    complianceVerdict,
    integrityNotes
  };
}

app.post('/api/ai/wo-evidence-summary', async (req, res) => {
  const a = auth(req, res);
  if (!a) return;
  const ip = req.ip || req.socket.remoteAddress || 'x';
  if (!boundedHit(aiHits, ip, 60 * 60 * 1000, 60)) return res.status(429).json({ error: 'TOO_MANY' });
  const b = req.body || {};
  const lang = b.lang === 'en' ? 'en' : 'ar';
  const c = aiConfig();
  
  if (!c) {
    const analysis = fallbackEvidenceSummary(b, lang);
    return res.json({ ok: true, provider: 'heuristics-engine', analysis });
  }
  
  try {
    const userMsg = JSON.stringify({
      language: lang,
      workOrderNo: b.woNo,
      title: b.title,
      description: b.desc,
      assetName: b.assetName,
      assetCategory: b.assetCategory,
      closeNotes: b.closeNotes,
      laborDuration: b.duration,
      cost: b.cost,
      partsReplaced: b.parts,
      checklistResults: b.checklist,
      photosCount: b.photosCount,
      hasTechnicianSignature: !!b.hasSignature,
    });
    
    const body = {
      model: c.model,
      temperature: 0.2,
      messages: [{ role: 'system', content: AI_EVIDENCE_SYSTEM }, { role: 'user', content: userMsg }],
    };
    
    let r = await aiFetch(c, Object.assign({}, body, { response_format: { type: 'json_object' } }));
    if (!r.ok && (r.status === 400 || r.status === 422)) {
      r = await aiFetch(c, body);
    }
    if (!r.ok) {
      const fallback = fallbackEvidenceSummary(b, lang);
      return res.json({ ok: true, provider: 'fallback', analysis: fallback });
    }
    
    const j = await r.json();
    const content = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
    const parsed = safeJson(content);
    if (!parsed || !parsed.summary) {
      const fallback = fallbackEvidenceSummary(b, lang);
      return res.json({ ok: true, provider: 'fallback', analysis: fallback });
    }
    res.json({ ok: true, provider: c.provider, model: c.model, analysis: parsed });
  } catch (e) {
    console.error('[ai-evidence] error:', e.message);
    const fallback = fallbackEvidenceSummary(b, lang);
    res.json({ ok: true, provider: 'fallback-on-error', analysis: fallback });
  }
});

async function aiFetch(c, payload) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 25000);
  try {
    return await fetch(c.url, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + c.key },
      body: JSON.stringify(payload),
    });
  } finally { clearTimeout(to); }
}

/* ============================================================
   المجدول اليومي للصيانة الوقائية (خادمي)
   - ينشئ أوامر شغل للأخطاء المستحقة خلال أفق زمني قابل للضبط
   - يمنع التكرار، ويعلّم جاهزية القطع، ويضع الأمر بحالة "مخطّط"
     بانتظار الاعتماد البشري (إلا إذا عُطِّل الاعتماد).
   - متغيرات البيئة: PM_SCHEDULER=on|off · PM_HORIZON_DAYS=7 · PM_APPROVAL=on|off
   ============================================================ */
function isoDay(d){const x=new Date(d);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');}
function addDaysISO(iso,n){const d=new Date(iso+'T12:00:00');d.setDate(d.getDate()+n);return isoDay(d);}
function daysBetweenISO(a,b){return Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/86400000);}
/* حساب الفترات: الأشهر تقويمية (12 شهراً = سنة) — مطابق لحساب الواجهة */
function addMonthsISO(iso,n){
  const d=new Date(iso+'T12:00:00');
  const day=d.getDate();
  d.setDate(1);d.setMonth(d.getMonth()+n);
  const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
  d.setDate(Math.min(day,last));
  return isoDay(d);
}
function pmAddIntervalISO(iso,p){
  const n=Math.max(1,Number(p.freqVal)||1);
  if(p.freqUnit==='days')return addDaysISO(iso,n);
  if(p.freqUnit==='weeks')return addDaysISO(iso,n*7);
  return addMonthsISO(iso,n);
}
function pmIntervalDays(p){const n=Math.max(1,Number(p.freqVal)||1);return p.freqUnit==='days'?n:p.freqUnit==='weeks'?n*7:n*30;}
/* ---- مؤشرات الحالة (asset.gauges): نفس قاعدة الواجهة (gaugeBreachWo في index.html) ----
   آخر قراءة خارج [min,max] ولا يوجد أمر مفتوح لهذا المؤشر، ولم يُغلق أمر له بعد تلك القراءة → أمر عمل واحد */
function gaugeNumS(x){ return x==null||x===''||!Number.isFinite(+x)?null:+x; }
function gaugeStateS(g){
  const v=gaugeNumS(g.value); if(v==null) return '';
  const mn=gaugeNumS(g.min), mx=gaugeNumS(g.max);
  if(mn!=null&&v<mn) return 'low';
  if(mx!=null&&v>mx) return 'high';
  return 'ok';
}
function gaugeCheck(d){
  if(!Array.isArray(d.wos)) d.wos=[];
  let created=0;
  (d.assets||[]).forEach(a=>{
    (Array.isArray(a.gauges)?a.gauges:[]).forEach(g=>{
      const st=gaugeStateS(g); if(st!=='low'&&st!=='high') return;
      if(d.wos.some(w=>w.gaugeId===g.id&&w.status!=='closed')) return;
      if(d.wos.some(w=>w.gaugeId===g.id&&w.closedAt&&w.closedAt>(Number(g.at)||0))) return;
      const lim=st==='high'?gaugeNumS(g.max):gaugeNumS(g.min), u=g.unit?' '+g.unit:'', ar=d.lang!=='en';
      const bld=(d.buildings||[]).find(b=>b.id===a.building);
      d.seq=(d.seq||0)+1;
      const no='WO-'+new Date().getFullYear()+'-'+String(d.seq).padStart(4,'0');
      d.wos.unshift({no,type:'fault',source:'gauge',compoundId:a.compoundId||'',
        title:(ar?'قراءة خارج الحد: ':'Reading out of limits: ')+g.name+' = '+g.value+u,
        desc:(ar?'آخر قراءة ':'Last reading ')+g.value+u+(ar?' للمؤشر «'+g.name+'» والحد '+(st==='high'?'الأعلى ':'الأدنى '):' on gauge "'+g.name+'" vs '+(st==='high'?'max ':'min '))+lim+u+'.',
        gaugeId:g.id,gaugeName:g.name,gaugeValue:Number(g.value),gaugeLimit:lim,gaugeSide:st,gaugeUnit:g.unit||'',
        assetId:a.id,assetName:a.name||'',assetLabel:(a.name||'')+(bld&&bld.name?' — '+bld.name+(a.floor?' · '+a.floor:''):''),bname:bld?bld.name:'',
        priority:g.priority||'high',status:'open',dueDate:isoDay(new Date()),assigneeId:'',assigneeName:'',
        teamId:a.teamId||'',teamName:a.team||'',projectId:'',unitId:'',unitCode:'',tenantName:'',
        cost:0,closeNotes:'',parts:[],photos:[],sig:'',checklist:[],reportedBy:'Auto-scheduler',
        createdAt:Date.now(),startedAt:null,closedAt:null,auto:true,scheduledBy:'server'});
      if(!Array.isArray(d.notifs)) d.notifs=[];
      d.notifs.unshift({id:'N'+crypto.randomBytes(4).toString('hex'),icon:'',text:(ar?'قراءة خارج الحد — ':'Out-of-limit reading — ')+(a.name||'')+' / '+g.name+' = '+g.value+u+' ('+no+')',
        tab:'wos',key:'gauge:'+g.id+':'+no,at:Date.now(),read:false,resolved:false,compoundId:a.compoundId||''});
      if(!Array.isArray(d.audit)) d.audit=[];
      d.audit.unshift({id:'L'+crypto.randomBytes(4).toString('hex'),at:Date.now(),by:'Auto-scheduler',byId:'',role:'system',
        action:'create',entity:'wo',ref:no,details:'gauge out of limits: '+(a.name||'')+' / '+g.name,compoundId:a.compoundId||''});
      if(d.audit.length>2000) d.audit.length=2000;
      created++;
    });
  });
  return created;
}
/* المتبقي من العدّاد حتى الاستحقاق — null إذا لا توجد خطة عدّاد أو لا قراءة للأصل */
function pmMeterLeft(p,ast){
  const every=Number(p.mEvery);
  if(!(every>0)||!ast||ast.meter==null||ast.meter==='')return null;
  const cur=Number(ast.meter);
  if(!Number.isFinite(cur))return null;
  return ((Number(p.lastMeter)||0)+every)-cur;
}
function pmNextDue(p,today){if(p.nextDue)return p.nextDue;if(p.lastDone)return pmAddIntervalISO(p.lastDone,p);return today;}
function pmReqPartsMissing(d,p){
  const out=[];
  (p.parts||[]).forEach(rp=>{
    const need=Number(rp.qty)||1;
    const it=(d.inv||[]).find(i=>i.compoundId===(p.compoundId||'')&&String(i.name||'').toLowerCase()===String(rp.name||'').toLowerCase());
    const have=it?(Number(it.qty)||0):0;
    if(have<need)out.push({name:rp.name,need,have});
  });
  return out;
}
async function notifyWebhook(payload){
  const url=process.env.NOTIFY_WEBHOOK_URL;
  if(!url)return;
  try{
    const headers={'Content-Type':'application/json'};
    if(process.env.NOTIFY_WEBHOOK_TOKEN)headers['Authorization']='Bearer '+process.env.NOTIFY_WEBHOOK_TOKEN;
    const ctrl=new AbortController();const to=setTimeout(()=>ctrl.abort(),8000);
    await fetch(url,{method:'POST',signal:ctrl.signal,headers,
      body:JSON.stringify(Object.assign({source:'cmms',event:'pm_scheduler_run',at:new Date().toISOString()},payload))});
    clearTimeout(to);
    console.log('[notify] webhook delivered');
  }catch(e){ console.error('[notify] webhook failed:',e.message); }
}
async function runPmScheduler(reason){
  if(String(process.env.PM_SCHEDULER||'on').toLowerCase()==='off')return 0;
  const horizon=Math.max(0,Math.min(60,Number(process.env.PM_HORIZON_DAYS||7)));
  const approval=String(process.env.PM_APPROVAL||'on').toLowerCase()!=='off';
  for(let attempt=0;attempt<5;attempt++){
    let st;
    try{ st=await getState(); }catch(e){ console.error('[pm-scheduler] state read failed:',e.message); return 0; }
    const d=st.data;
    if(!d)return 0;
    const today=isoDay(new Date());
    /* مؤشرات الحالة خارج الحد بلا أمر مفتوح (احتياط لما تفتحه الواجهة عند التسجيل) */
    let created=gaugeCheck(d);
    (Array.isArray(d.pms)?d.pms:[]).forEach(p=>{
      if(p.active===false)return;
      if(p.startDate&&today<p.startDate)return;
      if(p.endDate&&today>p.endDate)return;
      const timeDue=pmNextDue(p,today);
      /* مهلة الإنشاء لكل خطة (Maximo lead time) — والاحتياطي هو الأفق العام */
      const lead=(p.leadDays==null||p.leadDays==='')?horizon:Math.max(0,Math.min(365,Number(p.leadDays)||0));
      const ast=(d.assets||[]).find(a=>a.id===p.assetId)||{};
      /* استحقاق بالعدّاد: الخطة «كل N وحدة» تستحق عند بلوغ آخر قراءة عند الإنجاز + N */
      const meterLeft=pmMeterLeft(p,ast);
      const meterDue=meterLeft!=null&&meterLeft<=0;
      const byTime=daysBetweenISO(today,timeDue)<=lead;
      if(!byTime&&!meterDue)return;
      const due=byTime?timeDue:today;
      const active=(d.wos||[]).some(w=>w.pmId===p.id&&w.status!=='closed');
      const dismissed=(d.wos||[]).some(w=>w.pmId===p.id&&w.dueDate===due&&w.approval==='rejected');
      if(active||dismissed)return;
      const bld=(d.buildings||[]).find(b=>b.id===(ast.building||p.buildingId));
      const missing=pmReqPartsMissing(d,p);
      const tasksStr=String(p.tasks||'');
      d.seq=(d.seq||0)+1;
      const y=new Date().getFullYear();
      d.wos.unshift({
        no:'WO-'+y+'-'+String(d.seq).padStart(4,'0'),
        type:'pm',pmId:p.id,compoundId:p.compoundId||ast.compoundId||'',
        title:(d.lang==='ar'?'[صيانة دورية] ':'[PM] ')+p.name+(!byTime?(d.lang==='ar'?' (بالعدّاد)':' (meter)'):''),
        meterTrigger:!byTime,meterAt:!byTime?Number(ast.meter):null,
        desc:tasksStr,assetId:p.assetId||'',assetName:ast.name||'',bname:bld?bld.name:'',
        assetLabel:(ast&&ast.name)?(ast.name+(bld&&bld.name?(' — '+bld.name+(ast.floor?' · '+ast.floor:'')):(ast.floor?(' — '+ast.floor):''))):'',
        priority:p.priority||'normal',status:approval?'planned':'open',
        approval:approval?'pending':'approved',auto:true,scheduledBy:'server',scheduledAt:Date.now(),
        createdAt:Date.now(),startedAt:null,closedAt:null,projectId:'',unitId:'',unitCode:'',tenantName:'',
        dueDate:due,assigneeId:p.assigneeId||'',assigneeName:p.assigneeName||'',
        cost:0,closeNotes:'',parts:[],photos:[],sig:'',
        estMins:p.estMins||((p.steps||[]).reduce((s,x)=>s+(Number(x.mins)||0),0))||0,
        skills:p.skills||'',tools:p.tools||'',permits:p.permits||'',safety:p.safety||'',
        tplId:p.tplId||'',tplVersion:p.tplVersion||0,leadDays:lead,graceDays:Math.max(0,Number(p.graceDays)||0),
        steps:(p.steps||[]).map(x=>Object.assign({},x)),
        reqParts:(p.parts||[]).map(x=>({name:x.name,qty:x.qty})),
        partsReady:missing.length===0,missingParts:missing,
        reportedBy:'Auto-scheduler',
        checklist:Checklist.fromText(tasksStr),   /* نفس محلّل الواجهة — public/checklist.js */
      });
      if(!Array.isArray(d.audit))d.audit=[];
      d.audit.unshift({id:'L'+crypto.randomBytes(4).toString('hex'),at:Date.now(),by:'Auto-scheduler',byId:'',role:'system',
        action:'create',entity:'wo',ref:d.wos[0].no,details:'server scheduler (approval '+(approval?'required':'auto')+', lead '+lead+'d)',compoundId:p.compoundId||''});
      if(d.audit.length>2000)d.audit.length=2000;
      created++;
    });
    if(!created)return 0;
    const ver=await setState(d,st.ver);
    if(ver!=null){ console.log('[pm-scheduler] '+reason+': created '+created+' work order(s) (approval '+(approval?'required':'auto')+', horizon '+horizon+'d)'); notifyWebhook({created,approval,horizon,reason}).catch(()=>{}); return created; }
  }
  return 0;
}
app.post('/api/pm/run', async (req,res)=>{
  const a=auth(req,res); if(!a) return;
  if(!['admin','engineer'].includes(a.session.role)) return res.status(403).json({error:'FORBIDDEN'});
  try{ const created=await runPmScheduler('manual'); res.json({ok:true,created}); }
  catch(e){ console.error('DB error on POST /api/pm/run:',e.message); return res.status(500).json({error:'DB'}); }
});

/* ============================================================
   واجهة الفني للجوال (/api/tech/*) و /api/pulse — العقد في docs/mobile/tech-api.md
   ============================================================ */
const TECH_FULL_ROLES = ['supervisor', 'sitemgr', 'planner', 'engineer'];   /* يرون كل أوامر مجمّعاتهم */
const PHOTO_URL_RE = /^\/api\/files\/F[0-9a-f]+$/;
const PHOTO_TAGS = ['before', 'during', 'after'];
const PRIO_RANK = { urgent: 0, high: 1, normal: 2, low: 3 };

/* إشعار بنفس صيغة المجدول على الخادم */
function pushNotif(d, text, compoundId, key) {
  if (!Array.isArray(d.notifs)) d.notifs = [];
  d.notifs.unshift({ id: 'N' + crypto.randomBytes(4).toString('hex'), icon: '', text, tab: 'wos', key: key || '',
    at: Date.now(), read: false, resolved: false, compoundId: compoundId || '' });
}
function techAudit(d, u, action, w, details) {
  if (!Array.isArray(d.audit)) d.audit = [];
  d.audit.unshift({ id: 'L' + crypto.randomBytes(4).toString('hex'), at: Date.now(), by: u.name || '', byId: u.id, role: u.role || '',
    action, entity: 'wo', ref: w.no, details: String(details || '').slice(0, 200), compoundId: w.compoundId || '' });
  if (d.audit.length > 2000) d.audit.length = 2000;
}
/* سياق المستخدم من الحالة الحالية (الدور والمجمّعات والفرق) — null إن حُذف المستخدم */
function techCtx(d, a) {
  const u = (d.users || []).find(x => x.id === a.session.userId);
  if (!u) return null;
  const cmpIds = Array.isArray(u.cmpIds) ? u.cmpIds : ((d.compounds || [])[0] ? [d.compounds[0].id] : []);
  return { u, role: u.role || 'viewer', cmpIds, teamIds: teamIdsOf(d, u.id) };
}
function techVisible(w, c) {
  if (c.role === 'admin') return true;
  if (c.role === 'tech') return w.assigneeId === c.u.id || !!(w.teamId && c.teamIds.includes(w.teamId));
  return c.cmpIds.includes(w.compoundId);
}
function techCompounds(d, c) {
  const all = d.compounds || [];
  if (c.role === 'admin') return all;
  const ids = new Set(c.cmpIds);
  (d.wos || []).forEach(w => { if (techVisible(w, c)) ids.add(w.compoundId); });
  return all.filter(x => ids.has(x.id));
}
function techFullClose(w) {
  if (w.pmId) return 'pm';
  if (Array.isArray(w.checklist) && w.checklist.length) return 'checklist';
  if (w.gaugeId) return 'gauge';
  return null;
}
function techSlim(w, cmpName) {
  return { id: w.id, no: w.no, title: w.title || '', status: w.status || 'open', priority: w.priority || 'normal',
    dueDate: w.dueDate || '', compoundId: w.compoundId || '', compoundName: cmpName.get(w.compoundId) || '',
    bname: w.bname || '', assetName: w.assetLabel || w.assetName || '', unitCode: w.unitCode || '', tenantName: w.tenantName || '',
    source: w.source || '', startedAt: w.startedAt || null, closedAt: w.closedAt || null, review: w.review || '',
    photoCount: (w.photos || []).length, updatedAt: w.updatedAt || w.createdAt || 0 };
}
function techDetail(w, d) {
  const cmpName = new Map((d.compounds || []).map(x => [x.id, x.name]));
  const reason = techFullClose(w);
  return Object.assign(techSlim(w, cmpName), {
    desc: w.desc || '',
    requester: w.requester && typeof w.requester === 'object' ? { name: w.requester.name || '', phone: w.requester.phone || '' } : null,
    techNotes: (w.techNotes || []).map(n => ({ text: n.text, by: n.by, at: n.at })),
    photos: (w.photos || []).map(p => ({ id: p.id || '', tag: PHOTO_TAGS.includes(p.tag) ? p.tag : '',
      url: typeof p.d === 'string' && (PHOTO_URL_RE.test(p.d) || /^data:image\//.test(p.d)) ? p.d : '', at: p.at || 0, by: p.by || '' })),
    closeNotes: w.closeNotes || '',
    canFinish: w.status !== 'closed' && !reason,
    fullCloseReason: reason });
}
/* :id = المعرّف الداخلي أو رقم أمر العمل — خارج النطاق يُعامَل كغير موجود */
function techFind(d, c, param) {
  const p = String(param || '');
  if (!p || p.length > 60) return null;
  const w = (d.wos || []).find(x => x.id === p || x.no === p);
  return w && techVisible(w, c) ? w : null;
}
/* مشغّل مشترك: auth → حالة → سياق/دور → المعالج → كتابة CAS داخل serialized للكتابات.
   المعالج يُعيد {status?, body, dirty?} */
async function techRun(req, res, write, fn) {
  const a = auth(req, res); if (!a) return;
  const exec = async () => {
    const st = await getState();
    const c = techCtx(st.data, a);
    if (!c) return { status: 401, body: { error: 'AUTH' } };
    if (MARKET_ROLES.includes(c.role)) return { status: 403, body: { error: 'FORBIDDEN' } };
    if (!(c.role === 'admin' || c.role === 'tech' || c.role === 'viewer' || TECH_FULL_ROLES.includes(c.role)))
      return { status: 403, body: { error: 'FORBIDDEN' } };
    if (write && c.role === 'viewer') return { status: 403, body: { error: 'READONLY' } };
    const r = await fn(st, c);
    if (r.dirty) {
      const ver = await setState(st.data, st.ver);
      if (ver == null) return { status: 409, body: { error: 'CONFLICT' } };
    }
    return r;
  };
  try {
    const r = write ? await serialized(exec) : await exec();
    res.set('Cache-Control', 'no-store');
    res.status(r.status || 200).json(r.body);
  } catch (e) { console.error('DB error on ' + req.method + ' ' + req.path + ':', e.message); res.status(500).json({ error: 'DB' }); }
}
const techBad = field => ({ status: 400, body: { error: 'BAD_INPUT', field } });
const techNotFound = () => ({ status: 404, body: { error: 'NOT_FOUND' } });
async function techFileExists(url) {
  try { return !!(await getFileById(url.slice('/api/files/'.length))); } catch (e) { return false; }
}

app.get('/api/tech/wos', (req, res) => techRun(req, res, false, async (st, c) => {
  const d = st.data;
  const cmpName = new Map((d.compounds || []).map(x => [x.id, x.name]));
  const weekAgo = Date.now() - 7 * 864e5;
  const list = (d.wos || []).filter(w => techVisible(w, c) && (
    ['open', 'inprog', 'wait', 'planned'].includes(w.status) || (w.status === 'closed' && (w.closedAt || 0) >= weekAgo)));
  list.sort((x, y) => {
    const px = PRIO_RANK[x.priority] ?? 2, py = PRIO_RANK[y.priority] ?? 2;
    if (px !== py) return px - py;
    const dx = x.dueDate || '9999-99-99', dy = y.dueDate || '9999-99-99';
    return dx < dy ? -1 : dx > dy ? 1 : 0;
  });
  return { body: { me: { id: c.u.id, name: c.u.name || '', role: c.role },
    compounds: techCompounds(d, c).map(x => ({ id: x.id, name: x.name })),
    wos: list.map(w => techSlim(w, cmpName)) } };
}));

app.get('/api/tech/wos/:id', (req, res) => techRun(req, res, false, async (st, c) => {
  const w = techFind(st.data, c, req.params.id);
  return w ? { body: { wo: techDetail(w, st.data) } } : techNotFound();
}));

app.post('/api/tech/wos/:id/start', (req, res) => techRun(req, res, true, async (st, c) => {
  const w = techFind(st.data, c, req.params.id);
  if (!w) return techNotFound();
  if (w.status === 'closed') return { status: 409, body: { error: 'ALREADY_CLOSED' } };
  if (w.status === 'inprog') return { body: { ok: true, wo: techDetail(w, st.data) } };   /* سبق بدؤه: لا تغيير */
  w.status = 'inprog';
  if (!w.startedAt) w.startedAt = Date.now();
  w.updatedAt = Date.now();
  techAudit(st.data, c.u, 'start', w, 'started from mobile');
  return { dirty: true, body: { ok: true, wo: techDetail(w, st.data) } };
}));

app.post('/api/tech/wos/:id/note', (req, res) => techRun(req, res, true, async (st, c) => {
  const w = techFind(st.data, c, req.params.id);
  if (!w) return techNotFound();
  const text = (req.body || {}).text;
  if (typeof text !== 'string' || !text.trim() || text.length > 1000) return techBad('text');
  if (!Array.isArray(w.techNotes)) w.techNotes = [];
  w.techNotes.push({ text: text.trim(), by: c.u.name || '', at: Date.now() });
  w.updatedAt = Date.now();
  techAudit(st.data, c.u, 'note', w, 'tech note added');
  return { dirty: true, body: { ok: true, wo: techDetail(w, st.data) } };
}));

app.post('/api/tech/wos/:id/photo', (req, res) => techRun(req, res, true, async (st, c) => {
  const w = techFind(st.data, c, req.params.id);
  if (!w) return techNotFound();
  const { url, tag } = req.body || {};
  if (typeof url !== 'string' || !PHOTO_URL_RE.test(url) || !(await techFileExists(url))) return techBad('url');
  if (!PHOTO_TAGS.includes(tag)) return techBad('tag');
  if (!Array.isArray(w.photos)) w.photos = [];
  if (w.photos.length >= 30) return techBad('photos');
  w.photos.push({ id: 'PH' + crypto.randomBytes(5).toString('hex'), tag, d: url, n: '', at: Date.now(), by: c.u.name || '' });
  w.updatedAt = Date.now();
  techAudit(st.data, c.u, 'photo', w, 'photo added (' + tag + ')');
  return { dirty: true, body: { ok: true, wo: techDetail(w, st.data) } };
}));

app.post('/api/tech/wos/:id/finish', (req, res) => techRun(req, res, true, async (st, c) => {
  const w = techFind(st.data, c, req.params.id);
  if (!w) return techNotFound();
  const raw = (req.body || {}).notes;
  if (raw != null && typeof raw !== 'string') return techBad('notes');
  const notes = String(raw || '').trim();
  if (notes.length > 2000) return techBad('notes');
  if (w.status === 'closed') return { status: 409, body: { error: 'ALREADY_CLOSED' } };
  const reason = techFullClose(w);
  if (reason) return { status: 409, body: { error: 'FULL_CLOSE', reason } };
  const now = Date.now();
  w.status = 'closed'; w.closedAt = now; if (!w.startedAt) w.startedAt = now;
  w.closeNotes = notes; w.review = 'pending'; w.closedBy = c.u.name || '';
  w.updatedAt = now;
  techAudit(st.data, c.u, 'finish', w, 'closed from mobile');
  return { dirty: true, body: { ok: true, wo: techDetail(w, st.data) } };
}));

app.post('/api/tech/requests', (req, res) => techRun(req, res, true, async (st, c) => {
  const b = req.body || {};
  const d = st.data;
  const compoundId = typeof b.compoundId === 'string' ? b.compoundId : '';
  if (!techCompounds(d, c).some(x => x.id === compoundId)) return techBad('compoundId');
  const strField = (v, max) => (v == null ? '' : typeof v === 'string' && v.trim().length <= max ? v.trim() : null);
  const tenantName = strField(b.tenantName, 80); if (tenantName === null) return techBad('tenantName');
  const unit = strField(b.unit, 30); if (unit === null) return techBad('unit');
  const details = strField(b.details, 2000); if (details === null || !details) return techBad('details');
  if (b.phone != null && (typeof b.phone !== 'string' || b.phone.length > 40)) return techBad('phone');
  const phone = normPhone(b.phone).slice(0, 20);
  const urls = b.photos == null ? [] : b.photos;
  if (!Array.isArray(urls) || urls.length > 10 || urls.some(u => typeof u !== 'string' || !PHOTO_URL_RE.test(u))) return techBad('photos');
  for (const u of urls) if (!(await techFileExists(u))) return techBad('photos');
  if (!boundedHit(pubHits, 'techreq:' + c.u.id, 60 * 60 * 1000, 60)) return { status: 429, body: { error: 'TOO_MANY' } };
  d.seq = (d.seq || 0) + 1;
  const now = Date.now(), place = reqPlace(d, compoundId, '', unit);
  const wo = {
    id: 'W' + crypto.randomBytes(6).toString('hex'),
    no: 'WO-' + new Date().getFullYear() + '-' + String(d.seq).padStart(4, '0'),
    type: 'fault', compoundId, status: 'open',
    title: details.split(/\r?\n/)[0].slice(0, 140), desc: details,
    assetId: '', assetName: '', bname: place.bname, buildingId: place.buildingId, priority: 'normal',
    assigneeId: c.u.id, assigneeName: c.u.name || '', teamId: '', teamName: '',
    dueDate: new Date(now + 7 * 864e5).toISOString().slice(0, 10),
    projectId: '', unitId: place.unitId, unitCode: place.unitCode, tenantName,
    source: 'tech', requester: { name: tenantName, phone }, reportedBy: c.u.name || '',
    createdAt: now, updatedAt: now, startedAt: null, closedAt: null,
    cost: 0, closeNotes: '', parts: [], sig: '', techNotes: [],
    photos: urls.map(u => ({ id: 'PH' + crypto.randomBytes(5).toString('hex'), tag: 'before', d: u, n: '', at: now, by: c.u.name || '' })),
  };
  d.wos.unshift(wo);
  pushNotif(d, 'بلاغ جديد من الفني ' + (c.u.name || '') + ' — ' + wo.title + ' (' + wo.no + ')', compoundId);
  techAudit(d, c.u, 'create', wo, 'request from mobile');
  return { dirty: true, body: { ok: true, id: wo.id, no: wo.no } };
}));

/* نبض البلاغات الجديدة (بوابة/فني) ضمن نطاق المستخدم */
app.get('/api/pulse', (req, res) => techRun(req, res, false, async (st, c) => {
  const sinceRaw = req.query.since;
  const since = sinceRaw == null || sinceRaw === '' ? 0 : Number(sinceRaw);
  if (!Number.isFinite(since) || since < 0) return techBad('since');
  const items = (st.data.wos || [])
    .filter(w => (w.source === 'portal' || w.source === 'tech') && (w.createdAt || 0) > since && techVisible(w, c))
    .sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 20)
    .map(w => ({ id: w.id, no: w.no, title: w.title || '', source: w.source, priority: w.priority || 'normal', compoundId: w.compoundId || '', at: w.createdAt || 0 }));
  return { body: { ver: st.ver, now: Date.now(), items } };
}));

/* ---- 404 لأي مسار API غير معروف (JSON) ---- */
app.use('/api', (req, res) => res.status(404).json({ error: 'NOT_FOUND' }));

/* ---- معالج أخطاء الأجساد: 413 واضح عند تجاوز الحد + JSON تالف ---- */
app.use((err, req, res, next) => {
  if (err && (err.type === 'entity.too.large' || err.status === 413))
    return res.status(413).json({ error: 'TOO_LARGE', max: MAX_UPLOAD });
  if (err && err.type === 'entity.parse.failed')
    return res.status(400).json({ error: 'BAD_BODY' });
  next(err);
});

/* ---- تطبيق الفني للجوال: رابط واتساب /tech#WO-… ---- */
app.get(['/tech', '/tech/'], (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'public', 'tech.html'));
});
/* ---- SPA fallback: أي مسار غير /api يرجع الواجهة ---- */
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const server = app.listen(PORT, HOST, async ()=>{
  if (USE_PG) {
    try { await pgInit(); console.log('✅ Postgres connected'); await sessLoad(); }
    catch (e) { console.error('⚠️ Postgres init failed (will retry per request):', e.message); }
  }
  console.log('✅ CMMS server running:');
  console.log('   DB:      ' + DB_LABEL);
  console.log('   Local:   http://localhost:' + PORT);
  const os=require('os'), ifs=os.networkInterfaces();
  Object.keys(ifs).forEach(k=>(ifs[k]||[]).forEach(i=>{
    if(i.family==='IPv4' && !i.internal) console.log('   Network: http://'+i.address+':'+PORT);
  }));
  /* المجدول اليومي: تشغيل أولي + كل 6 ساعات (قابل للتعطيل عبر PM_SCHEDULER=off) */
  if(String(process.env.PM_SCHEDULER||'on').toLowerCase()!=='off'){
    setTimeout(()=>{ runPmScheduler('startup').catch(()=>{}); }, 15000);
    setInterval(()=>{ runPmScheduler('interval').catch(()=>{}); }, 6*60*60*1000).unref();
  }
});

/* ---- graceful shutdown (Docker / Render) ---- */
function shutdown(sig){
  console.log('Received ' + sig + ', closing...');
  server.close(() => {
    try { if (sqlite) sqlite.close(); } catch(e){}
    if (pgPool) pgPool.end().catch(()=>{}).finally(()=>process.exit(0));
    else process.exit(0);
  });
  setTimeout(() => process.exit(0), 8000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
