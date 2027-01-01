/**
 * PR #28 attendance end-to-end behind the real CSP proxy (mobile + desktop projects):
 * the employer's three anti-fraud additions —
 *   1) location hierarchy (farm → hall) with type and coordinates mirrored into the site geofence,
 *   2) one QR per place as general (in & out with the same code) or enter-only / exit-only,
 *   3) attendance based on location + QR + a photo/video proof —
 * plus the staff scan flow, the `/a/<code>` link, offline queue, the suspicious-review proof viewer,
 * and axe checks in light and dark. Needs DATABASE_URL (a seeded demo database) and a running server.
 */
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { seedSessions, TEST_PHONES, type RoleKey } from './support/sessions';
import { axe, shot, signIn } from './support/helpers';

const INSIDE = { latitude: 35.7, longitude: 51.4, accuracy: 10 };
const OUTSIDE = { latitude: 30.0, longitude: 50.0, accuracy: 10 };
const CHROMIUM = process.env.CHROMIUM_PATH;
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
/** Waits out the 10-second minimum scan interval set in test 1. */
const SCAN_GAP = 10_800;

const TAG = Math.random().toString(36).slice(2, 6).toUpperCase();
const N = {
  farm: `E2E ${TAG} مزرعه`,
  hall: `E2E ${TAG} سالن`,
  both: `E2E ${TAG} عمومی`,
  in: `E2E ${TAG} ورود`,
  out: `E2E ${TAG} خروج`,
};

test.use({
  permissions: ['geolocation'],
  geolocation: INSIDE,
  launchOptions: {
    ...(CHROMIUM ? { executablePath: CHROMIUM } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
});
test.describe.configure({ mode: 'serial' });

declare global {
  interface Window {
    __e2eOnline?: (v: boolean) => void;
  }
}

test.beforeEach(async ({ page }) => {
  // navigator.onLine on Windows also follows the OS adapter, which can flip to offline for a moment and
  // queue a scan; here the page starts online and the offline test drives the state explicitly via __e2eOnline.
  await page.addInitScript(() => {
    let online = true;
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => online });
    window.__e2eOnline = (v: boolean) => {
      online = v;
      window.dispatchEvent(new Event(v ? 'online' : 'offline'));
    };
  });
});

async function setBrowserOnline(page: Page, v: boolean) {
  await page.context().setOffline(!v);
  await page.evaluate((on: boolean) => window.__e2eOnline!(on), v);
}

let TOKENS: Record<RoleKey, string> | null = null;

async function db<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}

/** Removes only the fixtures this spec creates (test database), never application data. */
async function cleanup() {
  const k = (await db<{ id: string }>('SELECT id FROM "Staff" WHERE phone = $1', [TEST_PHONES.keeper]))[0]?.id;
  if (k) {
    await db('DELETE FROM "attendance_proofs" WHERE "staffId" = $1', [k]);
    await db('DELETE FROM "attendance_events" WHERE "staffId" = $1', [k]);
    await db('DELETE FROM "attendance_sessions" WHERE "staffId" = $1', [k]);
    await db('DELETE FROM "staff_devices" WHERE "staffId" = $1', [k]);
  }
  await db(`DELETE FROM "attendance_points" WHERE "name" LIKE 'E2E %'`);
  await db(`DELETE FROM "Geofences" WHERE "scopeType" = 'site' AND "scopeId" IN (SELECT id FROM "Locations" WHERE "name" LIKE 'E2E %')`);
  await db(`DELETE FROM "Locations" WHERE "name" LIKE 'E2E %'`);
  const central = (await db<{ id: string }>(`SELECT id FROM "Locations" WHERE "name" = 'انبار مرکزی'`))[0]?.id;
  if (central) {
    await db(`DELETE FROM "Geofences" WHERE "scopeType" = 'site' AND "scopeId" = $1`, [central]);
    await db(`UPDATE "Locations" SET lat = NULL, lng = NULL, "radiusM" = NULL WHERE id = $1`, [central]);
  }
  await db(
    `UPDATE "Settings" SET "attendanceEnabled" = false, "attendanceProofRequired" = false,
       "attendanceEnforceGeofence" = true, "attendanceMinIntervalSec" = 60 WHERE id = 'general'`,
  );
}

test.beforeAll(async () => {
  TOKENS = await seedSessions();
  if (!TOKENS) return;
  await cleanup();
});

test.afterAll(async () => {
  if (!TOKENS) return;
  await cleanup();
});

// ------------------------------------------------------------------------------------------------ helpers

