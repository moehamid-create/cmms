'use strict';
/* ==== إيصالات من Excel: نموذج جاهز + قراءة مباشرة بلا ذكاء اصطناعي ====
   الأعمدة تطابق تصدير الإيصالات (Excel/CSV) نفسه، فيمكن إعادة استيراد ملف مُصدَّر.
   تُعرف الأعمدة من عناوينها (عربي أو إنجليزي، بأي ترتيب) لا من مواضعها. */

const ExcelJS = require('exceljs');
const { normDateStr, num } = require('./receipts');

const MAX_ROWS = 2000;
const CURRENCIES = ['SAR', 'USD', 'EUR', 'AED', 'EGP'];

/* الأعمدة: المفتاح، العنوان في النموذج، والأسماء المقبولة عند القراءة */
const COLS = [
  { key: 'date',       ar: 'التاريخ',                     en: 'Date',           width: 14, alias: ['التاريخ', 'تاريخ', 'تاريخ الفاتورة', 'date', 'invoice date'] },
  { key: 'vendor',     ar: 'المورّد',                      en: 'Vendor',         width: 32, alias: ['المورد', 'المورّد', 'اسم المورد', 'اسم المحل', 'المحل', 'البائع', 'vendor', 'supplier', 'seller', 'shop'] },
  { key: 'supplierNo', ar: 'الرقم الضريبي',               en: 'VAT No.',        width: 20, alias: ['الرقم الضريبي', 'الرقم الضريبي للمورد', 'رقم ضريبي', 'vat no', 'vat no.', 'vat number', 'tax number', 'trn'] },
  { key: 'no',         ar: 'رقم الفاتورة',                en: 'Invoice No.',    width: 16, alias: ['رقم الفاتورة', 'رقم الإيصال', 'رقم الايصال', 'الرقم', 'invoice no', 'invoice no.', 'invoice number', 'receipt no', 'no', 'no.'] },
  { key: 'amount',     ar: 'المبلغ (شامل الضريبة)',       en: 'Amount (incl. VAT)', width: 18, alias: ['المبلغ', 'المبلغ شامل الضريبة', 'المبلغ (شامل الضريبة)', 'الإجمالي', 'الاجمالي', 'amount', 'total', 'amount (incl. vat)'] },
  { key: 'vat',        ar: 'الضريبة',                     en: 'VAT',            width: 12, alias: ['الضريبة', 'ضريبة القيمة المضافة', 'vat', 'tax', 'vat amount'] },
  { key: 'currency',   ar: 'العملة',                      en: 'Currency',       width: 10, alias: ['العملة', 'currency'] },
  { key: 'project',    ar: 'المشروع',                     en: 'Project',        width: 20, alias: ['المشروع', 'project'] },
  { key: 'notes',      ar: 'ملاحظات',                     en: 'Notes',          width: 30, alias: ['ملاحظات', 'الملاحظات', 'البيان', 'notes', 'description'] },
];

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩', FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
function westernDigits(s) {
  return String(s == null ? '' : s)
    .replace(/[٠-٩]/g, c => String(AR_DIGITS.indexOf(c))).replace(/[۰-۹]/g, c => String(FA_DIGITS.indexOf(c)))
    .replace(/٫/g, '.').replace(/٬/g, ',');
}
/* تطبيع عنوان العمود للمطابقة: بلا تشكيل ولا همزات ولا مسافات زائدة */
function normHead(s) {
  return String(s || '').toLowerCase().replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
}
const ALIAS = new Map();
COLS.forEach(c => c.alias.concat([c.ar, c.en]).forEach(a => ALIAS.set(normHead(a), c.key)));

/* عنوان عمود → مفتاح. أولاً تطابق تام، ثم بالكلمات: «المبلغ (ريال)»، «قيمة الفاتورة بالريال»، «Total SAR»…
   الترتيب مهم: «الرقم الضريبي» قبل «الضريبة»، و«رقم الفاتورة» قبل «الفاتورة». */
