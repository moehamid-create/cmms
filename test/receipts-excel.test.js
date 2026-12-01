/* إيصالات من Excel: النموذج يُقرأ، والصفوف تُفهم بأي ترتيب أعمدة وبأرقام عربية وتواريخ مختلفة */
const ExcelJS = require('exceljs');
const X = require('../receipts-excel.js');
let fail = 0;
function eq(name, got, exp) {
  const g = JSON.stringify(got), e = JSON.stringify(exp);
  if (g !== e) { fail++; console.log('FAIL', name, '\n  got ', g, '\n  want', e); } else console.log('ok  ', name);
}

(async () => {
  /* 1. النموذج: ملف xlsx صالح، عناوينه معروفة، وبلا صفوف بيانات */
  const tpl = await X.buildTemplate('ar');
  eq('template is xlsx', tpl.slice(0, 2).toString('latin1'), 'PK');
  const t = await X.readWorkbook(tpl);
  eq('template reads with no rows', { error: t.error, rows: t.rows.length }, { error: undefined, rows: 0 });

  /* 2. النموذج نفسه بعد تعبئته */
  const wb0 = new ExcelJS.Workbook(); await wb0.xlsx.load(tpl);
  const ws0 = wb0.worksheets[0];
  ws0.getRow(2).values = ([new Date(Date.UTC(2026, 9, 12)), 'مؤسسة النور للمواد الكهربائية', '300123456700003', 'INV-10234', 488.75, 63.75, 'SAR', '', 'كيابل']);
  const filled = await X.readWorkbook(Buffer.from(await wb0.xlsx.writeBuffer()));
  eq('filled template row', filled.rows[0], { row: 2, fields: { vendor: 'مؤسسة النور للمواد الكهربائية', supplierNo: '300123456700003', no: 'INV-10234', date: '2026-10-12', amount: 488.75, vat: 63.75, currency: 'SAR' }, project: '', notes: 'كيابل', errors: [] });

  /* 3. ملف من المستخدم: عنوان فوق الجدول، أعمدة بترتيب مختلف، أرقام عربية، تاريخ نصي، رقم ضريبي كرقم */
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Sheet1');
  ws.addRow(['كشف مصروفات أكتوبر']);
  ws.addRow(['المبلغ', 'اسم المحل', 'الرقم الضريبي', 'تاريخ', 'ملاحظات', 'العملة']);
  ws.addRow(['٤٨٨٫٧٥', 'بقالة الريان', 300123456700003, '12/10/2026', '', 'ريال']);
  ws.addRow([]);                                                      /* صف فارغ يُتجاهل */
  ws.addRow([1380, 'شركة الأفق', '', '2026-13-45', 'تاريخ خاطئ', 'XYZ']);
  ws.addRow([{ formula: 'A3*2', result: 977.5 }, { richText: [{ text: 'مطعم ' }, { text: 'السعادة' }] }, '', 46307, '', '']);
  const r = await X.readWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
  eq('user file row count', r.rows.length, 3);
  eq('arabic digits + text date', r.rows[0].fields, { vendor: 'بقالة الريان', supplierNo: '300123456700003', date: '2026-10-12', amount: 488.75, currency: 'SAR' });
  eq('bad date and currency flagged', r.rows[1].errors, ['DATE', 'CURRENCY']);
  eq('bad row keeps the rest', [r.rows[1].fields.vendor, r.rows[1].fields.amount], ['شركة الأفق', 1380]);
  eq('formula, rich text, excel serial date', r.rows[2].fields, { vendor: 'مطعم السعادة', date: '2026-10-12', amount: 977.5, currency: 'SAR' });

  /* 4. CSV كما يصدّره النظام (BOM + فواصل + علامات تنصيص) */
  const csv = '﻿' + ['التاريخ,المورّد,الرقم الضريبي,الرقم,المبلغ,الضريبة,العملة,المشروع,ملاحظات',
    '2026-09-15,"شركة ""الأفق"" للتجارة",310987654300003,INV-2026-0042,1380,180,SAR,برج الياسمين,"سطر, بفاصلة"'].join('\r\n');
  const c = await X.readWorkbook(Buffer.from(csv, 'utf8'));
  eq('csv export round trip', c.rows[0], { row: 2, fields: { vendor: 'شركة "الأفق" للتجارة', supplierNo: '310987654300003', no: 'INV-2026-0042', date: '2026-09-15', amount: 1380, vat: 180, currency: 'SAR' }, project: 'برج الياسمين', notes: 'سطر, بفاصلة', errors: [] });

  /* 5. ملفات غير مدعومة */
  eq('old xls', (await X.readWorkbook(Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0, 0, 0, 0]))).error, 'OLD_XLS');
  eq('no headers', (await X.readWorkbook(Buffer.from('a,b,c\n1,2,3', 'utf8'))).error, 'NO_HEADER');
  eq('broken xlsx', (await X.readWorkbook(Buffer.from('PK\u0003\u0004garbage', 'latin1'))).error, 'BAD_FILE');

  if (fail) { console.log(fail + ' failed'); process.exit(1); }
  console.log('all receipts-excel tests passed');
})().catch(e => { console.log('FAIL exception', e.stack); process.exit(1); });
