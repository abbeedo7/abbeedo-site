import {icon} from './icons.mjs';
import {drivePage} from './drive.mjs';

const assets = '/assets/gtavipc/';
const abuBattal = 'https://www.tiktok.com/@mjeedi?_r=1&amp;_t=ZS-9CByj1jSO6n';
const abuNasser = 'https://www.tiktok.com/@abbeedo7';
const whatsapp = 'https://wa.me/966571514382';
const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));

function social(url, glyph, label) {
  return `<a class="social" href="${url}" target="_blank" rel="noopener noreferrer">${icon(glyph)}<span>${label}</span></a>`;
}

function metric(key, label, glyph) {
  return `<div class="metric">${icon(glyph)}<strong data-count="${key}">—</strong><span>${label}</span></div>`;
}

function card(file) {
  const {id, name, filename, format, action, delivery, reviewedBytes} = file;
  const bytes = delivery?.bytes ?? reviewedBytes;
  const size = bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1048576).toFixed(1) + ' MiB';
  const source = drivePage(file);
  const label = icon('download') + escape(action);
  const control = source
    ? `<a class="download" data-file="${id}" href="${source}" target="_blank" rel="noopener noreferrer">${label}</a>`
    : `<button type="button" class="download" data-file="${id}"${delivery ? '' : ' disabled'}>${label}</button>`;
  return `<article class="file" data-style="${id}">
    <img class="format-image" src="${assets}file-${escape(format)}.png" alt="${format === 'zip' ? 'ملف ZIP مضغوط' : 'ملف تورنت'}" width="72" height="80">
    <h3>${escape(name)}</h3><p class="filename" dir="ltr" lang="en">${escape(delivery?.filename ?? filename)}</p>
    <dl><div><dt>حجم الملف</dt><dd dir="ltr" title="${bytes} bytes">${size}</dd></div>
    <div><dt>مرات التحميل</dt><dd data-count="files.${id}">—</dd></div></dl>
    ${control}<span class="feedback" role="status"></span>
  </article>`;
}

