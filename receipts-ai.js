'use strict';
/* ==== قراءة الإيصالات بالذكاء الاصطناعي (رؤية) — بمفتاح المستخدم نفسه ====
   كل مستخدم يضيف مفتاحه (Claude أو OpenAI أو Gemini) من حسابه، فتُقرأ إيصالاته بمفتاحه وعلى حسابه.
   يُرسَل ملف PDF نفسه (أو الصورة) للنموذج فيقرأ الصفحات كما يراها الإنسان — بدل OCR ثم قواعد نصية.
   من لا يملك مفتاحاً، أو عند فشل الطلب، يعود الخادم للمسار القديم (نص PDF / OCR + القواعد). */

const { normDateStr } = require('./receipts');

const PROVIDERS = {
  anthropic: { label: 'Claude (Anthropic)', model: 'claude-opus-5-5', keyHint: /^sk-ant-/ },
  openai:    { label: 'OpenAI',             model: 'gpt-5-mini',      keyHint: /^sk-/ },
  gemini:    { label: 'Google Gemini',      model: 'gemini-2.5-flash', keyHint: /^AIza/ },
};
const MAX_BYTES = 22 * 1024 * 1024;   /* حدود الطلب بعد base64 (+33%) */
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const CURRENCIES = ['SAR', 'USD', 'EUR', 'AED', 'EGP'];
const FIELDS = ['vendor', 'supplierNo', 'receiptNo', 'date', 'amount', 'vat', 'subtotal', 'currency'];
const TIMEOUT = 4 * 60 * 1000;

function supports(mime, size) {
  if (!(size > 0) || size > MAX_BYTES) return false;
  return mime === 'application/pdf' || IMAGE_TYPES.includes(mime);
}
/* إعداد صالح؟ { provider, key, model } */
function validCfg(c) { return !!(c && PROVIDERS[c.provider] && typeof c.key === 'string' && c.key.length >= 20); }
function modelOf(c) { return (c && String(c.model || '').trim()) || PROVIDERS[c.provider].model; }

const SYSTEM = [
  'You read scanned or photographed receipts and tax invoices, mostly from Saudi Arabia, written in Arabic, English, or both.',
  'The input is one file: a PDF with one or more pages, or a single image. One page may hold several receipts, and one receipt may continue onto the next page.',
  'Return one entry per distinct receipt, in page order, with 1-based pageFrom and pageTo.',
  '',
  'Field rules:',
  '- vendor: the SELLER (the shop or company that issued the receipt), written exactly as printed in the header. If the name appears in both Arabic and English, use the Arabic name. Never use the buyer/customer name, a branch label, or a slogan.',
  '- supplierNo: the SELLER\'s VAT registration number (الرقم الضريبي), digits only. A Saudi VAT number has 15 digits and starts and ends with 3. Do not return the buyer\'s VAT number, the commercial registration (السجل التجاري), a phone number, or an IBAN. Read every digit carefully.',
  '- receiptNo: the invoice/receipt number as printed (keep letters and dashes).',
  '- date: the Gregorian issue date as YYYY-MM-DD. If only a Hijri date is printed, return "".',
  '- amount: the grand total payable including VAT. vat: the VAT amount. subtotal: the total before VAT. Read the totals section, not line items, discounts, or paid/cash/change lines.',
  '- Western digits only in numbers; convert Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩). Mind the decimal separator: "٫" and "," before two final digits are decimals.',
  '- currency: one of SAR, USD, EUR, AED, EGP; SAR unless another currency is clearly printed.',
  '',
  'Accuracy matters more than completeness. When a value is not printed or you cannot read it with confidence, return "" (or null for numbers) rather than guessing, and list that field name in "unsure". Also list a field in "unsure" when the image is blurry or cut off at that spot.',
  'If amount, vat and subtotal are all present, check that subtotal + vat = amount; if they do not add up, re-read them and list the doubtful ones in "unsure".',
  'Allowed names in "unsure": ' + FIELDS.join(', ') + '.',
].join('\n');

const NUM = { anyOf: [{ type: 'number' }, { type: 'null' }] };
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['receipts'],
  properties: {
    receipts: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['pageFrom', 'pageTo', 'vendor', 'supplierNo', 'receiptNo', 'date', 'amount', 'vat', 'subtotal', 'currency', 'unsure'],
        properties: {
          pageFrom: { type: 'integer' }, pageTo: { type: 'integer' },
          vendor: { type: 'string' }, supplierNo: { type: 'string' }, receiptNo: { type: 'string' },
          date: { type: 'string' },
          amount: NUM, vat: NUM, subtotal: NUM,
          currency: { type: 'string', enum: CURRENCIES },
          unsure: { type: 'array', items: { type: 'string', enum: FIELDS } },
        },
      },
    },
  },
};
const JSON_SHAPE = 'Reply with JSON only, in this shape: {"receipts":[{"pageFrom":1,"pageTo":1,"vendor":"","supplierNo":"","receiptNo":"","date":"YYYY-MM-DD","amount":null,"vat":null,"subtotal":null,"currency":"SAR","unsure":[]}]}';