function headKey(text) {
  const h = normHead(text);
  if (!h || h.length > 60) return null;
  if (ALIAS.has(h)) return ALIAS.get(h);
  const b = h.replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b(sar|sr|riyal|ريال|بالريال|ر\.?س)\b|ريال|بالريال/g, ' ').replace(/[:.\-_/]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!b) return null;
  if (ALIAS.has(b)) return ALIAS.get(b);
  const has = re => re.test(b);
  if (has(/ضريب|vat|tax|trn/) && has(/رقم|no\b|number|reg|trn|سجل/)) return 'supplierNo';
  if (has(/ضريب|vat|tax/) && !has(/شامل|بعد|incl|total|اجمالي|غير|قبل|excl/)) return 'vat';
  if (has(/رقم|no\b|number|#/) && has(/فاتور|ايصال|سند|invoice|receipt|bill|ref/)) return 'no';
  if (has(/تاريخ|date/)) return 'date';
  if (has(/مبلغ|قيمه|اجمالي|المجموع|الصافي|total|amount|value|cost|تكلفه/) && !has(/قبل|excl|عهده/)) return 'amount';
  if (has(/مورد|محل|بائع|متجر|جهه|vendor|supplier|seller|shop|merchant/)) return 'vendor';
  if (has(/بيان|ملاحظ|وصف|تفاصيل|notes?|description|details|item/)) return 'notes';
  if (has(/مشروع|project/)) return 'project';
  if (has(/عمله|currency/)) return 'currency';
  return null;
}
/* صف إجمالي/مجموع في أسفل الجدول (لا يُستورد كإيصال) */
const TOTAL_ROW = /^(ال)?(اجمالي|مجموع|صافي|total|grand total|sum|subtotal)(?=\s|:|$)/;

/* ---- النموذج ---- */
async function buildTemplate(lang) {
  const ar = lang !== 'en';
  const wb = new ExcelJS.Workbook();
  wb.creator = 'CMMS';
  const ws = wb.addWorksheet(ar ? 'الإيصالات' : 'Receipts', { views: [{ rightToLeft: ar, state: 'frozen', ySplit: 1 }] });
  ws.columns = COLS.map(c => ({ header: ar ? c.ar : c.en, key: c.key, width: c.width }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
  head.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  head.height = 28;
  /* تنسيق الأعمدة وقوائم الاختيار لأول 1000 صف */
  ws.getColumn('date').numFmt = 'yyyy-mm-dd';
  ws.getColumn('supplierNo').numFmt = '@';
  ws.getColumn('no').numFmt = '@';
  ws.getColumn('amount').numFmt = '#,##0.00';
  ws.getColumn('vat').numFmt = '#,##0.00';
  for (let r = 2; r <= 1001; r++) {
    ws.getCell(r, 1).dataValidation = { type: 'date', operator: 'greaterThan', allowBlank: true, formulae: [new Date(Date.UTC(2000, 0, 1))],
      showErrorMessage: true, errorTitle: ar ? 'تاريخ غير صالح' : 'Invalid date', error: ar ? 'اكتب التاريخ مثل 2026-10-12' : 'Enter a date like 2026-10-12' };
    ws.getCell(r, 5).dataValidation = { type: 'decimal', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0],
      showErrorMessage: true, error: ar ? 'المبلغ رقم موجب' : 'Amount must be a positive number' };
    ws.getCell(r, 6).dataValidation = { type: 'decimal', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0],
      showErrorMessage: true, error: ar ? 'الضريبة رقم موجب' : 'VAT must be a positive number' };
    ws.getCell(r, 7).dataValidation = { type: 'list', allowBlank: true, formulae: ['"' + CURRENCIES.join(',') + '"'] };
  }
  /* ورقة تعليمات منفصلة (لا تُقرأ عند الاستيراد) */
  const help = wb.addWorksheet(ar ? 'تعليمات' : 'Instructions', { views: [{ rightToLeft: ar }] });
  help.getColumn(1).width = 100;
  const lines = ar ? [
    'طريقة التعبئة',
    'سطر واحد لكل فاتورة في ورقة «الإيصالات». لا تغيّر عناوين الأعمدة.',
    'التاريخ: مثل 2026-10-12 (أو 12/10/2026).',
    'المورّد: اسم المحل أو الشركة كما في الفاتورة.',
    'الرقم الضريبي: 15 رقماً يبدأ وينتهي بـ 3 (للمورّد السعودي).',
    'المبلغ: الإجمالي شامل الضريبة. الضريبة: مبلغ الضريبة فقط.',
    'العملة: اختر من القائمة (SAR إذا تُركت فارغة).',
    'المشروع: اكتب اسم المشروع كما هو في النظام (اختياري).',
    'بعد الاستيراد تظهر الصفوف للمراجعة قبل الحفظ، مع تنبيه لأي خطأ أو تكرار.',
  ] : [
    'How to fill it in',
    'One row per invoice on the "Receipts" sheet. Do not change the column headers.',
    'Date: like 2026-10-12 (or 12/10/2026).',
    'Vendor: the shop or company name as printed on the invoice.',
    'VAT No.: 15 digits starting and ending with 3 (Saudi suppliers).',
    'Amount: the total including VAT. VAT: the VAT amount only.',
    'Currency: pick from the list (SAR if left empty).',
    'Project: the project name as it appears in the system (optional).',
    'After import the rows are shown for review before saving, with a warning for any error or duplicate.',
  ];
  lines.forEach((t, i) => { const c = help.getCell(i + 1, 1); c.value = t; if (!i) c.font = { bold: true, size: 14 }; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ---- قيمة خلية → نص/رقم/تاريخ بسيط ---- */
function cellValue(v) {
  if (v == null) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (v.result !== undefined) return cellValue(v.result);            /* صيغة */
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if (v.text !== undefined) return cellValue(v.text);                 /* رابط */
    if (v.error) return '';
    return '';
  }
  return v;
}
function excelSerialToIso(n) {
  if (!(n > 20000 && n < 80000)) return '';                              /* 1954..2119 */
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
  return d.toISOString().slice(0, 10);
}
function toDate(v) {
  if (v instanceof Date) return isNaN(v) ? '' : v.toISOString().slice(0, 10);
  if (typeof v === 'number') return excelSerialToIso(v);
  const s = westernDigits(v).trim().replace(/\s+/g, '').replace(/T.*$/, '');
  return normDateStr(s);
}
function toNum(v) {
  if (typeof v === 'number') return isFinite(v) ? Math.round(v * 100) / 100 : null;
  const s = westernDigits(v).trim();
  if (!s) return null;
  const n = num(s);
  return n == null ? null : Math.round(n * 100) / 100;
}
function toText(v) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
}

/* ---- CSV (ما يصدّره النظام، أو Excel «حفظ باسم CSV») ---- */
function parseCsv(text) {
  const s = String(text).replace(/^﻿/, '');
  const sep = (s.split(/\r?\n/)[0].match(/;/g) || []).length > (s.split(/\r?\n/)[0].match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

/* ---- الصفوف → إيصالات ---- */
function rowsToReceipts(grid) {
  /* صف العناوين: أول صف (من أول 10) فيه 3 عناوين معروفة على الأقل */
  let hi = -1, map = null;
  for (let r = 0; r < Math.min(grid.length, 10); r++) {
    const m = {};
    (grid[r] || []).forEach((v, c) => { const k = headKey(toText(cellValue(v))); if (k && m[k] == null) m[k] = c; });
    if (Object.keys(m).length >= 3) { hi = r; map = m; break; }
  }
  if (hi < 0) return { error: 'NO_HEADER', rows: [] };
  if (map.vendor == null && map.amount == null) return { error: 'NO_HEADER', rows: [] };
  const out = [];
  for (let r = hi + 1; r < grid.length && out.length < MAX_ROWS; r++) {
    const g = grid[r] || [];
    const get = k => map[k] == null ? '' : cellValue(g[map[k]]);
    const raw = {}; COLS.forEach(c => { raw[c.key] = get(c.key); });
    if (COLS.every(c => toText(raw[c.key]) === '')) continue;            /* صف فارغ */
    /* صف «الإجمالي» أسفل الجدول: نص إجمالي في أي خلية، وبلا مورّد ولا رقم فاتورة */
    if (!toText(raw.vendor) && !toText(raw.no) && g.some(v => TOTAL_ROW.test(normHead(toText(cellValue(v)))))) continue;
    const f = {}, errors = [];
    const vendor = toText(raw.vendor).slice(0, 120); if (vendor) f.vendor = vendor;
    const sn = westernDigits(toText(raw.supplierNo)).replace(/\D/g, ''); if (sn) f.supplierNo = sn.slice(0, 20);
    const no = toText(raw.no).slice(0, 40); if (no) f.no = no;
    if (toText(raw.date)) { const d = toDate(raw.date); if (d) f.date = d; else errors.push('DATE'); }
    if (toText(raw.amount)) { const a = toNum(raw.amount); if (a != null) f.amount = a; else errors.push('AMOUNT'); }
    if (toText(raw.vat)) { const v = toNum(raw.vat); if (v != null) f.vat = v; else errors.push('VAT'); }
    const cur = toText(raw.currency).toUpperCase();
    f.currency = CURRENCIES.includes(cur) ? cur : (/ريال|ر\.?س/.test(cur) ? 'SAR' : 'SAR');
    if (cur && !CURRENCIES.includes(cur) && !/ريال|ر\.?س/.test(cur)) errors.push('CURRENCY');
    if (!f.vendor && f.amount == null) errors.push('EMPTY');
    if (f.amount != null && f.amount < 0) errors.push('NEGATIVE');      /* مرتجع / إشعار دائن */
    out.push({ row: r + 1, fields: f, project: toText(raw.project).slice(0, 120), notes: toText(raw.notes).slice(0, 500), errors });
  }
  return { rows: out, truncated: grid.length - hi - 1 > MAX_ROWS };
}

/* يقرأ ملف xlsx أو csv. يعود { rows, error?, truncated? } */
async function readWorkbook(buf, name) {
  const head = buf.slice(0, 4).toString('latin1');
  if (head.startsWith('PK')) {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf); } catch (e) { return { error: 'BAD_FILE', rows: [] }; }
    /* الورقة الأولى التي فيها صف عناوين معروف (تُتجاهل ورقة التعليمات) */
    for (const ws of wb.worksheets) {
      const grid = [];
      ws.eachRow({ includeEmpty: true }, (row, n) => {
        if (n > MAX_ROWS + 20) return;
        const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
        grid[n - 1] = vals;
      });
      for (let i = 0; i < grid.length; i++) if (!grid[i]) grid[i] = [];
      const res = rowsToReceipts(grid);
      if (!res.error) return res;
    }
    return { error: 'NO_HEADER', rows: [] };
  }
  if (head.startsWith('\xD0\xCF\x11\xE0')) return { error: 'OLD_XLS', rows: [] };   /* .xls قديم */
  /* نص: CSV */
  const txt = buf.toString('utf8');
  if (/[\u0000-\u0008]/.test(txt.slice(0, 2000))) return { error: 'BAD_FILE', rows: [] };
  return rowsToReceipts(parseCsv(txt));
}

module.exports = { buildTemplate, readWorkbook, rowsToReceipts, parseCsv, COLS, normHead, headKey };
