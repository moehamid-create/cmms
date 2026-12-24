/* محرك القراءة الضوئية المدمج — PP-OCRv5 (PaddleOCR، رخصة Apache-2.0) عبر onnxruntime-web.
   يعمل بالكامل داخل المتصفح في Web Worker: لا مفتاح API، والفاتورة لا تغادر الجهاز للقراءة.
   خطوتان: (1) det يحدد مربعات الأسطر، (2) rec يقرأ كل مربع (عربي/إنجليزي/أرقام).
   المخرج: مربعات {x,y,w,h,a,t,c} — المركز والأبعاد نسبةً لعرض الصفحة، والزاوية، والنص، والثقة —
   ليعرف الخادم (receipts-fields.js) أي رقم يقع بجوار أي عنوان. الدوال نقية وتُختبر في Node. */
'use strict';
const OCR_LONG = 1600, OCR_H = 48;

/* تصغير بمتوسط المساحة (يحفظ الخطوط الرفيعة) → مصفوفة CHW مُطبَّعة بترتيب BGR كما دُرّب النموذج */
function ocrDetInput(px, w, h, nw, nh) {
  const out = new Float32Array(3 * nw * nh), P = nw * nh, mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  const kx = w / nw, ky = h / nh, X0 = new Int32Array(nw), X1 = new Int32Array(nw);
  for (let x = 0; x < nw; x++) { X0[x] = Math.min(w - 1, Math.floor(x * kx)); X1[x] = Math.min(w, Math.max(X0[x] + 1, Math.round((x + 1) * kx))); }
  for (let y = 0; y < nh; y++) {
    const y0 = Math.min(h - 1, Math.floor(y * ky)), y1 = Math.min(h, Math.max(y0 + 1, Math.round((y + 1) * ky)));
    for (let x = 0; x < nw; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let i = (yy * w + X0[x]) * 4, e = (yy * w + X1[x]) * 4; i < e; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; }
      const o = y * nw + x; n *= 255;
      out[o] = (b / n - mean[0]) / std[0]; out[P + o] = (g / n - mean[1]) / std[1]; out[2 * P + o] = (r / n - mean[2]) / std[2];
    }
  }
  return out;
}

