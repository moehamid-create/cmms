/* ربط النص بالمكان: «فيلا ١٧» / «Villa 017» / «17» → المبنى أو الوحدة المسجّلة في المجمع.
   مشترك بين الخادم (بوابة المستأجر وتطبيق الفني) والواجهة. لا يُعتمد إلا تطابق واحد مؤكد — وعند الشك يبقى المكان فارغاً ليُحدَّد يدوياً. */
(function (root, make) { if (typeof module !== 'undefined' && module.exports) module.exports = make(); else root.Place = make(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const BLD = ['فيلا', 'فله', 'فيله', 'فلا', 'villa', 'عماره', 'مبني', 'بنايه', 'برج', 'بلوك', 'building', 'bldg', 'tower', 'block'];
  const UNIT = ['شقه', 'وحده', 'استوديو', 'ملحق', 'مكتب', 'محل', 'apartment', 'apt', 'flat', 'unit', 'studio', 'office', 'shop'];
  const NOISE = ['رقم', 'no', 'number', 'num'];
  function toks(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[\u0660-\u0669]/g, c => c.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, c => c.charCodeAt(0) - 0x6F0)
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
      .replace(/([^\d\s])(?=\d)|(\d)(?=[^\d\s])/g, '$1$2 ').split(/[^a-z0-9\u0621-\u064A]+/).filter(Boolean)
      .map(t => (/^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, '') : t.replace(/^ال(?=(?:فيلا|فله|فيله|شقه|وحده|عماره|مبني|برج)$)/, ''))).map(t => (/^و.{3,}/.test(t) && isKind(t.slice(1)) ? t.slice(1) : /^[بل].{3,}/.test(t) && isKind(t.slice(1)) ? t.slice(1) : t))   /* «وفيلا 4»، «بفيلا 4» */
      .filter(t => !NOISE.includes(t));
  }
  const isKind = t => BLD.includes(t) || UNIT.includes(t);
  const bare = t => t.filter(x => !isKind(x)).join(' ');
  function put(m, k, v) { if (!k) return; const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); }
  function index(data, compoundId) {
    const ix = { b: new Map(), u: new Map(), full: new Map(), bareB: new Map(), bareU: new Map(), unitsOf: new Map(), assets: new Map() };
    (data.buildings || []).forEach(b => { if (!b || b.compoundId !== compoundId) return; const t = toks(b.name); ix.b.set(b.id, b); put(ix.full, t.join(' '), { b }); put(ix.bareB, bare(t), b); });
    (data.units || []).forEach(u => { if (!u || !ix.b.has(u.buildingId)) return; const t = toks(u.code); ix.u.set(u.id, u); put(ix.full, t.join(' '), { u }); put(ix.bareU, bare(t), u); put(ix.unitsOf, u.buildingId, u); });
    (data.assets || []).forEach(a => { if (a && a.building) ix.assets.set(a.id, a.building); });
    return ix;
  }
  const NONE = { buildingId: '', unitId: '' };
  const asB = (ix, b) => { const us = ix.unitsOf.get(b.id) || []; return { buildingId: b.id, unitId: us.length === 1 ? us[0].id : '' }; };
  const asU = u => ({ buildingId: u.buildingId, unitId: u.id });
  /* خانة مخصصة للمكان: يُقبل الرقم وحده */
  function resolve(ix, text) {
    const t = toks(text); if (!t.length || t.length > 12) return NONE;
    const f = ix.full.get(t.join(' ')) || [];
    /* رقم مجرد يطابق وحدة ومبنى مختلفاً معاً («12» شقة و«فيلا 12») = غامض */
    const clash = u => !t.some(isKind) && (ix.bareB.get(bare(t)) || []).some(b => b.id !== u.buildingId);
    if (f.length === 1) return f[0].u ? (clash(f[0].u) ? NONE : asU(f[0].u)) : asB(ix, f[0].b);
    if (f.length === 2 && f.some(x => x.b) && f.some(x => x.u && x.u.buildingId === (f.find(y => y.b) || {}).b.id)) return asU(f.find(x => x.u).u);
    const hasB = t.some(x => BLD.includes(x)), hasU = t.some(x => UNIT.includes(x)), k = bare(t);
    if (hasB || hasU) { const s = inText(ix, t); if (s.buildingId || s.many) return s.many ? NONE : s; }
    const bs = hasU && !hasB ? [] : ix.bareB.get(k) || [], us = hasB && !hasU ? [] : ix.bareU.get(k) || [];
    if (bs.length === 1 && us.length === 1) return us[0].buildingId === bs[0].id ? asU(us[0]) : NONE;
    if (bs.length === 1 && !us.length) return asB(ix, bs[0]);
    if (us.length === 1 && !bs.length) return asU(us[0]);
    return NONE;
  }
  /* نص حر (وصف بلاغ، ملاحظة فاتورة): لا بد من كلمة «فيلا/مبنى/شقة» قبل الرقم، ومكان واحد فقط */
  function inText(ix, text) {
    const t = Array.isArray(text) ? text : toks(text), hit = new Map(); let bld = null;
    const add = p => { const o = hit.get(p.buildingId); if (!o || (p.unitId && !o.unitId)) hit.set(p.buildingId, p); };
    const next = i => [t.slice(i + 1, i + 3).join(' '), t[i + 1] || ''].filter(Boolean);
    for (let i = 0; i < t.length; i++) {
      if (BLD.includes(t[i])) {
        const k = next(i).find(x => (ix.bareB.get(x) || []).length); if (!k) continue; const bs = ix.bareB.get(k); if (bs.length > 1) return Object.assign({ many: true }, NONE);
        bld = bs[0]; add(asB(ix, bld));
        const j = i + 1 + k.split(' ').length; if (/^\d+$/.test(t[j + 1] || '') && /^(و|،|and|to|الي)$/.test(t[j] || '')) return Object.assign({ many: true }, NONE);   /* «فيلا 21 و 22» */
      } else if (UNIT.includes(t[i])) {
        for (const k of next(i)) { let us = ix.bareU.get(k) || []; if (bld) us = us.filter(u => u.buildingId === bld.id); if (us.length === 1) { add(asU(us[0])); break; } }
      }
    }
    return hit.size === 1 ? [...hit.values()][0] : hit.size ? Object.assign({ many: true }, NONE) : NONE;
  }
  /* مكان أمر الشغل: المحدد صراحةً ← الوحدة ← الأصل ← المكتوب في خانة الموقع/الوحدة ← نص البلاغ */
  function of(ix, w) {
    if (!w) return NONE;
    const u = w.unitId && ix.u.get(w.unitId); if (u) return asU(u);
    if (w.buildingId && ix.b.has(w.buildingId)) return { buildingId: w.buildingId, unitId: '' };
    const ab = w.assetId && ix.assets.get(w.assetId); if (ab && ix.b.has(ab)) return { buildingId: ab, unitId: '' };
    for (const s of [w.bname, w.unitCode]) if (s) { const p = resolve(ix, s); if (p.buildingId) return p; }
    return inText(ix, (w.title || '') + ' . ' + (w.desc || ''));
  }
  /* رمز لوحة الباب: «فيلا 14» → 14، «برج ب» → ب، «بلوك 3 فيلا 12» → 3/12؛ والاسم بلا رقم → '' (تُعرض أيقونة) */
  function plate(name) {
    let out = '';
    for (const x of toks(name)) {
      if (/^\d+$/.test(x)) out += (/\d$/.test(out) ? '/' : '') + x;
      else if (x.length === 1) out += x === 'ا' ? 'أ' : x.toUpperCase();
    }
    return out.length <= 5 ? out : '';
  }
  /* نفس الباب باسمين: «فيلا 14» و«villa 14» و«فلة رقم 14» لها مفتاح واحد */
  const SAME = { 'فله': 'فيلا', 'فيله': 'فيلا', 'فلا': 'فيلا', villa: 'فيلا', 'عماره': 'مبني', 'بنايه': 'مبني', building: 'مبني', bldg: 'مبني', tower: 'برج', block: 'بلوك' };
  const key = name => toks(name).map(t => SAME[t] || t).join(' ');
  return { index, resolve, inText, of, toks, plate, key };
});
