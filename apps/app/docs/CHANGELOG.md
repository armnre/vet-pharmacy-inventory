# تغییرات

## 1.0.0 — نسخه‌ی آماده‌ی دپلوی

### اجرای مستقل روی سرور
- build سرور Node (`vite.config.node.ts`، `server/index.mjs`) کنار build پلتفرم Zite.
- آداپتور PostgreSQL با همان رابط `zitejs/db` (`standalone/platform/db`)، انتخاب با `DB_DRIVER`.
- مهاجرت‌های SQL (`db/migrations`)، `scripts/migrate.mjs` و `scripts/seed.mjs` (مدیر اول + داده‌ی نمونه).
- `GET /api/v1/health` با بررسی پایگاه‌داده.
- پوشه‌ی `deploy/`: `install.sh`، `update.sh` (rollback خودکار)، `backup.sh` (روزانه، ۱۴ نسخه)، `restore.sh`، `test-restore.sh`، Nginx، systemd، cron، Docker/compose.
- پشتیبانی از mirror برای npm و Node و Docker؛ حذف وابستگی به CDN فونت.
- PWA در build مستقل: manifest و سرویس‌ورکر.
- GitHub Actions: CI کامل و استقرار SSH اختیاری.

### امنیت و درستی
- B8/B9: compare-and-set اتمیک روی تغییر وضعیت بسته‌ها.
- B10/B11: امضای HMAC روی QR بسته، جعبه و بچ.
- B12: ثبت اجباری مقصد مصرف.
- پیامک: متغیرهای بدون پیشوند (`SMS_PROVIDER`، `KAVENEGAR_API_KEY`) در کنار نسخه‌ی `ZITE_`.

### تست و کیفیت
- ESLint، تست‌های واحد/API/E2E/دسترس‌پذیری، shellcheck روی همه‌ی اسکریپت‌ها.


## فاز ۰–۱ (بخش اول)
- ممیزی و مستند تصمیم‌ها
- هش توکن نشست و کد OTP، محدودیت تلاش و نرخ
- آداپتور پیامک (دمو / کاوه‌نگار)
- deny-by-default برای کاربران بدون محل؛ محدودسازی رهگیری بسته و جعبه
- ماژول ماشین وضعیت بسته + تست property-based
- حساب‌های دمو و محل‌های نمونه

## فاز ۱ — ادامه
- اتصال ماشین وضعیت بسته به مصرف، معدوم‌سازی، جعبه‌گذاری/خروج از جعبه، ارسال، دریافت، انبارگردانی و فراخوان.
- انبارگردانی: بسته داخل جعبه یا فراخوان‌شده که پیدا نشود «مفقود» ثبت می‌شود (تصمیم: countMissing از active/boxed/recalled).
- B7: خواندن صفحه‌به‌صفحه (fetchAll) به‌جای توقف بی‌صدا در ۲۰۰۰ رکورد.

## ۱.۰.۱ — اثبات پیش از فاز ۳
- نصب و typecheck روی ریشه‌ی ریپو: lockfile ریشه همگام شد، `.npmrc` (legacy-peer-deps، به‌خاطر react-day-picker@8 و React 19) کامیت شد، فایل‌های تولیدی `.zite/` به‌روز شد. CI حالا job ریشه دارد.
- تست همزمانی: ۲۰ درخواست هم‌زمان روی یک بسته → دقیقاً یک موفقیت (PostgreSQL 18.7 واقعی).
- `npm run db:admin`: ساخت/ریست رمز مدیر (از selfhost/ منتقل شد).