const card = (page: Page, text: string) => page.locator('div.rounded-2xl').filter({ has: page.getByText(text, { exact: true }) }).last();

async function ensureConsent(page: Page) {
  const accept = page.getByRole('button', { name: 'متوجه شدم و موافقم' });
  const main = page.getByRole('button', { name: /^ثبت (حضور|خروج)$/ });
  await expect(main.or(accept).first()).toBeVisible({ timeout: 25_000 });
  if (await accept.isVisible().catch(() => false)) {
    await accept.click();
    await expect(accept).toHaveCount(0);
  }
}

async function openKeeper(page: Page, dark = false) {
  await signIn(page, TOKENS!.keeper, dark);
  await page.goto('/attendance');
  await ensureConsent(page);
}

async function clickMain(page: Page, label: 'ثبت حضور' | 'ثبت خروج') {
  const b = page.getByRole('button', { name: label, exact: true });
  await expect(b).toBeEnabled({ timeout: 15_000 });
  await b.click();
}

async function scanCode(page: Page, raw: string) {
  await expect(page.getByRole('dialog', { name: 'اسکن QR' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'ورود دستی سریال و کد کنترلی' }).click();
  await page.locator('#manual-code').fill(raw);
  await page.getByRole('button', { name: 'ثبت', exact: true }).click();
}

async function skipProof(page: Page, kind: 'حضور' | 'خروج') {
  const dlg = page.getByRole('dialog', { name: `عکس یا فیلم ${kind}` });
  await expect(dlg).toBeVisible({ timeout: 15_000 });
  await dlg.getByRole('button', { name: 'بدون عکس ادامه' }).click();
}

async function takePhoto(page: Page) {
  const preview = page.getByAltText('پیش‌نمایش عکس حضور');
  const shoot = page.getByRole('button', { name: 'گرفتن عکس' });
  await shoot.first().click();
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (await preview.isVisible().catch(() => false)) return;
    const btn = shoot.first();
    if ((await btn.isVisible().catch(() => false)) && (await btn.isEnabled().catch(() => false))) {
      await btn.click().catch(() => undefined);
    }
    await page.waitForTimeout(500);
  }
  await expect(preview).toBeVisible({ timeout: 2_000 });
}

type Result = { title: string; body: string; close: () => Promise<void> };

async function resultOf(page: Page): Promise<Result> {
  const ok = page.getByRole('button', { name: 'باشه', exact: true });
  await expect(ok).toBeVisible({ timeout: 25_000 });
  const root = page.locator('[role="dialog"][aria-modal="true"]').filter({ has: ok }).first();
  const title = (await root.locator('h2').first().innerText()).trim();
  const body = await root.innerText();
  return {
    title,
    body,
    close: async () => {
      await ok.click();
      await expect(ok).toHaveCount(0);
    },
  };
}

async function pointCode(name: string): Promise<string> {
  const r = (await db<{ code: string }>('SELECT code FROM "attendance_points" WHERE name = $1', [name]))[0];
  if (!r) throw new Error(`point not found: ${name}`);
  return r.code;
}

// ------------------------------------------------------------------------------------------------ admin setup

