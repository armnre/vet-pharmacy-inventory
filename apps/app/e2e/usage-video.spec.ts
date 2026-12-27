import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { seedSessions, type RoleKey } from './support/sessions';
import { ensureBranch, makePackages } from './support/fixtures';
import { axe, shot, signIn } from './support/helpers';

/**
 * PR-3b: C6/C7 location guide (in-app page + link from locations + parent hint in the form) and
 * C5 «ثبت مصرف» with the mandatory-video setting (real recording through Chromium's fake camera,
 * then the optional path again once the setting is turned off).
 */
const CHROMIUM = process.env.CHROMIUM_PATH;
test.use({
  launchOptions: {
    ...(CHROMIUM ? { executablePath: CHROMIUM } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
});
test.describe.configure({ mode: 'serial' });

let TOKENS: Record<RoleKey, string> | null = null;
const tag = Date.now().toString().slice(-6);
const drugName = `داروی فیلم مصرف ${tag}`;
let central = '';
let pkgs: { id: string; serialNo: number; publicId: string; qr: string }[] = [];

async function db<T>(text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}
const videoRequiredInDb = async () => (await db<{ videoRequired: boolean }>(`SELECT "videoRequired" FROM "Settings" WHERE id = 'general'`))[0].videoRequired;
const latestUsage = async (locId: string) => (await db<{ id: string; hasVideo: boolean }>(`SELECT id, "hasVideo" FROM "Usages" WHERE "locationId" = $1 ORDER BY "createdAt" DESC LIMIT 1`, [locId]))[0];

test.beforeAll(async () => {
  TOKENS = await seedSessions();
  if (!TOKENS) return;
  ({ central } = await ensureBranch());
  pkgs = (await makePackages(central, 4, drugName)).packages;
});

test.afterAll(async () => {
  if (!process.env.DATABASE_URL) return;
  await db(`UPDATE "Settings" SET "videoRequired" = false WHERE id = 'general'`);
});

async function loginAt(page: Page, token: string) {
  await signIn(page, token, false);
  await page.evaluate(l => localStorage.setItem('vet_loc', l), central);
}

/** Steps through «ثبت مصرف» up to the video step (location check passes itself: geofence is off in the seed). */
async function toVideoStep(page: Page, serialNo: number) {
  await page.goto('/out?tab=use');
  const scan = page.getByPlaceholder('سریال یا QR (مثلاً ۱۲ یا P-12)');
  await expect(scan).toBeVisible({ timeout: 20_000 });
  await scan.fill(`P-${serialNo}`);
  await scan.press('Enter');
  await expect(page.getByText('بسته‌های اسکن‌شده').locator('..').getByText('۱')).toBeVisible();
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await page.getByRole('button', { name: 'درمان' }).click();
  await page.getByLabel('محل مصرف (مزرعه، سالن یا دام)').fill('سالن E2E');
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
}

test('C6/C7 — the guide page opens for every role, and the locations page links to it', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.branch, false);
  await page.goto('/more/guide');
  await expect(page.getByRole('heading', { name: 'راهنمای محل‌ها و جریان کار' })).toBeVisible({ timeout: 20_000 });
  for (const t of ['گروه محل چیست؟', 'فقط یک سطح والد مجاز است', 'گروه تک‌عضوی', 'انتقال داخلی؛ فقط داخل یک گروه', 'ارسال و دریافت؛ بین دو گروه', 'تفاوت ارسال/دریافت با ثبت مصرف', 'مثال‌ها'])
    await expect(page.getByText(t).first()).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await shot(page, info, 'C6-guide-branch');

  // «بیشتر» lists the guide for a read-only viewer as well
  await signIn(page, TOKENS!.viewer, false);
  await page.goto('/more');
  const guideLink = page.getByRole('link', { name: /راهنمای محل‌ها و جریان کار گروه محل/ });
  await expect(guideLink).toBeVisible({ timeout: 20_000 });
  await guideLink.click();
  await expect(page).toHaveURL(/\/more\/guide$/);

  // admin: locations page → expanded guide → full guide; the location form explains the parent field
  await signIn(page, TOKENS!.admin, false);
  await page.goto('/more/locations');
  await page.getByRole('button', { name: /راهنمای ساختار محل‌ها/ }).click();
  await expect(page.getByText('مشاهدهٔ راهنمای کامل محل‌ها و جریان کار')).toBeVisible();
  await shot(page, info, 'C7-locations-guide-open');
  await page.getByRole('button', { name: 'محل جدید' }).click();
  await expect(page.getByText(/والد فقط از بین محل‌های بدون والد انتخاب می‌شود/)).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'راهنمای کامل' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await shot(page, info, 'C7-location-form-parent-hint');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: /مشاهدهٔ راهنمای کامل/ }).click();
  await expect(page).toHaveURL(/\/more\/guide$/);
});

