# مداقش أونلاين

```
web/index.html     الصفحة الرئيسية (الشرح والمشاريع والأسئلة والحساب تفتح كنوافذ من أعلى كل صفحة)
web/online.html    اللعب الأونلاين (الغرف والطاولة)   <- الرابط الذي ترسله لأصدقائك
web/play.html      اللعب ضد الكمبيوتر
web/fonts/         خط ثمانية (Thmanyah Serif Display Bold) للشعار وحروف اللاعبين
engine/            محرك اللعبة + الاختبارات + القوانين
supabase/          الجداول والخادم (منشورة أصلًا على مشروع madaqish)
```

## الرفع إلى GitHub من الموقع (بدون أوامر)
1. فك ضغط الملف على جهازك.
2. في github.com اضغط New repository، الاسم `madaqish`، ثم Create repository.
3. في صفحة المستودع الفارغ اضغط الرابط **uploading an existing file**.
4. اسحب **كل ما بداخل المجلد المفكوك** (المجلدات web وengine وsupabase وملف README.md) وأفلتها في الصفحة، وانتظر حتى ينتهي الرفع.
5. اضغط Commit changes.
6. من Settings ثم Pages: اختر Deploy from a branch، الفرع main، المجلد `/web`، ثم Save.
7. بعد دقيقة يظهر الرابط: `https://اسم-حسابك.github.io/madaqish/online.html`

## ملاحظة عن الخط
ملف الخط داخل `web/fonts/` يُستخدم فقط كخط للموقع. شروط ثمانية تمنع إتاحة ملفاته للتنزيل من أي مكان غير موقعها الرسمي، فلا تضعه في مكان آخر ولا تشاركه كملف.

## مطلوب مرة واحدة في Supabase
مشروع madaqish ثم Authentication ثم Sign In / Providers: فعّل **Allow anonymous sign-ins**.

## تشغيل الاختبارات (اختياري)
```
cd engine
node engine.test.js
```