test('admin enables attendance with a short scan interval; the proof-required switch is available', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.admin, false);

  // Fresh database: attendance is off → the warning banner offers a one-click enable that saves right away.
  await page.goto('/more/attendance?tab=present');
  const banner = page.getByRole('note').filter({ hasText: 'سامانهٔ حضور و غیاب خاموش است' });
  await expect(banner).toBeVisible({ timeout: 20_000 });
  await banner.getByRole('button', { name: 'فعال‌سازی سامانهٔ حضور و غیاب' }).click();
  await expect(page.getByText('سامانهٔ حضور و غیاب روشن شد')).toBeVisible();
  await expect(banner).toHaveCount(0);
  expect((await db<{ attendanceEnabled: boolean }>(`SELECT "attendanceEnabled" FROM "Settings" WHERE id = 'general'`))[0].attendanceEnabled).toBe(true);

  await page.goto('/more/attendance?tab=settings');
  const swEnabled = page.getByRole('switch', { name: 'سامانهٔ حضور و غیاب فعال باشد' });
  const swEnforce = page.getByRole('switch', { name: 'الزام محدودهٔ مکانی (رد اسکن بیرون از محدوده)' });
  const swProof = page.getByRole('switch', { name: 'ارسال عکس یا فیلم هنگام ثبت حضور الزامی باشد' });
  await expect(swEnabled).toBeVisible({ timeout: 20_000 });
  await expect(swEnforce).toBeVisible();
  await expect(swProof).toBeVisible();
  // A retry after a partial first attempt finds the switch already on (the first attempt saved it); a fresh
  // database starts with attendance off, so only turn it on when it is off.
  if ((await swEnabled.getAttribute('aria-checked')) !== 'true') await swEnabled.click();
  await expect(swEnabled).toHaveAttribute('aria-checked', 'true');
  await expect(swEnforce).toHaveAttribute('aria-checked', 'true');
  await expect(swProof).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('سه‌گانهٔ ضدتقلب')).toBeVisible();

  await page.getByLabel('فاصلهٔ حداقل بین دو اسکن (ثانیه)').fill('10');
  await page.getByRole('button', { name: 'ذخیرهٔ تنظیمات حضور و غیاب' }).click();
  await expect(page.getByText('تنظیمات حضور و غیاب ذخیره شد')).toBeVisible();

  const s = (
    await db<{ attendanceEnabled: boolean; attendanceProofRequired: boolean; attendanceEnforceGeofence: boolean; attendanceMinIntervalSec: number }>(
      `SELECT "attendanceEnabled","attendanceProofRequired","attendanceEnforceGeofence","attendanceMinIntervalSec" FROM "Settings" WHERE id = 'general'`,
    )
  )[0];
  expect(s).toEqual({ attendanceEnabled: true, attendanceProofRequired: false, attendanceEnforceGeofence: true, attendanceMinIntervalSec: 10 });

  // Flipping the master switch persists by itself — no separate save button press needed.
  await swEnabled.click();
  await expect(page.getByText('سامانهٔ حضور و غیاب خاموش شد')).toBeVisible();
  await expect.poll(async () => (await db<{ attendanceEnabled: boolean }>(`SELECT "attendanceEnabled" FROM "Settings" WHERE id = 'general'`))[0].attendanceEnabled).toBe(false);
  await swEnabled.click();
  await expect(page.getByText('سامانهٔ حضور و غیاب روشن شد')).toBeVisible();
  await expect.poll(async () => (await db<{ attendanceEnabled: boolean }>(`SELECT "attendanceEnabled" FROM "Settings" WHERE id = 'general'`))[0].attendanceEnabled).toBe(true);
  await expect(swEnabled).toHaveAttribute('aria-checked', 'true');

  expect(await axe(page), 'axe attendance settings light').toEqual([]);
  await shot(page, info, 'attendance-settings');

  await signIn(page, TOKENS!.admin, true);
  await page.goto('/more/attendance?tab=settings');
  await expect(page.getByRole('switch', { name: 'سامانهٔ حضور و غیاب فعال باشد' })).toHaveAttribute('aria-checked', 'true');
  expect(await axe(page), 'axe attendance settings dark').toEqual([]);
  await shot(page, info, 'attendance-settings-dark');
});

test('locations: the central warehouse gets coordinates and a mirrored site geofence', async ({ page }) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.admin, false);
  await page.goto('/more/locations');
  await page.getByRole('button', { name: 'ویرایش انبار مرکزی' }).click({ timeout: 20_000 });
  const dlg = page.getByRole('dialog', { name: 'ویرایش محل' });
  await dlg.getByLabel('عرض جغرافیایی').fill(String(INSIDE.latitude));
  await dlg.getByLabel('طول جغرافیایی').fill(String(INSIDE.longitude));
  await dlg.getByLabel('شعاع محدوده به متر').fill('150');
  await dlg.getByRole('button', { name: 'ذخیره', exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.getByText('35.70000, 51.40000')).toBeVisible();
  await expect(page.getByText('شعاع ۱۵۰ متر').first()).toBeVisible();

  const central = (await db<{ id: string }>(`SELECT id FROM "Locations" WHERE name = 'انبار مرکزی'`))[0].id;
  const fences = await db<{ name: string; scopeType: string; scopeId: string; lat: number; lng: number; radiusM: number; active: boolean }>(
    `SELECT name, "scopeType", "scopeId", lat, lng, "radiusM", active FROM "Geofences" WHERE "scopeType" = 'site' AND "scopeId" = $1`,
    [central],
  );
  expect(fences).toHaveLength(1);
  expect(fences[0]).toMatchObject({ name: 'انبار مرکزی', scopeType: 'site', scopeId: central, radiusM: 150, active: true });
  expect(Number(fences[0].lat)).toBeCloseTo(INSIDE.latitude, 4);
  expect(Number(fences[0].lng)).toBeCloseTo(INSIDE.longitude, 4);
});

