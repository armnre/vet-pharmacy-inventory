# استقرار روی سرور مشترک با sitectl

این سند استقرار واقعی سامانهٔ انبار دارویی روی سرور مشترک (میزبان‌شده با `sitectl`) را توضیح می‌دهد: ساختار پوشه‌ها، دستورهای روزمره، دپلوی، بررسی سلامت و بازگشت (rollback). هیچ راز، رمز یا کلیدی در این سند نیست؛ رازها فقط در `/etc/sites/vetpharm.env` روی خود سرور (فقط root، ‏`chmod 600`) نگهداری می‌شوند.

## ۱. مشخصات سایت روی سرور

| مورد | مقدار |
|---|---|
| نام سایت در sitectl | `vetpharm` (از سایر سایت‌های سرور جدا است) |
| دامنه | `inventory.paramistech.ir` (پشت CDN ابرآروان) |
| سرویس systemd | `site-vetpharm.service` |
| پورت داخلی | `3104` |
| مسیر سایت | `/srv/sites/vetpharm/` |
| مخزن روی سرور | `/srv/sites/vetpharm/repo/` (origin: `https://github.com/armnre/vet-pharmacy-inventory.git`) |
| نسخه‌های ساخته‌شده | `/srv/sites/vetpharm/releases/<تاریخ-ساعت>/` (نسخهٔ فعال از طریق لینک `/srv/sites/vetpharm/current`) |
| کش build | `/srv/sites/vetpharm/.build-cache/` |
| دادهٔ مشترک (آپلودها) | `/srv/sites/vetpharm/shared/uploads/` (`UPLOAD_DIR`) |
| فایل محیط (رازها) | `/etc/sites/vetpharm.env` — فقط root؛ هرگز چاپ یا در ریپو کپی نشود |
| پیکربندی nginx سایت | `/etc/nginx/sites-available/vetpharm.conf` (توسط `deploy/shared-server/nginx.sh` ساخته/به‌روز می‌شود) |
| پشتیبان‌ها | `/var/backups/sites/vetpharm/` (dump دیتابیس + `uploads.tgz`) |
| لاگ دپلوی | `/var/log/sites/vetpharm.deploy.log` |
| لاگ سرویس | `journalctl -u site-vetpharm` |
| ابزار مدیریت | `/usr/local/bin/sitectl` (فقط root) |
| Node روی سرور | نسخهٔ ۲۲ (v22.24.0) |

**سایت‌های دیگر روی همین سرور** (مالکیت و پیکربندی آن‌ها جدا است و هرگز نباید دست بخورد): `lasolution`، `paramis-lms`، `paramistech`، `pinum`، `zibatime`، `zibatime-src`. هیچ دستور `sitectl ... all` اجرا نکنید و فقط نام `vetpharm` را به کار ببرید. اسکریپت `nginx.sh` خودش پیش و پس از تغییر، کد HTTP همهٔ سایت‌های دیگر را مقایسه می‌کند و در صورت تغییر، خودکار به پیکربندی قبلی برمی‌گردد.

## ۲. نکتهٔ مهم `SITE_BRANCH`

در فایل `/etc/sites/vetpharm.env` مقدار `SITE_BRANCH` روی شاخهٔ قدیمی `feature/stage0-shared-deploy` مانده بود که دیگر روی GitHub وجود ندارد. بنابراین `sitectl deploy vetpharm` بدون تعیین ref تلاش می‌کند همان شاخه را checkout کند.

- **دپلوی درست:** همیشه ref را صریح بدهید: `sitectl deploy vetpharm origin/main` (یا یک commit مشخص: `sitectl deploy vetpharm <sha>`).
- **اصلاح دائمی (انجام شد در ۱۴۰۵/۱۰/۱۱):** مقدار `SITE_BRANCH` در `/etc/sites/vetpharm.env` به `main` تغییر داده شد (با نسخهٔ پشتیبان `vetpharm.env.bak-*` در همان مسیر). پس از آن `sitectl update vetpharm` هم `origin/main` را دنبال می‌کند.
- **auto-update فعال نیست:** برای `vetpharm` تایمر `site-vetpharm-update.timer` تعریف نشده است؛ هر به‌روزرسانی دستی با `sitectl deploy` انجام می‌شود.

## ۳. دپلوی (چه اتفاقی می‌افتد)