export function page(files) {
  const menu = '<a href="#downloads">التحميلات</a><a href="#statistics">الإحصائيات</a><a href="#developer">أبو ناصر</a>';
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#100a17"><title>GTA VI – PC DOWNLOAD | أبو ناصر</title>
  <meta name="description" content="جميع ملفات التشغيل في مكان واحد. مركز تحميل GTA VI للكمبيوتر بإشراف أبو بتال وتطوير أبو ناصر.">
  <link rel="canonical" href="https://www.abbeedo.com/GTAVIPC">
  <meta property="og:type" content="website"><meta property="og:locale" content="ar_AR">
  <meta property="og:title" content="GTA VI – PC DOWNLOAD"><meta property="og:description" content="جميع ملفات التشغيل في مكان واحد.">
  <meta property="og:url" content="https://www.abbeedo.com/GTAVIPC"><meta property="og:image" content="https://www.abbeedo.com${assets}share.jpg">
  <meta name="twitter:card" content="summary_large_image"><link rel="icon" href="${assets}favicon.png" type="image/png">
  <link rel="preload" href="${assets}YR-Grand-Theft-AR-GTA.otf" as="font" type="font/otf" crossorigin>
  <link rel="preload" href="${assets}zain-mobile-swashes.ttf" as="font" type="font/ttf" crossorigin>
  <link rel="stylesheet" href="${assets}style.css"><script src="${assets}site.js" defer></script>
</head><body>
<a class="skip" href="#downloads">انتقل إلى الملفات</a><div class="intro" aria-hidden="true"><span></span></div>
<header><div class="nav shell">
  <a class="wordmark" href="#top" aria-label="الصفحة الرئيسية"><img src="${assets}vi-logo.webp" alt="" width="46" height="35"><span lang="en">GTA VI <em>/</em> PC</span></a>
  <nav aria-label="التنقل الرئيسي">${menu}</nav><button type="button" class="menu" aria-label="القائمة" aria-controls="mobile-nav" aria-expanded="false">${icon('menu')}</button>
</div><nav id="mobile-nav" aria-label="قائمة الجوال" hidden>${menu}</nav></header>
<main id="top">
  <section class="hero" aria-labelledby="hero-title">
    <div class="haze" aria-hidden="true"></div><div class="stars" aria-hidden="true"></div><div class="horizon" aria-hidden="true"></div><div class="floor" aria-hidden="true"></div>
    <div class="hero-inner shell">
      <div class="keyart"><img src="${assets}vi-logo.webp" alt="Grand Theft Auto VI" width="1260" height="955" fetchpriority="high"></div>
      <h1 id="hero-title" dir="ltr" lang="en">GTA VI <span>– PC DOWNLOAD</span></h1>
      <p class="tagline">جميع ملفات التشغيل في مكان واحد.</p>
      <a class="primary" href="#downloads">${icon('download')}استعرض ملفات التحميل</a>
    </div>
  </section>
  <section class="thanks section shell" id="credits" aria-labelledby="thanks-title">
    <div class="thanks-panel"><div class="dedication">
      <span class="eyebrow" lang="en" dir="ltr">SPECIAL THANKS</span><h2 id="thanks-title">شكر لأبو بتال</h2>
      <p>كل الشكر والتقدير لأبو بتال صاحب المشروع على جهوده ومساهمته في هذا المشروع.</p>
      ${social(abuBattal,'note','أبو بتال على TikTok')}
    </div><div class="thanks-art" aria-hidden="true">${icon('heart')}</div></div>
  </section>
  <section class="downloads section shell" id="downloads" aria-labelledby="download-title">
    <div class="section-title"><h2 id="download-title">مركز التحميل</h2><span lang="en">DOWNLOADS</span></div>
    <div class="files">${files.map(card).join('')}</div>
  </section>
  <section class="section shell" id="statistics" aria-labelledby="stat-title">
    <div class="section-title"><h2 id="stat-title">إحصائيات الموقع</h2><span lang="en">STATISTICS</span></div>
    <div class="metrics">${metric('visits','إجمالي الزيارات','people')}${metric('visitors','الزوار الفريدون','person')}${metric('downloaders','الزوار الذين حمّلوا','userdl')}${metric('downloads','إجمالي عمليات التحميل','download')}</div>
    <p class="metric-note" id="stats-note" role="status">جارٍ جلب الإحصائيات…</p>
    <details><summary>طريقة حساب الإحصائيات</summary><p>نحسب كل متصفح زائرًا فريدًا ونسجّل زيارة جديدة بعد 30 دقيقة من آخر زيارة محتسبة. ويزيد عدّاد الملف عند فتح رابط التحميل من بطاقته. نحتسب الطلبات المتكررة للملف خلال دقيقتين مرة واحدة.</p></details>
  </section>
  <section class="developer section shell" id="developer" aria-labelledby="developer-title">
    <div class="studio-panel"><img class="studio-logo" src="${assets}abbeedo.webp" width="104" height="98" loading="lazy" alt="شعار أبو ناصر">
      <div><span class="eyebrow" lang="en" dir="ltr">DEVELOPED BY ABBEEDO</span><h2 id="developer-title">أبو ناصر</h2>
      <p>تصميم وتطوير الموقع بواسطة أبو ناصر <bdi lang="en">ABBEEDO</bdi>.</p>
      <div class="socials">${social(abuNasser,'note','<bdi lang="en">TikTok @abbeedo7</bdi>')}${social(whatsapp,'wa','واتساب <bdi>0571514382</bdi>')}</div></div>
    </div>
  </section>
</main>
<footer><div class="shell"><div class="foot-top"><div dir="ltr" lang="en">Designed &amp; Developed by ABBEEDO<br><span>Special Thanks to Abu Battal</span></div>
  <div class="socials">${social(abuNasser,'note','TikTok')}${social(whatsapp,'wa','واتساب')}</div></div>
  <p>حقوق اللعبة والعلامات التجارية تعود إلى أصحابها.</p></div></footer>
<a class="floating" href="${whatsapp}" target="_blank" rel="noopener noreferrer" aria-label="تواصل مع أبو ناصر على واتساب">${icon('wa')}</a>
</body></html>`;
}
