# امنیت — وضعیت کنترل‌ها و شکاف‌ها

این سند جمع‌بندی صادقانهٔ کنترل‌های امنیتی موجود، نحوهٔ تأیید آن‌ها و کارهای باقی‌مانده (بخش D7 مگاپرامپت ۵) است. هر مورد با «تأیید» فقط وقتی آمده که شاهد اجراشده دارد؛ موارد انجام‌نشده در بخش «شکاف‌ها» فهرست شده‌اند.

## ۱. کنترل‌های پیاده‌شده

### احراز هویت و نشست
- ورود با کد یکبارمصرف پیامکی (OTP) با محدودیت نرخ در دو سطح شماره و IP (`src/lib/auth.functions.ts`؛ در تولید `SMS_PROVIDER=demo` است و کد پیامک واقعی ارسال نمی‌شود).
- ورود مدیر فقط با رمز (بدون پیامک)؛ محافظت از بازنشانی رمز خود مدیر (PR-3c).
- پاسخ یکسان برای شمارهٔ ناموجود و رمز اشتباه با زمان‌بندی قابل‌مقایسه؛ تست: `tests/api/security.test.ts` («a missing user takes about as long as a wrong password»).
- کوکی نشست با `COOKIE_SECURE=true` در تولید (env سرور).

### مجوزدهی (RBAC)
- نقش‌ها و ماتریس مجوز در `roles`/`role_permissions` (مهاجرت `018_role_permissions.sql`) و بررسی سمت سرور در `src/lib/permissions.ts` و توابع سرور.
- تست‌های مرتبط: `tests/api/security.test.ts`، `tests/api/role-builder.test.ts`، `tests/api/dashboard-roles.test.ts`.
- صفحه‌های بدون مجوز در منو نمایش داده نمی‌شوند و مسیرهای قدیمی ریدایرکت می‌شوند.

### هدرهای امنیتی و CSP (روی تولید تأیید شد)
- CSP تولید: `default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tile.openstreetmap.org; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`.
- هدرها: `Strict-Transport-Security`، `X-Content-Type-Options: nosniff`، `X-Frame-Options: DENY`، `Referrer-Policy`، `Permissions-Policy: geolocation=(self), camera=(self), microphone=()`.
- بدون وابستگی runtime به CDN/اینترنت خارجی؛ تنها منبع تصویری بیرونی مجاز، کاشی نقشهٔ OpenStreetMap است. `verify.sh` روی تولید باندل را کرال می‌کند و نبود نشانی بیرونی قابل‌دسترسی را تأیید می‌کند؛ تست `tests/unit/csp.test.ts` همین را روی build مستقل بررسی می‌کند (میزبان‌های بی‌اثر مثل XML namespaceها و رشتهٔ `seroval.pages.dev` در پیام خطای کتابخانه نادیده گرفته می‌شوند چون درخواستی به آن‌ها زده نمی‌شود).
- همهٔ تست‌های E2E مرورگری روی build تولیدی پشت پراکسی `e2e/support/csp-proxy.mjs` با همان سیاست CSP اجرا می‌شوند.
- فایل wasm اسکنر QR با `Content-Type: application/wasm` سرو می‌شود (تأیید `verify.sh` روی تولید).

### محدودیت نرخ
- در nginx تولید (vhost `vetpharm`): ناحیهٔ `vetpharm_req` با ۲۰ درخواست بر ثانیه (burst 60) و `vetpharm_api` با ۵ درخواست بر ثانیه (burst 20، وضعیت 429) برای `/api/` و `/_serverFn/`.
- IP واقعی کلاینت فقط وقتی از هدر CDN (`ar_real_ip`) خوانده می‌شود که اتصال TCP از محدودهٔ IPهای CDN باشد؛ در غیر این صورت `remote_addr`.
- محدودیت OTP در کد سرور (شماره و IP).

### یکپارچگی داده و ممیزی
- حذف فیزیکی رکورد ممنوع است؛ به‌جای حذف از آرشیو/غیرفعال‌سازی/علامت استفاده می‌شود (مثلاً `PackageEventsArchive`، `revokedAt`، ستون‌های حذف نرم).
- لاگ ممیزی (`AuditLog`) برای عملیات.
- مهاجرت‌های افزایشی شماره‌دار در `schema_migrations`؛ بدون حذف ستون/رکورد.

