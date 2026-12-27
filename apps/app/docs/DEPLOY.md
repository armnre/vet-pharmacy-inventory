# راهنمای دپلوی روی سرور Ubuntu

> **وضعیت آزمون:** این راهنما و اسکریپت‌های `deploy/` **روی سرور واقعی Ubuntu تست نشده‌اند.**
> آنچه در محیط توسعه واقعاً اجرا و تأیید شد:
> نصب تمیز وابستگی‌ها (`npm ci`)، build سرور Node، اجرای مهاجرت‌ها و seed روی PostgreSQL،
> بالا آمدن سرور، `GET /api/v1/health`، تست‌های واحد/API/E2E/دسترس‌پذیری،
> و اسکریپت‌های `backup.sh` و `test-restore.sh` (پشتیبان، چرخش ۱۴تایی، بازیابی در پایگاه آزمایشی).
> و `scripts/import-selfhost.mjs` (انتقال داده از نصب قدیمی `selfhost/`).
> اجرا نشده‌اند: `install.sh` و `update.sh` به‌طور کامل (systemd، Nginx، certbot و ufw)، و Docker/docker-compose.
> همه‌ی اسکریپت‌ها از `shellcheck` بدون خطا رد می‌شوند.

## پیش‌نیازها

- سرور Ubuntu 22.04 یا 24.04 با دسترسی root و حداقل ۲ گیگ RAM (برای build).
- یک دامنه یا زیردامنه (مثلاً `inv.example.ir`) که رکورد A آن به IP سرور اشاره کند.
- **HTTPS الزامی است.** دوربین (اسکن QR) و PWA/سرویس‌ورکر روی http کار نمی‌کنند.

## ۱. دامنه

در پنل DNS یک رکورد `A` برای دامنه به IP سرور بسازید و صبر کنید تا منتشر شود:

```bash
dig +short inv.example.ir   # باید IP سرور را نشان دهد
```

## ۲. نصب

```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/armnre/vet-pharmacy-inventory.git /tmp/vp
sudo bash /tmp/vp/apps/app/deploy/install.sh \
  --domain inv.example.ir \
  --email admin@example.ir \
  --admin-phone 09121234567 \
  --admin-name "نام مدیر"
```

این اسکریپت انجام می‌دهد:

| مرحله | جزئیات |
|---|---|
| بسته‌ها | Node.js 22 LTS، PostgreSQL 16 (از مخزن PGDG روی 22.04)، Nginx، certbot، ufw |
| کاربر | کاربر سیستمی `vetpharm`؛ کد گیت در `/opt/vet-pharmacy/src`، نسخه‌ی ساخته‌شده و در حال اجرا در `/opt/vet-pharmacy/app` |
| پایگاه‌داده | نقش و پایگاه `vetpharm` با رمز تصادفی |
| تنظیمات | `/etc/vet-pharmacy/env` (مجوز 640) با `DATABASE_URL` و `QR_SECRET` تولیدشده |
| build | `npm ci` + `npm run build:node` |
| مهاجرت + مدیر اول | `scripts/migrate.mjs` و `scripts/seed.mjs` |
| سرویس | `vet-pharmacy.service` (systemd، restart خودکار، لاگ در journald) |
| Nginx | reverse proxy، gzip (و brotli روی 24.04)، هدرهای امنیتی، کش دارایی‌ها، پشتیبانی سرویس‌ورکر |
| TLS | گواهی Let's Encrypt با `certbot --nginx --redirect` |
| دیوار آتش | فقط SSH و 80/443 |
| پشتیبان | cron روزانه ساعت ۰۳:۱۵، نگهداری ۱۴ نسخه |

اجرای دوباره‌ی `install.sh` امن است: پایگاه‌داده، رازها و کد موجود حفظ می‌شوند.

### سرور در ایران (mirror)

```bash
sudo NPM_REGISTRY=https://<npm-mirror>/ NODE_MIRROR=https://<node-mirror>/ \
  bash /tmp/vp/apps/app/deploy/install.sh --domain ... --npm-registry https://<npm-mirror>/ --node-mirror https://<node-mirror>
```

