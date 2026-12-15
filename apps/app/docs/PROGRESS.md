# PROGRESS — مگاپرامپت ۲

آخرین به‌روزرسانی: ۱۴۰۵/۰۹/۲۵ — شاخه‌ها: `feature/stage0-shared-deploy` (PR #2)، `feature/section13-demo-otp`

## انجام‌شده (با مدرک)
| کار | مدرک |
|---|---|
| ریپو کلون و بررسی شد؛ `main` = `7de7f4e`، شاخه‌های `arena/…`, `fix/*`, `zite-upgrade` همه در main ادغام شده‌اند | `git log` |
| typecheck مستقل، lint، shellcheck 0.11 (همه‌ی `deploy/**/*.sh` و `scripts/*.sh`) | خروجی بدون خطا |
| **تست روی PostgreSQL 14.25** (همان نسخه‌ی سرور): ۶ مهاجرت + seed + **۶۱/۶۱ تست سبز** | `PostgreSQL 14.25 … Tests 61 passed` |
| **تست روی PostgreSQL 18.7**: ۶ مهاجرت + seed + **۶۱/۶۱ سبز** | `PostgreSQL 18.7 … Tests 61 passed` |
| build:node و اجرای واقعی سرور روی پورت 3401؛ `GET /api/health` → 200، `/api/v1/health` → `{"status":"ok","db":"ok"}` | curl |
| CI: ماتریس PostgreSQL 14 و 18 | `.github/workflows/ci.yml` |
| IP واقعی: Node فقط از `TRUSTED_PROXY_CIDRS` هدر `TRUSTED_PROXY_HEADER` را می‌پذیرد؛ هدر جعلی کلاینت حذف می‌شود | `tests/unit/client-ip.test.ts` (۴ تست) |
| محدودیت OTP ثانویه بر اساس IP (۱۰ درخواست / ۱۰ دقیقه)؛ کلید اصلی همچنان شماره‌ی تلفن | `006_otp_client_ip.sql` |
| قرارداد sitectl: `deploy/native/{build,migrate,seed}.sh` + نام مستعار `/api/health` | shellcheck سبز |
| vhost اختصاصی nginx با بکاپ/`nginx -t`/reload/rollback و مقایسه‌ی وضعیت سایت‌های دیگر | `deploy/shared-server/nginx.sh` (روی سرور واقعی نصب شد) |
| بخش ۱۳: رمز برای مدیر در دمو، نوار قرمز، لاگ ممیزی ورود، محدودیت‌ها | **۶۹/۶۹ تست سبز روی PG 14.25 و 18.7**، tsc و build:node سبز |
| **استقرار واقعی روی سرور** (۱۴۰۵/۰۹/۲۵): sitectl create (پورت 3104؛ 3103 رزرو شد)، nginx vhost، health 200 از nginx، سایت‌های دیگر بدون تغییر | خروجی کاربر |
| رفع build روی سرور: نصب binding بومی rolldown + `--include=dev` (چون sitectl `NODE_ENV=production` می‌گذارد) | `deploy/native/build.sh` |

| **فازهای B تا H** (شاخهٔ `feature/phases-b-h`): تامین‌کننده و سفارش خرید با چرخهٔ وضعیت کنترل‌شده؛ نقطهٔ سفارش/مقدار سفارش/حداکثر و پیشنهاد خرید؛ داروی تحت کنترل (فقط مدیر) و دفتر گردش؛ ثبت دمای یخچال و هشدار؛ اعلان‌های کمبود/انقضا؛ کلید API با scope و `/api/v1/{stock,items,purchase-orders}`؛ چیدمان پهن دسکتاپ؛ SW v2 و میانبرهای PWA؛ هدرهای امنیتی؛ گزارش خرید و زنجیرهٔ سرد | مهاجرت `007`؛ **۷۴/۷۴ تست سبز روی PG 14 و 18**؛ tsc، eslint و build:node سبز |

## تست‌نشده (صریح)
- فازهای B–H روی سرور واقعی هنوز مستقر نشده‌اند؛ UI جدید با Playwright تست نشده.
- تست geofence «outside list» روی دادهٔ انباشته گاهی ناپایدار است (در اجرای مجدد سبز؛ مربوط به این تغییرات نیست).
- اجرای واقعی CI روی GitHub (هنوز push/اجرا نشده).
- E2E Playwright و axe در این جلسه اجرا نشد.
- (رفع شد) `nginx -t` و reload روی سرور واقعی موفق؛ سایت‌های دیگر بدون تغییر.
- مسیر محدودیت OTP بر اساس IP از طریق HTTP واقعی تست نشده (resolver تست واحد دارد).
- بخش ۱۳ روی سرور واقعی هنوز مستقر نشده (تا merge و `sitectl deploy`).

## باز (قدم بعدی دقیق)
1. preflight روی سرور اجرا شد؛ هدر CDN = `ar-real-ip` تأیید شد.
2. فاز A: بازبینی دقیق چک‌لیست بخش ۴ مگاپرامپت روی کد (طبق AUDIT ادعای انجام دارد؛ راستی‌آزمایی مستقل UI باقی است).
3. بخش ۱۳ انجام شد (PR جدا).
4. بعدی: فاز B (تأمین‌کننده و سفارش خرید)، سپس C تا H.
5. نکته‌ی سرور: واحد systemd ساخته‌ی sitectl از `/usr/local/bin/npm` استفاده می‌کند ولی npm در `/usr/bin` است؛ drop-in `site-vetpharm.service.d/npm-path.conf` اضافه شد.

## ریسک‌ها
- گواهی origin فعلی فقط `paramistech.ir, www` را پوشش می‌دهد، نه `inventory.paramistech.ir`.
- `lasolution-ssl.conf` هدر `geolocation=()` دارد؛ vhost ما آن را include نمی‌کند (عمداً).
