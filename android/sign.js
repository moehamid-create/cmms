#!/usr/bin/env node
/* توقيع ملف التطبيق (APK Signature Scheme v2: أندرويد 7 فما فوق) بلا Java ولا Android SDK.
   المفتاح لا يدخل المستودع: مجلده في AMLAKI_KEYS، أو Documents/amlaki-signing في حساب المستخدم.
     node android/sign.js                                 يأخذ آخر ملف بناه GitHub (الفرع android-build) ويوقّعه في public/amlaki.apk
     node android/sign.js <unsigned.apk> <signed.apk>
     node android/sign.js --check <file.apk>
   المرجع: https://source.android.com/docs/security/features/apksigning/v2 . ويفحصه apksigner الرسمي في .github/workflows/android.yml */
'use strict';
const crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path');
const V2 = 0x7109871a, PAD = 0x42726577, RSA_SHA256 = 0x0103, MAGIC = Buffer.from('APK Sig Block 42');
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const lp = (...p) => { const b = Buffer.concat(p); return Buffer.concat([u32(b.length), b]); };   /* قطعة مسبوقة بطولها */
const sha = (...p) => { const h = crypto.createHash('sha256'); p.forEach(x => h.update(x)); return h.digest(); };

/* ملف APK = ZIP: محتوى، ثم فهرس، ثم خاتمة تشير إلى الفهرس. التوقيع يوضع بين المحتوى والفهرس */
function split(apk) {
  let e = apk.length - 22; while (e >= 0 && !(apk.readUInt32LE(e) === 0x06054b50 && apk.readUInt16LE(e + 20) === apk.length - e - 22)) e--;
  if (e < 0) throw new Error('not an APK');
  const cd = apk.readUInt32LE(e + 16); if (cd + apk.readUInt32LE(e + 12) !== e) throw new Error('unexpected data between the ZIP directory and its end');
  let end = cd, block = null;
  if (cd > 32 && apk.subarray(cd - 16, cd).equals(MAGIC)) { end = cd - Number(apk.readBigUInt64LE(cd - 24)) - 8; block = apk.subarray(end, cd); }
  return { body: apk.subarray(0, end), block, dir: apk.subarray(cd, e), tail: Buffer.from(apk.subarray(e)) };
}
/* بصمة المحتوى: قطع من 1 ميغابايت. الخاتمة تُحسب كأن الفهرس يبدأ مكان التوقيع */
function digest(z) {
  const tail = Buffer.from(z.tail), all = []; tail.writeUInt32LE(z.body.length, 16);
  for (const s of [z.body, z.dir, tail]) for (let i = 0; i < s.length; i += 1048576) { const c = s.subarray(i, i + 1048576); all.push(sha(Buffer.from([0xa5]), u32(c.length), c)); }
  return sha(Buffer.from([0x5a]), u32(all.length), ...all);
}
function sign(apk, keyPem, certPem) {
  const z = split(apk), cert = new crypto.X509Certificate(certPem), key = crypto.createPrivateKey(keyPem);
  if (!cert.checkPrivateKey(key)) throw new Error('the key does not belong to the certificate');
  const signed = Buffer.concat([lp(lp(u32(RSA_SHA256), lp(digest(z)))), lp(lp(cert.raw)), lp()]);
  const sig = crypto.sign('sha256', signed, key), signer = Buffer.concat([lp(signed), lp(lp(u32(RSA_SHA256), lp(sig))), lp(cert.publicKey.export({ type: 'spki', format: 'der' }))]);
  const pair = (id, v) => Buffer.concat([u64(v.length + 4), u32(id), v]); let pairs = pair(V2, lp(lp(signer)));
  let pad = 4096 - ((pairs.length + 32) % 4096); if (pad !== 4096) { if (pad < 12) pad += 4096; pairs = Buffer.concat([pairs, pair(PAD, Buffer.alloc(pad - 12))]); }
  const size = u64(pairs.length + 24), block = Buffer.concat([size, pairs, size, MAGIC]);
  z.tail.writeUInt32LE(z.body.length + block.length, 16);
  return Buffer.concat([z.body, block, z.dir, z.tail]);
}
function check(apk) {
  const z = split(apk); if (!z.block) throw new Error('not signed');
  const rd = b => { const n = b.readUInt32LE(0); if (n > b.length - 4) throw new Error('bad length'); return [b.subarray(4, 4 + n), b.subarray(4 + n)]; };
  for (let p = z.block.subarray(8, z.block.length - 24); p.length;) {
    const n = Number(p.readBigUInt64LE(0)), id = p.readUInt32LE(8), v = p.subarray(12, 8 + n); p = p.subarray(8 + n); if (id !== V2) continue;
    const [signer] = rd(rd(v)[0]), [data, r1] = rd(signer), [sigs, r2] = rd(r1), [pub] = rd(r2), [ds, r3] = rd(data), [cs] = rd(r3);
    const one = rd(sigs)[0], d = rd(ds)[0], cert = new crypto.X509Certificate(rd(cs)[0]);
    if (one.readUInt32LE(0) !== RSA_SHA256 || !crypto.verify('sha256', data, cert.publicKey, rd(one.subarray(4))[0])) throw new Error('bad signature');
    if (!cert.publicKey.export({ type: 'spki', format: 'der' }).equals(pub) || !rd(d.subarray(4))[0].equals(digest(z))) throw new Error('the file was changed after signing');
    return cert.fingerprint256;
  }
  throw new Error('no v2 signature');
}
module.exports = { sign, check, split };
if (require.main === module) {
  const a = process.argv.slice(2), root = path.join(__dirname, '..'), git = (...x) => require('child_process').execFileSync('git', x, { cwd: root, maxBuffer: 1 << 28 }), dir = process.env.AMLAKI_KEYS || path.join(os.homedir(), 'Documents', 'amlaki-signing');
  if (a[0] === '--check') console.log(check(fs.readFileSync(a[1])));
  else if (a.length === 2 || !a.length) {
    if (!a.length) git('fetch', '-q', 'origin', 'android-build'); const raw = a.length ? fs.readFileSync(a[0]) : git('show', 'FETCH_HEAD:amlaki-unsigned.apk'), to = a[1] || path.join(root, 'public', 'amlaki.apk');
    const out = sign(raw, fs.readFileSync(path.join(dir, 'amlaki-key.pem')), fs.readFileSync(path.join(dir, 'amlaki-cert.pem'))); const f = check(out); fs.writeFileSync(to, out); console.log(to, out.length + ' bytes', f);
    if (!a.length) console.log('built from', git('show', 'FETCH_HEAD:built-from.txt').toString().trim());
  }
  else { console.error('usage: node android/sign.js [<unsigned.apk> <signed.apk>]  |  --check <file.apk>'); process.exit(1); }
}
