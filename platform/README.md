# عندك — Andek Platform (Enterprise Edition)

منصة سوق محلي فائق وتوصيل للجزائر، بمعايير مؤسساتية: قاعدة بيانات سحابية
حقيقية (PostgreSQL + PostGIS عبر Supabase)، أمان على مستوى الصفوف (RLS)،
محرك إسناد ذكي للموصّلين، محفظة بسجل مالي غير قابل للتعديل، عمل دون اتصال
(Offline-First)، وتطبيق ويب تقدمي كامل (PWA).

## الهيكل
```
supabase/
  migrations/   0001 schema · 0002 functions/triggers/ledger · 0003 RLS
                0004 seed · 0005 storage buckets & policies
  functions/    dispatch · track-order · wallet-ops  (Edge Functions)
src/
  security/     validate.js (تحقق وتطهير) · rbac.js (مصفوفة صلاحيات)
  data/         DataLayer (Repository) + adapters: Supabase / Local(IndexedDB)
  services/     DispatchEngine · WalletService · SearchEngine · TrackingService
  media/        ImagePipeline (ضغط + WebP قبل الرفع — لا Base64 أبداً)
  cache/        CacheManager (ذاكرة + SWR)
public/         manifest.webmanifest · sw.js · icons (PWA جاهز للتثبيت)
deploy/         vercel.json · netlify.toml · Dockerfile · nginx · compose
tests/          اختبارات وحدات (node --test) — 9/9 ناجحة
docs/           ARCHITECTURE · DEPLOYMENT · SECRETS-CHECKLIST
```

## التشغيل المحلي (بدون أي حساب)
الواجهة تعمل فوراً بوضع LocalAdapter (IndexedDB) — نفس سلوك النسخة
التجريبية الحالية، لكن عبر طبقة بيانات نظيفة قابلة للتبديل.

## التفعيل السحابي
اتبع `docs/DEPLOYMENT.md` خطوة بخطوة. الأسرار التي تحتاج إدخالها بنفسك
مجموعة في `docs/SECRETS-CHECKLIST.md` — لا تشاركها مع أي أحد، ولا تضعها
في الكود أو في Git.