test('locations: a farm contains halls with their own type, parent and coordinates', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.admin, false);
  await page.goto('/more/locations');
  await page.getByRole('button', { name: 'محل جدید' }).click({ timeout: 20_000 });

  // farm root with its own position
  let dlg = page.getByRole('dialog', { name: 'محل جدید' });
  await dlg.getByLabel('نام محل').fill(N.farm);
  await dlg.getByLabel('نوع محل').selectOption({ label: 'مزرعه' });
  await dlg.getByLabel('عرض جغرافیایی').fill('35.71');
  await dlg.getByLabel('طول جغرافیایی').fill('51.41');
  await dlg.getByLabel('شعاع محدوده به متر').fill('300');
  await dlg.getByRole('button', { name: 'ذخیره', exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.getByText(N.farm, { exact: true })).toBeVisible();

  // hall inside the farm, without a radius (default 150 m)
  await page.getByRole('button', { name: 'محل جدید' }).click();
  dlg = page.getByRole('dialog', { name: 'محل جدید' });
  await dlg.getByLabel('نام محل').fill(N.hall);
  await dlg.getByLabel('نوع محل').selectOption({ label: 'سالن' });
  const parentSel = dlg.getByLabel('والد (گروه محل)');
  const parentVal = await parentSel.locator('option', { hasText: N.farm }).getAttribute('value');
  expect(parentVal).toBeTruthy();
  await parentSel.selectOption(parentVal!);
  await dlg.getByLabel('عرض جغرافیایی').fill('35.711');
  await dlg.getByLabel('طول جغرافیایی').fill('51.411');
  await dlg.getByRole('button', { name: 'ذخیره', exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.getByText(N.hall, { exact: true })).toBeVisible();

  // the list shows one hall under the farm and both positions
  await expect(card(page, N.farm).getByText(/۱ سالن/)).toBeVisible();
  await expect(page.getByText('35.71100, 51.41100')).toBeVisible();
  await expect(page.getByText('شعاع ۳۰۰ متر')).toBeVisible();
  await expect(page.getByText('شعاع ۱۵۰ متر').first()).toBeVisible();

  const rows = await db<{ id: string; name: string; kind: string; parentId: string | null; lat: number | null; lng: number | null; radiusM: number | null }>(
    `SELECT id, name, kind, "parentId", lat, lng, "radiusM" FROM "Locations" WHERE name = ANY($1)`,
    [[N.farm, N.hall]],
  );
  const farm = rows.find(r => r.name === N.farm)!;
  const hall = rows.find(r => r.name === N.hall)!;
  expect(farm.kind).toBe('farm');
  expect(farm.parentId || '').toBe('');
  expect(Number(farm.radiusM)).toBe(300);
  expect(hall.kind).toBe('hall');
  expect(hall.parentId).toBe(farm.id);
  expect(Number(hall.lat)).toBeCloseTo(35.711, 4);
  expect(Number(hall.lng)).toBeCloseTo(51.411, 4);
  expect(Number(hall.radiusM)).toBe(150);

  const fences = await db<{ scopeId: string; radiusM: number; active: boolean; lat: number }>(
    `SELECT "scopeId", "radiusM", active, lat FROM "Geofences" WHERE "scopeType" = 'site' AND "scopeId" = ANY($1)`,
    [[farm.id, hall.id]],
  );
  expect(fences).toHaveLength(2);
  expect(fences.find(f => f.scopeId === hall.id)).toMatchObject({ radiusM: 150, active: true });
  expect(Number(fences.find(f => f.scopeId === farm.id)!.radiusM)).toBe(300);

  expect(await axe(page), 'axe locations').toEqual([]);
  await shot(page, info, 'attendance-locations-farm-hall');
});

