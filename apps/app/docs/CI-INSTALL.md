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
11. فقط روی PostgreSQL 18: `npx playwright install --with-deps chromium`، اجرای `PORT=3100 node server/index.mjs` و پراکسی CSP (`UPSTREAM=http://127.0.0.1:3100 PORT=3000 node e2e/support/csp-proxy.mjs`) و سپس `npx playwright test` (موبایل + دسکتاپ پشت CSP واقعی).
    - سرور روی 3100 و پراکسی روی 3000 بالا می‌آید؛ `BASE_URL` پیش‌فرض Playwright همان `http://127.0.0.1:3000` است.

در صورت شکست E2E، گزارش Playwright به‌صورت artifact با نام `playwright-report-pg<نسخه>` آپلود می‌شود.

## اگر فایل workflow در مخزن اعمال نشد (توکن بدون دسترسی `workflow`)

برخی توکن‌ها اجازهٔ تغییر فایل‌های `.github/workflows/*` را ندارند. در آن صورت از سایت GitHub:

1. `Settings → Actions → New workflow → set up a workflow yourself` (یا `Add file → Create new file`).
2. مسیر `.github/workflows/ci.yml` را بسازید و کل محتوای `apps/app/docs/ci.proposed.yml` را در آن قرار دهید.
3. `deploy.yml` را باز کنید و محتوای آن را با فایل `.github/workflows/deploy.yml` همین مخزن عوض کنید (یا حذفش کنید؛ چون `deploy.yml` قدیمی فقط با بودن سه secret دپلو می‌کرد و مسیرش به سرور `sitectl` نمی‌خورد).
4. `Commit changes`؛ اجرا از تب `Actions` دیده می‌شود.

## وضعیت تأیید (صادقانه)

- `typecheck:node`، `lint`، `migrate/seed`، `npm test` روی PostgreSQL 14 و 18، `build:node`، `csp.test.ts`، `maintenance.mjs` و E2E هر قابلیت پشت CSP در محیط محلی اجرا و سبز شده‌اند (خروجی‌ها در `docs/PROGRESS.md`).
- **خود GitHub Actions در این محیط اجرا نشد** (به runner دسترسی نبود). `shellcheck` هم در محیط محلی نصب نیست؛ اولین اجرای CI آن را بررسی می‌کند. E2E کاملِ همهٔ specها در یک اجرای واحد روی CI برای اولین بار اجرا می‌شود؛ محلی هر spec جداگانه (با ریست/seed تازه) تأیید شده است.
- اگر ران‌های CI خطای محیطی داد (مثلاً کمبود حافظه یا نصب Chromium)، گزارش artifact را ببینید؛ مراحل تست محلی دقیقاً همان دستورهای بالا هستند.
