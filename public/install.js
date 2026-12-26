/* صفحة /install: تثبيت التطبيق على الجوال. تعرض خطوات الجهاز الذي فُتحت منه، ومن الحاسوب تعرض الطريقتين. */
(function () {
  'use strict';
  const APK = '/amlaki.apk', ua = navigator.userAgent, ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), android = /android/i.test(ua);
  let lang = 'ar', theme = 'auto', size = 0; try { lang = localStorage.getItem('app_lang') === 'en' ? 'en' : 'ar'; theme = localStorage.getItem('app_theme') || 'auto'; } catch (e) {}
  const lb = s => s.split('||')[lang === 'ar' ? 0 : 1], $ = s => document.querySelector(s);
  const steps = l => `<ol class="steps">${l.map(s => `<li>${lb(s)}</li>`).join('')}</ol>`;
  const open = c => `<a class="btn full ${c || ''}" href="/app">${lb('فتح التطبيق في المتصفح||Open the app in the browser')}</a>`;
  const apk = () => `<section class="block"><h2>${lb('تطبيق الأندرويد||Android app')}</h2>
    <a class="btn pri full" href="${APK}" download="amlaki.apk">${lb('تنزيل التطبيق||Download the app')}${size ? ` (${(size / 1048576).toFixed(1)} ${lb('م.ب||MB')})` : ''}</a>
    ${steps(['افتح الملف amlaki.apk من إشعار التنزيل أو من مجلد التنزيلات.||Open amlaki.apk from the download notification or the Downloads folder.',
      'إن طلب الجوال السماح بالتثبيت من هذا المصدر فاسمح به، ثم ارجع واضغط «تثبيت».||If the phone asks to allow installs from this source, allow it, go back and tap Install.',
      'قد يظهر تنبيه من Google Play Protect لأن التطبيق ليس في المتجر. اختر «تثبيت على أي حال».||Google Play Protect may warn you because the app is not in the store. Choose “Install anyway”.',
      'افتح «أملاكي» وادخل بنفس اسمك وكلمة مرورك في الموقع، ثم شغّل التنبيهات.||Open Amlaki, sign in with the same name and password as the website, then turn on notifications.'])}</section>`;
  const chrome = () => `<section class="block"><h2>${size ? lb('بدون تنزيل ملف||Without downloading a file') : lb('على الأندرويد||On Android')}</h2>
    ${steps(['افتح التطبيق في متصفح Chrome.||Open the app in Chrome.', 'من القائمة (النقاط الثلاث) اختر «إضافة إلى الشاشة الرئيسية» ثم «تثبيت».||From the menu (three dots) choose “Add to Home screen”, then “Install”.', 'افتحه من الشاشة الرئيسية وادخل بنفس اسمك وكلمة مرورك.||Open it from the home screen and sign in with your usual name and password.'])}${android ? open(size ? '' : 'pri') : ''}</section>`;
  const iphone = () => `<section class="block"><h2>${lb('على الآيفون||On iPhone')}</h2>
    ${steps(['افتح التطبيق في متصفح Safari.||Open the app in Safari.', 'اضغط زر المشاركة، ثم «إضافة إلى الشاشة الرئيسية».||Tap the share button, then “Add to Home Screen”.', 'افتحه من الشاشة الرئيسية وادخل، ثم شغّل التنبيهات من صفحة «حسابي».||Open it from the Home Screen, sign in, then turn on notifications on the “Me” page.'])}${ios ? open('pri') : ''}</section>`;
  function draw() {
    const h = document.documentElement; h.className = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches) ? 'dark' : 'light'; h.lang = lang; h.dir = lang === 'ar' ? 'rtl' : 'ltr'; document.title = lb('أملاكي على جوالك||Amlaki on your phone');
    $('#app').innerHTML = `<div class="gate inst"><section class="sign s-open brand"><div class="sign-a"><span class="sign-n"><img src="/logo-mark.svg" width="56" height="56" alt=""></span><span class="sign-t"><h1>${lb('أملاكي||Amlaki')}</h1><small>${lb('أوامر الصيانة على جوالك||Maintenance orders on your phone')}</small></span></div></section>
      ${ios || android ? '' : `<section class="block"><p>${lb('افتح هذا الرابط من جوالك:||Open this link on your phone:')}</p><p><b dir="ltr">${location.host}/install</b></p></section>`}
      ${ios ? iphone() : (size ? apk() : '') + chrome() + (android ? '' : iphone())}
      ${navigator.share ? `<button type="button" class="btn" id="share">${lb('إرسال الرابط لزميل||Send the link to a colleague')}</button><br>` : ''}<button type="button" class="link" id="lang">${lang === 'ar' ? 'English' : 'العربية'}</button></div>`;
    if ($('#share')) $('#share').addEventListener('click', () => navigator.share({ title: lb('أملاكي||Amlaki'), url: location.origin + '/install' }).catch(() => {}));
    $('#lang').addEventListener('click', () => { lang = lang === 'ar' ? 'en' : 'ar'; try { localStorage.setItem('app_lang', lang); } catch (e) {} draw(); });
  }
  draw();
  /* ملف التطبيق قد لا يكون مرفوعاً على هذا الخادم: عندها يبقى التثبيت من المتصفح */
  fetch(APK, { method: 'HEAD' }).then(r => { if (r.ok && /android/.test(r.headers.get('content-type') || '')) { size = +r.headers.get('content-length') || 1; draw(); } }).catch(() => {});
})();