- `NPM_REGISTRY` در `/etc/vet-pharmacy/env` ذخیره می‌شود و `update.sh` هم از آن استفاده می‌کند.
- `NODE_MIRROR` باید ساختار `https://nodejs.org/dist` را داشته باشد (`index.json` و `vX/node-vX-linux-x64.tar.xz`).
- برنامه هیچ فونت یا اسکریپتی از CDN خارجی نمی‌گیرد: فونت وزیرمتن در build بسته‌بندی می‌شود.
- اگر مخزن PGDG در دسترس نباشد، روی Ubuntu 24.04 نسخه‌ی ۱۶ از مخزن خود اوبونتو نصب می‌شود؛ روی 22.04 باید mirror مخزن PGDG را دستی در apt تنظیم کنید.

## ۳. بررسی

```bash
systemctl status vet-pharmacy
curl -s http://127.0.0.1:3000/api/v1/health     # {"status":"ok","db":"ok",...}
curl -sI https://inv.example.ir | head -1         # HTTP/2 200
journalctl -u vet-pharmacy -f                     # لاگ زنده
bash deploy/shared-server/verify.sh --domain inv.example.ir   # بررسی کامل فقط‌خواندنی: نسخه/CSP/wasm/نشانی بیرونی → «سالم» یا «خراب»
```

## ۴. TLS (اگر در نصب انجام نشد)

```bash
sudo certbot --nginx -d inv.example.ir --redirect
sudo certbot renew --dry-run    # تمدید خودکار با تایمر certbot انجام می‌شود
```

## ۵. پیامک

پیش‌فرض `SMS_PROVIDER=demo` است: کد ورود روی صفحه نمایش داده می‌شود. برای ارسال واقعی:

```bash
sudo nano /etc/vet-pharmacy/env
#   SMS_PROVIDER=kavenegar
#   KAVENEGAR_API_KEY=...
#   KAVENEGAR_TEMPLATE=verify
sudo systemctl restart vet-pharmacy
```

> **اتصال کاوه‌نگار تست نشده است** (کلید واقعی در دسترس نبود). پیش از استفاده‌ی عملیاتی، با یک شماره‌ی واقعی آزمایش کنید.
> قالب (template) پیامک باید در پنل کاوه‌نگار با یک توکن (`%token`) تعریف و تأیید شده باشد.

## ۶. ساخت مدیر اول (اگر در نصب ساخته نشد)

```bash
sudo nano /etc/vet-pharmacy/env          # ADMIN_PHONE=09xxxxxxxxx  (و در صورت نیاز ADMIN_USERNAME/ADMIN_PASSWORD)
sudo -u vetpharm bash -c 'set -a; . /etc/vet-pharmacy/env; set +a; cd /opt/vet-pharmacy/app && node scripts/seed.mjs'
```

ورود: صفحه‌ی `/login` با شماره‌ی موبایل، یا `/admin` با نام کاربری و رمز (اگر `ADMIN_PASSWORD` تنظیم شده باشد).
seed فقط چیزهای ناموجود را می‌سازد؛ اجرای دوباره چیزی را بازنویسی نمی‌کند.

## ۷. بروزرسانی

```bash
sudo bash /opt/vet-pharmacy/app/deploy/update.sh            # آخرین main
sudo bash /opt/vet-pharmacy/app/deploy/update.sh --ref v1.0.0
```

ترتیب: پشتیبان پیش از بروزرسانی ← دریافت کد ← `npm ci` و build در پوشه‌ی جدید (`app.new`) ← مهاجرت ← جابه‌جایی پوشه‌ها ← restart ← بررسی سلامت.
اگر build یا مهاجرت شکست بخورد، چیزی عوض نمی‌شود و نسخه‌ی در حال اجرا دست‌نخورده می‌ماند.
اگر بررسی سلامت شکست بخورد، **پوشه‌ی قبلی (`app.prev`) فوراً برگردانده و سرویس دوباره راه‌اندازی می‌شود** (بدون build دوباره)؛ نسخه‌ی خراب در `app.failed` برای بررسی می‌ماند.
مهاجرت‌های پایگاه‌داده خودکار برگردانده نمی‌شوند (همه‌ی مهاجرت‌ها فقط افزایشی‌اند)؛ اگر لازم شد، پشتیبان پیش از بروزرسانی را برگردانید:

```bash
sudo bash /opt/vet-pharmacy/app/deploy/restore.sh --latest-tag pre-update-<8 حرف اول commit قبلی>
```