test('points: general, enter-only and exit-only QR codes get direction tags and matching posters', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.admin, false);
  await page.goto('/more/attendance?tab=points');
  await expect(page.getByRole('button', { name: 'نقطهٔ جدید' })).toBeVisible({ timeout: 20_000 });

  const create = async (name: string, dir: 'both' | 'in' | 'out') => {
    await page.getByRole('button', { name: 'نقطهٔ جدید' }).click();
    const dlg = page.getByRole('dialog', { name: 'نقطهٔ حضور جدید' });
    await dlg.getByLabel('محل', { exact: true }).selectOption({ label: 'انبار مرکزی' });
    await dlg.getByLabel('نام نقطه').fill(name);
    await dlg.getByLabel('کاربرد کد').selectOption(dir);
    await dlg.getByRole('button', { name: 'ساخت نقطه' }).click();
    await expect(dlg).toHaveCount(0);
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  };
  await create(N.both, 'both');
  await create(N.in, 'in');
  await create(N.out, 'out');

  await expect(card(page, N.both).getByText('ورود و خروج', { exact: true })).toBeVisible();
  await expect(card(page, N.in).getByText('فقط ورود', { exact: true })).toBeVisible();
  await expect(card(page, N.out).getByText('فقط خروج', { exact: true })).toBeVisible();
  await expect(card(page, N.in).getByText('محدوده تعریف‌شده')).toBeVisible();

  const poster = async (name: string, heading: string, shotName?: string) => {
    await card(page, name).getByRole('button', { name: 'پوستر A4' }).click();
    await expect(page.getByText(heading, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'چاپ پوستر A4' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'چاپ برچسب ۷۰×۷۰' })).toHaveCount(0);
    if (shotName) {
      expect(await axe(page), `axe poster ${name}`).toEqual([]);
      await shot(page, info, shotName);
    }
    await page.getByRole('button', { name: 'بازگشت' }).click();
    await page.getByRole('button', { name: 'نقطهٔ جدید' }).waitFor();
  };
  await poster(N.in, 'ثبت ورود', 'attendance-poster-in');
  await poster(N.out, 'ثبت خروج');
  await poster(N.both, 'ثبت حضور و خروج');

  const pts = await db<{ name: string; code: string; direction: string; mode: string }>(
    `SELECT name, code, direction, mode FROM "attendance_points" WHERE name = ANY($1)`,
    [[N.both, N.in, N.out]],
  );
  expect(pts).toHaveLength(3);
  const by = (n: string) => pts.find(p => p.name === n)!;
  for (const n of Object.values(N).slice(2)) expect(by(n).code).toMatch(/^AT-[A-Z0-9]{4,32}$/);
  expect(by(N.both).direction).toBe('both');
  expect(by(N.in).direction).toBe('in');
  expect(by(N.out).direction).toBe('out');
  await expect(page.getByText(by(N.in).code).first()).toBeVisible();

  expect(await axe(page), 'axe points tab').toEqual([]);
  await shot(page, info, 'attendance-points-directions');
});

// ------------------------------------------------------------------------------------------------ staff scans

test('scan: enter-only / exit-only QR codes enforce the order and the general QR does both', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  const codeIn = await pointCode(N.in);
  const codeOut = await pointCode(N.out);

  await openKeeper(page);
  // exit-only without an open session is refused
  await clickMain(page, 'ثبت حضور');
  await scanCode(page, codeOut);
  await skipProof(page, 'حضور');
  let r = await resultOf(page);
  expect(r.title).toBe('ثبت انجام نشد');
  expect(r.body).toContain('فقط برای ثبت خروج');
  await r.close();

  // enter-only opens the session
  await clickMain(page, 'ثبت حضور');
  await scanCode(page, codeIn);
  await skipProof(page, 'حضور');
  r = await resultOf(page);
  expect(r.title).toMatch(/ثبت شد/);
  expect(r.body).toContain('ورود ثبت شد');
  await shot(page, info, 'attendance-scan-result');
  await r.close();
  await expect(page.getByText(/حاضر از/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'ثبت خروج', exact: true })).toBeVisible();

  // enter-only while the session is open is refused
  await clickMain(page, 'ثبت خروج');
  await scanCode(page, codeIn);
  await skipProof(page, 'خروج');
  r = await resultOf(page);
  expect(r.title).toBe('ثبت انجام نشد');
  expect(r.body).toContain('فقط برای ثبت ورود');
  await r.close();

  // exit-only closes the session (after the scan interval)
  await page.waitForTimeout(SCAN_GAP);
  await clickMain(page, 'ثبت خروج');
  await scanCode(page, codeOut);
  await skipProof(page, 'خروج');
  r = await resultOf(page);
  expect(r.title).toMatch(/ثبت شد/);
  expect(r.body).toContain('خروج ثبت شد');
  await r.close();
  await expect(page.getByRole('button', { name: 'ثبت حضور', exact: true })).toBeVisible();

  // exit-only again without an open session is refused
  await clickMain(page, 'ثبت حضور');
  await scanCode(page, codeOut);
  await skipProof(page, 'حضور');
  r = await resultOf(page);
  expect(r.title).toBe('ثبت انجام نشد');
  expect(r.body).toContain('فقط برای ثبت خروج');
  await r.close();

  expect(await axe(page), 'axe attendance staff light').toEqual([]);
  await expect(page.getByText(N.in).first()).toBeVisible();
  await shot(page, info, 'attendance-staff-page');

  await signIn(page, TOKENS!.keeper, true);
  await page.goto('/attendance');
  await ensureConsent(page);
  expect(await axe(page), 'axe attendance staff dark').toEqual([]);
  await shot(page, info, 'attendance-staff-dark');
});

