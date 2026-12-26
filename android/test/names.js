/* أسماء meta-data في AndroidManifest.xml تُقرأ من مكتبة Google بالنص، واسم خاطئ يُهمل بصمت. هنا نتأكد أن المكتبة تعرف كل اسم كتبناه.
   والعكس: كل شاشة أو خدمة في المكتبة يجب أن تكون معرّفة، وإلا أُغلق التطبيق عند استدعائها */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const own = fs.readFileSync(path.join(__dirname, '../app/src/main/AndroidManifest.xml'), 'utf8'), UNUSED = ['WebViewFallbackActivity'];   /* لا نستخدم بديل WebView */
const names = [...own.matchAll(/<meta-data[^>]*?android:name="([^"]+)"/g)].map(m => m[1]).filter(n => /trusted/.test(n));
const find = (d, re) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? find(path.join(d, e.name), re) : re.test(e.name) ? [path.join(d, e.name)] : []));
const aars = find(path.join(process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle'), 'caches/modules-2/files-2.1'), /^(androidbrowserhelper|browser)-[\d.]+\.aar$/);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'names-')); let all = '', declared = own, parts = [];
aars.forEach((f, i) => { const d = path.join(dir, String(i)); execFileSync('unzip', ['-qo', f, 'classes.jar', 'AndroidManifest.xml', '-d', d]); declared += fs.readFileSync(path.join(d, 'AndroidManifest.xml'), 'utf8'); execFileSync('unzip', ['-qo', path.join(d, 'classes.jar'), '-d', path.join(d, 'c')]); find(d, /\.class$/).forEach(c => { all += fs.readFileSync(c, 'latin1') + '\n'; if (/androidbrowserhelper.*(Activity|Service)\.class$/.test(c)) parts.push(path.basename(c, '.class')); }); });
console.log(aars.map(f => path.basename(f)).join(', '));
const bad = names.filter(n => !all.includes(n)); names.forEach(n => console.log(bad.includes(n) ? 'UNKNOWN' : 'ok     ', n));
const missing = parts.filter(c => !UNUSED.includes(c) && !declared.includes('.' + c + '"')); parts.forEach(c => console.log(missing.includes(c) ? 'NOT DECLARED' : 'ok     ', c));
if (!aars.length || !names.length || !parts.length || bad.length || missing.length) process.exit(1);