```bash
sudo sitectl deploy vetpharm origin/main
```

ترتیب کارهای `cmd_deploy` در sitectl:

1. `git fetch origin` در `/srv/sites/vetpharm/repo` و `git checkout -f <ref>` و نوشتن commit کوتاه در `REVISION`.
2. ساخت نسخهٔ جدید در `/srv/sites/vetpharm/releases/<تاریخ-ساعت>/` با `deploy/native/build.sh` (روی سرور، با `BUILD_CACHE`): کپی تمیز `apps/app` بدون `node_modules`/`dist`/`e2e`، `npm ci`، `npm run build:node` (با `BUILD_COMMIT` گرفته‌شده از مخزن روی سرور)، `npm prune --omit=dev`. **سایت زنده تا پایان ساخت دست‌نخورده است**؛ اگر build شکست بخورد نسخهٔ نیمه‌کاره پاک می‌شود و سایت زنده می‌ماند.
3. `chown` به کاربر سرویس `site-vetpharm`.
4. **پشتیبان ایمنی خودکار** پیش از مهاجرت (`sitectl backup vetpharm predeploy` → `/var/backups/sites/vetpharm/<ts>-predeploy.dump` و `.uploads.tgz`).
5. اجرای `deploy/native/migrate.sh` روی نسخهٔ جدید (`node scripts/migrate.mjs`): فقط فایل‌های `db/migrations/*.sql` که در جدول `schema_migrations` نیستند، به ترتیب شماره، اعمال و ثبت می‌شوند. اگر مهاجرت شکست بخورد، نسخهٔ جدید حذف می‌شود و **سایت زنده دست‌نخورده می‌ماند**.
6. جابه‌جایی اتمیک لینک `current` به نسخهٔ جدید و `systemctl restart site-vetpharm`.
7. بررسی سلامت تا ۳۰ ثانیه (`GET http://127.0.0.1:3104/api/health` با `status=ok` و `db=ok`). اگر سالم نبود، **بازگشت خودکار** به نسخهٔ قبلی و ری‌استارت.
8. نگهداری ۵ نسخهٔ آخر (`KEEP_RELEASES=5`).

نکته: migrate.sh از `pg` داخل `node_modules` خود نسخهٔ ساخته‌شده استفاده می‌کند، پس به نصب جدا نیاز ندارد. نسخهٔ مستقر در `/api/health` (کلید `commit`، ۱۲ کاراکتر اول SHA) گزارش می‌شود.

## ۴. بررسی پس از دپلوی

روی سرور (فقط‌خواندنی):

```bash
sudo sitectl status vetpharm
curl -sS http://127.0.0.1:3104/api/health
sudo sitectl releases vetpharm
sudo sitectl logs vetpharm 80
bash /srv/sites/vetpharm/repo/deploy/shared-server/verify.sh --domain inventory.paramistech.ir
```

`verify.sh` فقط GET می‌فرستد و چیزی تغییر نمی‌دهد: سلامت `/api/health`، برابری نسخهٔ در حال اجرا با آخرین `main` (یا `--expected <commit>`)، هدرهای امنیتی و CSP (از جمله `'wasm-unsafe-eval'`، `connect-src 'self'`، `frame-ancestors 'none'`)، MIME فایل wasm، نبود نشانی بیرونی در JS/HTML (میزبان‌های بی‌اثر مثل `seroval.pages.dev` نادیده گرفته می‌شوند) و پاسخ صفحهٔ اصلی را بررسی می‌کند (خروجی ۰ = سالم، ۱ = خراب). با `--local` به `127.0.0.1:443` با SNI دامنه وصل می‌شود (برای وقتی CDN کش دارد). کرال کامل باندل چند دقیقه طول می‌کشد.

بررسی سریع دیتابیس (بدون چاپ رازها):

```bash
sudo -s -c '. /etc/sites/vetpharm.env; psql "$DATABASE_URL" -Atc "select name from schema_migrations order by name desc limit 5;"'
```

## ۵. بازگشت (Rollback)

