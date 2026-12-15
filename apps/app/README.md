# انبار دارویی دامپزشکی (Vet Pharmacy Inventory)

سامانه‌ی ردیابی موجودی دارو و واکسن دامپزشکی در سطح **هر بسته**: ورود کالا با برچسب QR،
مصرف داخلی (با ثبت مقصد مصرف)، معدوم‌سازی، ارسال جعبه‌ای بین انبار و شعبه‌ها، دریافت، فراخوان بچ،
انبارگردانی، گزارش‌ها و خروجی Excel. رابط فارسی، راست‌به‌چپ و موبایل‌محور، قابل نصب به‌صورت PWA.

## دو روش اجرا

| | پلتفرم Zite | سرور مستقل (Ubuntu) |
|---|---|---|
| build | `vite.config.ts` (پلاگین Zite / Cloudflare Workers) | `vite.config.node.ts` (سرور Node) |
| پایگاه‌داده | Zite Database (`zitejs/db`) | PostgreSQL 16 از طریق آداپتور `standalone/platform/db` |
| دستور | توسط پلتفرم | `npm run build:node && npm start` |

کد برنامه (`src/`) برای هر دو یکسان است. در build مستقل، `zitejs/db` و `zitejs/start` به لایه‌ی
`standalone/platform/` نگاشت می‌شوند که همان رابط (`findAll/findOne/create/update/delete/bulkCreate/sql`) را
روی PostgreSQL پیاده می‌کند. جزئیات: [docs/DECISIONS.md](docs/DECISIONS.md).

## شروع سریع (توسعه‌ی محلی، حالت مستقل)

پیش‌نیاز: Node 22+ و PostgreSQL 16.

```bash
cp .env.example .env              # DATABASE_URL را تنظیم کنید
npm ci
set -a; . ./.env; set +a
npm run db:migrate
ADMIN_PHONE=09121111111 SEED_DEMO=true npm run db:seed
npm run build:node && npm start   # http://127.0.0.1:3000
```

در حالت `SMS_PROVIDER=demo` کد ورود روی صفحه نمایش داده می‌شود.
حساب‌های نمونه با `SEED_DEMO=true`: ‎09120000002‎ (انباردار) تا ‎09120000005‎ (ناظر).

## دپلوی روی سرور

راهنمای کامل از صفر: **[docs/DEPLOY.md](docs/DEPLOY.md)** — نصب با یک دستور (`deploy/install.sh`)،
بروزرسانی با rollback خودکار، پشتیبان‌گیری روزانه، HTTPS، و پشتیبانی از mirror برای سرورهای داخل ایران.

## دستورها

| دستور | کار |
|---|---|
| `npm run typecheck:node` | بررسی نوع‌ها برای build مستقل |
| `npm run lint` | ESLint |
| `npm test` | تست‌های واحد و API (تست‌های API با `DATABASE_URL` اجرا می‌شوند) |
| `npm run test:e2e` | Playwright (E2E و دسترس‌پذیری با axe) روی سرور در حال اجرا (`BASE_URL`) |
| `npm run build:node` / `npm start` | build و اجرای سرور Node |
| `npm run db:migrate` / `npm run db:seed` | مهاجرت‌ها و داده‌ی اولیه |

## ساختار پوشه‌ها

```
src/                 کد برنامه (مسیرها، کامپوننت‌ها، توابع سرور در src/lib/*.functions.ts)
standalone/platform/ لایه‌ی سازگاری برای اجرای مستقل (آداپتور PostgreSQL، توابع سرور، روتر)
server/              سرور HTTP نود (فایل‌های استاتیک + هندلر SSR) و manifest
db/migrations/       مهاجرت‌های SQL (فقط افزایشی)
scripts/             migrate، seed، همگام‌سازی کامپوننت‌ها
vendor/components/   کپی کامپوننت‌های UI مشترک (برای build مستقل)
deploy/              اسکریپت‌ها و پیکربندی سرور (install/update/backup/restore، nginx، systemd، docker)
tests/unit, tests/api, e2e/   تست‌ها
docs/                ممیزی، تصمیم‌ها، تغییرات، راهنمای دپلوی
.github/workflows/   CI و استقرار خودکار اختیاری
```

## امنیت

- نشست‌ها و کدهای OTP فقط به‌صورت هش ذخیره می‌شوند؛ محدودیت نرخ درخواست و تعداد تلاش.
- دسترسی پیش‌فرض-ممنوع بر اساس نقش و محل.
- برچسب‌های QR با HMAC امضا می‌شوند (`QR_SECRET`)؛ برچسب جعلی یا شماره‌ی دست‌کاری‌شده رد می‌شود.
- تغییر وضعیت بسته‌ها روی PostgreSQL به‌صورت اتمیک (compare-and-set) انجام می‌شود.
- هیچ راز واقعی در ریپو نیست؛ مقادیر واقعی فقط در `/etc/vet-pharmacy/env` روی سرور.

## مستندات

- [docs/AUDIT.md](docs/AUDIT.md): فهرست مشکلات B1 تا B15 و وضعیت هرکدام
- [docs/DECISIONS.md](docs/DECISIONS.md): تصمیم‌های فنی
- [docs/CHANGELOG.md](docs/CHANGELOG.md): تغییرات نسخه‌ها
- [docs/DEPLOY.md](docs/DEPLOY.md): دپلوی و نگهداری