const VAT_RATES = [0.15, 0.05, 0.14, 0.10];
const near = (a, b) => Math.abs(a - b) <= Math.max(0.02, Math.abs(b) * 0.0004);
const numOr = v => (v === '' || v == null || !isFinite(+v)) ? null : Math.round(+v * 100) / 100;

const UNSURE_AR = { vendor: 'اسم المورّد', supplierNo: 'الرقم الضريبي', receiptNo: 'رقم الإيصال', date: 'التاريخ', amount: 'المبلغ', vat: 'الضريبة', subtotal: 'المبلغ قبل الضريبة', currency: 'العملة' };
const UNSURE_EN = { vendor: 'vendor', supplierNo: 'VAT number', receiptNo: 'receipt number', date: 'date', amount: 'amount', vat: 'VAT', subtotal: 'subtotal', currency: 'currency' };

/* ينظّف مخرجات النموذج ويحوّلها لشكل مقاطع الخادم: { pageFrom, pageTo, fields, unsure, warn } */
function normalize(parsed, pageCount) {
  const N = Math.max(1, pageCount || 1);
  const list = parsed && Array.isArray(parsed.receipts) ? parsed.receipts : [];
  return list.slice(0, 200).map(x => {
    x = x || {};
    const pf = Math.min(N, Math.max(1, parseInt(x.pageFrom, 10) || 1));
    const pt = Math.min(N, Math.max(pf, parseInt(x.pageTo, 10) || pf));
    const f = {};
    const vendor = String(x.vendor || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (vendor) f.vendor = vendor;
    const sn = String(x.supplierNo || '').replace(/\D/g, ''); if (sn.length >= 10 && sn.length <= 20) f.supplierNo = sn;
    const no = String(x.receiptNo || '').trim().slice(0, 40); if (no) f.no = no;
    const d = normDateStr(x.date); if (d) f.date = d;
    const amount = numOr(x.amount), vat = numOr(x.vat), sub = numOr(x.subtotal);
    if (amount != null) f.amount = amount;
    if (vat != null && (amount == null || vat < amount)) f.vat = vat;
    if (sub != null && (amount == null || sub <= amount)) f.subtotal = sub;
    const cur = String(x.currency || '').toUpperCase(); f.currency = CURRENCIES.includes(cur) ? cur : 'SAR';
    if (f.amount != null && f.vat != null &&
        ((f.subtotal != null && near(f.subtotal + f.vat, f.amount)) || VAT_RATES.some(r => near(f.amount * r / (1 + r), f.vat)))) f.checked = true;
    const unsure = (Array.isArray(x.unsure) ? x.unsure : []).filter(k => FIELDS.includes(k));
    const warn = unsure.length
      ? 'غير متأكد من: ' + unsure.map(k => UNSURE_AR[k]).join('، ') + '||Not sure about: ' + unsure.map(k => UNSURE_EN[k]).join(', ')
      : '';
    return { pageFrom: pf, pageTo: pt, fields: f, unsure, warn };
  }).filter(s => Object.keys(s.fields).some(k => k !== 'currency'));
}

/* يستخرج JSON من نص (قد يحيطه ``` ) */
function parseJson(txt) {
  let s = String(txt || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i); if (fence) s = fence[1].trim();
  try { return JSON.parse(s); } catch (e) { /* fall through */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) {} }
  throw new Error('bad JSON from model');
}

/* خطأ موحّد: code = AUTH | MODEL | QUOTA | RATE | FAILED — تفهمه الواجهة */
function aiErr(code, msg) { const e = new Error(msg || code); e.code = code; return e; }
function httpErr(status, body) {
  const m = String(body || '').slice(0, 200);
  if (status === 401 || status === 403 || /API_KEY_INVALID|api key not valid|invalid.{0,10}api.?key/i.test(m)) return aiErr('AUTH', m);
  if (status === 404) return aiErr('MODEL', m);
  if (status === 402 || /quota|billing|credit|insufficient/i.test(m)) return aiErr('QUOTA', m);
  if (status === 429) return aiErr('RATE', m);
  return aiErr('FAILED', status + ' ' + m);
}
async function fetchJson(url, init) {
  const r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(TIMEOUT) }, init));
  const txt = await r.text();
  if (!r.ok) throw httpErr(r.status, txt);
  try { return JSON.parse(txt); } catch (e) { throw aiErr('FAILED', 'bad response'); }
}

