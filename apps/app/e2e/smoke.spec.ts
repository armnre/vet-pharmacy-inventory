import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Demo staff created by `SEED_DEMO=true npm run db:seed`. In demo-SMS mode the admin may only sign in
// with username + password (DEMO_OTP_ADMIN_REQUIRES_PASSWORD), so the SMS-code test uses the demo keeper.
const OTP_PHONE = process.env.E2E_OTP_PHONE || '09120000002';

test('health endpoint answers', async ({ request }) => {
  const r = await request.get('/api/v1/health');
  expect(r.status()).toBe(200);
  expect(await r.json()).toMatchObject({ status: 'ok', db: 'ok' });
});

test('login page has no serious accessibility violations', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByLabel('شماره موبایل')).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const serious = results.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map(v => `${v.id}: ${v.help}`)).toEqual([]);
});

test('sign in with the demo SMS code, then sign out', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill(OTP_PHONE);
  await page.getByRole('button', { name: 'دریافت کد ورود' }).click();
  const code = (await page.locator('b.font-mono').innerText()).trim();
  expect(code).toMatch(/^\d{6}$/);
  await page.getByLabel('کد ورود').fill(code);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('navigation', { name: 'نوار پایین' }).getByRole('link', { name: 'خانه' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'خروج از حساب' }).click();
  await page.getByRole('button', { name: /خروج/ }).last().click();
  await expect(page).toHaveURL(/\/login/);
});

test('a wrong code is refused', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill('09120000005');
  await page.getByRole('button', { name: 'دریافت کد ورود' }).click();
  const code = (await page.locator('b.font-mono').innerText()).trim();
  await page.getByLabel('کد ورود').fill(code === '000000' ? '111111' : '000000');
  await expect(page.getByText(/کد نادرست است/)).toBeVisible();
});

test('PWA: manifest and service worker are served and registered', async ({ page, request }) => {
  const m = await request.get('/manifest.webmanifest');
  expect(m.status()).toBe(200);
  expect((await m.json()).display).toBe('standalone');
  const sw = await request.get('/sw.js');
  expect(sw.status()).toBe(200);
  await page.goto('/login');
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), { timeout: 10_000 }).toBeGreaterThan(0);
});
