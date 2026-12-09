# دليل النشر — من الصفر إلى الإنتاج

## الخطوة 1 — إنشاء مشروع Supabase (مجاني)
1. supabase.com ← New Project (المنطقة: eu-west-1 لقربها من الجزائر).
2. من Settings ← API انسخ: Project URL + anon key + service_role key
   إلى ملف `.env` (انظر SECRETS-CHECKLIST — هذه خطوتك اليدوية الوحيدة هنا).

## الخطوة 2 — تطبيق قاعدة البيانات
```bash
npm i -g supabase
supabase link --project-ref YOUR-PROJECT-REF
supabase db push          # يطبق 0001..0005 بالترتيب
supabase functions deploy dispatch track-order wallet-ops
```
بديل ذاتي الاستضافة: `deploy/docker-compose.yml` (PostGIS + تطبيق الهجرات).

## الخطوة 3 — أول مدير نظام
1. من لوحة Supabase ← Authentication ← أنشئ حسابك (بريد + كلمة مرور قوية).
2. من SQL Editor نفّذ مرة واحدة:
```sql
update public.profiles set role = 'admin' where id =
  (select id from auth.users where email = 'ADMIN_BOOTSTRAP_EMAIL');
```
3. فعّل المصادقة الثنائية (2FA/TOTP) لحساب المدير من إعدادات الحساب.

## الخطوة 4 — الواجهة
- GitHub Pages: مفعّل تلقائياً عبر `.github/workflows/ci.yml`.
- أو Vercel/Netlify: اربط المستودع واختر إعدادات `deploy/` الجاهزة.
- ضع `VITE_SUPABASE_URL` و`VITE_SUPABASE_ANON_KEY` في متغيرات بيئة المنصة
  (المفتاح العام آمن في الواجهة لأن RLS يحمي كل شيء؛ الـservice_role
  لا يدخل الواجهة أبداً).

## الخطوة 5 — التحقق بعد النشر
- [ ] تسجيل مشتري جديد وإتمام طلب كامل حتى التسليم.
- [ ] التأكد من قيد الكاش باك في `wallet_ledger` مرة واحدة فقط.
- [ ] محاولة فتح طلب مستخدم آخر بحساب ثانٍ ← يجب أن تُرفض (RLS).
- [ ] إرسال شكوى ومتابعتها من لوحة الإدارة.
- [ ] تثبيت الـPWA على هاتف أندرويد وآيفون.
