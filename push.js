/* تنبيهات الجوال (Web Push) بلا مكتبة خارجية: تعريف الخادم VAPID ‏(RFC 8292) وتشفير الرسالة (RFC 8291 / 8188)
   بوحدة crypto المدمجة. نص التنبيه مشفّر من الخادم إلى الجوال، فلا تقرؤه خدمة التوصيل (Google/Apple/Mozilla). */
'use strict';
const crypto = require('crypto');
const b64u = b => Buffer.from(b).toString('base64url');
const un64 = s => Buffer.from(String(s || ''), 'base64url');
const hmac = (key, ...parts) => { const h = crypto.createHmac('sha256', key); parts.forEach(p => h.update(p)); return h.digest(); };

function newVapid() {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  return { pub: b64u(Buffer.concat([Buffer.from([4]), un64(jwk.x), un64(jwk.y)])), jwk };
}
/* sub = رابط الموقع: يطلبه المعيار للتواصل عند وجود مشكلة، ولا نضع فيه بريد أحد */
function vapidAuth(vapid, endpoint, sub, now) {
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor((now || Date.now()) / 1000) + 12 * 3600, sub }));
  const key = crypto.createPrivateKey({ key: vapid.jwk, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${vapid.pub}`;
}
/* o.salt و o.ecdh للاختبار بقيم المعيار فقط */
function encrypt(payload, p256dh, auth, o) {
  o = o || {};
  const ua = un64(p256dh), secret = un64(auth), salt = o.salt || crypto.randomBytes(16);
  if (ua.length !== 65 || ua[0] !== 4 || secret.length !== 16) throw new Error('bad subscription keys');
  const ecdh = o.ecdh || crypto.createECDH('prime256v1'); if (!o.ecdh) ecdh.generateKeys();
  const as = ecdh.getPublicKey(), one = Buffer.from([1]);
  const ikm = hmac(hmac(secret, ecdh.computeSecret(ua)), 'WebPush: info\0', ua, as, one);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, 'Content-Encoding: aes128gcm\0', one).subarray(0, 16), nonce = hmac(prk, 'Content-Encoding: nonce\0', one).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, c.update(Buffer.from(payload)), c.update(Buffer.from([2])), c.final(), c.getAuthTag()]);
}
/* لا نرسل إلا لخدمات التوصيل المعروفة: العنوان يأتي من المتصفح، فلا يصح أن يقود الخادم إلى أي مكان */
const HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
function endpointOk(u) {
  try {
    const x = new URL(String(u));
    if (process.env.NODE_ENV === 'test' && x.hostname === '127.0.0.1') return true;
    return x.protocol === 'https:' && !x.username && !x.port && HOSTS.some(r => r.test(x.hostname));
  } catch (e) { return false; }
}
function subOk(s) {
  return !!s && typeof s.endpoint === 'string' && s.endpoint.length < 1200 && endpointOk(s.endpoint) && un64(s.p256dh).length === 65 && un64(s.auth).length === 16;
}
/* → 'ok' | 'gone' (الاشتراك انتهى ويُحذف) | 'fail' */
async function send(vapid, sub, msg, o) {
  const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), 8000);
  try {
    const topic = msg.tag ? { Topic: crypto.createHash('sha256').update(String(msg.tag)).digest('base64url').slice(0, 32) } : {};
    const r = await fetch(sub.endpoint, { method: 'POST', redirect: 'error', signal: ctrl.signal, body: encrypt(JSON.stringify(msg), sub.p256dh, sub.auth),
      headers: Object.assign({ Authorization: vapidAuth(vapid, sub.endpoint, o.sub), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        TTL: String(o.ttl || 86400), Urgency: o.urgent ? 'high' : 'normal' }, topic) });
    let why = ''; try { why = await r.text(); } catch (e) {}
    if (!r.ok) console.warn('[push] ' + new URL(sub.endpoint).hostname + ' ' + r.status + ' ' + why.replace(/<[^>]*>|\s+/g, ' ').trim().slice(0, 120));
    /* 403 = الاشتراك أُنشئ بمفتاح قديم للخادم */
    return r.ok ? 'ok' : [403, 404, 410].includes(r.status) ? 'gone' : 'fail';
  } catch (e) { return 'fail'; } finally { clearTimeout(to); }
}
module.exports = { newVapid, vapidAuth, encrypt, endpointOk, subOk, send };
