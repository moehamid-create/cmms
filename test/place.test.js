'use strict';
const assert = require('assert'), P = require('../public/place');
const data = { compounds: [{ id: 'C1' }, { id: 'C2' }],
  buildings: [...Array.from({ length: 30 }, (_, i) => ({ id: 'B' + (i + 1), name: 'فيلا ' + (i + 1), type: 'villa', compoundId: 'C1' })),
    { id: 'T1', name: 'برج A', compoundId: 'C1' }, { id: 'P', name: 'المسبح', compoundId: 'C1' }, { id: 'X', name: 'فيلا 99', compoundId: 'C2' }],
  units: [{ id: 'U5', code: 'V-05', buildingId: 'B5' }, { id: 'U71', code: 'شقة 1', buildingId: 'B7' }, { id: 'U72', code: 'شقة 2', buildingId: 'B7' }, { id: 'U81', code: 'شقة 1', buildingId: 'B8' }, { id: 'A101', code: 'A-101', buildingId: 'T1' }, { id: 'N12', code: '12', buildingId: 'T1' }],
  assets: [{ id: 'S1', building: 'B9' }] };
const ix = P.index(data, 'C1'), r = s => { const p = P.resolve(ix, s); return [p.buildingId, p.unitId].join(); }, x = s => { const p = P.inText(ix, s); return [p.buildingId, p.unitId].join(); };
for (const [s, want] of [['فيلا 17', 'B17,'], ['فيلا ١٧', 'B17,'], ['17', 'B17,'], ['017', 'B17,'], ['Villa 17', 'B17,'], ['فيلا رقم 17', 'B17,'], ['الفيلا17', 'B17,'], ['فله 17', 'B17,'], ['v-05', 'B5,U5'], ['فيلا 5', 'B5,U5'],
  ['فيلا 7 شقة 2', 'B7,U72'], ['شقة 1', ','], ['a101', 'T1,A101'], ['A 101', 'T1,A101'], ['المسبح', 'P,'], ['12', ','], ['فيلا 12', 'B12,'], ['وحدة 12', 'T1,N12'], ['99', ','], ['فيلا 99', ','], ['', ','], ['دور ثاني', ','], ['فيلا 21 و 22', ',']])
  assert.strictEqual(r(s), want, 'resolve: ' + s);
for (const [s, want] of [['تركيب لمبات فيلا 17', 'B17,'], ['صيانة 17 مكيف', ','], ['دهان لفيلا 21 و22', ','], ['فيلا 3 وفيلا 4', ','], ['فيلا 3 ثم فيلا ٣', 'B3,'], ['مبلغ 320 ريال', ','], ['شقة 2 في فيلا 7', 'B7,']])
  assert.strictEqual(x(s).replace(/U72$/, ''), want, 'inText: ' + s);
const of = w => P.of(ix, w).buildingId;
assert.strictEqual(of({ assetId: 'S1' }), 'B9'); assert.strictEqual(of({ unitId: 'U71', buildingId: 'B1' }), 'B7'); assert.strictEqual(of({ buildingId: 'B2', unitCode: '3' }), 'B2');
assert.strictEqual(of({ unitCode: '١٤' }), 'B14'); assert.strictEqual(of({ title: 'تسريب في فيلا 20' }), 'B20'); assert.strictEqual(of({ title: 'إضاءة الشارع' }), ''); assert.strictEqual(of({ buildingId: 'X' }), '');
/* لوحة الباب: الرقم وحده، وفارغة عندما لا يكون للمكان رقم أو حرف قصير */
for (const [name, want] of [['فيلا 14', '14'], ['villa 14', '14'], ['Villa 017', '17'], ['برج ب', 'ب'], ['Tower A', 'A'], ['بلوك 3 فيلا 12', '3/12'], ['فيلا 14 أ', '14أ'],
  ['فيلا رقم ٧', '7'], ['B-2', 'B2'], ['مبنى الإدارة', ''], ['عمارة 12345678', ''], ['', '']]) assert.strictEqual(P.plate(name), want, 'plate ' + name);
for (const [a, b, same] of [['فيلا 14', 'villa 14', true], ['فلة رقم ١٤', 'Villa 014', true], ['فيلا 14', 'عمارة 14', false], ['فيلا 14', '14', false], ['برج أ', 'Tower أ', true]]) assert.strictEqual(P.key(a) === P.key(b), same, 'key ' + a);
console.log('place: ok');