/* أصغر مستطيل محيط (زوايا الغلاف المحدّب) */
function ocrMinRect(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = p => { const s = []; for (const q of p) { while (s.length > 1 && cr(s[s.length - 2], s[s.length - 1], q) <= 0) s.pop(); s.push(q); } s.pop(); return s; };
  const hull = half(pts).concat(half(pts.slice().reverse()));
  if (hull.length < 3) return null;
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!L) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const p of hull) { const u = p[0] * ux + p[1] * uy, v = -p[0] * uy + p[1] * ux; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const W = u1 - u0 + 1, H = v1 - v0 + 1;
    if (!best || W * H < best.A) { const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2; best = { A: W * H, cx: cu * ux - cv * uy, cy: cu * uy + cv * ux, w: W, h: H, a: Math.atan2(uy, ux) * 180 / Math.PI }; }
  }
  if (best.w < best.h) { const t = best.w; best.w = best.h; best.h = t; best.a += 90; }
  while (best.a > 90) best.a -= 180; while (best.a <= -90) best.a += 180;
  return best;
}
/* خريطة الاحتمال → مربعات نصية (مكوّنات متصلة ثم توسيع الحواف التي يقصّها النموذج) */
function ocrBoxes(p, nw, nh, w, h) {
  const seen = new Uint8Array(nw * nh), st = new Int32Array(nw * nh), out = [];
  for (let s = 0; s < p.length; s++) {
    if (seen[s] || p[s] <= 0.3) continue;
    let top = 0, n = 0, sum = 0; const rows = new Map(); st[top++] = s; seen[s] = 1;
    while (top) {
      const q = st[--top], x = q % nw, y = (q / nw) | 0; n++; sum += p[q];
      const r = rows.get(y); if (!r) rows.set(y, [x, x]); else { if (x < r[0]) r[0] = x; if (x > r[1]) r[1] = x; }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= nw || Y >= nh) continue; const t = Y * nw + X; if (!seen[t] && p[t] > 0.3) { seen[t] = 1; st[top++] = t; } }
    }
    if (n < 12 || sum / n < 0.5 || rows.size < 3) continue;
    const pts = []; rows.forEach((r, y) => { pts.push([r[0], y]); if (r[1] !== r[0]) pts.push([r[1], y]); });
    const b = ocrMinRect(pts); if (!b || b.h < 3) continue;
    const d = b.w * b.h * 1.6 / (2 * (b.w + b.h)), kx = w / nw, ky = h / nh;
    out.push({ cx: b.cx * kx, cy: b.cy * ky, w: (b.w + 2 * d) * kx, h: (b.h + 2 * d) * ky, a: b.a });
  }
  return out;
}
/* قصّ المربع مستقيماً بارتفاع 48 بكسل (مع متوسط مساحة عند التصغير) */
function ocrCrop(px, w, h, b, flip) {
  const t = (b.a + (flip ? 180 : 0)) * Math.PI / 180, ux = Math.cos(t), uy = Math.sin(t), W = Math.min(2400, Math.max(24, Math.round(b.w * OCR_H / b.h))), P = W * OCR_H;
  const out = new Float32Array(3 * P), sx = b.w / W, sy = b.h / OCR_H, n = Math.min(4, Math.max(1, Math.round(sy)));
  for (let y = 0; y < OCR_H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, bl = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = (x + (i + 0.5) / n) * sx - b.w / 2, v = (y + (j + 0.5) / n) * sy - b.h / 2;
      let X = b.cx + u * ux - v * uy - 0.5, Y = b.cy + u * uy + v * ux - 0.5;
      X = X < 0 ? 0 : X > w - 1.001 ? w - 1.001 : X; Y = Y < 0 ? 0 : Y > h - 1.001 ? h - 1.001 : Y;
      const xi = X | 0, yi = Y | 0, fx = X - xi, fy = Y - yi, o = (yi * w + xi) * 4, q = o + w * 4, a0 = (1 - fx) * (1 - fy), a1 = fx * (1 - fy), a2 = (1 - fx) * fy, a3 = fx * fy;
      r += px[o] * a0 + px[o + 4] * a1 + px[q] * a2 + px[q + 4] * a3; g += px[o + 1] * a0 + px[o + 5] * a1 + px[q + 1] * a2 + px[q + 5] * a3; bl += px[o + 2] * a0 + px[o + 6] * a1 + px[q + 2] * a2 + px[q + 6] * a3;
    }
    const k = y * W + x, m = n * n * 127.5; out[k] = bl / m - 1; out[P + k] = g / m - 1; out[2 * P + k] = r / m - 1;
  }
  return { d: out, W };
}
function ocrDecode(d, off, T, C, dict) {
  let s = '', prev = 0, sum = 0, n = 0;
  for (let t = 0; t < T; t++) { let k = 0, m = -1; for (let c = 0, o = off + t * C; c < C; c++) if (d[o + c] > m) { m = d[o + c]; k = c; } if (k && k !== prev) { s += dict[k] || ''; sum += m; n++; } prev = k; }
  return { t: s, c: n ? sum / n : 0 };
}
/* النموذج يكتب ما يراه من اليسار لليمين: نعكس السطر العربي ونُبقي الأرقام والكلمات اللاتينية بترتيبها */
function ocrLogical(s) {
  s = s.replace(/(\d) ?([.,]) ?(?=\d{2}(?!\d))/g, '$1$2');   /* «1023. 45» → «1023.45» */
  if (!/[\u0621-\u064A\u0671-\u06D3]/.test(s)) return s;
  const M = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<' };
  return (s.match(/[A-Za-z0-9\u0660-\u0669]+(?:[ .,:\/\-*+&'@_]*[A-Za-z0-9\u0660-\u0669]+)*%?|[\s\S]/g) || []).reverse().map(t => M[t] || t).join('');
}
/* النموذج قد يُسقط الأرقام إذا اجتمعت مع كلام عربي في سطر واحد («تاريخ الفاتورة : 2026/11/03»)،
   فنقسم السطر عند الفراغات الواضحة ونقرأ كل قطعة وحدها */
function ocrSplit(crop, b, fine) {
  const W = crop.W, P = W * OCR_H, d = crop.d, G = Math.round(OCR_H * (fine ? 0.17 : 0.27)), rng = new Float32Array(W);
  for (let x = 0; x < W; x++) { let lo = 9, hi = -9; for (let y = 5; y < OCR_H - 5; y++) { const v = d[P + y * W + x]; if (v < lo) lo = v; if (v > hi) hi = v; } rng[x] = hi - lo; }
  const top = rng.slice().sort()[Math.floor(W * 0.9)], th = Math.max(0.12, top * 0.3), seg = [];
  for (let x = 0, last = -99; x < W; x++) if (rng[x] > th) { if (x - last > G) seg.push([x, x]); else seg[seg.length - 1][1] = x; last = x; }
  const big = seg.filter(s => s[1] - s[0] >= 6); if (big.length < 2) return [];
  const t = b.a * Math.PI / 180, k = b.w / W, pad = G * 0.45;
  return big.map(s => { const x0 = Math.max(0, s[0] - pad), x1 = Math.min(W, s[1] + 1 + pad), u = ((x0 + x1) / 2) * k - b.w / 2; return { cx: b.cx + u * Math.cos(t), cy: b.cy + u * Math.sin(t), w: (x1 - x0) * k, h: b.h, a: b.a }; });
}
const OCR_AR = /[\u0621-\u064A\u0671-\u06D3]/;
/* قطع سطر واحد (من اليسار لليمين) → دمج المتجاور من نفس النوع، وإبقاء الأرقام مربعات مستقلة */
function ocrJoin(parts) {
  const g = [];
  parts.forEach(p => { const t = p.t.trim(); if (!t || !/[A-Za-z0-9\u0621-\u064A\u0660-\u0669\u0671-\u06D3]/.test(t)) return; const k = /[A-Za-z\u0621-\u064A\u0671-\u06D3]/.test(t) ? 1 : 0, l = g[g.length - 1]; if (l && l.k === k) l.p.push(p); else g.push({ k, p: [p] }); });
  return g.map(q => {
    const f = q.p[0].b, e = q.p[q.p.length - 1].b, T = q.p.map(p => ocrLogical(p.t).trim()), t = f.a * Math.PI / 180;
    if (q.p.some(p => OCR_AR.test(p.t))) T.reverse();
    return { b: { cx: (f.cx - f.w / 2 * Math.cos(t) + e.cx + e.w / 2 * Math.cos(t)) / 2, cy: (f.cy - f.w / 2 * Math.sin(t) + e.cy + e.w / 2 * Math.sin(t)) / 2, w: Math.hypot(e.cx - f.cx, e.cy - f.cy) + (f.w + e.w) / 2, h: f.h, a: f.a }, t: T.join(' '), c: q.p.reduce((s, p) => s + p.c, 0) / q.p.length };
  });
}
/* ort: مكتبة onnxruntime، m: { det, rec, dict } */
async function ocrRecognize(ort, m, px, w, h, boxes, flip) {
  const crops = boxes.map((b, i) => ({ i, c: ocrCrop(px, w, h, b, flip) })).sort((a, b) => a.c.W - b.c.W), res = [];
  for (let k = 0; k < crops.length;) {
    const g = [crops[k++]]; while (k < crops.length && g.length < 8 && crops[k].c.W <= Math.max(160, g[0].c.W * 1.25)) g.push(crops[k++]);
    const W = Math.max(64, g[g.length - 1].c.W), x = new Float32Array(g.length * 3 * OCR_H * W);
    g.forEach((q, j) => { for (let c = 0; c < 3; c++) for (let y = 0; y < OCR_H; y++) x.set(q.c.d.subarray((c * OCR_H + y) * q.c.W, (c * OCR_H + y + 1) * q.c.W), ((j * 3 + c) * OCR_H + y) * W); });
    const o = (await m.rec.run({ [m.rec.inputNames[0]]: new ort.Tensor('float32', x, [g.length, 3, OCR_H, W]) }))[m.rec.outputNames[0]], T = o.dims[1], C = o.dims[2];
    g.forEach((q, j) => { res[q.i] = ocrDecode(o.data, j * T * C, T, C, m.dict); });
  }
  return res;
}
function ocrRotate(px, w, h, deg) {
  if (!deg) return { px, w, h };
  const s = new Uint32Array(px.buffer, px.byteOffset, w * h), W = deg % 180 ? h : w, H = deg % 180 ? w : h, o = new Uint32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[deg === 90 ? x * W + (W - 1 - y) : deg === 180 ? (H - 1 - y) * W + (W - 1 - x) : (H - 1 - x) * W + y] = s[y * w + x];
  return { px: new Uint8ClampedArray(o.buffer), w: W, h: H };
}
async function ocrDetect(ort, m, px, w, h) {
  const k = OCR_LONG / Math.max(w, h), nw = Math.max(32, Math.round(w * k / 32) * 32), nh = Math.max(32, Math.round(h * k / 32) * 32);
  const o = await m.det.run({ [m.det.inputNames[0]]: new ort.Tensor('float32', ocrDetInput(px, w, h, nw, nh), [1, 3, nh, nw]) });
  return ocrBoxes(o[m.det.outputNames[0]].data, nw, nh, w, h);
}
async function ocrPage(ort, m, px, w, h) {
  let deg = 0, B = await ocrDetect(ort, m, px, w, h);
  /* صفحة جانبية: معظم الأسطر عمودية */
  const tall = B.reduce((s, b) => s + (Math.abs(b.a) > 45 ? b.w : 0), 0), all = B.reduce((s, b) => s + b.w, 0);
  if (B.length > 5 && tall > all * 0.6) { deg = 90; ({ px, w, h } = ocrRotate(px, w, h, 90)); B = await ocrDetect(ort, m, px, w, h); }
  B.forEach(b => { if (b.a > 45) b.a -= 180; });
  /* مقلوبة؟ نقارن ثقة أعرض الأسطر في الاتجاهين */
  if (B.length > 5) {
    const s = B.slice().sort((a, b) => b.w - a.w).slice(0, 8), avg = r => r.reduce((q, x) => q + x.c, 0) / r.length;
    const up = avg(await ocrRecognize(ort, m, px, w, h, s));
    if (up < 0.8 && avg(await ocrRecognize(ort, m, px, w, h, s, true)) > up + 0.12) { deg += 180; ({ px, w, h } = ocrRotate(px, w, h, 180)); B = await ocrDetect(ort, m, px, w, h); }
  }
  /* مربع شبه مربّع = رقم أو كلمة قصيرة، لا سطر عمودي */
  B.forEach(b => { if (Math.abs(b.a) > 45 && b.w < b.h * 2) { const t = b.w; b.w = b.h; b.h = t; b.a += b.a > 0 ? -90 : 90; } });
  const T = await ocrRecognize(ort, m, px, w, h, B), r4 = v => Math.round(v * 1e4) / 1e4, out = [], todo = [];
  B.forEach((b, i) => {
    const o = { b, t: ocrLogical(T[i].t).trim(), c: T[i].c }, S = OCR_AR.test(T[i].t) && b.w > b.h * 2.5 && Math.abs(b.a) < 45 ? ocrSplit(ocrCrop(px, w, h, b), b, /[\d\u0660-\u0669:\/]/.test(T[i].t)) : [];
    if (S.length > 1) todo.push({ o, S }); else out.push(o);
  });
  const all2 = todo.flatMap(x => x.S), T2 = all2.length ? await ocrRecognize(ort, m, px, w, h, all2) : [];
  let k = 0; const dg = s => (s.match(/[0-9\u0660-\u0669]/g) || []).length;
  todo.forEach(({ o, S }) => {
    const P = S.map(b => ({ b, t: T2[k].t, c: T2[k++].c })), J = ocrJoin(P), n = J.reduce((s, j) => s + dg(j.t), 0), c = J.length ? J.reduce((s, j) => s + j.c, 0) / J.length : 0;
    if (J.length && (n > dg(o.t) || (n === dg(o.t) && c >= o.c - (J.length > 1 ? 0.1 : 0)))) out.push(...J); else out.push(o);
  });
  return { deg: deg % 360, ratio: r4(h / w), boxes: out.map(({ b, t, c }) => ({ x: r4(b.cx / w), y: r4(b.cy / w), w: r4(b.w / w), h: r4(b.h / w), a: Math.round(b.a * 10) / 10, t, c: Math.round(c * 100) / 100 })).filter(b => b.t) };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { ocrPage, ocrDetInput, ocrBoxes, ocrMinRect, ocrCrop, ocrDecode, ocrRotate, ocrLogical, ocrSplit, ocrJoin };
else if (typeof importScripts === 'function') {
  let ready = null;
  const load = () => ready || (ready = (async () => {
    importScripts('/vendor/ort/ort.wasm.min.js');
    ort.env.wasm.wasmPaths = '/vendor/ort/'; ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error';
    const get = async (u, j) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return j ? r.json() : r.arrayBuffer(); };
    const [d, r, dict] = await Promise.all([get('/ocr/det.onnx'), get('/ocr/rec-ar.onnx'), get('/ocr/dict-ar.json', 1)]), o = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 };
    return { det: await ort.InferenceSession.create(d, o), rec: await ort.InferenceSession.create(r, o), dict };
  })().catch(e => { ready = null; throw e; }));
  onmessage = async e => {
    const { id, buf, w, h } = e.data;
    try { const m = await load(); if (!buf) return postMessage({ id, ok: true }); postMessage({ id, ok: true, page: await ocrPage(ort, m, new Uint8ClampedArray(buf), w, h) }); }
    catch (err) { postMessage({ id, error: String(err && err.message || err).slice(0, 200) }); }
  };
}
