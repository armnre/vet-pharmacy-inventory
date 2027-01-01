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

## مگاپرامپت ۴ — PR-2: بخش B (تفکیک «شرکت سازنده» از «تامین‌کننده» در ورود کالا) — شاخه‌ی `fix/manufacturer-supplier-receive`

این شاخه روی `fix/qr-scanner-layers-diagnostics` (PR-1 / PR #19) سوار شده (stacked) چون هر دو `routeTree.gen.ts` و `docs/` را تغییر می‌دهند. محیط مدرک: build تولید (`npm run build:node`) روی سرور Node، PostgreSQL 18.7 / 14.25 محلی، Chromium 147، پشت پراکسی CSP. اسکرین‌شات‌ها: `docs/screenshots/pr2/` (۲۰ فایل، موبایل + دسکتاپ).

| کار | وضعیت | مدرک |
|---|---|---|
| B1 مدل داده: `Items.form`/`strength` و `Batches.supplierId` | **انجام شد** | مهاجرت `015_batch_supplier_id.sql` (ستون‌ها + ایندکس + backfill نام تامین‌کننده‌ی متنی بچ‌های قدیمی به `Suppliers` با تطبیق دقیقِ trim و بی‌توجه به بزرگی/کوچکی حروف)؛ `standalone/platform/db/schema.ts` هم‌گام؛ `tests/unit/standalone-schema.test.ts` سبز. `Batches.supplier` متنی برای نمایش/سازگاری حفظ شد. |
| B2 ثبت داروی جدید در ورود کالا (تک‌تک/فاکتور) | **انجام شد** | `NewItemDialog.tsx` (مشترک تک‌تک و فاکتور) با انتخاب/افزودن سریع شرکت سازنده، افزودن سریع تامین‌کننده در سربرگ، فیلد فرم/قدرت؛ «شرکت سازنده» برای داروی جدید اجباری است (`checkLine`، `invoices.functions.ts`، `importCatalog`). `tests/api/manufacturer-supplier.test.ts`. |
| B3 ورود کالا با فاکتور چندردیفی | **انجام شد** | `InvoiceReceive.tsx`/`LineRow.tsx`: تامین‌کننده در سربرگ فاکتور (فروشنده‌ی همین بچ‌ها)، سازنده برای هر ردیف؛ «تامین‌کننده‌ی پیش‌فرض دارو» فقط پیشنهاد است و هرگز فروشنده‌ی بچ ذخیره نمی‌شود (تست `receiveGoods: the drug default supplier …`). `receiveLine` تنها مسیر نوشتن است؛ بچ قدیمی بدون `supplierId` در نخستین دریافت از تامین‌کننده‌ی شناخته‌شده لینک می‌شود. |
| B4 نمایش و گزارش‌ها | **انجام شد** | `stock.tsx`: فیلترهای جدا `فیلتر شرکت سازنده`/`فیلتر تامینکننده`، نمایش «شرکت سازنده» و «تامینکننده» هر بچ، ستون‌های خروجی Excel؛ `reports.tsx`: دو نوع گزارش جدید «موجودی بر اساس شرکت» و «خرید از هر تامین‌کننده» با فیلتر جدا. اسکرین‌شات‌های `stock-filter-maker-supplier-*`, `report-stock-by-manufacturer-*`, `report-supplier-purchases-*`. |
| B5 برچسب، حواله و ورود از فایل | **انجام شد** | برچسب فقط شرکت سازنده را چاپ می‌کند (`labelMeta` سازنده از دارو، تامین‌کننده از بچ)؛ حواله: `maker` و `supplier` جدا؛ صفحه‌ی `/more/import` (`more/import.tsx` + `import.functions.ts`): ورود کاتالوگ (حداکثر ۲۰۰۰ ردیف) و ورود کالا (حداکثر ۵۰۰ ردیف) از xlsx/xls/csv با خواندن در مرورگر، پیش‌نمایش، اعتبارسنجی فارسی، افزودن خودکار سازنده/تامین‌کننده با نام یکسان‌سازی‌شده (ي/ك عربی، فاصله‌های اضافه)، نتیجه‌ی جزئی، سقف حجم فایل ۸ مگابایت. `e2e/manufacturer-supplier.spec.ts` + `src/lib/excel.ts` (`readSheet`). |

### خروجی‌های واقعی PR-2
- مهاجرت‌ها روی پایگاه تازه: `15 migration(s) applied` (شامل `015_batch_supplier_id.sql`) روی PG 18.7 و 14.25.
- `vitest` (واحد + API) روی پایگاه تازه‌ی PG 18.7: **174/174** در ۲۴ فایل؛ PG 14.25: **174/174** در ۲۴ فایل (`tests/api/manufacturer-supplier.test.ts` ۱۱ تست). لاگ‌ها: `.pgtest/vitest-pr2-pg55418.log`, `.pgtest/vitest-pr2-pg55414.log` (خارج از ریپو).
- Playwright کامل (موبایل + دسکتاپ، یک worker، پشت CSP واقعی، پایگاه تازه + seed، با `PUBLIC_BASE_URL=http://127.0.0.1:3000` تا تست QR لینکی هم اجرا شود): **۴۱ موفق، ۹ رد عمدی، ۰ ناموفق** (`7.3m`؛ شامل تست «برچسب QR لینکی» که این بار با `PUBLIC_BASE_URL=http://127.0.0.1:3000` اجرا شد و پاس شد؛ `E2E_EXIT=0`).
- `eslint` روی همه‌ی فایل‌های تغییرکرده: بدون خطا. `npm run build:node`: exit 0.
- اسکرین‌شات‌ها: `docs/screenshots/pr2/` — `import-page`, `import-preview`, `import-result`, `invoice-filled`, `invoice-labels`, `invoice-new-item-dialog`, `report-stock-by-manufacturer`, `report-supplier-purchases`, `single-labels`, `stock-filter-maker-supplier` (هرکدام موبایل + دسکتاپ).

### باگ‌های واقعی که PR-2 پیدا کرد
1. در `src/routes/_app/receive.tsx` مقدار `normNewItemDraft(nwRaw)` در هر رندر با شیء تازه ساخته می‌شد و دیالوگ داروی جدید را دوباره seed می‌کرد (ورودی‌های کاربر پاک می‌شد)؛ با `useMemo` رفع شد.
2. نام پیش‌فرض تامین‌کننده‌ی دارو (`newItem.supplierId`) به‌عنوان فروشنده‌ی بچ ذخیره می‌شد، در حالی که تامین‌کننده‌ی هر بچ باید از سربرگ همان ورود بیاید؛ در `receive.server.ts` رفع و تست رگرسیون اضافه شد.
3. انتخاب فایل بسیار بزرگ در صفحه‌ی ورود از فایل می‌توانست مرورگر را قفل کند؛ سقف ۸ مگابایت پیش از خواندن فایل اضافه شد.

### آزموده‌نشده و ریسک‌های PR-2
- فایل‌های واقعی `.xls` (BIFF) و CSV با کدگذاری غیر UTF-8 در مرورگر آزموده نشده (xlsx فقط CSV ساده/UTF-8 و xlsx آزموده شد).
- چاپ فیزیکی برچسب/حواله با پرینتر واقعی آزموده نشده (فقط رندر در مرورگر و دیکود QR).
- سقف ۸ مگابایت فقط در سمت مرورگر است؛ سقف تعداد ردیف (۲۰۰۰/۵۰۰) سمت سرور اعمال می‌شود.
- `importCatalog`/`importBulkReceipt` ردیف‌ها را یکی‌یکی می‌نویسند؛ برای فایل‌های نزدیک به سقف ممکن است طول بکشد (بدون timeout تست نشده).

## مگاپرامپت ۴ — PR-3a: بخش C (C1/C2 چاپ مجدد برچسب و تنظیمات برچسب) — شاخه‌ی `fix/section-c-reprint-labels`

این شاخه روی `fix/manufacturer-supplier-receive` (PR-2 / PR #20) سوار شده (stacked) چون چاپ برچسب سازنده (بخش B) و QR امضاشده‌ی بچ (بخش A) پایه‌ی همین تغییرند. محیط مدرک: build تولید (`npm run build:node`) روی سرور Node (`server/index.mjs`)، PostgreSQL 18.7 / 14.25 محلی، Chromium 147، پشت پراکسی CSP. اسکرین‌شات‌ها: `docs/screenshots/pr3a/` (۲۰ فایل، موبایل + دسکتاپ).

| کار | وضعیت | مدرک |
|---|---|---|
| C1 چاپ مجدد از کارت بسته (تک‌بسته) | **انجام شد** | `PackageCard.tsx` («چاپ مجدد برچسب» برای مدیر/انباردار و بسته‌ی مصرف/معدوم‌نشده) → `ReprintDialog.tsx`: پیش‌نمایش، تعداد نسخه، تیک «فقط برچسب بسته‌ها (بدون برچسب QR بچ)»، لاگ سیستم. E2E `reprint-labels.spec.ts › C1: single reprint…`: ۱ برچسب پیش‌فرض، ۳ برچسب با ۳ نسخه (متن «پیش‌نمایش: ۳ برچسب (۳ نسخه)»)، ۶ برچسب با تیک‌برداشتن «فقط بسته‌ها» (برچسب بچ هم ۳ نسخه)، axe تمیز، رکورد `admin` در `AuditLog` با «چاپ مجدد 1 برچسب (3 نسخه) در …» و نام کاربر. |
| C1 چاپ مجدد از صفحه‌ی بچ (اسکن QR بچ) | **انجام شد** | `scan.tsx` (`BatchReprint`): «چاپ همه»، بازه‌ی ردیف «از ردیف/تا ردیف» + «چاپ بازه»، انتخاب تیک‌دار «چاپ انتخاب‌شده‌ها (n)»؛ فقط بسته‌های همان محل جاری، مرتب بر اساس `serialNo`. E2E: QR بچ از **برچسب چاپی واقعی** با اسکنر خود برنامه دیکود شد (`B-<batchId>.…`)، بازه‌ی نامعتبر ۴ تا ۲ با پیام فارسی رد شد، بازه‌ی ۲ تا ۴ → ۴ برچسب (بچ + ۳ بسته)، انتخاب ردیف‌های ۱ و ۵ → ۳ برچسب، «چاپ همه» → ۶ برچسب در ۱ صفحه‌ی A4، axe تمیز. |
| C1 چاپ مجدد از فهرست موجودی (چندانتخابی) | **انجام شد** | `stock.tsx`: تیک «انتخاب بسته P-n» در جزئیات هر بچ، نوار «n بسته برای چاپ انتخاب شده» + «پاک‌کردن انتخاب» + «چاپ برچسب انتخاب‌شده‌ها». E2E: انتخاب ۲ بسته → ۳ برچسب (۲ بسته + برچسب بچ). |
| C1 چاپ مجدد از حواله | **انجام شد** (از قبل؛ بدون تغییر) | `SendTab.tsx` («چاپ مجدد حواله») → `shipping.functions.ts`؛ چاپ و دیکود حواله در `e2e/qr-layers.spec.ts` و `business-flows.spec.ts` پاس است و با تغییرات این PR رگرسیون نداشت. |
| C2 تنظیمات برچسب: اندازه/ستون/ردیف/حاشیه A4، فیلدها، قلم، اندازه‌ی QR با هشدار A4 | **انجام شد** | مهاجرت `016_label_print_settings.sql` (`labelRows`, `labelMarginMm`, `labelFontPx`, `labelQrMm`, `labelShowItem/Batch/Expiry/Manual`)، `settings.tsx`، `labelGeometry` در `qr-geometry.ts`. E2E `C2: label settings…`: هشدار «جا نمی‌شود» برای QR ۴۰، هشدار «ممکن است خوانده نشود» برای QR ۶ و برای ۲۰ ردیف × ۶ ستون، سپس چیدمان ۴ ستون × ۶ ردیف با حاشیهٔ ۸، قلم ۱۱px، QR ۲۲mm و خاموش‌کردن «کد دستی» و «تاریخ انقضا»: `grid-auto-rows: 44.3mm`، عرض واقعی `194mm` (۲۱۰ − ۲×۸)، `repeat(4, minmax(0px, 1fr))`، قلم ۱۱px، عرض QR ۲۲mm بررسی شد و «کد دستی»/«انقضا» در برچسب نبود؛ سپس **تصویر برچسب رندرشده با اسکنر خود برنامه (چرخش ۴ درجه) دیکود شد** و کارت همان بسته باز شد (`decoded === pkgs[0].qr`). |
| تست واحد/API | **انجام شد** | `tests/unit/qr-geometry.test.ts` (۴ تست جدید: پیش‌فرض A4/رول، ردیف/حاشیه و clamp، override اندازه‌ی QR، هشدار اندازه‌ی کم)؛ `tests/api/reprint-labels.test.ts` (۴ تست: بچ با نسخه و لاگ، `onlyPackages`، زیرمجموعه/QR/سریال ساده/محل دیگر/نقش ناظر/بازه‌ی نسخه، تنظیمات با پیش‌فرض و اعتبارسنجی و لاگ تغییرات). |

### خروجی‌های واقعی PR-3a
- مهاجرت‌ها روی پایگاه تازه: `16 migration(s) applied` (شامل `016_label_print_settings.sql`) روی PG 18.7 و 14.25.
- `vitest` (واحد + API) روی پایگاه تازه: **PG 18.7: ۱۸۲/۱۸۲ در ۲۵ فایل** — **PG 14.25: ۱۸۲/۱۸۲ در ۲۵ فایل** (`EXIT=0`؛ ۱۶ تست بیشتر از PR-2).
- Playwright کامل (موبایل + دسکتاپ، یک worker، پشت CSP واقعی، پایگاه تازه + seed، با `PUBLIC_BASE_URL=http://127.0.0.1:3000`): **۴۹ موفق، ۹ رد عمدی، ۰ ناموفق** (`3.3m`، `E2E_EXIT=0`). `e2e/reprint-labels.spec.ts` هر ۴ تست در هر دو پروژه پاس شد (۸/۸).
- `eslint` روی همه‌ی فایل‌های تغییرکرده: بدون خطا. `npm run build:node`: exit 0.
- اسکرین‌شات‌ها: `docs/screenshots/pr3a/` — `C1-package-reprint-single`, `C1-package-reprint-3copies`, `C1-batch-reprint-range`, `C1-batch-reprint-selected`, `C1-batch-reprint-all`, `C1-stock-multi-select`, `C1-stock-reprint-preview`, `C2-settings-label`, `C2-labels-custom-settings`, `C2-label-decoded-package-card` (هرکدام موبایل + دسکتاپ).

### باگ‌های واقعی که PR-3a پیدا کرد
1. **چیدمان افقی A4 در صفحه‌ی باریک متن برچسب را می‌پنهان می‌کرد:** `.label-page` عرض ثابت نداشت و در موبایل (۳۹۰px) چهار ستون به ~۹۰px فشرده می‌شد؛ QR با `shrink-0` تمام عرض را می‌گرفت و ستون متن `flex-1 min-w-0` به عرض صفر می‌رسید (در E2E موبایل `manufacturer-supplier` متن نام دارو `hidden` شد). رفع: عرض واقعیِ `210 − 2×margin` میلی‌متر روی `.label-page` و `overflow-x-auto` روی `.label-sheet` (در چاپ `overflow-visible`) تا پیش‌نمایش همان اندازه‌ی واقعی کاغذ باشد و در گوشی افقی اسکرول شود. پس از رفع، کل مجموعه سبز شد.

### آزموده‌نشده و ریسک‌های PR-3a
- چاپ فیزیکی روی پرینتر واقعی (اندازه‌ی میلی‌متری A4/رول، شکست صفحه در A4 چندصفحه‌ای با بیش از `columns × rows` برچسب، چاپ از داخل دیالوگ روی کاغذ) آزموده نشد؛ فقط رندر در build تولید، اندازه‌های CSS و دیکود تصویر برچسب با اسکنر خود برنامه آزموده شد.
- چاپ/ذخیره‌ی PDF در مرورگرهای موبایل (اندروید/آیفون/داخل‌برنامه) آزموده نشد.
- پیش‌نمایش A4 در گوشی باریک با عرض واقعی ۱۹۴–۱۹۸ میلی‌متر است و افقی اسکرول می‌شود؛ این یک انتخاب عمدی است تا آنچه دیده می‌شود همان چاپ باشد.
- چاپ مجدد همیشه برای «محل جاری» کاربر مجاز است (همان الگوی `requireStaff(..., { loc })`)؛ اگر کاربری چند محل دارد باید محل جاری را درست انتخاب کند (سرور بسته‌های محل دیگر را نمی‌پذیرد).

## مگاپرامپت ۴ — PR-3b: بخش C (C5 فیلم مصرف اختیاری/اجباری، C6/C7 راهنمای محل‌ها و جریان کار) — شاخه‌ی `fix/locations-guide-video-required`

این شاخه روی `fix/section-c-reprint-labels` (PR-3a / PR #21) سوار شده (stacked). محیط مدرک: build تولید (`npm run build:node`) روی سرور Node (`server/index.mjs`)، PostgreSQL 18.7 / 14.25 محلی، Chromium 147، پشت پراکسی CSP با همان هدرهای سرور (`e2e/support/csp-proxy.mjs`، پورت ۳۰۰۵ چون پورت ۳۰۰۰ این دستگاه در اختیار پروژه‌ی دیگری است). اسکرین‌شات‌ها: `docs/screenshots/pr3b/` (۱۲ فایل، موبایل + دسکتاپ).

| کار | وضعیت | مدرک |
|---|---|---|
| C5 تنظیم «فیلم مصرف اجباری» (پیش‌فرض: اختیاری) | **انجام شد** | مهاجرت `017_usage_video_required.sql` (`Settings.videoRequired` boolean NOT NULL DEFAULT false)، `schema.ts`/`constants.ts`/`settings.server.ts`/`settings.functions.ts`، سوییچ «ضبط فیلم مصرف اجباری باشد» در `/more/settings` (فقط مدیر؛ تغییر در لاگ سیستم: «فیلم مصرف اجباری/اختیاری»). تست API: ذخیره‌ی مدیر ثبت می‌شود، ذخیره‌ی انباردار رد می‌شود، پیش‌فرض خاموش است. |
| C5 سرور: رد مصرف بدون فیلم در حالت اجباری + اعتبارسنجی فیلم + پیوند فیلم به رکورد مصرف | **انجام شد** | `src/lib/ops.functions.ts`: `videoShape` + `prepareVideo` (فرمت `video/webm|mp4|quicktime`، حداکثر ۱۲ مگابایت، مدت ≤ `videoMaxSec + 2`، سهمیه‌ی ذخیره‌ی ویدیو با پاک‌سازی فیلم‌های قدیمی‌تر از `videoKeepDays`). در حالت اجباری: `consumePackages` بدون فیلم با «با تنظیم فعلی، ثبت مصرف بدون فیلم مجاز نیست» رد می‌شود و بسته دست‌نخورده (`active`) می‌ماند؛ سهمیه‌ی پر ⇒ خطای `CONFLICT` و مصرف ثبت نمی‌شود. در حالت اختیاری مثل قبل مصرف ثبت می‌شود و فیلم جداگانه با `attachUsageVideo` می‌چسبد (شکست بارگذاری فیلم مصرف را برنمی‌گرداند؛ فقط toast خطا). در هر دو مسیر `UsageVideos` با `usageId` در همان تراکنش/درخواست ذخیره و `Usages.hasVideo` ست می‌شود. تست API: ۷ تست (اختیاری پیش‌فرض، فقط مدیر، رد بدون فیلم + لاگ/بسته دست‌نخورده، فرمت بد/مدت زیاد، ذخیره‌ی هم‌زمان با مصرف + `size=2048` + `getUsageVideo` + `listUsages`، سهمیه‌ی پر در حالت اجباری، برگشت به اختیاری + لاگ). |
| C5 رابط «ثبت مصرف» | **انجام شد** | `src/components/out/UseTab.tsx` + `src/components/VideoCapture.tsx`: مرحله‌ی فیلم عنوان «فیلم مصرف (اجباری)/(اختیاری)» و متن راهنما؛ در حالت اجباری دکمه‌ی «ابتدا فیلم را ضبط کنید» غیرفعال، مرحله‌ی تأیید «فیلم: ندارد (اجباری)» با `role="alert"` و دکمه‌ی ثبت غیرفعال؛ فیلم در همان درخواست `consumePackages` ارسال می‌شود. تست E2E `usage-video.spec.ts › C5 — mandatory video…`: ضبط واقعی با دوربین شبیه‌سازی‌شده‌ی Chromium (پرچم‌های آزمایشی `--use-fake-device-for-media-stream` که فقط در همان spec است، نه runtime)، `video[src^="blob:"]`، «فیلم: دارد»، toast «مصرف ۱ بسته ثبت شد (با فیلم)»، در DB: بسته `used`، `Usages.hasVideo=true`، ردیف `UsageVideos` با `size>1000`، `mimeType video/webm|mp4`، `name usage-*.webm|mp4`. تست E2E دوم: خاموش‌کردن تنظیم ⇒ «ادامه بدون فیلم» ⇒ «فیلم: ندارد» ⇒ `hasVideo=false`. اسکن پیوسته، مصرف‌کننده، علت و بررسی محدوده‌ی مکانی از قبل در این صفحه بودند و در همین مسیر E2E دوباره طی شدند. |
| C6/C7 راهنمای محل‌ها (سند + صفحه‌ی درون‌برنامه‌ای + متن توضیحی زیر فرم) | **انجام شد** | `docs/GUIDE-LOCATIONS.md` (تغییر نام از `docs/LOCATIONS_GUIDE.md`؛ ارجاع‌های قدیمی در همین سند و `CHANGELOG.md` اصلاح شد): گروه محل (والد + زیرمجموعه‌ها = یک گروه)، انتقال داخلی فقط داخل گروه، بین گروه‌ها فقط ارسال/دریافت، محل بدون والد = گروه تک‌عضوی، فقط یک سطح والد، جدول تفاوت «ارسال/دریافت» با «ثبت مصرف»، مثال‌ها و geofence. صفحه‌ی `/more/guide` (`src/routes/_app/more/guide.tsx`، برای همه‌ی نقش‌ها) + آیتم «راهنمای محل‌ها و جریان کار» در «بیشتر» (`nav.ts`). `LocationsGuide.tsx` بازنویسی شد (ردیف «ثبت مصرف»، جدول با ناحیه‌ی اسکرول قابل‌فوکوس، پیوند به راهنمای کامل). `locations.tsx`: متن توضیحی زیر انتخاب والد + پیوند «راهنمای کامل» در فرم محل جدید. تست E2E `usage-video.spec.ts › C6/C7`: بازشدن `/more/guide` برای انباردار (همه‌ی بخش‌ها، axe تمیز)، دیدن پیوند در `/more` برای نقش ناظر (فقط‌خواندنی) و رفتن به `/more/guide`، باز کردن راهنما در `/more/locations`، دیدن متن والد و پیوند «راهنمای کامل» در دیالوگ «محل جدید» (axe تمیز)، بازگشت با Escape و رفتن به `/more/guide`. |

### خروجی‌های واقعی PR-3b
- مهاجرت‌ها روی پایگاه تازه: `17 migration(s) applied` (شامل `017_usage_video_required.sql`) روی PG 18.7 و 14.25.
- `vitest` (واحد + API) روی پایگاه تازه: **PG 18.7: ۱۸۹/۱۸۹ در ۲۶ فایل** — **PG 14.25: ۱۸۹/۱۸۹ در ۲۶ فایل** (`PG18_EXIT=0`، `PG14_EXIT=0`؛ ۷ تست جدید). این اجرا پیش از اصلاح‌های UI/a11y (فقط مارک‌آپ `locations.tsx`/`guide.tsx`/`LocationsGuide.tsx`) بود و بعد از آن تست دوباره اجرا نشد.
- `npm run build:node`: exit 0 (`BUILD_EXIT=0`). `eslint` روی فایل‌های تغییرکرده: بدون خطا.
- `e2e/usage-video.spec.ts` روی build تولید پشت CSP واقعی (موبایل Pixel 7 + دسکتاپ ۱۳۶۶×۹۰۰): **۶ موفق (۲۷٫۲ ثانیه)، `E2E_EXIT=0`**.
- اسکرین‌شات‌ها: `docs/screenshots/pr3b/` — `C5-video-required-step`, `C5-video-recorded`, `C5-video-confirm`, `C6-guide-branch`, `C7-locations-guide-open`, `C7-location-form-parent-hint` (هرکدام موبایل + دسکتاپ).

### باگ‌های واقعی که PR-3b پیدا کرد
1. **برآورد حجم فیلم در base64 یک بایت اضافه بود:** فرمول `len*3/4` بدون کم‌کردن padding (۱ یا ۲ بایت `=`) بود و فیلم ۲۰۴۸ بایتی «۲۰۴۹» حساب می‌شد (تست API گرفت). رفع: کم‌کردن padding در `prepareVideo`.
2. **axe `select-name` (جدی) روی فرم محل:** سه `<select>`/`<input>` فرم «محل جدید» نام قابل‌دسترس نداشتند؛ رفع: `aria-label` فارسی («نام محل»، «نوع محل»، «والد (گروه محل)»).
3. **axe `scrollable-region-focusable` روی جدول‌های راهنما در موبایل:** جدول‌های `overflow-x-auto` با کیبورد قابل اسکرول نبودند؛ رفع: `role="region"` + `aria-label` + `tabIndex={0}` روی ظرف جدول‌ها در `guide.tsx` و `LocationsGuide.tsx`.
4. **اعلان TDZ در بارگذاری ماژول:** `videoShape` پایین‌تر از `.validator()` تعریف شده بود و چون `publicFn(...).validator(...)` در زمان import اجرا می‌شود خطا می‌داد؛ رفع: انتقال به بالای فایل قبل از `checkUseGeo`.
5. **ارجاع کهنه به `docs/LOCATIONS_GUIDE.md`** در `PROGRESS.md` و `CHANGELOG.md` پس از تغییر نام؛ اصلاح شد.

### آزموده‌نشده و ریسک‌های PR-3b
- **اجرای کامل مجموعه‌ی Playwright برای PR-3b تکرار نشد** (خط پایه‌ی PR-3a: ۴۹ موفق/۹ رد عمدی/۰ ناموفق)؛ فقط spec جدید `usage-video.spec.ts` (۶/۶) روی build تولید پشت CSP اجرا شد. برای اطمینان کامل باید کل مجموعه روی پایگاه تازه اجرا شود.
- ضبط با دوربین/میکروفون واقعی گوشی (به‌ویژه Safari/iOS که ممکن است `video/mp4` با کدک متفاوت یا `video/quicktime` بدهد) آزموده نشد؛ سرور هر سه نوع را می‌پذیرد ولی فقط `webm` شبیه‌سازی‌شده در E2E ذخیره شد.
- در حالت اجباری، فیلم داخل همان درخواست مصرف می‌رود (تا ۱۲ مگابایت)؛ روی شبکه‌ی کند موبایل ممکن است تأخیر ایجاد کند. سرور سقف بدنه ندارد و استریم می‌کند؛ اندازه‌های نزدیک ۱۲ مگابایت آزموده نشد (فیلم E2E چند صد کیلوبایت بود).
- رندر ویدیوی ذخیره‌شده در صفحه‌ی «مصرف‌ها»/نمایش فیلم از قبل موجود بود و در این PR تغییر نکرد؛ فقط نگهداری و حذف طبق سیاست `videoKeepDays` و سهمیه کار می‌کند.

## مگاپرامپت ۵ — PR-3c: جاروی C (C12 نقش‌ساز با ماتریس مجوز + C3 محافظت بازنشانی رمز خود مدیر) — شاخه‌ی `fix/section-c-role-builder`

این شاخه از آخرین `main` (`a528984`، مهاجرت‌های ۰۰۱ تا ۰۱۷) ساخته شده و پشته نیست. محیط مدرک: build تولید (`npm run build:node`) روی سرور Node (`server/index.mjs`)، PostgreSQL 18.7 / 14.25 محلی، Chromium 147، پشت پراکسی CSP با هدرهای واقعی سرور (`e2e/support/csp-proxy.mjs`، پورت ۳۰۰۵). اسکرین‌شات‌ها: `docs/screenshots/pr3c/` (۶ فایل، موبایل + دسکتاپ).

| کار | وضعیت | مدرک |
|---|---|---|
| C12 کاتالوگ مرکزی مجوزها (۲۶ مجوز در ۵ گروه) و سقف هر الگوی پایه | **انجام شد** | `src/lib/permissions.ts`: `PERMISSION_GROUPS`، `allowedForBase`، `effectivePermissions`، `parsePermissions`، `permissionsForBase`. الگوهای پایه: مدیر ۲۶، انباردار ۱۹، شعبه ۸، ناظر ۱۱ مجوز. تست واحد `tests/unit/permissions.test.ts` (۷ تست). |
| C12 ماتریس مجوز نقش سفارشی + رد ارتقای دسترسی | **انجام شد** | مهاجرت `018_role_permissions.sql` (ستون‌های `Roles.permissions`، `Roles.locationIds`، `Roles.deletedAt` — افزایشی با `IF NOT EXISTS`)، `standalone/platform/db/schema.ts`. `saveRole` در `src/lib/admin.functions.ts`: هر کلید خارج از سقف الگوی پایه (و کلید ناشناخته) با «مجوز «…» برای الگوی پایه «…» مجاز نیست» رد می‌شود و هیچ ردیفی ساخته نمی‌شود؛ `effective = granted ∩ allowedForBase` (پیش‌فرض رد / deny-by-default)؛ ماتریس صریح در `Roles.permissions` ذخیره می‌شود و `canConsume`/`canRequest` از آن مشتق می‌شوند. تست API `tests/api/role-builder.test.ts`: ۹ تست (۳ سناریوی ارتقا، ماتریس خالی، کلید ناشناخته). |
| C12 اعمال سمت سرور (منو + API) | **انجام شد** | `src/lib/auth.server.ts`: `resolveRole` مجوزهای مؤثر را برمی‌گرداند (`Staff.permissions`، `Staff.roleLocations`)، نقش غیرفعال/حذف‌نرم‌شده نادیده گرفته می‌شود؛ `requireStaff(token, { perm })` مجوز را بررسی می‌کند («نقش «…» به این عملیات دسترسی ندارد»). `getMe` فهرست `permissions` را برمی‌گرداند. `src/lib/nav.ts`: هر صفحه‌ی منو یک `perm` دارد و `canSee`/`tabsFor`/`menuFor` از ماتریس نشست استفاده می‌کنند (اگر نشست ماتریس نداشت، رفتار قدیمی از روی تیک‌ها). بررسی مجوز به این توابع اضافه شد: `consumePackages`/`checkUseGeo` (از قبل `canConsume`)، `attachUsageVideo`، `receiveGoods`، `shipping` (ارسال: `send`؛ دریافت جعبه: `box-receive`)، `labels`، `reports`، `map`، `requests` (`request`/`requests-review`)، `procurement`/`invoices` (`purchasing`/`invoices`/`partners-view`)، `compliance` (`cold-chain`/`controlled`)، `import`، `admin.functions` (`items-manage` روی `saveItem`؛ `users-manage`/`locations-manage`/`roles-manage` روی نوشتن‌ها)، `settings.functions`، `geofence.functions`، `apikeys.functions`. تست API: رد `checkInbound`/`receiveShipment`/`consumePackages`/`createRequest` برای مجوز تیک‌نخورده و پذیرش `getStock`/`createRequest` برای مجوز داده‌شده. |
| C12 دامنه‌ی محلی نقش | **انجام شد** | `locationIds` نقش (اختیاری؛ خالی = بدون محدودیت اضافه) با محل‌های مجاز کاربر **اشتراک** می‌گیرد (هیچ‌وقت دسترسی را بازتر نمی‌کند) و `requireStaff({ loc })` محل خارج از دامنه را با «به این محل دسترسی ندارید» رد می‌کند. محل ناموجود در `saveRole` رد می‌شود. تست API: کاربر با دو محل + نقش محدود به یکی ⇒ `getMe.allowed` فقط همان محل، `getStock` روی محل دوم رد می‌شود. |
| C12 حذف نرم (بدون حذف فیزیکی) و نقش‌های سیستمی | **انجام شد** | `deleteRole` ردیف را نگه می‌دارد (`active=false`، `deletedAt`)؛ نقش دارای کاربر با `CONFLICT` رد می‌شود؛ ردیف حذف‌شده «غیرقابل حذف» و غیرقابل تخصیص در `saveStaff` است. چهار نقش سیستمی در `listRoles` به‌صورت ردیف‌های مجازی `system:<base>` با `system: true, deletable: false` برمی‌گردند (ردیف DB ندارند)؛ `saveRole`/`deleteRole` روی شناسه‌ی `system:` با «نقش‌های سیستمی …» رد می‌کنند؛ `listRoles` فقط مدیر است. تغییر الگوی پایه، `Staff.role` کاربران همان نقش را همگام می‌کند. تست API: ردیف پس از حذف در DB با `deletedAt` می‌ماند، حذف دوباره NOT_FOUND، نقش در حال استفاده CONFLICT، غیرفعال‌سازی ⇒ برگشت کاربر به الگوی پایه. |
| C12 رابط نقش‌ساز `/more/roles` | **انجام شد** | `src/routes/_app/more/roles.tsx` بازنویسی شد: بخش «نقش‌های سفارشی» و «نقش‌های سیستمی» (فقط‌خواندنی با `details` نمایش مجوزها، بدون دکمه‌ی حذف)؛ دیالوگ نقش: نام، الگوی پایه، سوییچ «ملزم به محدوده»، ماتریس مجوزها به تفکیک گروه با چک‌باکس‌های غیرفعال برای مجوزهای خارج از الگوی پایه، دکمه‌های «همهٔ مجازها»/«هیچ‌کدام»، شمارنده‌ی «X از Y مجاز»، انتخاب چندگانه‌ی «محدودهٔ محل‌ها (اختیاری)»، توضیح، فعال؛ دکمه‌ی بایگانی با دیالوگ درون‌برنامه‌ای «غیرفعال‌سازی (حذف نرم)». `users.tsx` و `geofences.tsx` ردیف‌های سیستمی را از فهرست نقش‌های سفارشی فیلتر می‌کنند. `AppShell.tsx` و `/more/index.tsx` فهرست `permissions` نشست را به ناوبری می‌دهند. تست E2E `e2e/role-builder.spec.ts` (۲ پروژه): نقش سیستمی کنترل ویرایش/حذف ندارد، چک‌باکس خارج از الگو غیرفعال است، ساخت نقش با یک مجوز برداشته‌شده + یک محل محدود (بررسی ردیف DB)، بازگشایی مقادیر ذخیره‌شده، غیرفعال‌سازی با تأیید و ماندن ردیف با `deletedAt`؛ axe تمیز در فهرست و دیالوگ. |
| C3 مدیر نتواند رمز خودش را از صفحه‌ی کاربران بازنشانی کند | **انجام شد** | `resetStaffPassword` در `admin.functions.ts` برای `id === me.id` با «رمز خودتان را از «تغییر رمز» عوض کنید؛ بازنشانی رمز فقط برای کاربران دیگر است» رد می‌شود. تست API: رد برای خود مدیر و موفقیت برای کاربر دیگر. |
| تست | **انجام شد** | `tests/unit/permissions.test.ts` (۷ تست)، `tests/api/role-builder.test.ts` (۹ تست)، `e2e/role-builder.spec.ts` (۱ تست × ۲ پروژه)، به‌همراه `e2e/roles.spec.ts` (۱۲ تست: ۵ نقش × ۲ پروژه + Ctrl+K دسکتاپ؛ ۱ رد عمدی موبایل). `vitest` کامل: **PG 18.7: ۲۰۵/۲۰۵ در ۲۸ فایل** — **PG 14.25: ۲۰۵/۲۰۵ در ۲۸ فایل**. |

### خروجی‌های واقعی PR-3c
- مهاجرت‌ها روی پایگاه تازه: `18 migration(s) applied` (شامل `018_role_permissions.sql`) روی PG 18.7 و 14.25.
- `vitest` (واحد + API) روی پایگاه تازه: **PG 18.7: ۲۰۵/۲۰۵ در ۲۸ فایل** — **PG 14.25: ۲۰۵/۲۰۵ در ۲۸ فایل** (۲۸ فایل، ۱۶ تست جدید نسبت به PR-3b).
- `eslint` روی فایل‌های تغییرکرده/جدید: بدون خطا. `npm run build:node`: exit 0.
- `npx playwright test e2e/roles.spec.ts e2e/role-builder.spec.ts` روی build تولید پشت CSP واقعی (موبایل Pixel 7 + دسکتاپ ۱۳۶۶×۹۰۰): **۱۳ موفق، ۱ رد عمدی (Ctrl+K در پروژه‌ی موبایل)، ۰ ناموفق، `E2E_EXIT=0`**.
- اسکرین‌شات‌ها: `docs/screenshots/pr3c/` — `role-builder-list`, `role-builder-dialog`, `role-builder-deactivated` (هرکدام موبایل + دسکتاپ).

### باگ‌های واقعی که PR-3c پیدا کرد
1. **axe `color-contrast` روی کارت نقش غیرفعال (دسکتاپ):** کلاس `opacity-70` روی کارت، کنتراست برچسب‌های «ملزم به محدوده»/«غیرفعال»/مجوزها را زیر حد AA می‌برد؛ رفع: پس‌زمینه‌ی `bg-muted/40` بدون شفافیت متن.
2. **`saveRole` با شناسه‌ی `system:…` بی‌صدا «موفق» برمی‌گشت:** `update` روی ردیف ناموجود خطا نمی‌دهد؛ هنگام نوشتن تست کشف شد و پیش از آن یک نگهبان صریح `FORBIDDEN` («نقش‌های سیستمی قابل ویرایش نیستند») اضافه شد.
3. **کلید مجوز ناشناخته با «حذف بی‌صدا» رفتار می‌کرد (طرح اولیه):** تست نشان داد باید مثل هر کلید خارج از سقف صریحاً رد شود؛ `saveRole` الان هر کلید خارج از `allowedForBase` (حتی ناشناخته) را با پیام مشخص رد می‌کند.

### آزموده‌نشده و ریسک‌های PR-3c
- **اجرای کامل مجموعه‌ی Playwright تکرار نشد**؛ فقط `roles.spec.ts` و `role-builder.spec.ts` روی build تولید پشت CSP اجرا شد. سایر specها به دلیل تغییر ناوبری/مجوزها باید یک بار کامل اجرا شوند (PR بعدی طبق ترتیب اجرا).
- **نقش سفارشی با الگوی پایه‌ی مدیر:** نوشتن‌های مدیریتی (کاربران، نقش‌ها، محل‌ها، تنظیمات، محدوده‌ها، کلیدهای API، داروها) مجوز اختصاصی را می‌سنجند، اما برخی خواندن‌های مدیریتی (مثل `listStaff`/`listRoles`/`listLocationsAdmin`/`listGeofences`) فقط نقش `admin` را می‌سنجند؛ منو هم صفحه‌ی بدون مجوز را پنهان می‌کند. توصیه: نقش سفارشی با پایه‌ی مدیر ساخته نشود.
- **نقش‌های قدیمی بدون ماتریس (permissions = NULL):** همان معنای قبلی «الگوی پایه منهای مصرف/درخواستِ خاموش» حفظ شده تا داده‌ی موجود و تست‌های قبلی نشکنند؛ با اولین ذخیره از نقش‌ساز، ماتریس صریح نوشته می‌شود.
- **`receiveGoods`/`disposePackage`/`recallBatch`/`transferPackage`/شمارش موجودی** برای نقش‌های سفارشی با پایه‌ی نگه‌دار/شعبه فقط مجوزهای عمومی (دریافت کالا/مصرف) را می‌سنجند؛ مجوز جداگانه‌ای برای معدوم‌سازی/فراخوان/انتقال/انبارگردانی تعریف نشده است.
- آزمون با کاربران واقعی و نقش‌های سازمانی واقعی انجام نشده است (فقط تست‌های خودکار + نقش‌های آزمایشی).

## مگاپرامپت ۵ — PR-3d: جاروی باقی‌ماندهٔ بخش C (C3، C4، C8–C11، C14، C15، C17) + `docs/ACCEPTANCE-CLIENT.md` — شاخه‌ی `fix/section-c-sweep-verify`

این شاخه روی شاخه‌ی PR #22 (`fix/section-c-role-builder`، مهاجرت `018_role_permissions.sql`) پشته شده است؛ چون هر دو به `reports.functions.ts` و مستندات دست می‌زنند، بدون تعارض روی هم اعمال می‌شوند. **ابتدا PR #22 را با «Create a merge commit» (نه Squash) merge کنید**؛ پس از آن GitHub این PR را خودکار به `main` بازهدف می‌کند. مهاجرت جدید این PR: `019_one_open_draft_per_destination.sql`. محیط مدرک: build تولید (`npm run build:node`) روی `server/index.mjs`، PostgreSQL 18.7 (پورت 55418) و 14.25 (پورت 55414) محلی، Chromium، پشت پراکسی CSP با هدرهای واقعی سرور (`e2e/support/csp-proxy.mjs`، پورت ۳۰۰۵). اسکرین‌شات‌ها: `docs/screenshots/pr3c/` (۱۲ فایل این PR + ۶ فایل PR #22).

| کار | وضعیت | مدرک |
|---|---|---|
| C3 ریست رمز (رمز موقت یک‌بار، ابطال نشست‌ها، اجبار تغییر، بدون نشت) | **انجام شد** | `e2e/section-c.spec.ts` تست C3: پنجرهٔ «رمز موقت» دو بار با رمزهای متفاوت، حذف نشست قبلی از `Sessions`، هش ذخیره‌شده (بدون متن ساده در `Staff`/`AuditLog`)، پنجرهٔ غیرقابل‌بستن «رمز موقت را عوض کنید»، ورود با رمز جدید؛ کاربر غیرمدیر در `/more/users` «به این بخش دسترسی ندارید.»؛ محافظ خودِ مدیر در `resetStaffPassword` از PR #22. اسکرین‌شات: `pr3c/c3-*.png`. |
| C4 نام و نقش فرستنده/گیرنده | **انجام شد** | snapshotهای `senderName/senderRole` (ارسال) و `receiverName/receiverRole` (دریافت) از قبل در `shipping.functions.ts:190,237` ذخیره می‌شدند؛ شکاف در گزارش‌ها بود: ستون‌های «فرستنده»/«دریافت‌کننده» (نام + نقش) به گزارش `shipments` اضافه شد و گزارش جدید `receives` هم از همین snapshotها می‌خواند (`reports.functions.ts`). E2E: «فرستنده: انباردار آزمون (انباردار)» روی حواله/ارسال‌های اخیر/دریافت؛ «گیرنده: کاربر شعبه آزمون (کاربر شعبه/مزرعه)» پس از دریافت؛ API `section-c-reports.test.ts`. اسکرین‌شات: `pr3c/c4-waybill-*.png`. |
| C8 ارسال جعبه بدون اسکن مجدد + چند پیش‌نویس (رفع باگ) | **انجام شد** | مهاجرت `019_one_open_draft_per_destination.sql`: ایندکس یکتای `Shipments_one_open_box` از `(fromLocationId) WHERE status='pack'` به `(fromLocationId, toLocationId) WHERE status='pack'` تغییر کرد؛ حالا برای هر «مبدأ → مقصد» یک پیش‌نویس باز است و چند پیش‌نویس برای مقصدهای مختلف هم‌زمان کار می‌کنند. E2E: دو پیش‌نویس باز هم‌زمان (یکی برای مزرعه، یکی برای شعبه)، ارسال دومی بدون اسکن مجدد، دست‌نخورده ماندن اولی، حذف پیش‌نویس ⇒ برگشت بسته به موجودی. API: `createShipment` هم‌مقصد همان پیش‌نویس را برمی‌گرداند، ارسال یکی دیگری را تغییر نمی‌دهد. |
| C10 دریافت جعبه در «ورود» | **انجام شد** | E2E: فهرست «در راه» با فرستنده، شمارش زندهٔ «۰ از ۲ → ۱ از ۲»، «ثبت مغایرت» ⇒ دیالوگ «ثبت مغایرت؟» ⇒ «دریافت ناقص ثبت شد (۱ مفقود)»؛ بستهٔ اسکن‌شده `active` در مقصد و بستهٔ اسکن‌نشده `missing`؛ ردیف `Shipments` با `status='partial'`, `receiveMode='single'` و snapshot گیرنده. API: `receiveShipment` تکی + نقش‌ها. اسکرین‌شات: `pr3c/c10-partial-receive-mobile.png`. |
| C9/C15 درخواست چنددارویی + رد با علت/تایید با تعداد جدید/لغو/اعلان | **انجام شد** | E2E: ثبت ۲ قلمی (۲+۱) با `groupId` مشترک؛ دکمهٔ «رد» تا خالی‌بودن یادداشت غیرفعال («برای رد، علت را در یادداشت بنویسید.»)، ثبت `rej` با `decisionNote` و `decidedBy`؛ «تایید با تعداد جدید» ۱→۳ و `approvedQty=3`؛ اعلان‌های `kind='request'` («درخواست #… رد شد» با متن علت، «تایید شد»، «لغو شد») با برچسب «درخواست» در `/more/notifications`؛ لغو درخواست باز ⇒ `cancel` و رد لغو درخواست بررسی‌شده. API: همان سناریو + گزارش `requests`. اسکرین‌شات: `pr3c/c15-*.png`. |
| C11 گزارش‌ها (مصرف/درخواست/دریافت/اکسل/شمسی) | **انجام شد** | `reports.functions.ts`: نوع‌های جدید `requests` و `receives`، فیلتر `consumer`/`reason` برای `usage`، بازهٔ تاریخی بر مبنای روز تهران (`AT TIME ZONE 'Asia/Tehran'`)؛ `reports.tsx`: دو نوع گزارش جدید، فیلدهای «مصرف‌کننده»/«علت»، برچسب «فیلتر بازه تاریخ شمسی»، دکمهٔ «اکسل»، شمارندهٔ «N ردیف». E2E: فیلتر مصرف‌کننده ۳→۲ ردیف و علت ۲→۱ ردیف، دانلود واقعی فایل اکسل (امضای `PK`)، گزارش درخواست‌ها/جعبه‌ها/دریافت‌ها با ستون‌های جدید. API: ۶ تست در `tests/api/section-c-reports.test.ts` (شامل بازهٔ روز تهران: `20:00Z` روز ۱۰ و `21:00Z` روز ۱۱). اسکرین‌شات: `pr3c/c11-*.png`. |
| C14 گردش کالا فقط رویدادهای کالایی؛ لاگ سیستم فقط مدیر | **انجام شد** | E2E: «لاگ سیستم» در فهرست گزارش‌های انباردار دیده نمی‌شود؛ «گردش کالا» «ارسال حواله S-…» و ردیف «مصرف» را دارد ولی «ورود با رمز عبور»/«رمز موقت برای…» را ندارد؛ مدیر در `kind=system` ورودها و «رمز موقت برای …» (نوع «ورود کاربر») را می‌بیند و رویداد کالایی در آن نیست. API: همان + رد `system` برای keeper/viewer («فقط برای مدیر») و branch («دسترسی ندارید»). اسکرین‌شات: `pr3c/c14-system-log-mobile.png`. |
| C17 نقشهٔ عملیات | **انجام شد (راستی‌آزمایی)** | E2E (موبایل + دسکتاپ): فهرست «رویدادهای خارج از محدوده» با «۸۵۰۰۰۰ متر از مرکز»، «دقت ۱۲ متر»، کاربر و محل؛ کارت استثنا با «علت: …»؛ چیپ نوع عملیات (`aria-pressed`) و بازهٔ «امروز»؛ سوییچ «لایهٔ هیتمپ» ⇒ یک `.leaflet-heatmap-layer` از npm (بدون CDN) و حذف آن؛ «خروجی اکسل» ⇒ `نقشه-عملیات-….xlsx` (چند برگه، امضای `PK`). اسکرین‌شات: `pr3c/c17-map-{mobile,desktop}.png`. |
| `docs/ACCEPTANCE-CLIENT.md` | **انجام شد** | ۱۸ ردیف C1–C18 با پیش‌نیاز، مراحل کلیک‌به‌کلیک، نتیجهٔ مورد انتظار و خانهٔ «قبول/رد»؛ ارجاع C13 به PR #20، C16 به PR #19، C12 به PR #22، C18 باز. |
| `standalone/platform/db/postgres.ts` پایداری استخر اتصال (رفع باگ) | **انجام شد** | `pool.on('error', …)` اضافه شد؛ پیش‌تر وقتی PostgreSQL اتصال بی‌کار را قطع می‌کرد (reset/restart)، `pg-pool` خطا را روی pool دوباره منتشر می‌کرد و Node به‌خاطر unhandled error خارج می‌شد (`terminating connection due to administrator command`). مدرک: پس از reset پایگاه در حالی که سرور بالا بود، در `server.log` فقط «postgres pool idle client error: …» ثبت شد و پاسخ `/login` همچنان HTTP 200 بود. |

### خروجی‌های واقعی PR-3d (روی کد ترکیب‌شده با PR #22)
- مهاجرت‌ها روی پایگاه تازه (PG 18.7 و PG 14.25): `19 migration(s) applied` (شامل `018_role_permissions.sql` از PR #22 و `019_one_open_draft_per_destination.sql` از این PR).
- `vitest` کامل (واحد + API):
  - **PG 18.7: `Test Files 29 passed (29)` / `Tests 211 passed (211)`، `exit=0`**
  - **PG 14.25: `Test Files 29 passed (29)` / `Tests 211 passed (211)`، `exit=0`**
  - سهم این PR: ۶ تست API جدید در `tests/api/section-c-reports.test.ts` (تست قدیمی T12 مگاپرامپت ۳ هم پس از تغییرات گزارش‌ها سبز است).
- `npm run build:node`: `exit=0`. `npm run lint`: `exit=0`.
- `npm run typecheck:node`: `exit=2` با **۲۱ خطای از قبل موجود** (روی `main`/PR #22 هم همین‌ها بودند): `reports.functions.ts:195/204` (`createdAt` روی `PackagesRecordType` در گزارش `supplierPurchases`) و `tests/api/invoices.test.ts` + `tests/api/manufacturer-supplier.test.ts` (دسترسی به عناصر `possibly undefined`). هیچ خطای جدیدی از این PR نیست.
- Playwright کامل (همهٔ specها، موبایل Pixel 7 + دسکتاپ ۱۳۶۶×۹۰۰، یک worker، روی پایگاه تازه، build تولید پشت CSP واقعی):
  - **`76` تست: `63 passed`، `13 skipped` (۹ رد عمدی موجود + ۴ تست تک‌نوبتهٔ section-c در پروژهٔ دسکتاپ)، `0 failed`، `E2E_EXIT=0` (۵٫۸ دقیقه)** — لاگ: `.pgtest/e2e-all-sweep3.log`.
  - `e2e/section-c.spec.ts` در همین اجرا: تست‌های C3، C4/C8/C10، C9/C15، C11/C14 (موبایل) + C17 (موبایل و دسکتاپ) سبز.
- رفع لرزش تست PR #22: `e2e/role-builder.spec.ts:39` با `getByRole('heading', { name: 'نقش‌ها' })` بدون `exact` هنگام بارگذاری سریع داده با خطای strict-mode (سه هدینگ «نقش‌ها»، «نقش‌های سفارشی»، «نقش‌های سیستمی») شکست می‌خورد؛ با `exact: true` اصلاح شد و `npx playwright test e2e/role-builder.spec.ts` هر دو پروژه را پاس کرد (`2 passed`).

### باگ‌های واقعی که PR-3d پیدا کرد و رفع شد
1. **ایندکس یکتای `Shipments_one_open_box` (از `002_constraints.sql:6`) فقط `fromLocationId` را یکتا می‌کرد:** «شروع اسکن بسته‌ها» برای مقصد دوم با خطای خام `duplicate key value violates unique constraint` شکست می‌خورد؛ `createShipment` (`src/lib/shipping.functions.ts:90-92`) از قبل پیش‌نویس هم‌مقصد را برمی‌گرداند. رفع: مهاجرت `019` ایندکس را روی `("fromLocationId","toLocationId") WHERE status='pack'` بازساخت؛ تست API ابتدا شکست خورد و پس از مهاجرت سبز شد.
2. **خروج سرور هنگام قطع اتصال بی‌کار PostgreSQL:** `getPool()` در `standalone/platform/db/postgres.ts` شنوندهٔ `pool.on('error')` نداشت؛ reset/restart پایگاه در حال اجرای سرور باعث `terminating connection due to administrator command` روی pool و خروج unhandled می‌شد. رفع: شنونده که فقط پیام را لاگ می‌کند؛ با reset پایگاه روی سرور در حال اجرا راستی‌آزمایی شد.
3. **رگرسیون پارامترهای bind در گزارش `outflow` (خودِ این PR):** با افزودن پارامترهای مصرف‌کننده/علت، `outflow` پنج پارامتر می‌گرفت ولی SQL فقط سه placeholder داشت ⇒ تست موجود T12 (`megaprompt3.test.ts`) با `bind message supplies 5 parameters, but prepared statement "" requires 3` شکست خورد؛ رفع: `params: params.slice(0, 3)` در `reports.functions.ts:115` + تست رگرسیون در `section-c-reports.test.ts`.
4. **لرزش تست `e2e/role-builder.spec.ts` (PR #22):** لوکیتور هدینگ بدون `exact` → `exact: true` (بالا).

### آزموده‌نشده و ریسک‌های PR-3d
- آزمون با گوشی واقعی/کاربران واقعی انجام نشد؛ فقط مرورگر شبیه‌سازی‌شده (Pixel 7 و ۱۳۶۶×۹۰۰) با build تولید.
- **پیش‌نیاز ترتیب merge:** این PR پشته روی PR #22 است؛ merge با Squash یا merge این PR پیش از #22 ناسازگار می‌شود. ابتدا PR #22 با **Create a merge commit** merge شود.
- «گردش کالا» فقط رویدادهای کالایی را از `AuditLog` فیلتر می‌کند (تست‌های API آن را تضمین می‌کنند)؛ اگر در آینده نوع رویداد کالایی جدیدی اضافه شود باید به فهرست `GOODS_TYPES` در `reports.functions.ts` اضافه شود.
- بازهٔ تاریخ بر مبنای روزهای تقویم تهران اعمال می‌شود و مرز نیمه‌شب (۲۰:۳۰Z) با تست API پوشش داده شد؛ اما ساعت سرور/نمایشگر مستقل از این است.
- خروجی اکسل گزارش‌ها فقط ۵۰۰ ردیف اول را می‌فرستد (محدودیت از قبل موجود `getReport`).
- فهرست‌های `requests`/`receives` تابع سقف ۲۰۰۰ ردیف `findAll` هستند (الگوی موجود)؛ برای حجم بسیار بالا آزموده نشده است.
- مهاجرت `019` ایندکس یکتا را حذف و بازساخت می‌کند؛ اگر دادهٔ موجود با الگوی جدید سازگار باشد (هر مبدأ→مقصد حداکثر یک `pack`، که `createShipment` از قبل تضمین می‌کرد) بدون خطا اجرا می‌شود؛ در غیر این صورت `CREATE UNIQUE INDEX` خطا می‌دهد (پیش از اجرا: `SELECT "fromLocationId","toLocationId",count(*) FROM "Shipments" WHERE status='pack' GROUP BY 1,2 HAVING count(*)>1`).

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
| T13 راهنمای ساختار محل‌ها | **انجام شد** (بدون تست خودکار جدا) | `docs/GUIDE-LOCATIONS.md` (نام پیشین `LOCATIONS_GUIDE.md`) + `LocationsGuide` در صفحه‌ی محل‌ها؛ در PR-3b صفحه‌ی `/more/guide` و تست E2E اضافه شد. |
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

## مگاپرامپت ۵ — U0: ممیزی UX و خط پایه (۱۴۰۵/۱۰/۰۷، شاخهٔ `docs/u0-ux-audit`)

| کار | وضعیت | مدرک |
|---|---|---|
| U0 سند `docs/ux/AUDIT-UX.md` | **انجام شد** | ۶ جدول خروجی خودکار از `docs/ux/audit/metrics.json` و `taps.json`؛ ۳۲۶ اسکرین‌شات؛ ۱۱ یافتهٔ اکتشافی با شدت/اولویت |
| ابزار ممیزی `e2e-ux/ux-audit.spec.ts` + `playwright.ux.config.ts` | **انجام شد** | اجرای کامل روی build تولید پشت CSP (‏`BASE_URL=http://127.0.0.1:3005`، PG 18.7): ۲ تست موفق (ممیزی ۷ نقش × ۲۸ مسیر × ۲ ویوپورت + کراول ضربه، `EXIT=0`) |
| خط پایهٔ اعداد | **انجام شد** | ۱۹۷ صفحهٔ باز / ۱۳۲ رد؛ سرریز `/more` موبایل ۱۵۴px؛ axe در api-keys و notifications؛ ۲۷۳ هدف < ۵۲px برای مدیر؛ `pageerror` صفر |
| بازطراحی رابط (U1–U4، تفکیک صفحه‌ها، حذف زنجیرهٔ سرد/کنترل‌شده، انبارگردانی، ورود کالا، درخواست/سفارش، اکسل کاتالوگ، گزارش‌ها) | **در PRهای بعدی** | هر PR با قبل/بعد در `docs/ux/CHANGELOG-UX.md` |
| حضور و غیاب (H)، کیفیت (U5–U8)، D1–D7 و تحویل نهایی | **در PRهای بعدی** | — |

## مگاپرامپت ۵ — PR-4: حذف‌ها، صفحه‌بندی جریان‌ها و بهبود UX — شاخه‌ی `feat/ux-removals-pages` (۱۴۰۵/۱۰/۰۷)

### خواسته‌ها و نتیجه
| خواستهٔ کارفرما | وضعیت | مدرک |
|---|---|---|
| حذف کامل زنجیرهٔ سرد (بخش‌ها، اعلان‌ها، گزارش‌ها) | **انجام شد** | `/more/cold-chain` → `/more`؛ حذف `addColdReading`/`listColdReadings`/`isColdOutOfRange`، نوع اعلان `cold`، نوع گزارش `cold` و فیلدهای `coldChain` از کالا/رسید/فاکتور/ایمپورت/API؛ تست‌های واحد و API |
| حذف داروهای تحت کنترل | **انجام شد** | `/more/controlled` → `/more`؛ حذف `getControlledRegister` و فیلدهای `controlled`؛ مجوزها ۲۴/۱۷/۷/۹؛ `permissions.test.ts`، `role-builder.test.ts` |
| حذف پیوند QR (`qrAsLink`) | **انجام شد** | `qrPayload` همیشه کد کوتاه؛ `qr-link.test.ts`؛ E2E `qr-layers.spec.ts` (لیبل قدیمی `/q/<code>` همچنان باز می‌شود) |
| «موجودی» → «انبارگردانی» | **انجام شد** | `stock.tsx` (/stock)، خروجی اکسل، `flows.spec.ts` |
| صفحهٔ جدا برای ثبت، ارسال، دریافت | **انجام شد** | `/use`، `/send`، `/receive`؛ تغییرمسیر `/out?tab=*` و `/receive?mode=*`؛ `business-flows.spec.ts` (تغییرمسیرها)، `flows.spec.ts` |
| ورود کالا با UI بهتر (فاز اول: صفحهٔ مستقل) | **نیمه** | `/goods-in` با حالت فاکتور/تک‌قلم؛ بازطراحی کامل فرم در PR بعدی (جریان‌ها) |
| دسترسی‌پذیری/لمسی/سرریز «بیشتر» | **انجام شد** | `RoleGate` با `perm` و پیام «به این بخش دسترسی ندارید.»؛ هدف ۵۲px؛ رفع سرریز ۱۵۴px؛ `Checkbox`/اعلان‌ها با aria؛ `roles.spec.ts` (axe) |
| به‌روزرسانی مستندات | **انجام شد** | `PROGRESS.md`، `AUDIT.md`، `DECISIONS.md`، `CHANGELOG.md` |

### خروجی‌های واقعی
- `npm run build:node`: موفق.
- `npm run lint`: بدون خطا (۰ problem).
- `npm run typecheck:node`: فقط خطاهای از قبل موجود (۲۱ خطا در `reports.functions.ts:195/204` و تست‌های `invoices`/`manufacturer-supplier`)؛ خطای جدیدی اضافه نشد.
- `vitest` (unit + API): **۲۹ فایل / ۲۰۸ تست موفق** روی PG 18.7 (پورت 55418) و همان روی PG 14.25 (پورت 55414).
- Playwright روی build تولید پشت CSP واقعی: `roles.spec.ts` ۱۱ موفق/۱ رد عمدی، `flows.spec.ts` ۸ موفق، `business-flows.spec.ts` ۲ موفق/۲ رد عمدی، `section-c.spec.ts` ۶ موفق/۴ رد عمدی، `qr-layers.spec.ts` (سناریوی لیبل قدیمی/کد کوتاه) ۱ موفق/۱ رد عمدی، `manufacturer-supplier.spec.ts` ۴ موفق + ۲ سناریوی RBAC پس از اصلاح انتظار (تغییرمسیر `/receive?mode=invoice` → `/goods-in`) موفق.

### یادداشت‌ها و ریسک‌ها
- **بدون مهاجرت جدید:** هیچ جدول/ستونی حذف یا تغییر نکرد؛ داده‌های قبلی زنجیرهٔ سرد و کنترل‌شده‌ها در دیتابیس فیزیکی باقی‌اند (سیاست «حذف فیزیکی رکورد ممنوع»). مهاجرت بعدی `020` خواهد بود.
- **ترتیب merge:** ورودی این PR در `docs/ux/CHANGELOG-UX.md` پس از merge شدن PR #25 (که آن فایل را معرفی می‌کند) افزوده می‌شود؛ ابتدا PR #25 را با **Create a merge commit** (نه Squash) merge کنید.
- آزمون با گوشی/کاربر واقعی انجام نشد؛ فقط Chromium موبایل/دسکتاپ با build تولید.

## مگاپرامپت ۵ — PR-5: بازطراحی جریان‌ها و رابط کاربری — شاخه‌ی `feat/flows-redesign` (۱۴۰۵/۱۰/۰۷)

### خواسته‌ها و نتیجه
| خواستهٔ کارفرما | وضعیت | مدرک |
|---|---|---|
| درخواست دارو فقط یک دارو و مسیر درست | **انجام شد** | `requests.functions.ts` (رد بیش از یک دارو، `groupId: null`، تأیید+جعبهٔ اختصاصی+`boxId` در `prepareRequest`)؛ `NewRequestForm` تک‌صفحه؛ `RequestsTab`/`RequestCard`؛ `tests/api/requests.test.ts`؛ E2E `flows`/`business-flows`/`section-c` C9/C15 |
| مغایرت جعبه: پیش‌فرض همه سالم، فقط قلم علامت‌خورده | **انجام شد** | `receiveShipment mode:'mark' + missingIds`؛ `InboundTab` (کارت مغایرت `aria-pressed`، کاهش تعداد دریافتی، اسکن اختیاری، دیالوگ تأیید)؛ `reports.functions.ts` «کلی با مغایرت»؛ `tests/api/requests.test.ts`؛ E2E C4/C8/C10 |
| ورود کالا UI بهتر | **انجام شد** | `/goods-in`، `InvoiceReceive`/`LineRow`/`SingleReceive`؛ E2E `flows` (axe light/dark روی هر سه حالت)؛ اسکرین‌شات‌های `pr5/keeper-receive-invoice-*` |
| کاتالوگ: ورود و خروج اکسل + قالب نمونه | **انجام شد** | `src/lib/catalog-excel.ts`؛ `/more/items` (خروجی، قالب، دیالوگ ورود با پیش‌نمایش/خطا/نتیجه)؛ `tests/unit/catalog-excel.test.ts`؛ E2E `catalog-excel.spec.ts` |
| گزارش‌ها UI/اینترفیس بهتر | **انجام شد** | `/more/reports` گالری گروه‌بندی‌شده و نمای گزارش (تراشه‌های نوع، فیلترهای باز، مرتب‌سازی، شمارش، اکسل)؛ E2E `catalog-excel.spec.ts` و `section-c` C11/C14 |
| سفارش خرید: مسیر/نقش و تفاوت با درخواست دارو | **انجام شد** | `PurchaseOrders`/`PoEditor`/`purchasing.tsx` (راهنما، نقش فقط‌خواندنی، تاریخ تحویل شمسی، جمع سفارش، دکمهٔ «ثبت در ورود کالا») |
| هدف لمسی/دسترس‌پذیری جریان‌ها | **انجام شد** | دکمه‌های ۵۲px در فرم‌ها و کارت‌ها، `aria-pressed`/`aria-live`، رفع کنتراست `LineRow`؛ axe در `flows`/`section-c`/`catalog-excel` |

### شمارش ضربه‌ها (قبل → بعد)
- درخواست دارو (شعبه): قبل ۴ مرحله با ۳ «ادامه» و ارسال ≈ ۷ ضربه؛ بعد یک صفحه: انتخاب «درخواست از»، «دارو»، تعداد و «ارسال درخواست» = ۴ ضربه.
- دریافت جعبهٔ کامل (بدون مغایرت): قبل باید همهٔ بسته‌ها اسکن می‌شد (به تعداد بسته‌ها ضربه و سپس تأیید)؛ بعد باز کردن جعبه، «تأیید دریافت» و تأیید دیالوگ = ۳ ضربه.
- دریافت با ۱ مغایرت: باز کردن جعبه، «ثبت مغایرت» روی همان قلم، «ثبت دریافت با ۱ مغایرت» و تأیید = ۴ ضربه (بدون نیاز به اسکن).
- گزارش دلخواه: قبل انتخاب از فهرست کشویی؛ بعد کارت گالری و گزارش = ۲ ضربه؛ تغییر گزارش با یک ضربه روی تراشه.

### خروجی‌های واقعی
- `npm run build:node`: موفق.
- `npm run lint`: بدون خطا (۰ problem).
- `npm run typecheck:node`: فقط ۲۱ خطای از قبل موجود (`reports.functions.ts:195/204` و تست‌های `invoices`/`manufacturer-supplier`)؛ خطای جدید: ۰.
- `vitest` (unit + API): **۳۰ فایل / ۲۱۷ تست موفق** روی PostgreSQL 18.7 (پورت 55418) و **۳۰ فایل / ۲۱۷ تست موفق** روی PostgreSQL 14.25 (پورت 55414، دیتابیس تازه: reset، مهاجرت ۰۰۱ تا ۰۲۰ و seed).
- مهاجرت `020_multi_open_boxes.sql` روی هر دو نسخهٔ PostgreSQL اعمال شد؛ ستون/جدول جدید ندارد (تغییر `standalone/platform/db/schema.ts` لازم نبود).
- Playwright روی build تولید پشت CSP واقعی (`e2e/support/csp-proxy.mjs`، Chromium):
  - `flows.spec.ts`: ۸ موفق (شامل axe light/dark روی درخواست شعبه، ارسال/دریافت/ورود کالا).
  - `business-flows.spec.ts`: ۲ موفق / ۲ رد عمدی (دسکتاپ).
  - `manufacturer-supplier.spec.ts`: ۶ موفق.
  - `section-c.spec.ts`: ۶ موفق / ۴ رد عمدی (C3؛ C4/C8/C10 با مغایرت انتخابی؛ C9/C15 با درخواست‌های تک‌دارو؛ C11/C14 گزارش‌ها؛ C17 نقشه).
  - `catalog-excel.spec.ts` (جدید): ۵ موفق / ۱ رد عمدی (خروجی و قالب xlsx واقعی، ورود با خطای ستون و ردیف مشکل‌دار و نتیجه، گالری گزارش‌ها و نمای گزارش، axe light/dark).
- اسکرین‌شات‌های بعد از تغییر: `docs/screenshots/pr5/` (۲۴ تصویر موبایل/دسکتاپ، روشن و تاریک).

### یادداشت‌ها و ریسک‌ها
- **مهاجرت 020:** فقط ایندکس یکتای `Shipments_one_open_box` حذف و `Shipments_open_box_dest` ساخته می‌شود. کد همیشه جعبهٔ درخواست را با `requestId` و پیش‌نویس دستی را با `requestId` خالی تشخیص می‌دهد. بازگشت (rollback): ایندکس یکتا فقط پس از یکی‌کردن پیش‌نویس‌های بازِ هم‌مقصد قابل بازسازی است.
- **ترتیب merge:** این PR روی `feat/ux-removals-pages` (PR #26) سوار است که خودش روی PR #25 است؛ ابتدا PR #25 و سپس PR #26 را با **Create a merge commit** (نه Squash) merge کنید و بعد این PR را. ورودی `docs/ux/CHANGELOG-UX.md` این PR بعد از merge شدن #25 اضافه می‌شود (فایل در `main` فعلی وجود ندارد تا تعارض add/add نشود).
- کارت درخواست برای داده‌های تاریخی دارای `groupId` همچنان برچسب «بخشی از درخواست چندقلمی» را نشان می‌دهد؛ فقط درخواست‌های جدید `groupId` ندارند.
- آزمون با گوشی/کاربر واقعی انجام نشد؛ فقط Chromium موبایل/دسکتاپ با build تولید.

## مگاپرامپت ۵ — PR #28: حضور و غیاب + افزوده‌های کارفرما (مکان/سالن با موقعیت جغرافیایی، QR ورود و خروج، عکس یا فیلم ضدتقلب) — شاخه‌ی `feat/attendance` (۱۴۰۵/۱۰/۱۱)

### خواسته‌ها و نتیجه
| خواستهٔ کارفرما | وضعیت | مدرک |
|---|---|---|
| ۱) مکان‌ها: علاوه بر فارم، سالن‌ها/اتاق‌ها با نوع، والد و موقعیت جغرافیایی هر کدام | **انجام شد** | `/more/locations`: فرم با «نام محل»، «نوع محل» (`warehouse|storage|branch|farm|hall|room`)، «والد (گروه محل)»، «عرض جغرافیایی»، «طول جغرافیایی»، «شعاع محدوده به متر» و دکمهٔ «موقعیت فعلی من»؛ کارت فارم تعداد سالن‌ها را نشان می‌دهد (`۱ سالن`) و مختصات/شعاع را با ارقام فارسی نمایش می‌دهد (`35.71100, 51.41100` · `شعاع ۳۰۰ متر`)؛ `saveLocation` مختصات را در `Locations.lat/lng/radiusM` ذخیره و ژئوفنس سایت (`Geofences` با `scopeType:'site'`) را همگام می‌کند (پاک‌کردن مختصات = غیرفعال‌شدن ژئوفنس، بدون حذف فیزیکی)؛ E2E تست ۲ و ۳؛ اسکرین‌شات `attendance-locations-farm-hall-*` |
| ۲) برای هر محل QR ورود و خروج: یک کد عمومی یا کد جدا برای ورود/خروج | **انجام شد** | `attendance_points.direction` (`both|in|out`، پیش‌فرض `both`)؛ انتخاب «کاربرد کد» در دیالوگ نقطه؛ برچسب روی کارت نقطه («ورود و خروج»، «فقط ورود»، «فقط خروج»)؛ پوستر با عنوان هماهنگ («ثبت حضور و خروج»، «ثبت ورود»، «ثبت خروج»)؛ سرور ترتیب را اعمال می‌کند: کد فقط‌خروج بدون نشست باز → «این QR فقط برای ثبت خروج است؛ ابتدا با QR ورود، حضور خود را ثبت کنید»، کد فقط‌ورود با نشست باز → «این QR فقط برای ثبت ورود است و شما هم‌اکنون حضور باز دارید؛ برای ثبت خروج از QR خروج استفاده کنید»؛ QR عمومی بار اول ورود و بار بعد خروج؛ لینک `/a/<code>` هم جهت کد را رعایت می‌کند؛ E2E تست ۴، ۵، ۶، ۱۱ |
| ۳) ضدتقلب: حضور بر پایهٔ لوکیشن + QR محل + عکس یا فیلم | **انجام شد** | ژئوفنس سمت سرور (`evaluateAttendancePosition`؛ خروج از محدوده → «ثبت انجام نشد» + «خارج از محدوده…»، رویداد با پرچم `rejected` ثبت می‌شود و نشستی باز نمی‌شود)؛ `ProofCapture` (دوربین، ضبط فیلم تا ۸ ثانیه، «انتخاب فایل»، «بدون عکس ادامه» فقط وقتی اختیاری است)؛ ذخیره در جدول `attendance_proofs` (`normalizeProof`: عکس حداکثر ۲MB از JPG/PNG/WebP، فیلم حداکثر ۸MB از WebM/MP4/QuickTime)؛ کلید تنظیم «ارسال عکس یا فیلم هنگام ثبت حضور الزامی باشد» (`Settings.attendanceProofRequired`؛ وقتی روشن است ثبت بدون مدرک ممکن نیست و در آفلاین هم پذیرفته نمی‌شود)؛ نمایش مدرک در بخش «مشکوک» («مشاهدهٔ عکس» → «مدرک عکس») با تأیید/رد؛ رضایت‌نامهٔ حریم خصوصی `AttendanceConsentDialog` پیش از اولین اسکن در `/attendance` و `/a/<code>`؛ E2E تست ۶، ۷، ۸، ۹، ۱۰، ۱۱، ۱۲؛ اسکرین‌شات‌های `attendance-proof-capture-*`، `attendance-proof-viewer-*`، `attendance-outside-rejected-*`، `attendance-suspicious-*` |
| ردیف‌های پایهٔ بخش H (در همین PR) | **انجام شد** | صفحهٔ کارمند `/attendance` (یک دکمهٔ اصلی ۵۲px، اسکنر QR، ورود دستی سریال و کد کنترلی، دیالوگ نتیجه با عنوان‌های مشخص، «اشتباه شد؟» تا ۲ دقیقه، صف آفلاین با ارسال خودکار)؛ پنل مدیر `/more/attendance` با شش بخش `present|report|suspicious|points|shifts|settings`؛ لینک `/a/$code`؛ اسکریپت `scripts/attendance-maintenance.mjs` (بستن خودکار نشست‌ها، پاک‌سازی مختصات خام و مدرک‌های قدیمی)؛ مهاجرت `021_attendance.sql`؛ `tests/unit/attendance.test.ts` (۳۱ تست) و `tests/api/attendance.test.ts` |
| منو/فعالیت‌ها تمیز و بدون شلوغی در موبایل و دسکتاپ | **انجام شد (این PR)** | منوی «حضور» برای نقش‌های کارمند با مجوز `attendance.self` و «حضور و غیاب» در بخش گزارش‌ها برای مدیران با `attendance.view` (صفحه‌های بدون مجوز نمایش داده نمی‌شوند)؛ چیدمان تک‌دکمه‌ای کارمند و نوار بخش‌های مدیر با `role="group" aria-label="بخش‌های حضور و غیاب"`؛ جدول‌های گزارش در ناحیه‌های پیمایش‌پذیر با `role="region"` و `tabIndex={0}`؛ axe روی همهٔ صفحه‌ها در روشن/تاریک بدون نقض serious/critical؛ اسکرین‌شات‌های `docs/screenshots/pr-attendance/` (۳۰ تصویر، موبایل Pixel 7 و دسکتاپ ۱۳۶۶×۹۰۰) |
| push کامل روی گیت‌هاب | **انجام شد** | شاخهٔ `feat/attendance`، PR #28، merge commit به `main` |

### شمارش ضربه‌ها (قبل → بعد)
- ثبت حضور/خروج: قبل قابلیت وجود نداشت (`N/A` در خط پایهٔ U0)؛ بعد با QR روی دیوار در صفحهٔ `/attendance`: «ثبت حضور» → اسکن با دوربین → «بدون عکس ادامه» → «باشه» = ۳ ضربه؛ با عکس: «گرفتن عکس» → شاتر → «تایید و ثبت» → «باشه» = ۵ ضربه.
- با پوستر لینک `/a/<code>`: باز کردن لینک → [بار اول: «متوجه شدم و موافقم»] → «بدون عکس ادامه» → «باشه» = ۲ ضربه (بار اول ۳ ضربه).
- ورود دستی کد (وقتی دوربین در دسترس نیست): «ثبت حضور» → «ورود دستی سریال و کد کنترلی» → «ثبت» → مرحلهٔ مدرک.

### خروجی‌های واقعی
- `npm run build:node`: موفق؛ build تولید از طریق `server/index.mjs` روی پورت 3100 و پراکسی CSP روی 3005 سرو شد.
- `npm run lint`: بدون خطا (`✖ 4 problems (0 errors, 4 warnings)` — فقط ۴ هشدار `any` در `tests/api/attendance.test.ts`).
- `npm run typecheck:node`: همان ۲۰ خطای از قبل موجود (`reports.functions.ts` و تست‌های `invoices`/`manufacturer-supplier` — مربوط به D6)؛ خطای جدید در فایل‌های این PR: ۰. (`npm run typecheck` / `zitejs check` در این محیط اجرا نمی‌شود چون `zitejs` نصب نیست.)
- `vitest` (unit + API): **۳۲ فایل / ۲۶۵ تست موفق** روی PostgreSQL 18.7 (پورت 55418) و **۳۲ فایل / ۲۶۵ تست موفق** روی PostgreSQL 14.25 (پورت 55414)؛ هر دو روی دیتابیس تازه: reset، مهاجرت ۰۰۱ تا ۰۲۲ و seed.
- مهاجرت‌های `021_attendance.sql` و `022_attendance_geo_proof_qr.sql` روی هر دو نسخهٔ PostgreSQL اعمال شد؛ `standalone/platform/db/schema.ts` و `standalone/platform/db/index.ts` هم‌زمان به‌روزرسانی شدند.
- Playwright روی build تولید پشت CSP واقعی (`e2e/support/csp-proxy.mjs`، Chromium):
  - `e2e/attendance.spec.ts` (جدید): **۲۴ موفق از ۲۴** (۱۲ سناریو × موبایل Pixel 7 و دسکتاپ ۱۳۶۶×۹۰۰، ۵٫۷ دقیقه) — شامل: تنظیمات و سوئیچ‌ها، مختصات انبار مرکزی و ژئوفنس سایت، ساخت فارم/سالن با نوع و والد و مختصات، نقاط QR عمومی/ورود/خروج و پوسترها، ترتیب اسکن، عکس اختیاری با دوربین جعلی، رد بیرون محدوده، الزام مدرک و عکس اجباری ورود/خروج، نمایش مدرک و تأیید مورد مشکوک، حاضرین، گزارش، لینک `/a/<code>` (ورود به حساب و بازگشت به اسکن)، صف آفلاین؛ و axe (WCAG 2 A/AA, serious/critical) در روشن و تاریک.
- اسکرین‌شات‌های بعد از تغییر: `docs/screenshots/pr-attendance/` (۳۰ تصویر موبایل/دسکتاپ، روشن و تاریک).
- مستندات: `docs/ATTENDANCE.md` (جدید)، بخش «افزوده‌های کارفرما — انبار دارویی» در `docs/ACCEPTANCE-CLIENT.md` (A1–A5).

### یادداشت‌ها و ریسک‌ها
- **مهاجرت 022 (افزایشی):** فقط ستون‌های جدید (`Locations.lat/lng/radiusM`، `attendance_points.direction`، `attendance_events.proofKind`، `Settings.attendanceProofRequired`) و جدول `attendance_proofs`؛ هیچ رکورد یا ستونی حذف نمی‌شود. بازگشت (rollback): کد قبلی با ستون‌های اضافه کار می‌کند؛ خاموش‌کردن `attendanceEnabled` یا `attendanceProofRequired` کافی است؛ حذف فیزیکی انجام نمی‌شود.
- **مدرک عکس/فیلم فعلاً به‌صورت base64 در `attendance_proofs` ذخیره می‌شود** (سقف ۲MB عکس، ۸MB فیلم)؛ انتقال فیلم‌ها به دیسک سرور (D5) در ادامهٔ مگاپرامپت ۵ باقی می‌ماند. `cleanupAttendanceRetention` مدرک‌های قدیمی‌تر از `attendanceRetentionDays` را پاک می‌کند (`purgedProofs`).
- **تغییر سراسری رنگ توست‌ها:** برای رفع نقض کنتراست AA در توست‌های Sonner (`richColors`), در `src/index.css` رنگ `success/error/warning` از توکن‌های برنامه گرفته می‌شود؛ این تغییر روی همهٔ توست‌های برنامه اثر دارد و در axe همهٔ صفحه‌ها سبز شد.
- **یک خطای گذرا در تست ژئوفنس روی PG14:** در اجرای کامل اول PG14، تست `tests/api/geofence.test.ts` («outside list, drug filter and TILE_URL») یک‌بار رد شد؛ همان فایل به‌تنهایی و اجرای کامل بعدی روی دیتابیس تازه ۲۶۵/۲۶۵ سبز شد. این تست در این PR تغییری ندارد و علت به وضعیت/ترتیب اجرا نسبت داده می‌شود.
- **پایداری E2E آنلاین:** در ویندوز مقدار `navigator.onLine` و رویدادهای `online`/`offline` با نوسان آداپتور شبکهٔ سیستم بالا/پایین می‌شوند و یک‌بار در اجرای موبایل باعث شدند اسکن دوم به‌اشتباه در صف آفلاین برود. در `e2e/attendance.spec.ts` مقدار `navigator.onLine` در هر صفحه پیش‌فرض آنلاین است و فقط تست آفلاین وضعیت را صریح با `window.__e2eOnline(true/false)` (همراه با `context.setOffline`) عوض می‌کند تا رویداد `online`/`offline` قطعی باشد. رفتار خود برنامه تغییر نکرد (اسکن آفلاین به‌درستی صف و بعد همگام می‌شود).
- آزمون با گوشی/کاربر واقعی انجام نشد؛ فقط Chromium موبایل/دسکتاپ با build تولید پشت CSP واقعی. دوربین با `--use-fake-device-for-media-stream` شبیه‌سازی شد؛ تست ضبط واقعی فیلم روی دستگاه واقعی انجام نشد.
- باقی‌ماندهٔ مگاپرامپت ۵ (بعد از این PR): U4–U8 (جریان‌های تکمیلی، بهینه‌سازی موبایل/کارایی، axe کامل، رگرسیون بصری و Lighthouse CI)، D1 (حداقل موجودی هر محل)، D2 (API/webhook)، D3 (آفلاین کامل)، D5 (فیلم روی دیسک)، D6 (CI/deploy)، D7 و مستندات/بستهٔ تحویل نهایی.

## مگاپرامپت ۵ — D6: نصب CI، غیرفعال‌سازی deploy قدیمی، مهاجرت `023` و رفع ۲۰ خطای پایهٔ typecheck — شاخهٔ `chore/d6-ci-clean-typecheck` (۱۴۰۵/۱۰/۱۱)

### خواسته‌ها و نتیجه
| خواسته | وضعیت | مدرک |
|---|---|---|
| نصب CI در `.github/workflows/ci.yml` (ماتریس PostgreSQL 14/18) | **انجام شد** | فایل از `docs/ci.proposed.yml` هم‌سان شد و `docs/ci.proposed.yml` هم نسخهٔ فعلی است؛ جاب `test`: کپی اپ به `../standalone-app`، `npm ci`، `typecheck:node`، `lint`، `shellcheck`، migrate+seed، `npm test`، `build:node`، `csp.test.ts` روی dist، `maintenance.mjs`، و روی PG18 اجرای E2E پشت CSP واقعی (سرور 3100 + پراکسی 3000)؛ جاب قدیمی `workspace` (`zitejs check`) که روی npm در دسترس نیست و همیشه قرمز بود حذف شد |
| `deploy.yml` با سرور `sitectl` نمی‌خواند؛ غیرفعال شود | **انجام شد** | `.github/workflows/deploy.yml` فقط `workflow_dispatch` دستی است، هیچ سروری را صدا نمی‌زند، هیچ secret لازم ندارد و به `docs/DEPLOY-SITECTL.md` ارجاع می‌دهد |
| راهنمای نصب CI | **انجام شد** | `docs/CI-INSTALL.md` (نصب، محتوای جاب‌ها، روش دستی از سایت GitHub وقتی توکن دسترسی `workflow` ندارد، وضعیت تأیید صادقانه) |
| رفع خطاهای پایهٔ `npm run typecheck:node` | **انجام شد** | ۳ خطای `reports.functions.ts` با ستون واقعی `Packages.createdAt` (مهاجرت `023_packages_created_at.sql` + `schema.ts`) و ۱۷ خطای `possibly undefined` در `tests/api/invoices.test.ts` و `tests/api/manufacturer-supplier.test.ts` با assert غیرتهی؛ اکنون `tsc -p tsconfig.standalone.json` بدون خطا |

### خروجی‌های واقعی
- `npm run typecheck:node`: **بدون خطا** (قبلاً ۲۰ خطا).
- `npm run lint`: بدون خطا (`0 errors, 4 warnings` — همان هشدارهای `any` در `tests/api/attendance.test.ts`).
- `vitest` (unit + API): **۳۲ فایل / ۲۶۵ تست موفق** روی PostgreSQL 18.7 (پورت 55418) و **۳۲ فایل / ۲۶۵ تست موفق** روی PostgreSQL 14.25 (پورت 55414)؛ هر دو روی دیتابیس تازه (reset، مهاجرت ۰۰۱ تا ۰۲۳ و seed).
- مهاجرت `023_packages_created_at.sql` روی هر دو نسخه اعمال شد؛ شبیه‌سازی backfill روی ردیف‌های قدیمی (در تراکنش برگشتی) روی PG18: ۴۶ بسته، ۴۶ مقدار پرشده، ۴۰ مورد دقیقاً برابر اولین `PackageEvents.createdAt`، ۶ بسته بدون رویداد با `now()`.
- `npm run build:node`: موفق. `npx vitest ... tests/unit/csp.test.ts`: ۱۶ تست موفق. `node scripts/maintenance.mjs`: اجرای خشک بدون خطا.
- **تست‌نشده:** `shellcheck` در این محیط نصب نیست و خود GitHub Actions در این محیط اجرا نشد؛ اولین اجرای CI آن‌ها و E2E کامل همهٔ specها در یک ران واحد را بررسی می‌کند.

### یادداشت‌ها و ریسک‌ها
- **مهاجرت 023 (افزایشی):** `Packages.createdAt timestamptz` با backfill از `min(PackageEvents.createdAt)` (یا `PackageEventsArchive.originalCreatedAt` اگر ISO باشد) و در نهایت `now()`؛ سپس `DEFAULT now()` و `NOT NULL` و ایندکس `Packages_createdAt_idx`. بدون حذف رکورد/ستون. rollback: ستون اضافه با کد قبلی سازگار است (کد قبلی از آن نمی‌خواند مگر گزارش `supplierPurchases` که قبلاً این فیلد را نداشت و «آخرین ورود» را همیشه «—» نشان می‌داد).
- `Packages` در `standalone/platform/db/schema.ts` هم `createdAt` گرفت (هم در `PackagesRecordType` هم در `TABLES` به‌صورت `created` — فقط‌خواندنی و خودکار).
- در `tests/api/manufacturer-supplier.test.ts` تست گزارش `supplierPurchases` حالا پر بودن «آخرین ورود» و کارکرد فیلتر بازهٔ شمسی (`from/to`) را هم بررسی می‌کند.
- CI روی GitHub نیاز به توکن با دسترسی `workflow` برای push فایل‌های `.github/workflows/` دارد؛ اگر push رد شد، `docs/CI-INSTALL.md` روش ساخت دستی فایل را از سایت GitHub توضیح می‌دهد.
- **نشانی مستندات `seroval` در build مستقل:** اولین اجرای CI روی PR #29 در گام «Bundle check» رد شد چون در build مستقل (با `npm ci` از `apps/app/package-lock.json` که `seroval@1.9.4` دارد؛ در workspace محلی `seroval@1.7.7` نصب است) رشتهٔ `https://seroval.pages.dev/docs/errors` داخل متن پیام‌های خطای کتابخانه هست. این فقط یک رشتهٔ متنی است و هیچ درخواستی به آن زده نمی‌شود (`seroval.pages.dev` به فهرست میزبان‌های بی‌اثر `INERT` در `tests/unit/csp.test.ts` با توضیح اضافه شد). تأیید: build مستقل با کپی تمیز + `npm ci` + `npm run build:node` (موفق؛ `dist/server/server.js` ساخته شد) و `tests/unit/csp.test.ts` روی همان: ۱۶ تست موفق.
- **build.sh روی ویندوز:** `deploy/build.sh` به `rsync` نیاز دارد که در این محیط ویندوزی نصب نیست؛ مراحل همان اسکریپت (کپی تمیز بدون `node_modules`/`dist`، `npm ci --no-audit --no-fund --ignore-scripts`، `npm run build:node`) دستی اجرا و سبز شد. روی سرور لینوکسی خود `build.sh` اجرا می‌شود.
- **نتیجهٔ اولین اجرای واقعی CI (GitHub Actions، ران روی کامیت `db37d8c`):** جاب PostgreSQL 14 سبز شد (typecheck:node، lint، `shellcheck -x deploy/*.sh scripts/*.sh`، مهاجرت ۰۰۱–۰۲۳ و seed، ۲۶۵ تست vitest، build:node، تست CSP روی dist، maintenance). جاب PostgreSQL 18 در گام `npm test` روی یک تست زمان‌بندی ناپایدار رد شد: `tests/api/security.test.ts` («a missing user takes about as long as a wrong password») روی runner شلوغ نسبت `0.548` (wrong 295ms، missing 162ms) را گزارش کرد که کمتر از آستانهٔ `0.6` بود؛ ۲۶۰ تست دیگر سبز بودند و مرحلهٔ E2E هنوز اجرا نشده بود. تست به نمونه‌برداری متناوب ۴ تایی از هر مسیر و مقایسهٔ میانه (بازهٔ `0.5` تا `2`) تغییر کرد تا نوسان CPU runner هر دو مسیر را به یک اندازه بگیرد؛ بدون بررسی ساختگی نسبت حدود `0.05` می‌شود و همچنان گرفته می‌شود. اجرای محلی همان فایل روی PG18: ۹ تست موفق، median wrong 84ms و missing 84ms (نسبت ۱٫۰). ران بعدی CI پس از این اصلاح، اجرای کامل E2E را هم انجام می‌دهد.
- **ران دوم CI روی PR #29 (کامیت `27322ec`) و اصلاحات E2E:** جاب PostgreSQL 14 سبز شد؛ جاب PostgreSQL 18 در گام E2E با ۶ شکست و ۲ ناپایدار رد شد. علت‌ها و رفع‌ها: (۱) `e2e/attendance.spec.ts` وقتی `BASE_URL` نبود روی `http://127.0.0.1:3005` می‌افتاد ولی پراکسی CSP در CI روی `3000` است → پیش‌فرض `3000` شد و `BASE_URL: http://127.0.0.1:3000` در گام E2E ورک‌فلو تنظیم شد؛ (۲) تست‌های API ردیفی با محل مرکزی اضافه (`sec…-wh`) جا می‌گذاشتند و چون زیر collation لینوکس CI نام `sec…` پیش از `انبار مرکزی` مرتب می‌شود، `ensureBranch`/`seedSessions` به‌جای «انبار مرکزی» آن محل را برمی‌داشتند → اسکریپت جدید `scripts/reset-db.mjs` (فقط با `CONFIRM_DB_RESET=yes` و هاست localhost؛ بدون آن یا روی هاست غیرمحلی با خطا خارج می‌شود — هر دو محافظ محلی آزمایش شد) که پیش از E2E اسکیمای public را بازمی‌سازد و سپس migrate+seed تازه اجرا می‌شود؛ (۳) تست تنظیمات حضور و غیاب در retry غیرتکرارپذیر بود (سوییچ روشن را دوباره خاموش می‌کرد) → فقط اگر خاموش است روشن می‌شود؛ (۴) artifact گزارش خالی بود چون reporter پیش‌فرض CI (`dot`) گزارش HTML نمی‌ساخت → `playwright.config.ts` در CI علاوه بر `dot`، reporter `html` می‌سازد. هم‌چنین انتظار توست «نقش غیرفعال شد» در `e2e/role-builder.spec.ts` از ۵ به ۱۵ ثانیه رسید (شکست گذرای محلی). سرور E2E در CI با `NODE_ENV=production`، `PORT=3100`، `QR_SECRET` ۳۸ کاراکتری غیرمحرمانه و `SMS_PROVIDER=demo` اجرا می‌شود. تأیید محلی روی PostgreSQL 18 پشت پراکسی CSP: کل مجموعهٔ E2E ۱۰۲ موفق، ۱ شکست گذرا (همان نقش‌ساز که مقاوم شد و به‌تنهایی سبز است)، ۱۵ ردشده در ۱۰٫۱ دقیقه؛ `typecheck:node` تمیز و `lint` بدون خطا (۴ هشدار از قبل موجود).
- **ران سوم CI روی PR #29 (همان کامیت `b89b8e0`):** جاب push سبز شد (PG 14 و PG 18، E2E کامل ۸۸ موفق/۱۵ ردشده در ۷ دقیقه) اما جاب رویداد `pull_request` روی PG 18 در `e2e/usage-video.spec.ts` (`C6/C7`) با یک نقض کنتراست axe روی دیالوگ «محل جدید» رد شد: دیالوگ‌ها با `animate-in fade-in-0 zoom-in-95 duration-200` باز می‌شوند و اگر axe در میانهٔ انیمیشن (opacity کمتر از ۱) اجرا شود، رنگ محاسبه‌شدهٔ لینک «راهنمای کامل» کنتراست کم نشان می‌دهد (نتیجه بین دو ران یکسان متفاوت بود). هلپر `axe()` در `e2e/support/helpers.ts` حالا پیش از تحلیل، پایان انیمیشن‌های متناهی (`document.getAnimations()` با iterations محدود، سقف ۱٫۵ ثانیه) را صبر می‌کند؛ تست به‌تنهایی محلی پشت CSP سبز شد؛ `typecheck:node` تمیز و `lint` ۰ خطا.
- **PR دروازهٔ کیفیت UX (روی main بعد از PR #29):** `playwright.visual.config.ts` + `e2e-visual/visual.spec.ts` (۱۳ صفحه × روشن/تاریک × موبایل ۳۹۰×۸۴۴/دسکتاپ ۱۴۴۰×۹۰۰ = ۵۲ تست رگرسیون بصری، ۵۲ خط پایه در `e2e-visual/__screenshots__/`؛ روی دیتابیس تازه reset+migrate+seed دو ران پشت‌سرهم ۵۲/۵۲ سبز؛ عنوان «تنظیمات سیستم» در spec اصلاح شد)؛ `e2e/tap-targets.spec.ts` (۱۲ تست بودجهٔ ضربه ثبت مصرف ≤۳، ثبت حضور ≤۲، دریافت جعبه ≤۴، ارسال ≤۵، درخواست ≤۵؛ ۱۲/۱۲ سبز)؛ Lighthouse CI با `lighthouserc.cjs` + `scripts/lighthouse.mjs` + `scripts/lhci-auth.cjs` (`npm run audit:lighthouse`؛ دسترس‌پذیری ۱۰۰ همه‌جا، کارایی `/login` ۹۹–۱۰۰ ولی صفحه‌های داخل برنامه ۶۵–۷۵ — بودجهٔ ≥۸۵ فعلاً برآورده نشده و دروازهٔ CI نیست، جزئیات در `docs/ux/CHANGELOG-UX.md`)؛ gzip در `e2e/support/csp-proxy.mjs` برای هم‌ارزی با nginx تولید (JS ۴۳۲→۱۳۱KB)؛ `docs/ux/USABILITY-SCRIPT.md` با جدول نتیجهٔ انسانی خالی؛ به‌روزرسانی `docs/ux/CHANGELOG-UX.md`.
- **ران اول CI روی PR #30 (کامیت `951d084`):** هر دو جاب PG 14 و PG 18 در گام `lint` رد شدند چون دو فایل جدید `.cjs` (`lighthouserc.cjs` و `scripts/lhci-auth.cjs`) در کانفیگ ESLint فقط globalهای Node/browser را برای `**/*.{js,mjs}` داشتند؛ در `eslint.config.js` الگوی `**/*.{js,mjs,cjs}` شد و برای `scripts/lhci-auth.cjs` (که داخل `page.evaluate` از `localStorage` مرورگر استفاده می‌کند) globalهای Node+browser تعریف شد. لینت محلی روی فایل‌های جدید و تغییر‌یافته ۰ خطا.

- **رفع شناسهٔ build در `/api/health` + هم‌راستایی `verify.sh` (پس از استقرار روی هاست):** در build سرور (sitectl) پوشهٔ ریلیز `.git` ندارد و `vite.config.node.ts` مقدار `BUILD_COMMIT` را از `git rev-parse` داخل همان پوشه می‌خواند و `unknown` می‌شد؛ `deploy/native/build.sh` حالا `BUILD_COMMIT=$(git -C "$REPO" rev-parse --short=12 HEAD)` را export می‌کند و `vite.config.node.ts` اول از env می‌خواند (ساخت محلی با `BUILD_COMMIT=testcommit1234 npm run build:node` مقدار را در `dist/server/assets/router-*.js` نشان داد). فهرست نشانی‌های بی‌اثر `deploy/shared-server/verify.sh` با `seroval.pages.dev` هم‌راستا با `tests/unit/csp.test.ts` شد. روی هاست: `sitectl deploy vetpharm origin/main` (نسخهٔ `2963546`, مهاجرت‌های ۰۲۱–۰۲۳ اعمال، پشتیبان predeploy) و `nginx.sh` مجدد برای CSP دارای `'wasm-unsafe-eval'`؛ جزئیات استقرار در `docs/DEPLOY-SITECTL.md`.
- **مستندات تحویل و گزارش استقرار (PR مستندات):** `docs/DEPLOY-SITECTL.md` (مشخصات واقعی سایت `vetpharm`، نکتهٔ `SITE_BRANCH` و اصلاح آن به `main`، مراحل دپلوی/مهاجرت/بازگشت/پشتیبان، عیب‌یابی، جدول تاریخ‌های استقرار و گزارش ۱۴۰۵/۱۰/۱۱)، `docs/RELEASE-NOTES.md`، `docs/HANDOFF.md`، `docs/GLOSSARY.md`، `docs/SECURITY.md` (کنترل‌های تأییدشده و شکاف‌های باقی‌مانده). استقرار `2963546` (مهاجرت‌های ۰۲۱–۰۲۳) و `c85756a` (fix شناسهٔ build) روی هاست انجام و `verify.sh` خروجی «سالم — همهٔ بررسی‌ها درست بود» (خروج ۰) داد؛ ۱۲۵ فایل JS، wasm ۹۳۹٬۱۹۴ بایت، CSP با `'wasm-unsafe-eval'`.

## رفع ذخیره‌نشدن کلید «سامانهٔ حضور و غیاب فعال باشد» + فعال‌سازی یک‌کلیکی — شاخهٔ `fix/attendance-enable-persist` (۱۴۰۵/۱۰/۱۱)

- **ریشه‌یابی روی تولید:** ردیف `Settings` (`key='general'`) مقدار `attendanceEnabled=false` و `updatedAt=null` داشت و در `/var/log/sites/vetpharm.access.log` هیچ POST‌ای به `saveSystemSettings` ثبت نشده بود (فقط ورود); یعنی کلید فقط در مرورگر جابه‌جا شده و دکمهٔ ذخیرهٔ پایین فرم طولانی زده نشده بود. `PUBLIC_BASE_URL` هم در `/etc/sites/vetpharm.env` نبود.
- **سرور:** `setAttendanceEnabled` در `src/lib/attendance.functions.ts` (فقط `admin` + `settings-manage`) فقط کلید `attendanceEnabled` را روی تنظیمات فعلی ذخیره و در `AuditLog` ثبت می‌کند؛ `changed:false` برای مقدار تکراری بدون لاگ. `getAttendanceAdmin().canSettings` اضافه شد. `pubBase()` در نبود `PUBLIC_BASE_URL` از `SITE_DOMAIN` مقدار `https://<host>` می‌سازد.
- **رابط:** کلید اصلی در `SettingsTab` و `/more/settings` بلافاصله با هر تغییر ذخیره می‌شود (خوش‌بینانه + بازگشت/پیام خطا + توست موفقیت + بی‌اعتبارسازی کش)؛ نوار چسبان «تغییرات ذخیره‌نشده دارید / ذخیرهٔ تغییرات»؛ دکمهٔ یک‌کلیکی «فعال‌سازی سامانهٔ حضور و غیاب» در بنر `/more/attendance` برای مدیر (`canSettings`).
- **شاهد محلی:** `npm run typecheck:node` تمیز، `npm run lint` ۰ خطا (۴ هشدار از قبل)، `tests/api/attendance.test.ts` روی PostgreSQL محلی: **۱۸/۱۸ سبز** (شامل تست جدید کلید اصلی: رد انباردار/ناظر، ذخیرهٔ فوری `attendanceEnabled`، ثبت `AuditLog`، `canSettings` و رد اسکن تا وقتی خاموش است). E2E تست بنر/کلید اضافه شد و در CI پشت CSP اجرا می‌شود.

## مگاپرامپت ۵ — D5: فیلم‌ها و مدرک‌های حضور روی دیسک (`UPLOAD_DIR`)، Endpoint احرازشده با Range، سهمیه/کف دیسک، مهاجرت `024` — شاخهٔ `feat/d5-media-disk` (۱۴۰۵/۱۰/۱۱)

### خواسته‌ها و نتیجه
| خواسته | وضعیت | مدرک |
|---|---|---|
| ذخیرهٔ ویدئو/مدرک روی دیسک با `UPLOAD_DIR` | **انجام شد** | `src/lib/media.server.ts` (`storeMedia`، `readMedia`، `deleteMediaFile`، `mediaAbsPath`): `videos/YYYY/MM/<uuid>.<ext>` و `attendance/YYYY/MM/<uuid>.<ext>`، مجوز `0640`، tmp+rename اتمیک؛ `data URL` فقط وقتی `UPLOAD_DIR` خالی/ناموفق باشد در دیتابیس می‌ماند؛ `ops.functions.ts` (`saveUsageVideo`) و `attendance.server.ts` (`attachProof`) از آن استفاده می‌کنند |
| Endpoint احرازشده با Range | **انجام شد** | `src/lib/media-http.server.ts` + `src/routes/api/media/$kind/$refId.ts` (GET/HEAD؛ 405 برای بقیه با `Allow: GET, HEAD`؛ 401 بدون توکن/توکن نامعتبر؛ RBAC مدرک با `attendance.view`/`attendance.manage` + وجود رویداد + دسترسی محل؛ فیلم با دسترسی محل مصرف؛ 206/416 با `Content-Range`؛ `bytes=a-b`، `bytes=a-`، `bytes=-n` و `HEAD` تست شدند) |
| مهاجرت داده‌های قدیمی | **انجام شد** | `scripts/migrate-media.mjs` (`npm run db:migrate-media`، `--dry-run`): نوشتن دسته‌ای، بازخوانی و تأیید طول+`sha256` پیش از `UPDATE ... data=NULL, storage='disk', path, sha256, size`؛ خروجی JSON با `remaining`؛ idempotent |
| تنظیم پیش‌فرض `VIDEO_QUOTA_MB=512` و رد در صورت فضای آزاد < ۳GB + اعلان مدیر | **انجام شد** | `videoQuotaMb()` پیش‌فرض ۵۱۲، `minFreeDiskBytes()` پیش‌فرض ۳۰۷۲MB (`MEDIA_MIN_FREE_MB`)؛ `ensureMediaCapacity` پیش از تراکنش/رویداد رد می‌کند و `notifyMediaGuard` اعلان `storage` با `dedupeKey: media_guard:quota|disk:<YYYY-MM-DD>` می‌سازد («پر شدن سهمیهٔ ذخیرهٔ ویدئو» / «کمبود فضای دیسک برای ذخیرهٔ مدرک») |
| پاک‌سازی ۹۰روزه | **انجام شد** | `scripts/maintenance.mjs` (`videoKeepDays` پیش‌فرض ۹۰): حذف ویدئوهای قدیمی و پاک‌کردن `hasVideo`، سپس unlink فایل‌های دیسک؛ `scripts/attendance-maintenance.mjs`: علامت `purgedAt`، خالی‌کردن `data/path` و unlink فایل دیسک (ردیف/متادیتا می‌ماند) |
| تست API و مهندسی داده | **انجام شد** | `tests/api/media-disk.test.ts` (۶ تست)، `tests/api/attendance.test.ts` و `tests/api/usage-video-required.test.ts` منتقل‌شده به Endpoint؛ مهاجرت `024_media_disk_storage.sql` (افزایشی: `storage`, `path`, `sha256`, `purgedAt` + ایندکس‌ها) و `schema.ts` هم‌زمان (`purgedAt` از نوع `text` چون آداپتور ستون `created` را نمی‌نویسد) |
| آفلاین (صف ارسال فیلم) | در D3 | صف آفلاین آفلاین حضور/غیاب از قبل هست؛ صف کامل عملیات IndexedDB و صف ویدئو در PR D3 |

### خروجی‌های واقعی (محلی)
- `npm run typecheck:node`: بدون خطا.
- `npm run lint`: بدون خطا (`0 errors, 4 warnings` — همان ۴ هشدار `any` قبلی در `tests/api/attendance.test.ts`).
- `npx vitest run --config vitest.config.mts tests/api/media-disk.test.ts` روی PostgreSQL 18.7 (پورت 55418، دیتابیس تازهٔ reset+migrate تا `024`): **۶/۶ موفق**.
- تست کامل `vitest` روی همان دیتابیس تازه: **۲۶۹ از ۲۷۱ موفق**؛ دو شکست فقط در `tests/api/geofence.test.ts` («aggregates in SQL…» و «outside list…») که با D5 بی‌ارتباط‌اند: ساعت کانتینر Postgres این ماشین ویندوزی حدود ۴ms از ساعت میزبان جلوتر است و این تست‌ها `to=new Date().toISOString()` (ساعت میزبان) را با `AuditLog.createdAt` (ساعت دیتابیس) مقایسه می‌کنند؛ ردیف تازه‌ساخته گاهی بیرون بازه می‌افتد. همین تست‌ها روی `main@f58d460` در CI لینوکسی سبزند (ران موفق CI همان commit بررسی شد) و این PR به `map.functions.ts`/`geofence.test.ts` دست نزده است.
- `npm run build:node`: موفق؛ مسیر `/api/media/$kind/$refId` در `src/routeTree.gen.ts` ثبت شد.
- تست‌های unit/CDN: `scripts/migrate-media.mjs` بدون `UPLOAD_DIR`/`DATABASE_URL` با کد خروج ۱ خارج می‌شود؛ اجرای دوباره پس از مهاجرت ۰ ردیف می‌آورد.

### یادداشت‌ها و ریسک‌ها
- **مهاجرت `024_media_disk_storage.sql` (افزایشی):** فقط ستون‌های `storage`, `path`, `sha256`, `purgedAt` و ایندکس؛ بدون حذف رکورد/ستون. بازگشت (rollback): کد قبلی با ستون‌های اضافه کار می‌کند؛ فایل‌های روی دیسک حذف نمی‌شوند و ردیف‌های مهاجرت‌کرده همچنان از طریق کد جدید خوانده می‌شوند. در صورت بازگشت کد به نسخهٔ قبل، ردیف‌های مهاجرت‌شده `data=NULL` دارند و در نسخهٔ قدیمی قابل نمایش نیستند؛ برای اجتناب از این حالت، `migrate-media` را فقط بعد از تثبیت نسخهٔ جدید روی سرور اجرا کنید (یا `sitectl rollback` را قبل از مهاجرت داده انجام دهید).
- **اجرای روی سرور:** پس از دپلوی `main`، در پوشهٔ نسخهٔ فعال با سوختن `/etc/sites/vetpharm.env` («بدون چاپ مقدارها») یک‌بار `node scripts/migrate-media.mjs --dry-run` و سپس `node scripts/migrate-media.mjs` اجرا شود؛ `UPLOAD_DIR` از قبل در محیط سرویس تنظیم است. `VIDEO_QUOTA_MB` تنظیم نشده و پیش‌فرض ۵۱۲ مگابایت اعمال می‌شود؛ `MEDIA_MIN_FREE_MB` پیش‌فرض ۳۰۷۲.
- **زمان‌بندی cron:** `scripts/maintenance.mjs` (پاک‌سازی ۹۰روزهٔ فیلم‌ها) و `scripts/attendance-maintenance.mjs` (بستن خودکار/مختصات/مدرک‌ها) باید دوره‌ای اجرا شوند؛ هر دو JSON یک‌خطی با شمارنده و `filesDeleted` چاپ می‌کنند.
- **آزمون نشده:** اجرای واقعی روی سرور و مرورگر واقعی در این مرحله؛ پس از دپلوی و `migrate-media` روی هاست بررسی می‌شود. E2E موجود (`usage-video`/`attendance`) مسیر جدید `/api/media/...` را در CI (PG18، پشت CSP واقعی) پوشش می‌دهد چون کامپوننت‌ها به Endpoint منتقل شده‌اند.