### استقرار خودکار با GitHub Actions (اختیاری)

در تنظیمات ریپو این secrets را اضافه کنید: `DEPLOY_HOST`، `DEPLOY_USER`، `DEPLOY_SSH_KEY` (و در صورت نیاز `DEPLOY_PORT`).
کاربر SSH باید بتواند بدون رمز `sudo bash /opt/vet-pharmacy/app/deploy/update.sh` را اجرا کند، مثلاً با فایل `/etc/sudoers.d/vet-pharmacy-deploy`:

```
deploy ALL=(root) NOPASSWD: /usr/bin/bash /opt/vet-pharmacy/app/deploy/update.sh *
```

بدون این secrets، workflow استقرار بدون خطا رد می‌شود.

## ۸. پشتیبان‌گیری و بازیابی

- خودکار: هر روز ساعت ۰۳:۱۵ در `/var/backups/vet-pharmacy/`، ۱۴ نسخه‌ی آخر نگه داشته می‌شود. لاگ: `/var/log/vet-pharmacy-backup.log`.
- دستی: `sudo bash /opt/vet-pharmacy/app/deploy/backup.sh`
- **تست بازیابی** (بدون دست‌زدن به پایگاه اصلی): `sudo bash /opt/vet-pharmacy/app/deploy/test-restore.sh`
- بازیابی واقعی (سرویس موقتاً متوقف می‌شود و قبلش یک پشتیبان ایمنی گرفته می‌شود):
  `sudo bash /opt/vet-pharmacy/app/deploy/restore.sh --latest`
- پشتیبان‌ها را به جای دیگری هم کپی کنید (مثلاً `rsync` به سرور دوم)؛ پشتیبانِ روی همان دیسک در برابر خرابی دیسک کمکی نمی‌کند.

## ۹. انتقال از نصب قدیمی `selfhost/`

اگر قبلاً با `selfhost/deploy.sh` نصب کرده‌اید (کاربر `vetanbar`، پوشه‌ی `/opt/vet-anbar`)، آن نصب دست‌نخورده می‌ماند. نصب جدید پایگاه‌داده، کاربر، پوشه و سرویس جدا دارد. برای انتقال داده:

```bash
# ۱. نصب جدید را روی دامنه‌ی موقت یا همان سرور انجام دهید (بدون --admin-phone)
# ۲. انتقال داده (پایگاه قدیمی فقط خوانده می‌شود؛ جدول‌های جدید باید خالی باشند)
sudo -u vetpharm bash -c 'set -a; . /etc/vet-pharmacy/env; set +a; cd /opt/vet-pharmacy/app && \
  OLD_DATABASE_URL="postgres://vetanbar:<رمز>@127.0.0.1:5432/vetanbar" node scripts/import-selfhost.mjs'
# ۳. بعد از اطمینان، سایت nginx قدیمی را غیرفعال و دامنه را به نصب جدید بدهید
```

رمز پایگاه قدیمی در `/opt/vet-anbar/.env` (یا فایل env همان نصب) است. شماره‌های سریال بسته‌ها و جعبه‌ها حفظ می‌شوند و شمارنده‌ها از بزرگ‌ترین مقدار ادامه می‌دهند.
برچسب‌های QR قدیمی (بدون امضا) همچنان خوانده می‌شوند، مگر `QR_REQUIRE_SIGNED=true` شود.

## ۱۰. جایگزین: Docker

```bash
cd apps/app
cp deploy/env.production.example deploy/docker/.env    # POSTGRES_PASSWORD و QR_SECRET را تنظیم کنید
docker compose -f deploy/docker/docker-compose.yml up -d --build
```

برنامه فقط روی `127.0.0.1:3000` گوش می‌دهد؛ Nginx (پیکربندی `deploy/nginx`) و certbot را جلوی آن بگذارید.
برای mirror: `DOCKER_REGISTRY` و `NPM_REGISTRY` را در `deploy/docker/.env` تنظیم کنید.
> مسیر Docker در محیط توسعه اجرا نشده است.

## ۱۱. عیب‌یابی