- **بازگشت کد به نسخهٔ قبلی:** `sudo sitectl rollback vetpharm` (نسخهٔ قبلی را فعال و ری‌استارت می‌کند و سلامت را می‌سنجد)، یا `sudo sitectl rollback vetpharm <نام-پوشه-ریلیز>`. فهرست نسخه‌ها: `sudo sitectl releases vetpharm`.
- مهاجرت‌های افزوده‌شده در این نسخه‌بندی همگی افزایشی‌اند (فقط ستون/جدول/ایندکس جدید؛ بدون حذف رکورد یا ستون): `021_attendance.sql`، `022_attendance_geo_proof_qr.sql`، `023_packages_created_at.sql`، `024_media_disk_storage.sql`. بنابراین بازگشت کد به نسخهٔ قبل نیازی به بازگردانی دیتابیس ندارد و کد قدیمی با اسکیمای جدید کار می‌کند؛ **تنها استثنا:** اگر `scripts/migrate-media.mjs` اجرا شده باشد، ردیف‌های مهاجرت‌شده `data=NULL` دارند و در کد قبل از D5 قابل نمایش نیستند؛ در صورت نیاز به بازگشت به نسخهٔ قبل از D5، ابتدا `sitectl rollback vetpharm` را انجام دهید (فایل‌های دیسک حذف نمی‌شوند) و سپس در صورت لزوم از پشتیبان `predeploy` بازگردانی کنید.
- **بازگردانی دیتابیس (فقط در صورت خرابی داده):** `sudo sitectl restore vetpharm /var/backups/sites/vetpharm/<file>.dump` — ابتدا خودش یک پشتیبان `prerestore` می‌گیرد، سرویس را متوقف، دیتابیس را بازمی‌گرداند و سرویس را روشن می‌کند.
- **بازگشت پیکربندی nginx:** `nginx.sh` پیش از هر تغییر از کل `/etc/nginx` پشتیبان می‌گیرد (`/root/nginx-backup-<ts>`) و در صورت خطای `nginx -t` یا تغییر وضعیت سایت‌های دیگر خودکار همان را برمی‌گرداند؛ بازگشت دستی: `rm -rf /etc/nginx && cp -a /root/nginx-backup-<ts> /etc/nginx && nginx -t && systemctl reload nginx`.

## ۶. پشتیبان‌گیری

- روزانه (زمان‌بندی خودکار سرور، ساعت ۳:۳۰): `sitectl backup vetpharm` → `/var/backups/sites/vetpharm/<ts>-daily.dump` و `.uploads.tgz`؛ جمعه‌ها نسخهٔ `weekly`؛ ۱۴ روزانه، ۸ هفتگی و ۱۰ `predeploy` نگه داشته می‌شود.
- پشتیبان دستی: `sudo sitectl backup vetpharm manual`.
- پیش از هر دپلوی، sitectl خودش `predeploy` می‌گیرد.

## ۷. پیکربندی محیط (`/etc/sites/vetpharm.env`)

کلیدهای موجود (فقط نام؛ مقدارها راز هستند و در این سند نیستند): `SITE_NAME`، `SITE_DOMAIN`، `SITE_REPO`، `SITE_BRANCH`، `NODE_ENV`، `PORT`، `DATABASE_URL`، `SESSION_SECRET`، `COOKIE_SECURE`، `UPLOAD_DIR`، `QR_SECRET`، `QR_REQUIRE_SIGNED`، `SMS_PROVIDER`، `TRUSTED_PROXY_CIDRS`، `TRUSTED_PROXY_HEADER`، `TILE_URL`، `ADMIN_PHONE`، `ADMIN_USERNAME`، `ADMIN_PASSWORD`، `SEED_DEMO`؛ کلیدهای اختیاری D5/حضور: `PUBLIC_BASE_URL` (آدرس پایهٔ عمومی برای QR پوسترها، مثلاً `https://inventory.paramistech.ir`)، `VIDEO_QUOTA_MB` (سهمیهٔ دیسک ویدئوها به مگابایت؛ پیش‌فرض ۵۱۲)، `MEDIA_MIN_FREE_MB` (حداقل فضای آزاد دیسک به مگابایت؛ پیش‌فرض ۳۰۷۲).

مقادیر غیرحساس فعلی: `NODE_ENV=production`، `PORT=3104`، `UPLOAD_DIR=/srv/sites/vetpharm/shared/uploads`، `PUBLIC_BASE_URL=https://inventory.paramistech.ir`، `SMS_PROVIDER=demo`، `SEED_DEMO=false`؛ `VIDEO_QUOTA_MB` و `MEDIA_MIN_FREE_MB` تنظیم نشده‌اند و پیش‌فرض‌های کد (۵۱۲ و ۳۰۷۲) اعمال می‌شوند.

