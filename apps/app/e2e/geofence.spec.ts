/**
 * Phase A end-to-end: settings → geofence → geofenced consumption, with the browser's
 * geolocation mocked by Playwright (inside the fence / outside the fence), plus the
 * RBAC of the operations map. Needs DATABASE_URL and a seeded database
 * (ADMIN_PHONE=09121111111 SEED_DEMO=true npm run db:seed).
 */
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';

const ADMIN_PHONE = process.env.E2E_ADMIN_PHONE || '09121111111';
const KEEPER_PHONE = process.env.E2E_KEEPER_PHONE || '09120000002';
const VIEWER_PHONE = process.env.E2E_VIEWER_PHONE || '09120000005';

const INSIDE = { latitude: 35.7, longitude: 51.4, accuracy: 10 };
const OUTSIDE = { latitude: 30.0, longitude: 50.0, accuracy: 10 };
const RADIUS = 150;

test.use({ permissions: ['geolocation'], geolocation: INSIDE });
test.describe.configure({ mode: 'serial' });

async function login(page: Page, phone: string) {
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill(phone);
  // The demo SMS endpoint allows three requests per minute per phone; wait out the window.
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.getByRole('button', { name: 'دریافت کد ورود' }).click();
    const codeEl = page.locator('b.font-mono');
    try {
      await codeEl.waitFor({ state: 'visible', timeout: 10_000 });
    } catch {
      await expect(page.getByText('درخواست کد بیش از حد مجاز است')).toBeVisible();
      await page.waitForTimeout(61_000);
      continue;
    }
    const code = (await codeEl.innerText()).trim();
    await page.getByLabel('کد ورود').fill(code);
    await expect(page).toHaveURL(/\/$/);
    return;
  }
  throw new Error('OTP request stayed rate-limited');
}

/** The demo admin's first assigned location — the one the E2E session operates from. */
async function adminLocId(): Promise<string> {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const staff = (await db.query(`SELECT "locationIds" FROM "Staff" WHERE phone = $1`, [process.env.E2E_ADMIN_PHONE || '09121111111'])).rows[0];
    const locIds: string[] = typeof staff?.locationIds === 'string' ? JSON.parse(staff.locationIds) : (staff?.locationIds ?? []);
    if (!locIds[0]) throw new Error('admin has no location — run the seed first');
    return locIds[0];
  } finally {
    await db.end();
  }
}

/** A fresh, consumable package at the given location. */
async function newSerial(locId: string): Promise<string> {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    let item = (await db.query(`SELECT id FROM "Items" WHERE name = 'داروی E2E'`)).rows[0];
    if (!item) {
      item = (
        await db.query(
          `INSERT INTO "Items" (name, category, unit, "minStock", "withdrawalDays", storage, active, "unitPrice")
           VALUES ('داروی E2E','تست','ویال',0,0,'دمای اتاق',true,0) RETURNING id`,
        )
      ).rows[0];
    }
    let batch = (await db.query(`SELECT id FROM "Batches" WHERE "batchNumber" = 'E2E-1'`)).rows[0];
    if (!batch) {
      batch = (await db.query(`INSERT INTO "Batches" ("batchNumber", "itemId", "expiryDate", recalled) VALUES ('E2E-1', $1, '2099-01-01', false) RETURNING id`, [item.id])).rows[0];
    }
    const pkg = (
      await db.query(
        `INSERT INTO "Packages" ("itemId", "batchId", "batchNumber", "expiryDate", "locationId", status, "recallFlag")
         VALUES ($1, $2, 'E2E-1', '2099-01-01', $3, 'active', false) RETURNING "serialNo"`,
        [item.id, batch.id, locId],
      )
    ).rows[0];
    return `P-${pkg.serialNo}`;
  } finally {
    await db.end();
  }
}

async function statusOf(serial: string): Promise<string | undefined> {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const r = await db.query(`SELECT status FROM "Packages" WHERE "serialNo" = $1`, [String(serial).replace(/\D/g, '')]);
    return r.rows[0]?.status;
  } finally {
    await db.end();
  }
}

/** Forces the session onto a known location (fresh contexts default to allowed[0]). */
async function pinLocation(page: Page, locId: string) {
  await page.evaluate(id => localStorage.setItem('vet_loc', id), locId);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'محل جاری' })).toBeVisible();
}

