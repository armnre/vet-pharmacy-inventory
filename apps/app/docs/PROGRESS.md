# PROGRESS

این سند با AUDIT.md یکی شد تا تناقض نداشته باشند. وضعیت فعلی: [AUDIT.md](./AUDIT.md). تاریخچه: [CHANGELOG.md](./CHANGELOG.md).

## خط پایه (Baseline) — main در `a67ef55727d7` (1405/10/06)

پیش از شروع PR-1، روی همین `main` و پایگاه‌داده‌ی تازه (مهاجرت‌های ۰۰۱ تا ۰۱۳):

- `vitest` (واحد + API): **PG 18.7: 126 passed | 2 skipped** — **PG 14.25: 126 passed | 2 skipped**.
- `npm run typecheck:node` (‏`tsc -p tsconfig.standalone.json`؛ CLI ‏`zitejs` در محیط نصب نیست): بدون خطا.
- `npm run lint`: بدون خطا.

## مگاپرامپت ۴ — PR-1: بخش A (بحران اسکن QR) — شاخه‌ی `fix/qr-scanner-layers-diagnostics`

محیط مدرک: build تولید (`npm run build:node`) روی سرور Node (`server/index.mjs`) و PostgreSQL 18.7 / 14.25 محلی، Chromium 147 (Playwright 1.59)، پشت پراکسی CSP که هدرها را از `deploy/nginx/vet-pharmacy-common.conf` می‌خواند. اسکرین‌شات‌ها: `docs/screenshots/pr1/`.

| کار | وضعیت | مدرک |
|---|---|---|
| A1 صفحه‌ی تشخیص اسکن `/more/scan-diagnostics` | **انجام شد** | `e2e/qr-layers.spec.ts › diagnostics…`: نسخه/کامیت، خودآزمون هر سه لایه (native/zxing/jsqr)، wasm با HTTP 200 و `application/wasm`، رویدادهای CSP=۰، گزارش JSON و کپی، پاک‌سازی کش. اسکرین‌شات `A1-scan-diagnostics-mobile.png`. |
| A2 دیکودر لایه‌ای: native ← zxing-wasm محلی ← jsQR | **انجام شد** | `tests/unit/scan-layers.test.ts` + `e2e/qr-layers.spec.ts`: مسیر عکس (۵۰×۳۰، ۷۰×۴۰ تخریب‌شده، A4، حواله)، مسیر «wasm عمداً بسته» با `serviceWorkers:'block'` و abort روی `*.wasm` که jsQR خواند، لایه‌ی native با mock، jsQR اجباری، fallback ۳ ثانیه‌ای. |
| A3 تجربه‌ی دوربین | **انجام شد** (به‌جز رفتار روی گوشی واقعی) | `e2e/qr-layers.spec.ts › camera…`: ویدیوی ساخته‌شده از رندر واقعی برچسب‌های خود اپ ← کارت بسته ← ثبت مصرف (`used` در DB)؛ حواله ← جعبه در مقصد. چراغ قوه/زوم/تعویض دوربین/توقف در پس‌زمینه در `CameraScanner.tsx`؛ هشدار مرورگر داخل‌برنامه. |
| A4 هندسه‌ی QR | **انجام شد** | `tests/unit/qr-geometry.test.ts`: `margin: 4`، پس‌زمینه‌ی سفید صریح، `crispEdges`، `M`/`Q` بر اساس اندازه، حداقل ۰٫۴mm بر ماژول (`qrMinSizeMm`)، هشدار «ممکن است خوانده نشود». |
| A5 مسیر بیرونی `/q/:code` + تنظیم «QR به‌صورت لینک» | **انجام شد** | مهاجرت `014_qr_link_setting.sql` (`Settings.qrAsLink` پیش‌فرض false)؛ `tests/unit/qr-link.test.ts`؛ E2E: برچسب با `PUBLIC_BASE_URL` به‌صورت `…/q/PK-…` چاپ و با اسکن باز شد. `unwrapQrPayload` در سرور هر دو شکل را می‌پذیرد. |
| A6 `deploy/shared-server/verify.sh` | **انجام شد** (روی سرور واقعی اجرا نشده) | اجرای محلی روی پراکسی CSP: همه‌ی بخش‌ها «سالم»، exit 0 (بخش ۱ سلامت/نسخه، بخش ۲ CSP و Permissions-Policy، بخش ۳ wasm با `application/wasm` و نبود نشانی بیرونی). حالت منفی (`--expected` غلط): «خراب»، exit 1. |
| A7 نمایش نسخه + پیام نسخه‌ی جدید | **انجام شد** | `version.ts` (`__BUILD_COMMIT__`/`__BUILD_TIME__`، همچنین در `/api/health`)، فوتر تنظیمات/تشخیص، `UpdateNotice.tsx` با دکمه‌های «بارگذاری»/«بعداً» (بدون reload خودکار). در E2E تشخیص آزموده شد. |
| A8 تست‌ها | **انجام شد** (روی گوشی واقعی نه) | `tests/unit/csp.test.ts` (هر دو کانفیگ nginx: `wasm-unsafe-eval`، `connect-src 'self'`، بلوک `.wasm`، پیمایش کل chunkهای build برای نشانی بیرونی)، `e2e/qr-layers.spec.ts` (۵ تست، فقط موبایل)، `e2e/qr-camera.spec.ts`، `docs/QA-DEVICES.md` با جدول پیش‌ساخته و خانه‌های خالی. |

