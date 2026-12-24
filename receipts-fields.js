'use strict';
/* ==== فهم الفاتورة من مواضع النص (بلا ذكاء اصطناعي خارجي) ====
   المدخل: مربعات القارئ المدمج (public/rcpt-ocr.js) — لكل نص مكانه في الورقة.
   - كل رقم يُفسَّر حسب العنوان المجاور له (إجمالي/ضريبة/خصم/رقم فاتورة…)، لا حسب ترتيبه في النص.
   - المبالغ تُحسم بالحساب: الإجمالي = قبل الضريبة + 15%.
   - الرقم الضريبي المكتوب في خانة العميل هو رقم منشأتنا، فلا يُنسب للمحل.
   - اسم المحل يُستكمل من الفواتير المحفوظة سابقاً بنفس الرقم الضريبي (opts.vendors). */
const { prepText, skel, normDateStr, num, moneyTokens } = require('./receipts');

/* skel يوحّد الحروف المتشابهة بلا نقاط، فالكلمات القصيرة («حي») تُشترط كلمةً كاملة وإلا طابقت «الخير» */
const AL = '[\\u0621-\\u064A\\u066E\\u066F\\u06A1]';
const rx = (words, extra) => new RegExp('(?:' + words.map(w => { const k = skel(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*'); return k.length <= 3 ? '(?<!' + AL + ')' + k + '(?!' + AL + ')' : k; }).concat(extra || []).join('|') + ')');
const L = {
  buyer: rx(['العميل', 'للعميل', 'المشتري', 'المطلوب من', 'استلمنا من', 'إستلمنا من', 'السادة'], ['customer', 'cust\\b', 'client', 'buyer', 'bill\\s*to', 'received\\s*from', '\\bmr\\b']),
  seller: rx(['البائع', 'المورد', 'المورّد', 'الموردين'], ['seller', 'supplier', 'vendor']),
  disc: rx(['خصم', 'الخصم'], ['disc']),
  sub: rx(['قبل الضريبة', 'قبل ضريبة', 'غير شامل', 'بدون الضريبة', 'بدون ضريبة', 'الخاضع', 'الفرعي', 'بعد الخصم', 'قبل الخصم'], ['before', 'exclu', '\\bbf\\b', 'sub\\s*total', 'taxable', 'after\\s*disc', 'gross']),
  incl: rx(['شامل', 'مع الضريبة', 'المستحق', 'المطلوب', 'إجمالي الفاتورة', 'المبلغ الإجمالي', 'الصافي', 'صافي المبلغ'], ['with\\s*vat', 'incl', 'net\\s*total', 'grand', 'payable', 'amount\\s*due', 'due\\s*amount', 'invoice\\s*total']),
  tot: rx(['الإجمالي', 'اجمالي', 'المجموع', 'مجموع', 'المبلغ المصروف', 'فقط وقدره', 'فقط وقدرة'], ['total', '\\bnet\\b']),
  vat: rx(['ضريبة', 'الضريبة', 'القيمة المضافة', 'المضافة'], ['\\bvat\\b', '\\btax\\b', 'vatamount', '\\bvat']),
  paid: rx(['المدفوع', 'مدفوع', 'نقدي', 'نقدا', 'الباقي', 'المتبقي', 'المتبقى', 'شبكة', 'رصيد', 'التقريب', 'الرصيد'], ['paid', 'cash', 'change', 'tender', 'round', 'opening', 'balance']),
  idno: rx(['رقم', 'الرقم', 'السجل', 'الرمز', 'هاتف', 'جوال', 'حساب'], ['\\bno\\b', 'number', 'code', '\\btel', 'phone', 'mob', 'iban', 'account']),
  no: rx(['رقم الفاتورة', 'رقم فاتورة', 'رقم السند', 'رقم الإشعار', 'رقم الإيصال', 'رقم المستند', 'الفاتورة رقم'], ['inv(?:oice)?\\s*\\.?\\s*(?:no|number|num|#)', 'note\\s*no', 'bill\\s*no', 'receipt\\s*no', 'voucher\\s*no']),
  noWeak: new RegExp('^\\s*(?:' + skel('فاتورة') + '|' + skel('الفاتورة') + '|invoice)(?:\\s+[a-z]{1,8})?\\s*:?\\s*$'),
  notNo: rx(['الأصلية', 'العميل', 'حساب', 'السجل', 'الطلب', 'المبنى', 'الجوال', 'المرجع'], ['original', 'customer', 'cust', 'order', 'c\\.?r\\b', 'ref']),
  date: rx(['التاريخ', 'تاريخ', 'الموافق'], ['date']),
  dateGood: rx(['تاريخ الفاتورة', 'تاريخ إصدار', 'تاريخ الإصدار', 'تاريخ الإشعار'], ['issue', 'inv(?:oice)?\\s*\\.?\\s*date', 'bill\\s*date']),
  dateBad: rx(['الاستحقاق', 'التوريد', 'القادمة', 'الانتهاء', 'الطباعة'], ['due', 'next', 'supply', 'expir', 'print']),
  credit: rx(['إشعار دائن', 'اشعار دائن', 'مرتجع مبيعات', 'مردود'], ['credit\\s*note', 'sales\\s*return']),
  voucher: rx(['سند قبض', 'سند صرف', 'فاتورة نقدا'], ['receipt\\s*voucher', 'cash\\s*invoice', 'eceived\\s*voucher', 'eipt\\s*voucher']),
  biz: rx(['مؤسسة', 'ؤسسة', 'شركة', 'محلات', 'مطعم', 'صيدلية', 'أسواق', 'مركز', 'متجر', 'معرض', 'ورشة', 'مصنع', 'مخبز', 'للتجارة', 'التجارية', 'للمقاولات', 'لمواد البناء', 'للكهرباء', 'للمياه', 'لقطع غيار', 'لخدمات', 'للخدمات', 'خطاط', 'مواتير'],
    ['company', '\\bco\\b', '\\best\\b', 'establishment', 'trading', 'corporation', 'workshop', 'services', 'parts', 'market', 'stores?\\b', 'pharmacy', 'restaurant', 'express']),
  notVendor: rx(['رقم', 'الرقم', 'تاريخ', 'التاريخ', 'هاتف', 'تليفون', 'جوال', 'فاكس', 'شارع', 'طريق', 'حي', 'المملكة', 'العربية السعودية', 'ص.ب', 'الرمز', 'فاتورة', 'سند', 'ضريبة', 'الضريبي', 'السجل', 'سجل تجاري', 'البريد', 'المدينة', 'مدينة', 'منطقة', 'عنوان', 'قسم', 'الموقع', 'فقط', 'صفحة', 'مندوب', 'المتجر الكتروني', 'مبيعات'],
    ['invoice', 'voucher', '\\bvat\\b', '\\btax', '\\btel', 'mobile', '\\bmob', 'fax', 'e-?mail', '@', 'www', 'c\\.?\\s*r\\.?\\b', 'p\\.?o\\.?\\s*box', 'street', 'dist\\b', 'district', 'jeddah', 'riyadh', 'saudi', 'date', '\\bno\\b', 'page', 'commercial\\s*use', 'postal', 'division', 'branch']),
};
const AR = /[\u0621-\u064A]/, LET = /[A-Za-z\u0621-\u064A]/g;
const RATE = 0.15;

/* تجهيز المربعات: تنظيف النص، وتعديل ميلان الورقة حتى تقع عناصر الصف الواحد على خط واحد */
function prepBoxes(page) {
  const B = (page && Array.isArray(page.boxes) ? page.boxes : []).filter(b => b && typeof b.t === 'string' && b.t && b.c >= 0.45 && isFinite(b.x + b.y + b.w + b.h))
    .slice(0, 900).map(b => ({ x: +b.x, y: +b.y, w: +b.w, h: +b.h, a: +b.a || 0, c: +b.c, t: prepText(b.t).replace(/\s+/g, ' ').trim() })).filter(b => b.t);
  const wide = B.filter(b => b.w > b.h * 4).map(b => b.a).sort((a, b) => a - b), t = (wide.length ? wide[wide.length >> 1] : 0) * Math.PI / 180, cs = Math.cos(t), sn = Math.sin(t);
  B.forEach(b => { const x = b.x, y = b.y; b.x = x * cs + y * sn; b.y = y * cs - x * sn; b.k = skel(b.t); });
  return B.sort((a, b) => a.y - b.y);
}
/* نفس الصف: يتسامح مع تموّج الورق كلما بعُد العنصران */
const dyTol = (a, b) => 0.5 * Math.max(a.h, b.h) + 0.018 * Math.abs(a.x - b.x);
const sameRow = (a, b) => a !== b && Math.abs(a.y - b.y) <= dyTol(a, b);
const below = (l, v) => v.y > l.y && v.y - l.y < 5 * l.h && Math.abs(v.x - l.x) < Math.max(l.w, v.w) * 0.6;

/* الأرقام المالية في مربع واحد */
function boxMoney(b) {
  let s = b.t.replace(/(\d) (\d{2})(?!\d)/g, (m, a, d) => /[.,]/.test(b.t) ? m : a + '.' + d).replace(/\d+\s*[*x×]\s*\d+/gi, ' ');
  s = s.replace(/^\s*\d?\+(?=\d)/, '');
  if (/\d{1,2}:\d{2}/.test(s) || /[A-Za-z]{2,}\S*\d|\d[A-Za-z]{2,}/.test(s.replace(/(?<![A-Za-z])(sar|sr|riyal)(?![A-Za-z])/gi, ''))) return [];
  const words = (b.t.replace(/ريال|سعودي|هللة/g, '').match(/[\u0621-\u064A]/g) || []).length >= 3;
  return moneyTokens(s).filter(t => (!words || /[.,]\d/.test(t.raw)) && t.v > 0 && t.v < 1e6 && !(!t.dec && t.raw.replace(/\D/g, '').length > 6)).map(t => ({ v: t.v, dec: /[.,]\d{1,4}$/.test(t.raw) && !/,\d{3}$/.test(t.raw), raw: t.raw, b }));
}
function amountLabel(k) {
  const vat = L.vat.test(k), sub = L.sub.test(k), incl = L.incl.test(k) && !/عٮر/.test(k), tot = L.tot.test(k);
  if (L.disc.test(k) && !/ٮعد|فٮل|after|before/.test(k)) return 'disc';
  if (sub) return 'sub';
  if (L.paid.test(k) && !incl && !tot) return 'paid';
  if (incl) return 'tot';
  if (vat && !L.idno.test(k) && !/فاٮور|invoice/.test(k)) return 'vat';
  if (tot && !L.idno.test(k)) return 'weak';
  return '';
}
function findAmounts(B, ratio) {
  const labels = B.map(b => ({ b, l: amountLabel(b.k) })).filter(x => x.l), toks = B.flatMap(boxMoney), usesDec = toks.filter(t => t.dec).length >= 2;
  const T = [];
  toks.forEach(t => { T.push(t); if (usesDec && !t.dec && /^\d{3,6}$/.test(t.raw)) T.push(Object.assign({}, t, { v: t.v / 100, fixed: true }));
    /* رمز الريال الملاصق للمبلغ يُقرأ أحياناً «1»: لا يُعتمد هذا البديل إلا إذا طابق الحساب كاملاً */
    if (t.dec && t.v >= 11 && /^1\d/.test(t.raw) && +t.raw.slice(1).replace(/,/g, '') > 0) T.push(Object.assign({}, t, { v: +t.raw.slice(1).replace(/,/g, ''), alt: true })); });
  T.forEach(t => {
    t.s = { tot: 0, weak: 0, vat: 0, sub: 0, disc: 0, paid: 0 };
    const own = amountLabel(t.b.k); if (own) t.s[own] = 1;
    labels.forEach(({ b, l }) => {
      if (b === t.b) return;
      if (sameRow(b, t.b)) { const between = toks.some(o => o.b !== t.b && sameRow(o.b, t.b) && (o.b.x - b.x) * (o.b.x - t.b.x) < 0); t.s[l] = Math.max(t.s[l], between ? 0.35 : 1); }
      else if (below(b, t.b)) t.s[l] = Math.max(t.s[l], 0.6);
    });
  });
  const near = (a, b, e) => Math.abs(a - b) <= (e || 0.021), sol = [];
  for (const t of T) {
    const want = t.v * RATE / (1 + RATE); let V = null, S = null;
    if (t.v >= 1) for (const v of T) {
      if (v.b === t.b && v.raw === t.raw) continue;
      if (near(v.v, want, 0.012 + t.v * 0.0002) && (v.dec || v.fixed || v.s.vat) && (!V || v.s.vat > V.s.vat)) V = v;
    }
    if (V) for (const s of T) if (s !== V && s.b !== t.b && near(s.v + V.v, t.v, 0.025) && (!S || s.s.sub > S.s.sub)) S = s;
    const same = T.filter(o => o !== t && o.b !== t.b && near(o.v, t.v, 0.001)).length;
    const lab = 5 * t.s.tot + 2 * t.s.weak + 1.2 * t.s.paid - (t.s.tot >= 1 ? 1 : 4) * t.s.sub - 5 * (t.s.tot >= 1 ? 0.3 : 1) * t.s.disc - (t.s.tot || t.s.weak >= 1 ? 1 : 5) * t.s.vat;
    if (!V && (t.alt || !(t.s.tot || t.s.weak) || (!t.dec && t.v < 5))) continue;
    const alts = [t, V, S].filter(x => x && x.alt).length; if (alts && !S) continue;
    sol.push({ t, V, S, score: lab + (V ? 5 + 2 * V.s.vat : 0) + (S ? 2.5 + S.s.sub : 0) + Math.min(3, same) * 0.6 + (t.dec ? 1 : 0) - (t.fixed ? 2 : 0) - alts * 0.7 - (S && sameRow(S.b, t.b) && sameRow(V.b, t.b) ? 2 : 0) + 2.5 * t.b.y / ratio + t.b.c });
  }
  const mx = Math.max(0, ...sol.filter(s => s.V).map(s => s.t.v));
  sol.forEach(s => { if (s.V && mx) s.score += 3 * s.t.v / mx; });
  sol.sort((a, b) => b.score - a.score);
  const r = sol[0]; if (!r) return {};
  const o = { amount: Math.round(r.t.v * 100) / 100 };
  if (r.V) { o.vat = Math.round(r.V.v * 100) / 100; o.checked = true; if (r.S) o.subtotal = Math.round(r.S.v * 100) / 100; }
  else { const v = T.filter(x => x.s.vat >= 1 && !x.s.tot && x.v < r.t.v && x.dec).sort((a, b) => b.b.y - a.b.y)[0]; if (v && v.v < r.t.v * 0.16) o.vat = v.v; }
  return o;
}

/* خانة أو خانتان مختلفتان = نفس الرقم بخطأ قراءة */
const nearNo = (a, b) => { let d = 0; for (let i = 0; i < 15; i++) if (a[i] !== b[i] && ++d > 2) return false; return true; };
/* عنوان «إشعار دائن/مرتجع» في رأس الورقة فقط — لا سياسة الاسترجاع المكتوبة أسفل الفاتورة */
const isCredit = (B, ratio) => B.some(b => b.y < 0.35 * ratio && b.t.length <= 45 && L.credit.test(b.k));
/* كل الأرقام الضريبية (15 رقماً، تبدأ وتنتهي بـ 3) مع تصنيف: للعميل أم للمحل */
function vatNumbers(B, own) {
  const out = [];
  B.forEach(b => {
    const m = b.t.replace(/(?<=\d)[\s.,/](?=\d)/g, '').match(/(?<!\d)3\d{13}3(?!\d)/); if (!m) return;
    const isBuyer = L.buyer.test(b.k) || B.some(o => sameRow(o, b) && Math.abs(o.x - b.x) < 0.45 && L.buyer.test(o.k));
    /* أقرب عنوان قسم فوقه في نفس الجهة (عمودا «المورد» و«العميل») */
    const sec = B.filter(o => o.y < b.y && b.y - o.y < 0.3 && Math.abs(o.x - b.x) < 0.3 && o.t.length < 34 && (L.buyer.test(o.k) || L.seller.test(o.k))).pop();
    out.push({ n: m[0], b, buyer: (own || []).some(o => nearNo(o, m[0])) || isBuyer || !!(sec && L.buyer.test(sec.k) && !L.seller.test(sec.k)) });
  });
  return out;
}
function findDate(B, now) {
  const y1 = (now || new Date()).getFullYear() + 1, C = [];
  B.forEach(b => { for (const m of b.t.matchAll(/(?<!\d)(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})(?!\d)/g)) {
    const d = normDateStr(m[1]), y = +d.slice(0, 4); if (!d || y < 2015 || y > y1) continue;
    const lab = [b.k].concat(B.filter(o => sameRow(o, b) && Math.abs(o.x - b.x) < 0.42).map(o => o.k)).filter(k => L.date.test(k)), up = B.filter(o => below(o, b) && L.date.test(o.k)).map(o => o.k);
    const near = lab.length ? lab : up;
    C.push({ d, s: (near.length ? 3 : 0) + (near.some(k => L.dateGood.test(k)) ? 4 : 0) - (near.some(k => L.dateBad.test(k)) && !near.some(k => L.dateGood.test(k)) ? 4 : 0) - b.y * 1.5 + b.c });
  } });
  if (!C.length) return '';
  C.forEach(c => { c.s += Math.min(2, C.filter(o => o !== c && o.d === c.d).length) * 0.8; });
  return C.sort((a, b) => b.s - a.s)[0].d;
}
function findNo(B, ratio) {
  const tok = b => { const s = b.t.replace(/\s*([/-])\s*/g, '$1').replace(L.no, ' '); const m = s.match(/(?<![A-Za-z0-9])[A-Za-z]{0,6}[-/]?\d[A-Za-z0-9]*(?:[-/][A-Za-z0-9]+)*/g) || [];
    return m.filter(x => { const d = x.replace(/\D/g, ''); return d.length >= 1 && d.length <= 22 && !/^3\d{13}3$/.test(d) && !normDateStr(x) && !/^(?:0?5\d{8}|9665\d{8})$/.test(d) && !/^\d+[.,]\d+$/.test(x); }).sort((a, b) => b.length - a.length)[0]; };
  const credit = isCredit(B, ratio), C = [], add = (n, s) => { if (n) C.push({ n: n.replace(/^[-/]+|[-/]+$/g, '').slice(0, 40), s }); };
  B.forEach(l => {
    const strong = L.no.test(l.k) && !L.notNo.test(l.k), weak = L.noWeak.test(l.k); if (!strong && !weak) return;
    if (strong) { const n = tok({ t: l.t }); if (n && n.length >= 3) add(n, 7); }
    B.forEach(v => { if (v === l || (credit && B.some(o => o !== l && below(o, v) && v.y - o.y < 3 * o.h && L.notNo.test(o.k))) || /[.]\d\d$|:|%/.test(v.t.replace(/:\s*$/, '')) || (L.no.test(v.k) && !/\d{3}/.test(v.t)) || L.date.test(v.k) || L.notNo.test(v.k)) return; const n = tok(v); if (!n) return;
      const pure = v.t.replace(/[\s:.]/g, '').length <= n.length + 2 ? 1 : -1.5, len = n.length >= 3 ? 0.6 : -1;
      if (sameRow(l, v)) add(n, (strong ? 6 : 4) + pure + len - Math.abs(l.x - v.x) * 3);
      else if (below(l, v)) add(n, (strong ? 4.6 : 2) + pure + len - (v.y - l.y) * 4); });
  });
  B.forEach(b => { const m = b.t.match(/(?<![A-Z])((?:R?INV|POS|SI|RCPT|SNM|CN)[-/]\d[\dA-Z/-]{2,})/i); if (m && !B.some(o => sameRow(o, b) && L.notNo.test(o.k) && Math.abs(o.x - b.x) < 0.2) && !B.some(o => below(o, b) && L.notNo.test(o.k))) add(m[1], 5.2 - b.y / ratio); });
  if (B.some(b => L.voucher.test(b.k))) B.forEach(b => { if (/^0\d{3,4}$/.test(b.t)) add(b.t, 4.5); });
  return C.length ? C.sort((a, b) => b.s - a.s)[0].n : '';
}
function findVendor(B, ratio, buyerY) {
  const lim = Math.min(0.34 * ratio, buyerY != null ? buyerY : 9), hs = B.map(b => b.h).sort((a, b) => a - b), mh = hs[hs.length >> 1] || 0.01, C = [];
  const ok = b => (b.t.match(LET) || []).length >= 4 && b.c >= 0.7 && (b.t.match(LET) || []).length / b.t.replace(/\s/g, '').length > 0.7;
  B.forEach((b, i) => {
    /* «Seller Name / اسم البائع» وقيمته في نفس الصف */
    if (L.seller.test(b.k) && /ٮام|اسم|name/.test(b.k)) B.forEach(v => { if (sameRow(b, v) && Math.abs(v.x - b.x) < 0.4 && ok(v) && !L.seller.test(v.k) && !L.notVendor.test(v.k)) C.push({ t: v.t, s: 7 + v.c }); });
    if (b.y > lim || !ok(b) || L.buyer.test(b.k)) return;
    const biz = L.biz.test(b.k); if (L.notVendor.test(b.k) && !(biz && /موسسه|سرکه|company|^est/.test(b.k) && !/[\d@:]/.test(b.t))) return;
    if (B.some(o => sameRow(o, b) && L.buyer.test(o.k) && Math.abs(o.x - b.x) < 0.5)) return;
    C.push({ t: b.t, s: (biz ? 4 : 0) + Math.min(4, (b.h / mh - 1) * 2.2) + (AR.test(b.t) ? 1.6 : 0) + b.c * 2 - b.y / ratio * 9 - (b.t.length > 60 ? 3 : 0) - (/[-،,•]/.test(b.t) ? 1.2 : 0) });
  });
  C.sort((a, b) => b.s - a.s);
  if (!C[0] || C[0].s <= 1.5) return { t: '', s: 0 };
  return { s: C[0].s, t: C[0].t.replace(/^[^A-Za-z\u0621-\u064A]+|[^A-Za-z\u0621-\u064A.)]+$/g, '').slice(0, 120) };
}

/* النص بترتيب القراءة (للعرض والبحث) */
function boxesText(B) {
  const rows = [];
  B.forEach(b => { const r = rows.slice(-4).find(r => Math.abs(r.y - b.y) < 0.55 * b.h); if (r) r.b.push(b); else rows.push({ y: b.y, b: [b] }); });
  return rows.map(r => r.b.sort((a, b) => b.x - a.x).map(b => b.t).join('  ')).join('\n');
}

/* صفحة واحدة → { fields, text, pageOf } */
function readPage(page, opts) {
  opts = opts || {};
  const B = prepBoxes(page), ratio = +page.ratio > 0 ? +page.ratio : 1.4, f = {};
  const nums = vatNumbers(B, opts.ownVat), seller = nums.filter(x => !x.buyer)[0], buyers = nums.filter(x => x.buyer).map(x => x.n);
  Object.assign(f, findAmounts(B, ratio));
  const d = findDate(B, opts.now); if (d) f.date = d;
  const no = findNo(B, ratio); if (no) f.no = no;
  if (seller) f.supplierNo = seller.n;
  const by = B.find(b => L.buyer.test(b.k) && b.y > 0.03), known = f.supplierNo && opts.vendors && opts.vendors[f.supplierNo];
  const g = known ? { t: known, s: 99 } : findVendor(B, ratio, by && by.y); if (g.t) f.vendor = g.t; if (known) f.known = true;
  f.currency = 'SAR';
  if (isCredit(B, ratio)) { f.credit = true; if (f.amount > 0) { f.amount = -f.amount; if (f.vat) f.vat = -f.vat; if (f.subtotal) f.subtotal = -f.subtotal; } }
  const pg = B.map(b => /(?:page|صفحه|صفحة)\s*(\d+)\s*(?:of|\/|من)\s*(\d+)/i.exec(b.t)).find(Boolean);
  const hand = B.some(b => L.voucher.test(b.k)) && !f.checked;
  return { fields: f, text: boxesText(B), buyers, pageNo: pg ? +pg[1] : 0, hand, vs: g.s };
}

/* ملف كامل. رقم ضريبي يتكرر في فواتير محلات مختلفة = رقم منشأتنا، حتى لو لم يُقرأ عنوان «العميل» بجواره */
function readPages(pages, opts) {
  opts = Object.assign({}, opts);
  const own = new Set(opts.ownVat || []), raw = pages.map(p => p ? vatNumbers(prepBoxes(p), []) : []), freq = {}, canon = {};
  raw.forEach(l => l.forEach(x => { freq[x.n] = (freq[x.n] || 0) + 1; }));
  [...own].forEach(n => { canon[n] = n; });
  Object.keys(freq).sort((a, b) => freq[b] - freq[a]).forEach(n => { canon[n] = [...new Set(Object.values(canon))].find(c => nearNo(c, n)) || n; });
  const sets = raw.map(l => [...new Set(l.map(x => canon[x.n]))]), mates = {}, lab = {}, cnt = {};
  sets.forEach(u => u.forEach(n => { cnt[n] = (cnt[n] || 0) + 1; mates[n] = mates[n] || new Set(); u.forEach(m => { if (m !== n) mates[n].add(m); }); }));
  raw.forEach(l => l.forEach(x => { if (x.buyer) lab[canon[x.n]] = (lab[canon[x.n]] || 0) + 1; }));
  /* الأكثر ظهوراً مع محلات مختلفة أولاً. ورقم ظهر في ورقة فيها رقم منشأتنا هو رقم محل، فلا يُقبل */
  Object.keys(cnt).sort((a, b) => mates[b].size - mates[a].size || (lab[b] || 0) - (lab[a] || 0)).forEach(n => {
    if ((mates[n].size >= 2 || (lab[n] >= 2 && cnt[n] >= 3)) && !own.has(n) && ![...own].some(o => mates[n].has(o))) own.add(n);
  });
  opts.ownVat = [...own];
  const segs = [];
  pages.forEach((p, i) => {
    if (!p) return; const r = readPage(p, opts), prev = segs[segs.length - 1];
    if (r.pageNo > 1 && prev && prev.pageTo === i) {   /* تتمة نفس الفاتورة: الإجمالي عادةً في آخر صفحة */
      prev.pageTo = i + 1; prev.text += '\n' + r.text; for (const k of Object.keys(r.fields)) if (prev.fields[k] == null || (['amount', 'vat', 'subtotal', 'checked'].includes(k) && r.fields.checked)) prev.fields[k] = r.fields[k];
      return;
    }
    segs.push({ vs: r.vs, pageFrom: i + 1, pageTo: i + 1, text: r.text.slice(0, 4000), fields: r.fields, warn: r.hand ? 'المبلغ مكتوب بخط اليد — أدخله يدوياً||Handwritten amount — enter it manually' : '' });
  });
  /* فواتير المحل نفسه (بنفس الرقم الضريبي) داخل الملف: نعتمد أوضح قراءة لاسمه في كلها */
  const best = {};
  segs.forEach(s => { const n = s.fields.supplierNo; if (n && s.fields.vendor && (!best[n] || s.vs > best[n].vs)) best[n] = { vs: s.vs, v: s.fields.vendor }; });
  segs.forEach(s => { const b = best[s.fields.supplierNo]; if (b) s.fields.vendor = b.v; delete s.vs; });
  return { receipts: segs, ownVat: opts.ownVat };
}
module.exports = { readPages, readPage, prepBoxes, amountLabel };
