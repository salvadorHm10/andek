# دليل تشغيل Supabase — من إنشاء المشروع إلى قاعدة حية

## 1) إنشاء المشروع (يدوي — حساب الياس)
- supabase.com ← New Project ← الاسم: andek ← المنطقة: eu-west-1
- احفظ كلمة مرور قاعدة البيانات في مدير كلمات مرورك (لا ترسلها لأحد).

## 2) جلب المفاتيح (يدوي)
من Settings ← API:
- Project URL + anon key → ضعهما في `src/config.js` (SUPABASE_URL / SUPABASE_ANON_KEY)
  أو في متغيرات بيئة منصة النشر (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).
- service_role key → يبقى في لوحة Supabase فقط (Edge Functions تقرؤه تلقائياً).

## 3) تطبيق الهجرات الخمس (28 جدولاً + PostGIS + RLS)
```bash
npm i -g supabase
supabase link --project-ref <PROJECT-REF>
supabase db push
# الترتيب التلقائي: 0001 schema · 0002 functions · 0003 RLS · 0004 seed · 0005 storage
```

## 4) نشر الدوال الخادمية
```bash
supabase functions deploy dispatch track-order wallet-ops
```

## 5) أول مدير + التحقق
```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = '<بريد المدير>');
```
- [ ] طلب تجريبي كامل حتى التسليم ← كاش باك واحد فقط في wallet_ledger.
- [ ] حساب ثانٍ يحاول فتح طلب الأول ← يُرفض (RLS).
- [ ] رفع صورة منتج ← تصل WebP إلى Bucket media، والرابط فقط في قاعدة البيانات.
- [ ] شكوى تجريبية ← تظهر للإدارة برقم CMP.

## 6) الربط في الواجهة (مجهّز في الكود)
- `src/config.js` هو نقطة الربط الوحيدة.
- `DataLayer.boot()` يختار السحابي عند توفر المفاتيح والاتصال،
  والمحلي (IndexedDB + Outbox) عند غيابهما — تلقائياً ودون كسر أي ميزة.
- رفع الصور: `MediaUploader` بضغط WebP قبل الرفع إلى Supabase Storage.