/* ---- Claude (Anthropic SDK): يقبل PDF مباشرة ---- */
function anthropicClient(key) {
  const Anthropic = require('@anthropic-ai/sdk');
  const C = Anthropic.default || Anthropic;
  return new C({ apiKey: key, timeout: TIMEOUT, maxRetries: 2 });
}
function anthropicErr(e) {
  const s = e && e.status;
  if (s) return httpErr(s, e.message);
  return aiErr('FAILED', e && e.message);
}
async function readAnthropic(cfg, b64, mime, hint) {
  const c = anthropicClient(cfg.key);
  const file = mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } }
    : { type: 'image', source: { type: 'base64', media_type: mime, data: b64 } };
  const model = modelOf(cfg);
  const params = {
    model, max_tokens: 64000, system: SYSTEM,
    output_config: { format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: [file, { type: 'text', text: hint }] }],
  };
  let msg;
  try {
    /* النماذج الحديثة: تحويل تلقائي لنموذج بديل إن رفض النموذج الطلب */
    const fallbackOk = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model);
    msg = fallbackOk
      ? await c.beta.messages.stream(Object.assign({ betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, params)).finalMessage()
      : await c.messages.stream(params).finalMessage();
  } catch (e) { throw anthropicErr(e); }
  if (msg.stop_reason === 'refusal') throw aiErr('FAILED', 'refusal');
  if (msg.stop_reason === 'max_tokens') throw aiErr('FAILED', 'max_tokens');
  return parseJson((msg.content || []).filter(b => b.type === 'text').map(b => b.text).join(''));
}

/* ---- OpenAI (chat completions): PDF كـ file، والصورة كـ image_url ---- */
async function readOpenAI(cfg, b64, mime, hint) {
  const part = mime === 'application/pdf'
    ? { type: 'file', file: { filename: 'receipts.pdf', file_data: 'data:application/pdf;base64,' + b64 } }
    : { type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + b64, detail: 'high' } };
  const j = await fetchJson('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + cfg.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: modelOf(cfg),
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: [part, { type: 'text', text: hint }] }],
      response_format: { type: 'json_schema', json_schema: { name: 'receipts', strict: true, schema: SCHEMA } },
    }),
  });
  const ch = j.choices && j.choices[0];
  if (ch && ch.finish_reason === 'length') throw aiErr('FAILED', 'max_tokens');
  return parseJson(ch && ch.message && ch.message.content);
}

/* ---- Google Gemini (generateContent): PDF والصور كـ inline_data ---- */
async function readGemini(cfg, b64, mime, hint) {
  const j = await fetchJson('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(modelOf(cfg)) + ':generateContent', {
    method: 'POST',
    headers: { 'x-goog-api-key': cfg.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM + '\n\n' + JSON_SHAPE }] },
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mime, data: b64 } }, { text: hint }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0 },
    }),
  });
  const c = j.candidates && j.candidates[0];
  if (c && c.finishReason === 'MAX_TOKENS') throw aiErr('FAILED', 'max_tokens');
  const txt = c && c.content && (c.content.parts || []).map(p => p.text || '').join('');
  if (!txt) throw aiErr('FAILED', 'empty response');
  return parseJson(txt);
}

/* يقرأ ملفاً كاملاً بإعداد المستخدم. يعود { receipts, provider, model } أو يرمي خطأً بـ code */
async function readReceipts(cfg, buf, mime, pageCount) {
  if (!validCfg(cfg)) throw aiErr('AUTH', 'no key');
  const b64 = Buffer.from(buf).toString('base64');
  const hint = 'Extract every receipt in this file.' + (pageCount ? ' The file has ' + pageCount + ' page(s).' : '');
  const fn = { anthropic: readAnthropic, openai: readOpenAI, gemini: readGemini }[cfg.provider];
  const parsed = await fn(cfg, b64, mime, hint);
  return { receipts: normalize(parsed, pageCount), provider: cfg.provider, model: modelOf(cfg) };
}

/* فحص المفتاح والنموذج بلا تكلفة (قراءة بيانات النموذج فقط) */
async function testKey(cfg) {
  if (!validCfg(cfg)) throw aiErr('AUTH', 'no key');
  const model = modelOf(cfg);
  if (cfg.provider === 'anthropic') {
    try { await anthropicClient(cfg.key).models.retrieve(model); } catch (e) { throw anthropicErr(e); }
  } else if (cfg.provider === 'openai') {
    await fetchJson('https://api.openai.com/v1/models/' + encodeURIComponent(model), { headers: { 'Authorization': 'Bearer ' + cfg.key } });
  } else {
    await fetchJson('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model), { headers: { 'x-goog-api-key': cfg.key } });
  }
  return { ok: true, model };
}

module.exports = { PROVIDERS, supports, validCfg, modelOf, readReceipts, testKey, normalize, parseJson, SCHEMA, SYSTEM };