async function consumeOne(page: Page, serial: string) {
  await page.goto('/out?tab=use');
  await page.getByPlaceholder('سریال یا QR (مثلاً ۱۲ یا P-12)').fill(serial);
  await page.getByPlaceholder('سریال یا QR (مثلاً ۱۲ یا P-12)').press('Enter');
  await page.getByLabel('مصرف برای (مزرعه، سالن یا دام)').fill('سالن E2E');
  await page.getByRole('button', { name: /ثبت مصرف/ }).click();
  // first request of this device: the privacy notice comes before the browser prompt
  const notice = page.getByRole('button', { name: 'ادامه' });
  if (await notice.isVisible().catch(() => false)) await notice.click();
}

test('admin turns on geofencing, defines a site fence and consumes inside it', async ({ page }) => {
  await login(page, ADMIN_PHONE);

  // --- settings -----------------------------------------------------------
  await page.goto('/more/settings');
  await expect(page.getByRole('heading', { name: 'تنظیمات سیستم' })).toBeVisible();
  await page.getByLabel('ثبت موقعیت مکانی هنگام عملیات').check();
  await page.getByLabel('الزام انجام عملیات داخل محدوده').check();
  await page.getByLabel('معافیت نقش مدیر از الزام').uncheck();
  await page.getByRole('button', { name: 'ذخیرهٔ تنظیمات' }).click();
  await expect(page.getByText('تنظیمات ذخیره شد')).toBeVisible();

  // --- geofence on the map ------------------------------------------------
  await page.goto('/more/geofences');
  await page.getByRole('button', { name: /محدودهٔ جدید/ }).click();
  await page.getByLabel('نام').fill('e2e-انبار');
  await page.getByLabel('محل', { exact: true }).selectOption({ label: 'انبار مرکزی' });
  await page.getByLabel('عرض جغرافیایی (lat)').fill(String(INSIDE.latitude));
  await page.getByLabel('طول جغرافیایی (lng)').fill(String(INSIDE.longitude));
  await page.getByLabel('شعاع (متر)').fill(String(RADIUS));
  await page.getByRole('button', { name: 'ذخیرهٔ محدوده' }).click();
  await expect(page.getByText('محدوده ذخیره شد')).toBeVisible();
  await expect(page.getByText('e2e-انبار')).toBeVisible();

  // --- consume with the mocked position inside the fence ------------------
  const locId = await adminLocId();
  await pinLocation(page, locId);
  const serial = await newSerial(locId);
  await consumeOne(page, serial);
  await expect(page.getByText(/مصرف ۱ بسته ثبت شد/)).toBeVisible({ timeout: 15_000 });
  expect(await statusOf(serial)).toBe('used');
  // the operator is told what the rule is
  await page.goto('/out?tab=use');
  await expect(page.getByText(/فقط داخل محدودهٔ مجاز/)).toBeVisible();
});

test('the same operation outside the fence is refused and the package stays active', async ({ page }) => {
  await page.context().setGeolocation(OUTSIDE);
  await login(page, ADMIN_PHONE);

  const locId = await adminLocId();
  await pinLocation(page, locId);
  const serial = await newSerial(locId);
  await consumeOne(page, serial);
  await expect(page.getByText(/خارج از محدوده/)).toBeVisible({ timeout: 15_000 });
  expect(await statusOf(serial)).toBe('active');
});

test('the operations map is for admins and viewers only', async ({ page }) => {
  await login(page, VIEWER_PHONE);
  await page.goto('/map');
  await expect(page.getByRole('heading', { name: 'نقشهٔ عملیات' })).toBeVisible();
  await expect(page.getByText('لایهٔ هیت‌مپ')).toBeVisible();
  await expect(page.getByText('به این بخش دسترسی ندارید.')).toHaveCount(0);

  await page.context().clearPermissions();
  await login(page, KEEPER_PHONE);
  await page.goto('/map');
  await expect(page.getByText('به این بخش دسترسی ندارید.')).toBeVisible();
});

/** Leaves the database as it was: defaults restored, the E2E fence removed. */
test.afterAll(async () => {
  if (!process.env.DATABASE_URL) return;
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query(
      `UPDATE "Settings" SET "nearDays" = 90, "criticalDays" = 30, "unconfirmedBoxDays" = 7,
        "disposeNeedsApproval" = false, "showStockValue" = false, "geoRecord" = false,
        "geoEnforce" = false, "geoOps" = '["use"]', "geoAccuracyM" = 150,
        "geoAllowException" = false, "geoAdminExempt" = true WHERE id = 'general'`,
    );
    await db.query(`DELETE FROM "Geofences" WHERE "name" LIKE 'e2e-%'`);
  } finally {
    await db.end();
  }
});
