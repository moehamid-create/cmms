/* القارئ المدمج نفسه (نموذجا ONNX المرفقان) على صفحة مرسومة: يقرأ الأرقام، ويصحح الصفحة الجانبية */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), ort = require('onnxruntime-web'), E = require('../public/rcpt-ocr');
assert.strictEqual(E.ocrLogical('2026/11/03 : خيراتلا'), 'التاريخ : 2026/11/03'); assert.strictEqual(E.ocrLogical('Total 115.00'), 'Total 115.00');
assert.strictEqual(E.ocrDecode(new Float32Array([0, .9, 0, 0, .9, 0, .9, 0, 0, 0, 0, .9]), 0, 4, 3, ['', 'a', 'b']).t, 'ab');
/* أرقام بخط نقطي بسيط 5×7 — لا نحتاج مكتبة رسم */
const G = { 0: '01110100011000110001100011000101110', 1: '00100011000010000100001000010001110', 2: '01110100010000100010001000100011111', 3: '11111000100010000010000011000101110', 4: '00010001100101010010111110001000010', 5: '11111100001111000001000011000101110', 7: '11111000010001000100010000100001000', '.': '00000000000000000000000000110001100', T: '11111001000010000100001000010000100', O: '01110100011000110001100011000101110', A: '01110100011000111111100011000110001', L: '10000100001000010000100001000011111' };
const W = 900, H = 1200, px = new Uint8ClampedArray(W * H * 4).fill(255);
function text(s, x, y, k) { [...s].forEach((c, i) => { const g = G[c]; if (g) for (let r = 0; r < 7; r++) for (let q = 0; q < 5; q++) if (g[r * 5 + q] === '1') for (let a = 0; a < k; a++) for (let e = 0; e < k; e++) { const o = ((y + r * k + a) * W + x + (i * 6 + q) * k + e) * 4; px[o] = px[o + 1] = px[o + 2] = 20; } }); }
['TOTAL 115.00', '100.00', '15.00', '2540.75', 'TOTAL 334.50', '1023.45'].forEach((s, i) => text(s, 100 + (i % 2) * 60, 120 + i * 160, 6));
(async () => {
  ort.env.wasm.numThreads = 1; const D = path.join(__dirname, '..', 'public', 'ocr'), o = { executionProviders: ['wasm'], logSeverityLevel: 3 };
  const m = { det: await ort.InferenceSession.create(fs.readFileSync(path.join(D, 'det.onnx')), o), rec: await ort.InferenceSession.create(fs.readFileSync(path.join(D, 'rec-ar.onnx')), o), dict: JSON.parse(fs.readFileSync(path.join(D, 'dict-ar.json'), 'utf8')) };
  let r = await E.ocrPage(ort, m, px, W, H), t = r.boxes.map(b => b.t).join(' | ').replace(/(\d) (?=\d)/g, '$1');
  for (const s of ['115.00', '100.00', '2540.75', '1023.45']) assert.ok(t.includes(s), s + ' ← ' + t);
  const q = E.ocrRotate(px, W, H, 90); r = await E.ocrPage(ort, m, q.px, q.w, q.h); t = r.boxes.map(b => b.t).join(' | ');
  assert.ok(r.deg && t.includes('2540.75'), 'rotated ' + r.deg + ': ' + t);
  console.log('rcpt-ocr: ok');
})().catch(e => { console.error(e); process.exit(1); });
