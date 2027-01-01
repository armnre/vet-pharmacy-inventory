# نصب و نگهداری CI (GitHub Actions)

## وضعیت فعلی

فایل `.github/workflows/ci.yml` در همین مخزن **نصب شده** است و نسخهٔ یکسان آن برای مرجع در `apps/app/docs/ci.proposed.yml` نگه داشته می‌شود. هیچ secret یا تنظیم اضافه‌ای لازم نیست؛ فقط Actions باید در تنظیمات مخزن فعال باشد (`Settings → Actions → General → Allow all actions`).

- **جاب `workspace` قدیمی حذف شد:** آن جاب `npm run typecheck` (یعنی `zitejs check`) را اجرا می‌کرد که `zitejs` روی npm عرضه نشده و هرگز سبز نمی‌شد. اپلیکیشن مستقل (`standalone`) نسخهٔ پشتیبانی‌شده است و با `tsc -p tsconfig.standalone.json` بررسی می‌شود.
- **`deploy.yml` غیرفعال شد:** آن workflow فقط با `workflow_dispatch` دستی اجرا می‌شود و هیچ سروری را صدا نمی‌زند. دپلوی روی سرور اشتراکی فقط از خود سرور با `sitectl` انجام می‌شود؛ ببینید `docs/DEPLOY-SITECTL.md`.

## کاری که CI انجام می‌دهد (`test (PostgreSQL 14)` و `test (PostgreSQL 18)`)

روی `ubuntu-24.04` با `node 22` و سرویس `postgres:14` یا `postgres:18`:

1. کپی `apps/app/` به پوشهٔ مجاور (`../standalone-app`) تا `npm ci` روی lockfile خود اپ اجرا شود (همان کاری که `deploy/build.sh` روی سرور می‌کند).
2. `npm ci --no-audit --no-fund --ignore-scripts`
3. `npm run typecheck:node` (باید بدون خطا باشد)
4. `npm run lint`
5. `shellcheck -x deploy/*.sh scripts/*.sh`
6. `npm run db:migrate` و `ADMIN_PHONE=09121111111 SEED_DEMO=true npm run db:seed`
7. `npm test` (واحد + API)
8. `npm run build:node`
9. `npx vitest run --config vitest.config.mts tests/unit/csp.test.ts` روی `dist/` (بدون URL خارجی، wasm همراه)
10. `node scripts/maintenance.mjs` (اجرای خشک)
11. فقط روی PostgreSQL 18 (E2E):
    - `npx playwright install --with-deps chromium`
    - دیتابیس پیش از E2E تازه می‌شود: `CONFIRM_DB_RESET=yes node scripts/reset-db.mjs` (اسکریپت فقط روی `localhost` و با این متغیر اجرا می‌شود؛ در تولید هرگز اجرا نکنید)، سپس `npm run db:migrate` و `ADMIN_PHONE=09121111111 SEED_DEMO=true npm run db:seed`. علت: تست‌های واحد/API ردیف‌هایی (محل مرکزی اضافه با نام `sec…-wh`، کاربر، بسته) جا می‌گذارند و seed انبار مرکزی را بر اساس نام پیدا می‌کند؛ روی دیتابیس آلوده E2E به‌جای «انبار مرکزی» آن محل آزمایشی را برمی‌داشت.
    - سرور با `NODE_ENV=production`، `PORT=3100`، `QR_SECRET` ۳۸ کاراکتریِ غیر‌محرمانه (`ci-only-not-a-secret-0123456789abcdef`، تا بررسی محیط تولید هم اجرا شود) و `SMS_PROVIDER=demo` اجرا می‌شود؛ پراکسی CSP با `UPSTREAM=http://127.0.0.1:3100 PORT=3000 node e2e/support/csp-proxy.mjs`.
    - `npx playwright test` با `BASE_URL=http://127.0.0.1:3000` (موبایل + دسکتاپ پشت CSP واقعی).

در صورت شکست E2E، گزارش HTML (پوشهٔ `playwright-report`، در CI با reporter `html` ساخته می‌شود) به‌صورت artifact با نام `playwright-report-pg<نسخه>` آپلود می‌شود.

## اگر فایل workflow در مخزن اعمال نشد (توکن بدون دسترسی `workflow`)

برخی توکن‌ها اجازهٔ تغییر فایل‌های `.github/workflows/*` را ندارند. در آن صورت از سایت GitHub:

1. `Settings → Actions → New workflow → set up a workflow yourself` (یا `Add file → Create new file`).
2. مسیر `.github/workflows/ci.yml` را بسازید و کل محتوای `apps/app/docs/ci.proposed.yml` را در آن قرار دهید.
3. `deploy.yml` را باز کنید و محتوای آن را با فایل `.github/workflows/deploy.yml` همین مخزن عوض کنید (یا حذفش کنید؛ چون `deploy.yml` قدیمی فقط با بودن سه secret دپلو می‌کرد و مسیرش به سرور `sitectl` نمی‌خورد).
4. `Commit changes`؛ اجرا از تب `Actions` دیده می‌شود.

## وضعیت تأیید (صادقانه)

- GitHub Actions پس از نصب واقعاً اجرا شد (جاب‌های PostgreSQL 14 و 18). خروجی‌ها در `docs/PROGRESS.md` ثبت شده‌اند: `typecheck:node`، `lint`، `shellcheck`، مهاجرت‌ها + seed، `npm test` (۲۶۵ تست)، `build:node`، `csp.test.ts` روی `dist/` و `maintenance.mjs` سبز شدند.
- اولین ران‌های E2E روی CI شکست داشتند و علت‌ها رفع شد: (۱) fallback پورت در `e2e/attendance.spec.ts` روی `3005` بود در حالی که پراکسی CI روی `3000` است؛ (۲) دیتابیس مشترک با تست‌های API آلوده بود و E2E به‌جای «انبار مرکزی» محل آزمایشیِ تست امنیت را برمی‌داشت (اکنون قبل از E2E دیتابیس ریست و دوباره migrate+seed می‌شود)؛ (۳) تست تنظیمات حضور و غیاب روی retry غیرتکرارپذیر بود (حالا اگر سوییچ از قبل روشن باشد دوباره خاموش نمی‌شود)؛ (۴) گزارش HTML برای artifact ساخته می‌شد نه reporter پیش‌فرض `dot`.
- محلی کل مجموعهٔ E2E در یک ران روی PostgreSQL 18 و پشت پراکسی CSP اجرا شد: ۱۰۲ موفق، ۱ شکست گذرا (`نقش غیرفعال شد` در `role-builder.spec.ts` که با مهلت ۱۵ ثانیه مقاوم شد و به‌تنهایی سبز است)، ۱۵ رد‌شده (مخصوص دسکتاپ/موبایل). اجرای سبز کامل روی CI پس از این اصلاحات باید در تب Actions همین مخزن دیده شود.