test('general QR: the same code checks in and out; an optional photo proof is stored and shown', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  const codeBoth = await pointCode(N.both);
  await openKeeper(page);
  await page.waitForTimeout(SCAN_GAP);

  // in, with an optional camera photo
  await clickMain(page, 'ثبت حضور');
  await scanCode(page, codeBoth);
  const dlg = page.getByRole('dialog', { name: 'عکس یا فیلم حضور' });
  await expect(dlg).toBeVisible({ timeout: 15_000 });
  await expect(dlg.getByText(/ارسال عکس یا فیلم اختیاری است/)).toBeVisible();
  await takePhoto(page);
  await shot(page, info, 'attendance-proof-capture');
  await page.getByRole('button', { name: 'تایید و ثبت' }).click();
  let r = await resultOf(page);
  expect(r.title).toMatch(/ثبت شد/);
  expect(r.body).toContain('عکس ثبت شد');
  await r.close();
  await expect(page.getByRole('button', { name: 'ثبت خروج', exact: true })).toBeVisible();

  // the stored proof belongs to the event
  const proof = (
    await db<{ kind: string; mimeType: string; size: number; data: string }>(
      `SELECT p.kind, p."mimeType", p.size, p.data FROM "attendance_proofs" p JOIN "attendance_events" e ON e.id = p."eventId"
       WHERE e.type = 'in' AND e."createdVia" = 'scan' ORDER BY p."createdAt" DESC LIMIT 1`,
    )
  )[0];
  expect(proof).toMatchObject({ kind: 'photo', mimeType: 'image/jpeg' });
  expect(proof.data.startsWith('data:image/jpeg;base64,')).toBe(true);
  expect(Number(proof.size)).toBeGreaterThan(100);

  // out with the same general QR, without a proof
  await page.waitForTimeout(SCAN_GAP);
  await clickMain(page, 'ثبت خروج');
  await scanCode(page, codeBoth);
  await skipProof(page, 'خروج');
  r = await resultOf(page);
  expect(r.title).toMatch(/ثبت شد/);
  expect(r.body).toContain('خروج ثبت شد');
  await r.close();
  await expect(page.getByRole('button', { name: 'ثبت حضور', exact: true })).toBeVisible();
});

test('outside the geofence the scan is refused and no session opens', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  const codeBoth = await pointCode(N.both);
  await page.context().setGeolocation(OUTSIDE);
  await openKeeper(page);
  await page.waitForTimeout(SCAN_GAP);
  const before = (await db<{ n: number }>('SELECT count(*)::int AS n FROM "attendance_events"'))[0].n;

  await clickMain(page, 'ثبت حضور');
  await scanCode(page, codeBoth);
  await skipProof(page, 'حضور');
  const r = await resultOf(page);
  expect(r.title).toBe('ثبت انجام نشد');
  expect(r.body).toContain('خارج از محدوده');
  await shot(page, info, 'attendance-outside-rejected');
  await r.close();
  await expect(page.getByRole('button', { name: 'ثبت حضور', exact: true })).toBeVisible();
  // only the rejected attempt is stored for review; no open session was created
  const open = (await db<{ n: number }>(`SELECT count(*)::int AS n FROM "attendance_sessions" WHERE "checkOutAt" IS NULL`))[0].n;
  expect(open).toBe(0);
  const after = (await db<{ n: number }>('SELECT count(*)::int AS n FROM "attendance_events"'))[0].n;
  expect(after).toBe(before + 1);
  const rejected = (await db<{ status: string; flags: string }>('SELECT status, flags FROM "attendance_events" ORDER BY "createdAt" DESC LIMIT 1'))[0];
  expect(JSON.parse(rejected.flags)).toContain('rejected');
  await page.context().setGeolocation(INSIDE);
});

// ------------------------------------------------------------------------------------------------ proof required

test('admin turns "photo or video required" on', async ({ page }) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.admin, false);
  await page.goto('/more/attendance?tab=settings');
  const sw = page.getByRole('switch', { name: 'ارسال عکس یا فیلم هنگام ثبت حضور الزامی باشد' });
  await expect(sw).toBeVisible({ timeout: 20_000 });
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'ذخیرهٔ تنظیمات حضور و غیاب' }).click();
  await expect(page.getByText('تنظیمات حضور و غیاب ذخیره شد')).toBeVisible();
  const s = (await db<{ attendanceProofRequired: boolean }>(`SELECT "attendanceProofRequired" FROM "Settings" WHERE id = 'general'`))[0];
  expect(s.attendanceProofRequired).toBe(true);
});

