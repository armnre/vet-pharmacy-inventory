# تحویل‌نامه (Handoff) — سامانهٔ انبار دارویی دامپزشکی

## ۱. در یک نگاه

- **محصول:** وب‌اپ موبایل‌محور (PWA) فارسی و RTL برای انبار دارویی دامپزشکی با رهگیری تک‌تک بسته‌ها با QR، جعبه و ارسال/دریافت، درخواست دارو، فراخوان، انبارگردانی، گزارش‌ها و حضور و غیاب با QR/ژئوفنس.
- **کد:** مخزن `armnre/vet-pharmacy-inventory` (شاخهٔ اصلی `main`)؛ اپ در `apps/app`؛ مهاجرت‌ها در `apps/app/db/migrations/`؛ مستندات در `apps/app/docs/`.
- **تولید:** `https://inventory.paramistech.ir` روی سرور مشترک با `sitectl` (سایت `vetpharm`، پورت ۳۱۰۴). جزئیات و دستورها: `docs/DEPLOY-SITECTL.md`.
- **نسخهٔ مستقر:** `c85756a` — جزئیات تغییرات و کارهای باقی‌مانده: `docs/RELEASE-NOTES.md`.

## ۲. کارهای جاری (روزمره)

| کار | دستور / جا |
|---|---|
| وضعیت سایت | `sudo sitectl status vetpharm` |
| دپلوی آخرین `main` | `sudo sitectl deploy vetpharm origin/main` |
| بازگشت به نسخهٔ قبل | `sudo sitectl rollback vetpharm` |
| بررسی سالم بودن پس از دپلوی | `bash /srv/sites/vetpharm/repo/deploy/shared-server/verify.sh --domain inventory.paramistech.ir` (فقط‌خواندنی؛ چند دقیقه) |
| لاگ سرویس | `journalctl -u site-vetpharm -n 100 --no-pager` |
| لاگ دپلوی | `/var/log/sites/vetpharm.deploy.log` |
| پشتیبان دستی | `sudo sitectl backup vetpharm manual` |
| فایل محیط (رازها) | `/etc/sites/vetpharm.env` (فقط root؛ هرگز چاپ/کپی در ریپو نشود) |
| هم‌راستایی nginx (در صورت تغییر CSP/وای‌هوست) | `sudo bash /srv/sites/vetpharm/repo/deploy/shared-server/nginx.sh install --port 3104 --domain inventory.paramistech.ir` |

> هرگز روی سرور `scripts/reset-db.mjs` یا seed دمو اجرا نشود. هرگز `sitectl ... all` اجرا نشود (سایت‌های دیگر روی همان سرور هستند).

## ۳. تغییر کد و انتشار

1. شاخهٔ جدید از `main` بسازید؛ تغییر + تست + به‌روزرسانی مستندات (`docs/PROGRESS.md`، `docs/AUDIT.md`، `docs/CHANGELOG.md`، `docs/DECISIONS.md`، و برای UI: `docs/ux/CHANGELOG-UX.md`).
2. PR بسازید؛ CI (`.github/workflows/ci.yml`) روی PostgreSQL 14 و 18 شامل typecheck، lint، shellcheck، vitest، build و E2E پشت CSP اجرا می‌شود؛ باید سبز باشد.
3. PR را با **merge commit** مرج کنید (نه squash).
4. روی سرور: `sudo sitectl deploy vetpharm origin/main` (پشتیبان predeploy، ساخت، مهاجرت، سوییچ، health و بازگشت خودکار در صورت خطا).
5. `verify.sh` را اجرا و خروجی «سالم» را ثبت کنید.

**افزودن مهاجرت:** فایل بعدی با شمارهٔ پشت‌سرهم در `apps/app/db/migrations/NNN_name.sql` بسازید (افزایشی؛ بدون حذف فیزیکی رکورد/ستون)، و ستون/جدول را هم‌زمان در `apps/app/standalone/platform/db/schema.ts` (و `index.ts`) اضافه کنید. شمارهٔ آخر: `024_media_disk_storage.sql`. مهاجرت‌ها هنگام دپلوی ساخته و اعمال می‌شوند (`deploy/native/migrate.sh`).

## ۴. تست محلی (اختیاری برای توسعه)

- پیش‌نیاز: Node 22، PostgreSQL محلی، وابستگی‌ها در `apps/app` (`npm ci`).
- تست‌های واحد/API: `npm test` در `apps/app` با `DATABASE_URL` به دیتابیس تست.
- E2E: سرور تولیدی روی ۳۱۰۰ + پراکسی CSP روی ۳۰۰۰ (`e2e/support/csp-proxy.mjs`)، سپس `npx playwright test`.
- رگرسیون بصری: `npx playwright test --config playwright.visual.config.ts` (خط پایه‌های فعلی مخصوص ویندوز/Chromium هستند؛ روی سیستم‌عامل دیگر با `--update-snapshots` تازه شوند و روی دیتابیس تازه reset+migrate+seed اجرا شود).
- Lighthouse: `npm run audit:lighthouse` (نیازمند سرور در حال اجرا و `LHCI_BASE_URL`؛ `@lhci/cli` با npx گرفته می‌شود).
- جزئیات: `docs/PROGRESS.md`، `docs/AUDIT.md`، `docs/ux/CHANGELOG-UX.md`.

## ۵. نکات عملیاتی مهم

