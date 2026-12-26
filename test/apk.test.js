/* ملف الأندرويد الذي ينزّله الناس: توقيعه سليم، وبصمته هي المكتوبة في ملف الربط، ولا تمرّ نسخة معدّلة (android/README.md) */
const fs = require('fs'), path = require('path'), { check } = require('../android/sign.js');
const root = path.join(__dirname, '..'), apk = path.join(root, 'public/amlaki.apk'); let fail = 0;
const ok = (n, c, x) => { if (c) console.log('ok  ', n); else { fail++; console.log('FAIL', n, x === undefined ? '' : x); } };
const links = JSON.parse(fs.readFileSync(path.join(root, 'public/assetlinks.json'), 'utf8')), prints = links.flatMap(l => l.target.sha256_cert_fingerprints), gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
ok('the site names the same app', links.every(l => l.target.package_name === /applicationId = '([^']+)'/.exec(gradle)[1])); ok('fingerprints are written the way Google reads them', prints.every(p => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(p)));
if (!fs.existsSync(apk)) console.log('note no signed app in public/ yet');
else {
  const b = fs.readFileSync(apk); let who = ''; try { who = check(b); } catch (e) { who = e.message; }
  ok('the app is signed with the key the site trusts', prints.includes(who), who);
  const t = Buffer.from(b); t[Math.floor(b.length / 3)] ^= 1; let bad = ''; try { check(t); } catch (e) { bad = e.message; } ok('a changed file is refused', /changed/.test(bad), bad);
}
console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