test('required proof: a scan without a photo is impossible; the camera photo is required for entry and exit', async ({ page }) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  const codeBoth = await pointCode(N.both);
  await openKeeper(page);
  await page.waitForTimeout(SCAN_GAP);

  await clickMain(page, 'ثبت حضور');
  await scanCode(page, codeBoth);
  const dlg = page.getByRole('dialog', { name: 'عکس یا فیلم حضور' });
  await expect(dlg).toBeVisible({ timeout: 15_000 });
  await expect(dlg.getByText(/ارسال عکس یا فیلم الزامی است/)).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'بدون عکس ادامه' })).toHaveCount(0);
  await takePhoto(page);
  await page.getByRole('button', { name: 'تایید و ثبت' }).click();
  let r = await resultOf(page);
  expect(r.title).toMatch(/ثبت شد/);
  expect(r.body).toContain('عکس ثبت شد');
  await r.close();
  await expect(page.getByRole('button', { name: 'ثبت خروج', exact: true })).toBeVisible();

  await page.waitForTimeout(SCAN_GAP);
  await clickMain(page, 'ثبت خروج');
  await scanCode(page, codeBoth);
  const dlgOut = page.getByRole('dialog', { name: 'عکس یا فیلم خروج' });
  await expect(dlgOut).toBeVisible({ timeout: 15_000 });
  await expect(dlgOut.getByRole('button', { name: 'بدون عکس ادامه' })).toHaveCount(0);
  await takePhoto(page);
  await page.getByRole('button', { name: 'تایید و ثبت' }).click();
  r = await resultOf(page);
  expect(r.title).toMatch(/ثبت شد/);
  expect(r.body).toContain('عکس ثبت شد');
  await r.close();
  await expect(page.getByRole('button', { name: 'ثبت حضور', exact: true })).toBeVisible();

  const kinds = await db<{ type: string; proofKind: string }>(
    `SELECT type, "proofKind" FROM "attendance_events" WHERE "createdVia" = 'scan' AND status <> 'duplicate' AND "proofKind" IS NOT NULL ORDER BY "createdAt" DESC LIMIT 2`,
  );
  expect(kinds.map(k => `${k.type}:${k.proofKind}`).sort()).toEqual(['in:photo', 'out:photo']);
});

test('admin turns the proof requirement off and reviews flagged scans (proof viewer, report, present)', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.admin, false);
  await page.goto('/more/attendance?tab=settings');
  const sw = page.getByRole('switch', { name: 'ارسال عکس یا فیلم هنگام ثبت حضور الزامی باشد' });
  await expect(sw).toBeVisible({ timeout: 20_000 });
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await sw.click();
  await page.getByRole('button', { name: 'ذخیرهٔ تنظیمات حضور و غیاب' }).click();
  await expect(page.getByText('تنظیمات حضور و غیاب ذخیره شد')).toBeVisible();
  const s = (await db<{ attendanceProofRequired: boolean }>(`SELECT "attendanceProofRequired" FROM "Settings" WHERE id = 'general'`))[0];
  expect(s.attendanceProofRequired).toBe(false);

  // suspicious list: the flagged scans carry their proof and the admin can view it
  await page.goto('/more/attendance?tab=suspicious');
  const view = page.getByRole('button', { name: 'مشاهدهٔ عکس' }).first();
  await expect(view).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('عکس ثبت‌شده').first()).toBeVisible();
  await view.click();
  const viewer = page.getByRole('dialog', { name: 'مدرک عکس' });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByAltText('مدرک عکس')).toBeVisible({ timeout: 15_000 });
  expect(await axe(page), 'axe proof viewer').toEqual([]);
  await shot(page, info, 'attendance-proof-viewer');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  expect(await axe(page), 'axe suspicious tab').toEqual([]);
  await shot(page, info, 'attendance-suspicious');

  // approve the first flagged item (record stays, decision is audited)
  await page.getByRole('button', { name: 'تأیید', exact: true }).first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'تأیید مورد' }).click();
  await expect(page.getByText('مورد مشکوک تأیید شد')).toBeVisible();

  // present and report tabs render and pass axe
  await page.goto('/more/attendance?tab=present');
  await expect(page.getByRole('button', { name: 'حاضرین الان' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('حاضرین', { exact: true })).toBeVisible({ timeout: 20_000 });
  expect(await axe(page), 'axe present tab').toEqual([]);
  await shot(page, info, 'attendance-present');

  await page.goto('/more/attendance?tab=report');
  await expect(page.getByRole('group', { name: 'نوع بازه' })).toBeVisible({ timeout: 20_000 });
  expect(await axe(page), 'axe report tab').toEqual([]);
  await shot(page, info, 'attendance-report');
});