- **حضور و غیاب:** صفحهٔ کارمند `/attendance`؛ پنل مدیر `/more/attendance`؛ اسکریپت نگهداری `scripts/attendance-maintenance.mjs` (بستن خودکار نشست‌ها و پاک‌سازی مدرک‌های قدیمی)؛ راهنمای کامل `docs/ATTENDANCE.md`.
- **پیامک:** در تولید `SMS_PROVIDER=demo` است (کد روی صفحه/پاسخ سرور می‌آید). برای اتصال سرویس واقعی، پیاده‌سازی provider در سرور و تغییر env لازم است.
- **ورود مدیر:** فقط با رمز (بدون پیامک)؛ تنظیمات حساب مدیر در env/setting مربوط است — مقدارها را در لاگ/سند ننویسید.
- **آپلودها:** `UPLOAD_DIR=/srv/sites/vetpharm/shared/uploads` (در پشتیبان‌ها به‌صورت `uploads.tgz`). فیلم‌های مصرف در `videos/YYYY/MM/` و عکس/فیلم مدرک حضور در `attendance/YYYY/MM/` ذخیره می‌شوند (D5)؛ خواندن با `/api/media/<kind>/<refId>` و توکن نشست (Range پشتیبانی می‌شود). پس از دپلوی D5، `node scripts/migrate-media.mjs --dry-run` و سپس `node scripts/migrate-media.mjs` را یک‌بار در پوشهٔ نسخهٔ فعال با env سرور اجرا کنید. سهمیهٔ ویدئو `VIDEO_QUOTA_MB` (پیش‌فرض ۵۱۲) و کف فضای آزاد `MEDIA_MIN_FREE_MB` (پیش‌فرض ۳۰۷۲)؛ اعلان مدیر در صورت پر شدن سهمیه/کمبود دیسک. cron: `scripts/maintenance.mjs` (پاک‌سازی ۹۰روزهٔ فیلم‌ها) و `scripts/attendance-maintenance.mjs` (نگهداری حضور).
- **CDN:** دامنه پشت ابرآروان است؛ هدر `ar_real_ip` فقط وقتی TCP peer در محدودهٔ IPهای CDN باشد معتبر شمرده می‌شود (در vhost).
- **گواهی TLS مبدأ:** self-signed است؛ چون CDN لبه را می‌گیرد. برای اتصال مستقیم بدون CDN باید گواهی معتبر نصب شود.

## ۶. کارهای باقی‌مانده (اولویت پیشنهادی)

1. **کارایی Lighthouse** تا ≥۸۵ (شکستن بستهٔ اصلی JS، حذف کد بی‌استفاده) و سپس افزودن `audit:lighthouse` به CI با `LHCI_RUNS=3`.
2. **D3** صف آفلاین کامل IndexedDB برای همهٔ اعمال و صفحهٔ «مشکلات همگام‌سازی» (صف ویدئوی آفلاین بخشی از D3 است).
3. **D1** حداقل موجودی هر محل×کالا و پیشنهاد سفارش خرید.
4. **D2** API عمومی OpenAPI 3.1، Idempotency-Key، وب‌هوک امضاشده و اتصال‌دهنده‌ها + `docs/INTEGRATION-DANYAR.md`.
5. **D7** آزمون بار ۵۰٬۰۰۰ بسته و بودجهٔ <۲s اسکن/جست‌وجو و بازبینی نهایی لاگ‌ها؛ تکمیل `docs/SECURITY.md`.
6. **اقدام انسانی:** آزمون با گوشی/چاپگر واقعی (`docs/QA-DEVICES.md`)، جلسهٔ کاربردپذیری با کاربران واقعی (`docs/ux/USABILITY-SCRIPT.md`)، اتصال پیامک واقعی، نصب گواهی معتبر در صورت حذف CDN.
7. **D5 (انجام شده در PR جداگانه):** فیلم/مدرک روی دیسک با Endpoint احرازشده و Range، سهمیه/کف دیسک و پاک‌سازی ۹۰روزه؛ فقط اجرای `migrate-media` پس از دپلوی روی سرور لازم است.

## ۷. فهرست مستندات

| سند | کاربرد |
|---|---|
| `docs/DEPLOY-SITECTL.md` | استقرار، پشتیبان، rollback، عیب‌یابی روی سرور مشترک |
| `docs/RELEASE-NOTES.md` | خلاصهٔ نسخهٔ منتشرشده و کارهای باقی‌مانده |
| `docs/ATTENDANCE.md` | حضور و غیاب: QR، ژئوفنس، مدرک، پنل مدیر، پذیرش |
| `docs/ACCEPTANCE-CLIENT.md` | چک‌لیست پذیرش کارفرما |
| `docs/PROGRESS.md` / `AUDIT.md` / `DECISIONS.md` / `CHANGELOG.md` | تاریخچه، تصمیم‌ها و شواهد |
| `docs/ux/CHANGELOG-UX.md` / `USABILITY-SCRIPT.md` | سنجه‌های UX و اسکریپت جلسهٔ کاربردپذیری |
| `docs/SECURITY.md` | وضعیت کنترل‌های امنیتی و شکاف‌ها |
| `docs/GLOSSARY.md` | واژه‌نامهٔ فارسی/انگلیسی |
| `docs/CI-INSTALL.md` | نصب/توضیح CI |
| `docs/GUIDE-LOCATIONS.md` / `QA-DEVICES.md` | راهنمای مکان‌ها/جریان کار و تست دستگاه‌ها |