test('C5 — mandatory video: consumption waits for a real recording and stores it with the usage', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.admin, false);
  await page.goto('/more/settings');
  const sw = page.getByLabel('ضبط فیلم مصرف اجباری باشد');
  await expect(sw).toBeVisible({ timeout: 20_000 });
  await sw.click();
  await page.getByRole('button', { name: 'ذخیرهٔ تنظیمات' }).click();
  await expect(page.getByText('تنظیمات ذخیره شد')).toBeVisible();
  expect(await videoRequiredInDb()).toBe(true);

  const pkg = pkgs.shift()!;
  await loginAt(page, TOKENS!.keeper);
  await toVideoStep(page, pkg.serialNo);

  await expect(page.getByText('ضبط فیلم برای ثبت مصرف اجباری است؛ ابتدا فیلم کوتاه بگیرید.')).toBeVisible();
  await expect(page.getByText('فیلم مصرف (اجباری)')).toBeVisible();
  await expect(page.getByRole('button', { name: 'ابتدا فیلم را ضبط کنید' })).toBeDisabled();
  await shot(page, info, 'C5-video-required-step');

  await page.getByRole('button', { name: 'شروع ضبط' }).click();
  await expect(page.getByRole('button', { name: /^توقف/ })).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(2300);
  await page.getByRole('button', { name: /^توقف/ }).click();
  await expect(page.getByRole('button', { name: 'ضبط دوباره' })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('video[src^="blob:"]')).toBeVisible();
  const go = page.getByRole('button', { name: 'ادامه', exact: true });
  await expect(go).toBeEnabled();
  await shot(page, info, 'C5-video-recorded');

  await go.click();
  await expect(page.getByText('فیلم: دارد')).toBeVisible();
  await shot(page, info, 'C5-video-confirm');
  await page.getByRole('button', { name: /^ثبت مصرف .* بسته$/ }).click();
  await expect(page.getByText(/مصرف ۱ بسته ثبت شد \(با فیلم\)/)).toBeVisible({ timeout: 20_000 });

  expect((await db<{ status: string }>(`SELECT status FROM "Packages" WHERE id = $1`, [pkg.id]))[0].status).toBe('used');
  const u = await latestUsage(central);
  expect(u.hasVideo).toBe(true);
  const v = (await db<{ mimeType: string; size: number; name: string }>(`SELECT "mimeType", size, name FROM "UsageVideos" WHERE "usageId" = $1`, [u.id]))[0];
  expect(v.size).toBeGreaterThan(1000);
  expect(v.mimeType).toMatch(/^video\/(webm|mp4)/);
  expect(v.name).toMatch(/^usage-.*\.(webm|mp4)$/);
});

test('C5 — turning the setting off brings back the optional path (no video)', async ({ page }) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.admin, false);
  await page.goto('/more/settings');
  const sw = page.getByLabel('ضبط فیلم مصرف اجباری باشد');
  await expect(sw).toBeVisible({ timeout: 20_000 });
  await sw.click();
  await page.getByRole('button', { name: 'ذخیرهٔ تنظیمات' }).click();
  await expect(page.getByText('تنظیمات ذخیره شد')).toBeVisible();
  expect(await videoRequiredInDb()).toBe(false);

  const pkg = pkgs.shift()!;
  await loginAt(page, TOKENS!.keeper);
  await toVideoStep(page, pkg.serialNo);
  await expect(page.getByText('ضبط فیلم اختیاری است؛ می‌توانید از این مرحله رد شوید.')).toBeVisible();
  await page.getByRole('button', { name: 'ادامه بدون فیلم' }).click();
  await expect(page.getByText('فیلم: ندارد')).toBeVisible();
  await page.getByRole('button', { name: /^ثبت مصرف .* بسته$/ }).click();
  await expect(page.getByText(/مصرف ۱ بسته ثبت شد/)).toBeVisible({ timeout: 20_000 });
  const u = await latestUsage(central);
  expect(u.hasVideo).toBe(false);
});