// ------------------------------------------------------------------------------------------------ /a/<code> and offline

test('the printed QR link opens /a/<code>: sign-in required, then the scan registers and returns to attendance', async ({ page, browser }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  const codeBoth = await pointCode(N.both);
  const link = `${BASE}/a/${codeBoth}`;

  // signed-out visitor is sent to login (and the link is remembered for after sign-in)
  const anon = await browser.newContext({ locale: 'fa-IR' });
  const ap = await anon.newPage();
  await ap.goto(link);
  await expect(ap).toHaveURL(/\/login/, { timeout: 20_000 });
  expect(await ap.evaluate(() => sessionStorage.getItem('vet_next'))).toBe(`/a/${codeBoth}`);
  await anon.close();

  await signIn(page, TOKENS!.keeper, false);
  // the previous test can finish on a keeper scan just seconds ago; wait out the minimum scan interval first
  await page.waitForTimeout(SCAN_GAP);
  await page.goto(link);
  // the privacy notice comes before any position is captured
  const accept = page.getByRole('button', { name: 'متوجه شدم و موافقم' });
  await expect(accept).toBeVisible({ timeout: 20_000 });
  await accept.click();
  const dlg = page.getByRole('dialog', { name: 'عکس یا فیلم حضور' });
  await expect(dlg).toBeVisible({ timeout: 20_000 });
  await expect(dlg.getByText('انبار مرکزی')).toBeVisible();
  await dlg.getByRole('button', { name: 'بدون عکس ادامه' }).click();
  let r = await resultOf(page);
  expect(r.title).toMatch(/ثبت شد/);
  expect(r.body).toContain('ورود ثبت شد');
  await r.close();
  await expect(page).toHaveURL(/\/attendance/);
  await expect(page.getByRole('button', { name: 'ثبت خروج', exact: true })).toBeVisible({ timeout: 15_000 });
  await shot(page, info, 'attendance-link-return');

  await page.waitForTimeout(SCAN_GAP);
  await page.goto(link);
  const dlgOut = page.getByRole('dialog', { name: /^عکس یا فیلم/ });
  await expect(dlgOut).toBeVisible({ timeout: 20_000 });
  await dlgOut.getByRole('button', { name: 'بدون عکس ادامه' }).click();
  r = await resultOf(page);
  expect(r.title).toMatch(/ثبت شد/);
  expect(r.body).toContain('خروج ثبت شد');
  await r.close();
  await expect(page).toHaveURL(/\/attendance/);
  await expect(page.getByRole('button', { name: 'ثبت حضور', exact: true })).toBeVisible({ timeout: 15_000 });
});

test('offline: a scan made without a connection is queued and sent automatically when back online', async ({ page }) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  const codeBoth = await pointCode(N.both);
  await openKeeper(page);
  await page.waitForTimeout(SCAN_GAP);

  await setBrowserOnline(page, false);
  await clickMain(page, 'ثبت حضور');
  await scanCode(page, codeBoth);
  const r = await resultOf(page);
  expect(r.title).toBe('ذخیره برای ارسال آفلاین');
  await r.close();
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);

  await setBrowserOnline(page, true);
  await expect(page.getByText(/ثبت آفلاین ارسال شد/)).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole('button', { name: 'ثبت خروج', exact: true })).toBeVisible({ timeout: 15_000 });
  const last = (await db<{ status: string; type: string }>('SELECT status, type FROM "attendance_events" ORDER BY "createdAt" DESC LIMIT 1'))[0];
  expect(last.type).toBe('in');
  expect(last.status).not.toBe('duplicate');

  await page.waitForTimeout(SCAN_GAP);
  await clickMain(page, 'ثبت خروج');
  await scanCode(page, codeBoth);
  await skipProof(page, 'خروج');
  const out = await resultOf(page);
  expect(out.title).toMatch(/ثبت شد/);
  expect(out.body).toContain('خروج ثبت شد');
  await out.close();
  await expect(page.getByRole('button', { name: 'ثبت حضور', exact: true })).toBeVisible();
});