**پس از دپلوی D5 (یک‌بار):** انتقال ردیف‌های قدیمی base64 به دیسک — در پوشهٔ نسخهٔ فعال، با env سرور (بدون چاپ مقدارها):

```bash
sudo -s -c 'cd /srv/sites/vetpharm/current/api && set -a && . /etc/sites/vetpharm.env && set +a && node scripts/migrate-media.mjs --dry-run && node scripts/migrate-media.mjs'
```

خروجی یک خط JSON با `proofs`/`videos` (`migrated`, `bytes`, `failed`) و `remaining` است؛ کد خروج ۱ یعنی دست‌کم یک ردیف خطا داده و دست‌نخورده مانده (اجرای دوباره آن را امتحان می‌کند). اجرای دوبارهٔ موفق ۰ ردیف مهاجرت می‌دهد. cron پیشنهادی نگهداری (خرید سرور زمان‌بندی cron را تعیین کند): `scripts/maintenance.mjs` (پاک‌سازی فیلم‌های قدیمی‌تر از `videoKeepDays` و نشست‌های منقضی) و `scripts/attendance-maintenance.mjs` (بستن خودکار، پاک‌سازی مختصات و مدرک‌های قدیمی با حذف فایل دیسک).

- تغییر env بدون دپلوی: ویرایش `/etc/sites/vetpharm.env` و `sudo sitectl restart vetpharm`.
- `SEED_DEMO=false` است؛ `deploy/native/seed.sh` فقط در نصب اولیهٔ مدیر را می‌سازد و روی نصب موجود کاری نمی‌کند.
- **هرگز** `scripts/reset-db.mjs` یا `db:seed --demo` روی این دیتابیس اجرا نشود؛ آن اسکریپت‌ها فقط برای محیط تست محلی‌اند.

## ۸. عیب‌یابی

| نشانه | بررسی |
|---|---|
| سایت بالا نمی‌آید | `sudo sitectl status vetpharm`، `journalctl -u site-vetpharm -n 100 --no-pager`، `/var/log/sites/vetpharm.deploy.log` |
| دپلوی شکست خورد | خروجی `sudo sitectl deploy vetpharm origin/main`؛ سایت زنده دست‌نخورده است؛ در صورت نیاز `sudo sitectl rollback vetpharm` |
| سلامت خراب است | `curl -sS http://127.0.0.1:3104/api/health` (کلیدهای `status`، `db`، `commit`)؛ اتصال دیتابیس را از env بررسی کنید (بدون چاپ مقدار) |
| فضای دیسک | `df -h /srv` (پیش‌نیازها/بکاپ‌ها) |
| ۵۰۲ از CDN | `bash deploy/shared-server/verify.sh --domain inventory.paramistech.ir --local` تا سرویس محلی و nginx جدا بررسی شوند |
| build روی سرور کند/کم‌حافظه | `free -m`؛ کش build در `/srv/sites/vetpharm/.build-cache/` نگه داشته می‌شود |
| اسکنر QR در مرورگر خطای WebAssembly می‌دهد | CSP باید `'wasm-unsafe-eval'` داشته باشد: `bash /srv/sites/vetpharm/repo/deploy/shared-server/nginx.sh install --port 3104 --domain inventory.paramistech.ir` و سپس `verify.sh` |

## ۹. نصب اولیهٔ سرور (مرجع، فقط برای بازسازی)

این مراحل برای سرور خالی لازم است و روی نصب فعلی تکرار نمی‌شود:

1. `sudo bash deploy/shared-server/preflight.sh` (بررسی پیش‌نیازها)
2. `sudo bash deploy/shared-server/nginx.sh install --port 3104 --domain inventory.paramistech.ir` (نصب فقط vhost همین سایت؛ با پشتیبان، `nginx -t`، reload و بررسی سلامت/سایت‌های دیگر)
3. ساخت/ثبت سایت با `sitectl` (سایت `vetpharm` با دامنه و پورت 3104 و env).
4. `sudo sitectl deploy vetpharm origin/main` و سپس `bash deploy/shared-server/verify.sh --domain inventory.paramistech.ir --local`.