### خروجی‌های واقعی PR-1
- مهاجرت‌ها روی پایگاه تازه: ۰۰۱ تا ۰۱۴ روی PG 18.7 و 14.25 (`14 migration(s) applied`).
- `vitest` (واحد + API) روی پایگاه تازه: **PG 18.7: 163/163** — **PG 14.25: 163/163** (۲۳ فایل).
- Playwright کامل (موبایل + دسکتاپ، یک worker، پشت CSP واقعی، پایگاه تازه + seed): **۳۵ موفق، ۹ رد عمدی، ۰ ناموفق** (`3.8m`). `qr-layers.spec.ts` تنها: ۵/۵.
  - `diagnostics: version 1.0.0 · a67ef55727d7 · wasm /assets/zxing_reader-IwNKzAP-.wasm HTTP 200 application/wasm · outside=0 · csp=0`
  - `photo scan: roll50/roll70/A4/waybill ok · wasm-blocked jsQR ok · native ok · forced jsQR ok · /q route ok`
  - `link QR: decoded http://127.0.0.1:3000/q/PK-… → داروی برچسب E2E …`
  - `camera: roll50 → … → ثبت مصرف (used) · roll70 degraded ok · A4 degraded ok · waybill → شعبه آزمون E2E`
  - `camera wasm-blocked: jsQR decoded PK-… → داروی برچسب E2E …`
- `npm run typecheck:node`: بدون خطا. `npm run lint`: بدون خطا. `bash -n deploy/shared-server/verify.sh`: بدون خطا.
- `verify.sh --base-url http://127.0.0.1:3000 --expected a67ef55727d7`: `wasm: /assets/zxing_reader-IwNKzAP-.wasm → ۲۰۰، Content-Type: application/wasm (939194 بایت)`، «نتیجهٔ نهایی: سالم»، exit 0.

### باگ‌های واقعی که PR-1 پیدا کرد
1. `standalone/platform/db/schema.ts` ستون `Settings.qrAsLink` را نداشت → آداپتور آن را روی خواندن حذف می‌کرد و «QR به‌صورت لینک» همیشه false می‌ماند. رفع + تست رگرسیون `tests/unit/standalone-schema.test.ts` (هر ستون مهاجرت‌ها باید در `TABLES` باشد).
2. zod 4 در اولین استفاده `Function('')` را برای JIT تست می‌کند → نقض CSP بدون `'unsafe-eval'`. رفع با `z.config({ jitless: true })` در `src/lib/zod-csp.ts` (اولین import در `router.tsx`).
3. `server/index.mjs` روی Windows مسیر `dist/server/server.js` را با `import()` خام می‌خواند و ESM آن را رد می‌کرد؛ با `pathToFileURL` رفع شد.
4. خطای `ReferenceError: origin is not defined` در تست جدید بود (نه محصول).
5. رگرسیون ظاهری E2E (`business-flows` و `geofence`) از آلودگی پایگاه‌داده‌ی API-test بود؛ با پایگاه‌داده‌ی تازه تأیید شد رگرسیون نیست.

### روی گوشی واقعی آزموده نشده
دوربین/فوکوس/نور/لرزش واقعی و مرورگرهای داخل‌برنامه (تلگرام، ایتا، بله، اینستاگرام) فقط کاربر با جدول `docs/QA-DEVICES.md` می‌تواند تأیید کند. تا آن زمان بخش A روی دستگاه واقعی «تاییدنشده» است.

## مگاپرامپت ۳ — وضعیت با مدرک (۱۴۰۵/۰۹/۲۹)

محیط اجرای مدارک: sandbox، PostgreSQL **18.7** و **14.25** (embedded-postgres)، Chromium 147 (Playwright 1.59)، build تولید (`npm run build:node`) پشت پراکسی‌ای که CSP را **از خودِ** `deploy/nginx/vet-pharmacy-common.conf` می‌خواند (`e2e/support/csp-proxy.mjs`).