- **رسانه‌های حساس (D5):** فیلم مصرف و عکس/فیلم مدرک حضور روی دیسک زیر `UPLOAD_DIR` (خارج از دایرکتوری عمومی وب، مجوز `0640`) ذخیره می‌شوند و فقط از مسیر `/api/media/$kind/$refId` با توکن `Authorization: Bearer`، بررسی مجوز سمت سرور (`attendance.view`/`attendance.manage` و دسترسی محل برای مدرک؛ دسترسی محل مصرف برای فیلم)، فقط `GET`/`HEAD` و یک بازهٔ `Range` خوانده می‌شوند؛ پاسخ `Cache-Control: private, no-store` و `X-Content-Type-Options: nosniff` دارد و توابع قبلیِ برگرداندن data URL حذف شدند. سهمیهٔ ویدئو (`VIDEO_QUOTA_MB`) و کف فضای آزاد دیسک (`MEDIA_MIN_FREE_MB`) از پر شدن بی‌کنترل دیسک جلوگیری می‌کنند. تست‌ها: `tests/api/media-disk.test.ts`، `tests/api/attendance.test.ts`، `tests/api/usage-video-required.test.ts`.

### حضور و غیاب (ضدتقلب)
- زمان معتبر سمت سرور، ژئوفنس سمت سرور، QR ثابت/چرخان با HMAC 30 ثانیه‌ای، کنترل دستگاه، پرچم‌های تقلب (دستگاه جدید/مشترک، جابه‌جایی غیرممکن، دقت مشکوک)، ضدبازپخش با `clientEventId`، محدودیت نرخ ثبت، مدرک عکس/فیلم با بررسی نوع و حجم سمت سرور. جزئیات: `docs/ATTENDANCE.md`؛ تست‌ها: `tests/unit/attendance.test.ts`، `tests/api/attendance.test.ts`، `e2e/attendance.spec.ts`.

### رازها و عملیات
- رازهای تولید فقط در `/etc/sites/vetpharm.env` روی سرور (فقط root) هستند؛ در ریپو، لاگ‌ها یا مستندات هیچ راز واقعی نیست. مقادیر تست محلی (`QR_SECRET` و…) عمداً غیرواقعی‌اند.
- پشتیبان روزانه و پیش از هر دپلوی (`predeploy`) گرفته می‌شود؛ بازگشت کد با `sitectl rollback` مستند است (`docs/DEPLOY-SITECTL.md`).
- CI (GitHub Actions) روی هر PR: typecheck، lint، shellcheck، vitest، build و E2E کامل پشت CSP.

## ۲. شکاف‌ها و کارهای باقی‌مانده (D7 و مرتبط)

| مورد | وضعیت |
|---|---|
| آزمون بار با ۵۰٬۰۰۰ بسته و بودجهٔ <۲ ثانیه برای اسکن/جست‌وجو | **انجام نشده** — اسکریپت/نتیجهٔ بارگذاری ثبت نشده است |
| بازبینی نهایی لاگ‌ها و رویدادهای امنیتی (چه چیزی لاگ می‌شود، چرخش لاگ‌ها) | **انجام نشده** به‌صورت رسمی؛ فقط لاگ سرویس/nginx و `AuditLog` وجود دارد |
| نشست‌های پراکسی/هدرهای `X-XSS-Protection` و موارد جزئی سخت‌سازی | بررسی نشده؛ CSP مدرن جای آن را می‌گیرد |
| `unsafe-inline` در `script-src` و `style-src` CSP | فعلاً لازم است (اسکریپت‌های درون‌صفحه‌ای TanStack/hydration و استایل‌های inline)؛ محدودسازی آن نیازمند nonce/hash است |
| ذخیرهٔ مدرک حضور (عکس/فیلم) و فیلم مصرف | **انجام شد (D5)** — فایل روی دیسک (`UPLOAD_DIR`) با Endpoint احرازشده و Range، سهمیه/کف دیسک و پاک‌سازی ۹۰روزه؛ مسیر fallback دیتابیس (base64) فقط وقتی `UPLOAD_DIR` تنظیم نباشد یا نوشتن شکست بخورد فعال می‌شود. `migrate-media` باید پس از دپلوی روی سرور اجرا شود. |
| API عمومی: `Idempotency-Key`، وب‌هوک امضاشده با retry، OpenAPI 3.1 | بخشی از مسیرهای `/api/v1` و کلید API وجود دارد؛ موارد D2 انجام نشده |
| صف آفلاین کامل همهٔ عملیات (D3) | صف آفلاین فعلی برای حضور و غیاب است (شامل عکس/فیلم مدرک به‌صورت data URL در صف)؛ صف کامل عملیات و صف ویدئو در D3 می‌آید |
| گواهی TLS مبدأ | self-signed پشت CDN؛ برای اتصال مستقیم باید گواهی معتبر نصب شود |
| پیامک واقعی | `SMS_PROVIDER=demo`؛ اتصال provider واقعی انجام نشده |