## ۱۰. تاریخ‌های استقرار روی این سرور

| تاریخ | commit | مهاجرت‌های اعمال‌شده | نتیجه |
|---|---|---|---|
| ۱۴۰۵/۱۰/۰۸ (۲۰۲۶-۱۲-۲۹) | `d8c9d64` (PR #27) | تا `020_multi_open_boxes.sql` | سالم |
| ۱۴۰۵/۱۰/۱۱ (۲۰۲۷-۰۱-۰۱) | `2963546` (PR #28 حضور و غیاب + PR #29 CI + PR #30 دروازهٔ کیفیت UX) | `021`، `022`، `023` | `healthy ✔`؛ پشتیبان `predeploy` ‏(۱٫۷M) |
| ۱۴۰۵/۱۰/۱۱ (۲۰۲۷-۰۱-۰۱) | `c85756a` (PR #31 اصلاح `BUILD_COMMIT` + هم‌راستایی `verify.sh`/nginx) | به‌روز (بدون مهاجرت جدید) | `healthy ✔`؛ CSP تولید با `'wasm-unsafe-eval'` هم‌راستا شد؛ سایت‌های دیگر بدون تغییر |
| ۱۴۰۵/۱۰/۱۱ (۲۰۲۷-۰۱-۰۱) | `f58d460` (PR #33: فعال‌سازی حضور و غیاب در تولید + `PUBLIC_BASE_URL`) | به‌روز (بدون مهاجرت جدید) | `healthy ✔` (ریلیز `20270101-072759`)؛ `Settings.attendanceEnabled=true` با ثبت `AuditLog`؛ `PUBLIC_BASE_URL` در env سرویس؛ `verify.sh` همه سالم (خروج ۰) |

### گزارش استقرار ۱۴۰۵/۱۰/۱۱ (خلاصه)

- `sitectl deploy vetpharm origin/main` روی `2963546`: ساخت موفق، پشتیبان `20270101-054917-predeploy`، اعمال `021_attendance.sql`، `022_attendance_geo_proof_qr.sql`، `023_packages_created_at.sql` (گزارش migrate: «3 migration(s) applied»)، سرویس سالم.
- نخستین اجرای `verify.sh` سه مورد خراب نشان داد: `commit=unknown` (رفع در PR #31: `BUILD_COMMIT` از مخزن به build پاس داده می‌شود)، نبود `'wasm-unsafe-eval'` در vhost قدیمی (رفع با اجرای مجدد `nginx.sh install` — فقط vhost `vetpharm`؛ `other sites unchanged` و `vetpharm health via nginx: 200`)، و `https://seroval.pages.dev` که رشتهٔ متنی پیام خطای کتابخانه است و به فهرست میزبان‌های بی‌اثر `verify.sh` اضافه شد (هم‌راستا با `tests/unit/csp.test.ts`).
- `sitectl deploy vetpharm origin/main` روی `c85756a`: ساخت موفق، پشتیبان `20270101-061101-predeploy`، migrate «database is up to date»، سرویس سالم؛ `/api/health` مقدار `commit: c85756a3a252` را گزارش می‌کند.
- اجرای نهایی `verify.sh --expected c85756a3a252` روی دامنه: «نتیجهٔ نهایی: سالم — همهٔ بررسی‌ها درست بود» (خروج ۰): نسخهٔ مستقر برابر main، CSP دارای `'wasm-unsafe-eval'` و `connect-src 'self'` و `frame-ancestors 'none'`، ۱۲۵ فایل JS کرال شد و نشانی بیرونی قابل‌دسترسی یافت نشد، wasm با `Content-Type: application/wasm` (۹۳۹٬۱۹۴ بایت) سرو شد.
- بررسی‌های دودی روی دامنه پس از استقرار: `/login` → ۲۰۰ با عنوان «ورود · انبار دارویی»، `/api/v1/health` → `ok` با `commit` درست، `/sw.js` با `Cache-Control: no-cache` و `Service-Worker-Allowed: /`، `/manifest.webmanifest` → ۲۰۰، جدول `schema_migrations` تا `023_packages_created_at.sql`، `site-vetpharm` فعال و بدون هشدار در journal، دیسک ۱۶G آزاد از ۴۸G.