| کار | وضعیت | مدرک |
|---|---|---|
| T1 اسکن QR (wasm محلی، خطای فارسی، عکس/دستی) | **انجام شد** | E2E `qr-camera.spec.ts`: دوربین شبیه‌سازی‌شده با ویدیوی QR ‏`PK-…` → بسته پیدا شد، wasm از `/assets/` با `application/wasm` لود شد، ۰ درخواست بیرونی، ۰ خطای CSP. بدون `'wasm-unsafe-eval'` همین تست شکست می‌خورد (آزموده شد). |
| T1 روی گوشی واقعی | **نشد** | sandbox گوشی ندارد؛ جدول `QA-DEVICES.md` باید روی دستگاه پر شود. |
| باگ MIME فایل wasm | **انجام شد** | `server/index.mjs` برای `.wasm` نوعی نداشت (octet-stream). اضافه شد + `location ~* \.wasm$ { types { application/wasm wasm; } }` در هر دو کانفیگ nginx. |
| رگرسیون CSP | **انجام شد** | `tests/unit/csp.test.ts` (۱۰ تست): `wasm-unsafe-eval` در script-src، `connect-src` دقیقاً `'self'`، بلوک wasm، و هیچ URL شبکه‌ای بیرونی در `dist/client` (fallback CDN ‏jsdelivr در zxing-wasm حذف شد). با خراب‌کردن عمدی کانفیگ و bundle شکست خورد. |
| T2 جداسازی گزارش حرکت کالا / لاگ سیستم | **انجام شد** | `megaprompt3.test.ts › T12`: گزارش سیستم برای انباردار FORBIDDEN. |
| T3/T4/T6 ارسال (روش B) / دریافت / حواله | **انجام شد** | E2E `business-flows.spec.ts › send → receive`؛ API: «۱۰ ارسال همزمان → ۱ موفق، ۹ رد» روی PG 18 و 14. |
| T5 درخواست دارو + چنددارویی | **انجام شد** | E2E `request → approve (changed qty) → prepare → send → receive` (درخواست ۲، تایید ۳، وضعیت `done`)؛ API: چنددارویی و «بازبین کم (۵→۲، partial) و زیاد (۵→۹)». |
| T7 ریست رمز | **انجام شد** (ریست توسط مدیر) | `megaprompt3.test.ts › T7`: نشست قبلی باطل، رمز موقت فقط برای تغییر رمز، رمز قدیم رد. بازیابی «فراموشی رمز» توسط خودِ کاربر ساخته نشده (ورود اصلی با کد پیامکی است). |
| T8 چاپ مجدد QR + تنظیمات لیبل | **انجام شد** | `› T8`: همان کد QR، تعداد چاپ‌ها، لاگ سیستمی. |
| T9 شرکت سازنده جدا از تامین‌کننده | **انجام شد** | `› T9`: سازنده روی کالا و لیبل. |
| T10 نقش پویا + الزام محدوده به‌ازای نقش | **انجام شد** | `› T10`: نقش با تیک → مصرف بدون موقعیت رد؛ نقش بدون تیک → مجاز. |
| T11 فیلم مدرک + محافظ دیسک + پاک‌سازی | **انجام شد** | `› T11`: سقف کل `VIDEO_QUOTA_MB` (پیش‌فرض ۲۰۴۸)، پاک‌سازی خودکار قدیمی‌ها پیش از رد، رفع باگ «hasVideo» پس از حذف. کرون روزانه `scripts/maintenance.mjs` (اجرای واقعی روی PG). |
| T12 گزارش خروج و مصرف | **انجام شد** | `› T12`: سطر «مصرف» در گزارش خروج، مصرف‌کننده و فیلم در گزارش مصرف. |
| T13 راهنمای ساختار محل‌ها | **انجام شد** (بدون تست خودکار جدا) | `docs/LOCATIONS_GUIDE.md` + `LocationsGuide` در صفحه‌ی محل‌ها. |
| T14 همگام‌سازی اسناد + CI | **نیمه** | اسناد: انجام شد. CI: فایل آماده است (`docs/ci.proposed.yml`: ماتریس PG 14/18، بررسی bundle، اجرای maintenance، E2E پشت CSP واقعی) ولی **پوش نشد**: توکن اتصال GitHub فقط دسترسی `read:user, repo` دارد و GitHub تغییر `.github/workflows/` را بدون دسترسی `workflow` رد می‌کند. باید دستی جایگزین `.github/workflows/ci.yml` شود. |

### خروجی‌های واقعی
- مهاجرت‌ها: ۰۰۱ تا ۰۱۳ روی PG 18.7 و 14.25 (پایگاه تازه).
- `vitest` (unit + API) روی پایگاه تازه: **PG 18.7: ۱۲۸/۱۲۸** — **PG 14.25: ۱۲۸/۱۲۸**.
- همزمانی: `concurrent send ok= 1 rejected= 9`، `concurrent consume ok= 1 rejected= 19` (هر دو نسخه).
- Playwright کامل (موبایل + دسکتاپ، یک worker): **۳۰ موفق، ۰ ناموفق، ۴ رد عمدی** (تست‌های تک‌اندازه).
- typecheck (Zite + standalone)، ESLint، shellcheck: بدون خطا.

### باگ‌های واقعی که این دور پیدا شد
1. `.wasm` در سرور Node نوع MIME نداشت (علت محتمل خطای اسکنر روی سرور خودمیزبان).
2. پاک‌شدن فیلم در بایگانی، علامت «دارای فیلم» مصرف را پاک نمی‌کرد.
3. تست‌های E2E قدیمی با فرم ارسال روش B و فرم چنددارویی هماهنگ نبودند؛ تست smoke با قانون «مدیر در حالت دمو فقط با رمز» از اول روی main شکست می‌خورد.
4. تست‌های E2E موازی تنظیمات سراسری (محدوده) را به هم می‌زدند → `workers: 1`.