| نشانه | بررسی |
|---|---|
| صفحه‌ی 502 | `systemctl status vet-pharmacy` و `journalctl -u vet-pharmacy -n 100` |
| `db: "down"` در health | `systemctl status postgresql`؛ درستی `DATABASE_URL` در `/etc/vet-pharmacy/env` |
| دوربین باز نمی‌شود | سایت باید روی https باشد؛ اجازه‌ی دوربین در مرورگر |
| کد ورود نمی‌رسد | `SMS_PROVIDER`؛ در حالت kavenegar لاگ سرویس را ببینید |
| «QR جعلی» هنگام اسکن | `QR_SECRET` عوض شده؛ برچسب‌ها را دوباره چاپ کنید |
| پورت 3000 اشغال است | `PORT` را در `/etc/vet-pharmacy/env` و `upstream` در `/etc/nginx/sites-available/vet-pharmacy.conf` عوض کنید |
| build روی سرور کم‌حافظه می‌ایستد | swap اضافه کنید: `fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile` |
| certbot خطا می‌دهد | DNS هنوز به سرور اشاره نمی‌کند یا پورت 80 بسته است |

## متغیرهای محیطی

فهرست کامل با توضیح: `deploy/env.production.example`. مهم‌ترین‌ها:

| متغیر | پیش‌فرض | توضیح |
|---|---|---|
| `DATABASE_URL` | — | اتصال PostgreSQL |
| `DB_DRIVER` | `postgres` | `zite` فقط داخل پلتفرم Zite معنا دارد |
| `PORT` / `HOST` | `3000` / `127.0.0.1` | |
| `QR_SECRET` | — (اجباری) | امضای برچسب‌های QR؛ تغییرش برچسب‌های چاپ‌شده را باطل می‌کند. در `NODE_ENV=production` اگر خالی یا کوتاه‌تر از ۳۲ کاراکتر باشد، برنامه بالا نمی‌آید |
| `QR_REQUIRE_SIGNED` | `false` | با `true` کد تایپ‌شده‌ی بدون امضا پذیرفته نمی‌شود |
| `PUBLIC_BASE_URL` | خالی | نشانی عمومی سایت مثل `https://inv.example.ir`؛ فقط وقتی تنظیم «QR به‌صورت لینک» روشن باشد در برچسب‌ها به کار می‌رود (`/q/<code>`). پیش‌فرض: کد کوتاه `PK-…` |
| `SMS_PROVIDER` | — (اجباری در تولید) | `demo` یا `kavenegar`. در `NODE_ENV=production` اگر تنظیم نشده باشد برنامه بالا نمی‌آید |
| `NPM_REGISTRY` | خالی | mirror برای npm |

## امنیت حالت دمو OTP (بخش ۱۳)
در حالت `SMS_PROVIDER=demo` هر کس شماره‌ی یک کاربر ثبت‌شده را بداند، کد را روی صفحه می‌بیند. اصلاحات فعال:
- `DEMO_OTP_ADMIN_REQUIRES_PASSWORD=true` (پیش‌فرض): مدیر فقط با نام کاربری/رمز وارد می‌شود. `DEMO_OTP_PASSWORD_ROLES=keeper` انباردار را هم اضافه می‌کند.
- نوار قرمز «حالت دمو پیامک فعال است» بالای صفحه‌ی ورود و برای مدیر در برنامه.
- هر ورود با کد دمو (و هر ورود با رمز در حالت دمو) در لاگ ممیزی با IP واقعی و دستگاه ثبت می‌شود.
- محدودیت: ۳ درخواست کد در دقیقه برای هر شماره (کلید اصلی)، ۱۰ در ۱۰ دقیقه برای هر IP، ۵ تلاش اشتباه برای هر کد.

**پیشنهاد اختیاری:** تا فعال‌شدن پیامک واقعی، دسترسی به دامنه را در vhost با `allow <IP>; deny all;` یا Basic Auth محدود کنید.

### چک‌لیست انتقال به پیامک واقعی
1. کلید کاوه‌نگار: `KAVENEGAR_API_KEY` و الگوی تأیید `KAVENEGAR_TEMPLATE` (پیش‌فرض `verify`) در `sudo sitectl env vetpharm`.
2. `SMS_PROVIDER=kavenegar` و `sudo sitectl restart vetpharm`.
3. بررسی: نوار قرمز ناپدید شده و کد روی صفحه نمایش داده نمی‌شود.
4. تست: یک کد به شماره‌ی خودتان؛ لاگ سرویس بدون خطا (`sudo sitectl logs vetpharm 50`).
