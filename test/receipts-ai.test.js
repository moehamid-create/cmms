/* قراءة الإيصالات بـ Claude: تنظيف المخرجات وقرار التفعيل — بلا اتصال بالشبكة */
const AI = require('../receipts-ai.js');
let fail = 0;
function eq(name, got, exp) {
  const g = JSON.stringify(got), e = JSON.stringify(exp);
  if (g !== e) { fail++; console.log('FAIL', name, 'got', g, 'want', e); } else console.log('ok  ', name);
}

/* 1. إيصال كامل متسق */
const r1 = AI.normalize({ receipts: [{ pageFrom: 1, pageTo: 1, vendor: ' مؤسسة النور  للمواد الكهربائية ', supplierNo: '300 1234 5670 0003', receiptNo: 'INV-10234',
  date: '2026-10-12', amount: 488.75, vat: 63.75, subtotal: 425, currency: 'SAR', unsure: [] }] }, 3);
eq('full receipt', r1[0].fields, { vendor: 'مؤسسة النور للمواد الكهربائية', supplierNo: '300123456700003', no: 'INV-10234', date: '2026-10-12',
  amount: 488.75, vat: 63.75, subtotal: 425, currency: 'SAR', checked: true });
eq('no warning when sure', r1[0].warn, '');

/* 2. حقول غير مؤكدة تتحول لتنبيه، وقيم غير صالحة تُحذف */
const r2 = AI.normalize({ receipts: [{ pageFrom: 2, pageTo: 9, vendor: 'Ace', supplierNo: '12', receiptNo: '', date: '2026-02-31',
  amount: 100, vat: 150, subtotal: null, currency: 'XYZ', unsure: ['supplierNo', 'date', 'bogus'] }] }, 3);
eq('invalid values dropped', r2[0].fields, { vendor: 'Ace', amount: 100, currency: 'SAR' });
eq('pages clamped', [r2[0].pageFrom, r2[0].pageTo], [2, 3]);
eq('unsure filtered', r2[0].unsure, ['supplierNo', 'date']);
eq('warning text', r2[0].warn, 'غير متأكد من: الرقم الضريبي، التاريخ||Not sure about: VAT number, date');

/* 3. مدخلات فارغة أو تالفة */
eq('empty', AI.normalize(null, 1), []);
eq('blank receipt skipped', AI.normalize({ receipts: [{ currency: 'SAR', unsure: [] }] }, 1), []);

/* 4. ضريبة لا تطابق: لا علامة "متسق" */
const r4 = AI.normalize({ receipts: [{ pageFrom: 1, pageTo: 1, vendor: 'X', supplierNo: '', receiptNo: '1', date: '', amount: 100, vat: 20, subtotal: 70, currency: 'SAR', unsure: [] }] }, 1);
eq('inconsistent not checked', r4[0].fields.checked, undefined);

/* 5. أنواع الملفات */
eq('pdf supported', AI.supports('application/pdf', 1000), true);
eq('jpeg supported', AI.supports('image/jpeg', 1000), true);
eq('heic not supported', AI.supports('image/heic', 1000), false);
eq('too large', AI.supports('application/pdf', 30 * 1024 * 1024), false);

/* 6. إعداد المستخدم: مزوّد معروف ومفتاح بطول معقول، والنموذج الافتراضي */
eq('valid cfg', AI.validCfg({ provider: 'openai', key: 'sk-' + 'x'.repeat(40) }), true);
eq('unknown provider', AI.validCfg({ provider: 'acme', key: 'x'.repeat(40) }), false);
eq('short key', AI.validCfg({ provider: 'anthropic', key: 'abc' }), false);
eq('no cfg', AI.validCfg(null), false);
eq('default model', AI.modelOf({ provider: 'gemini', model: '' }), AI.PROVIDERS.gemini.model);
eq('custom model', AI.modelOf({ provider: 'anthropic', model: ' claude-sonnet-5-5 ' }), 'claude-sonnet-5-5');
eq('json in fence', AI.parseJson('```json\n{"receipts":[]}\n```'), { receipts: [] });
let threw = false; try { AI.parseJson('no json'); } catch (e) { threw = true; } eq('bad json throws', threw, true);

/* 7. المخطط صالح للمخرجات المنظمة: كل كائن additionalProperties:false وكل الخصائص مطلوبة */
(function walk(s, p) {
  if (s && s.type === 'object') {
    if (s.additionalProperties !== false) { fail++; console.log('FAIL schema additionalProperties at', p); }
    const props = Object.keys(s.properties || {});
    if (JSON.stringify(props.slice().sort()) !== JSON.stringify((s.required || []).slice().sort())) { fail++; console.log('FAIL schema required at', p); }
    props.forEach(k => walk(s.properties[k], p + '.' + k));
  }
  if (s && s.items) walk(s.items, p + '[]');
})(AI.SCHEMA, '$');

if (fail) { console.log(fail + ' failed'); process.exit(1); }
console.log('all receipts-ai tests passed');
