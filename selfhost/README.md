# نصب روی سرور شخصی (Ubuntu + PostgreSQL + nginx)
> **نسخهٔ جدید:** استقرار پشتیبانی‌شده اکنون `apps/app/deploy/` است (مهاجرت‌ها، بکاپ/بازگردانی، rollback، CI). این پوشه برای نصب‌های موجود حفظ شده؛ برای انتقال داده‌ها از این نسخه `node apps/app/scripts/import-selfhost.mjs` و برای ریست رمز مدیر `npm run db:admin` را ببینید.


این پوشه نسخهٔ مستقل برنامه را می‌سازد: همان کد اپ، با دیتابیس PostgreSQL خود سرور به‌جای دیتابیس Zite.

## چه چیزهایی ساخته می‌شود (و چه چیزهایی دست نمی‌خورد)

| مورد | نام |
|---|---|
| کاربر لینوکس | `vetanbar` |
| پوشه | `/opt/vet-anbar` |
| دیتابیس و نقش PostgreSQL | `vetanbar` (روی کلاستر پورت 5432) |
| سرویس systemd | `vet-anbar.service` |
| سایت nginx | `/etc/nginx/sites-available/vet-anbar.conf` |
| پورت داخلی | اولین پورت آزاد از 3401 (فقط 127.0.0.1) |
| بکاپ روزانه | `/var/backups/vet-anbar` (۱۴ روز) |

سایت‌ها، دیتابیس‌ها و سرویس‌های دیگر تغییر نمی‌کنند. nginx فقط بعد از موفق بودن `nginx -t` بارگذاری مجدد (reload) می‌شود؛ اگر تست خطا بدهد، سایت جدید خودکار غیرفعال می‌شود.

## نصب

پیش از نصب، رکورد A دامنه را به IP سرور بدهید (برای گواهی HTTPS لازم است).

```bash
cd /tmp
curl -fsSLO https://raw.githubusercontent.com/armnre/vet-pharmacy-inventory/main/selfhost/deploy.sh
sudo bash deploy.sh
```

اسکریپت این موارد را می‌پرسد: دامنه، www، پورت، پورت PostgreSQL، نام کاربری و رمز مدیر (پیش‌فرض `admin` / `Moheb@anbar`) و ایمیل گواهی.

## به‌روزرسانی

```bash
sudo bash /opt/vet-anbar/app/selfhost/deploy.sh
```

داده‌ها حفظ می‌شوند؛ فقط کد جدید گرفته، ساخته و سرویس ری‌استارت می‌شود.

## دستورات مفید

```bash
journalctl -u vet-anbar -f              # لاگ زنده
sudo systemctl restart vet-anbar        # ری‌استارت
sudo systemctl status vet-anbar         # وضعیت
ls -lh /var/backups/vet-anbar           # بکاپ‌ها
# بازگردانی بکاپ:
sudo -u postgres pg_restore -p 5432 -d vetanbar --clean --if-exists /var/backups/vet-anbar/vetanbar-YYYY-MM-DD.dump
```

## حذف کامل (در صورت نیاز)

```bash
sudo systemctl disable --now vet-anbar && sudo rm /etc/systemd/system/vet-anbar.service
sudo rm /etc/nginx/sites-enabled/vet-anbar.conf /etc/nginx/sites-available/vet-anbar.conf && sudo nginx -t && sudo systemctl reload nginx
sudo rm /etc/cron.d/vet-anbar-backup
sudo -u postgres psql -p 5432 -c "drop database vetanbar" -c "drop role vetanbar"
sudo rm -rf /opt/vet-anbar && sudo userdel vetanbar
```

## ساختار فنی

- `shims/db.ts`: همان API جدول‌های `zitejs/db` روی PostgreSQL (هر جدول: `id uuid` + `data jsonb`، شماره‌های خودکار با sequence)
- `shims/start.ts`: معادل `ZiteError` و روتر
- `vite.config.ts`: ساخت اپ برای Node، با تبدیل `publicFn` به `createServerFn` تان‌استک
- `server.mjs`: سرور تولید روی 127.0.0.1 (فایل‌های ثابت را nginx مستقیماً سرو می‌کند)
- `sql/schema.sql`: ساختار دیتابیس (اجرای چندباره بی‌خطر است)
- `scripts/create-admin.mjs`: ساخت یا بازنشانی رمز مدیر
