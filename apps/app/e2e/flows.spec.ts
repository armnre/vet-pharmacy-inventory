import { expect, test } from '@playwright/test';
import { seedSessions, type RoleKey } from './support/sessions';
import { axe, shot, signIn } from './support/helpers';

/**
 * Round 3: the stepped flows (consumption, box send, box receive, drug request, goods receipt) per role,
 * with axe in light and dark on every redesigned screen. Runs in the mobile and desktop projects.
 */
let TOKENS: Record<RoleKey, string> | null = null;
test.beforeAll(async () => { TOKENS = await seedSessions(); });
test.describe.configure({ mode: 'serial' });

const steps = (names: string[]) => names.map(n => new RegExp(n));
async function expectStepper(page: import('@playwright/test').Page, names: string[]) {
  const list = page.getByRole('list', { name: 'مراحل' });
  await expect(list).toBeVisible({ timeout: 20_000 });
  for (const n of steps(names)) await expect(list.getByText(n)).toBeVisible();
}
async function axeBoth(page: import('@playwright/test').Page, token: string, url: string, check: () => Promise<void>, name: string) {
  for (const dark of [false, true]) {
    await signIn(page, token, dark);
    await page.goto(url);
    await check();
    expect(await axe(page), `axe ${url} ${dark ? 'dark' : 'light'}`).toEqual([]);
    await shot(page, test.info(), `${name}-${dark ? 'dark' : 'light'}`);
  }
}

test('branch: consumption stepper (location → scan) and request stepper', async ({ page }) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await axeBoth(page, TOKENS!.branch, '/out?tab=use', () => expectStepper(page, ['محدوده', 'اسکن', 'جزئیات', 'فیلم', 'تأیید']), 'branch-use');
  // geofence is off in the seed, so the location step clears itself and lands on scanning
  await expect(page.getByText('بسته‌های اسکن‌شده')).toBeVisible();
  await expect(page.getByRole('button', { name: 'ادامه' })).toBeDisabled();
  await axeBoth(page, TOKENS!.branch, '/out?tab=requests', async () => {
    await expect(page.getByText('هر درخواست برای یک دارو است؛ برای داروی دیگر درخواست جداگانه بفرستید.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('combobox', { name: /^درخواست از/ })).toBeVisible();
    await expect(page.getByRole('combobox', { name: /^دارو/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /ارسال درخواست/ })).toBeDisabled();
  }, 'branch-request');
});

test('dynamic role without consumption permission sees the reason, not the flow', async ({ page }) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.dynamic, false);
  await page.goto('/out?tab=use');
  await expect(page.getByText('به این بخش دسترسی ندارید.')).toBeVisible({ timeout: 20_000 });
});

test('keeper: send-box stepper, goods receipt tabs and box receipt stepper', async ({ page }) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.keeper, false);
  // method B (PR-2): pick a destination → a waybill draft opens → scan packages → send
  const openDraft = async () => {
    await page.getByLabel('مقصد').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'شروع اسکن بسته‌ها' }).click();
    await expectStepper(page, ['اسکن بسته‌ها', 'تحویل و توضیح', 'ارسال و چاپ حواله']);
  };
  await axeBoth(page, TOKENS!.keeper, '/out?tab=send', openDraft, 'keeper-send');
  await expect(page.getByRole('button', { name: /ادامه: ارسال/ })).toBeDisabled();
  await page.getByRole('button', { name: 'حذف پیش‌نویس' }).click();

  await axeBoth(page, TOKENS!.keeper, '/receive?mode=single', async () => {
    await expect(page.getByText('پیش‌نویس این فرم در همین مرورگر نگه داشته می‌شود.')).toBeVisible({ timeout: 20_000 });
  }, 'keeper-receive-single');
  // draft survives a reload
  await page.getByPlaceholder('OX-2291').fill('E2E-777');
  await page.reload();
  await expect(page.getByPlaceholder('OX-2291')).toHaveValue('E2E-777');
  await page.getByPlaceholder('OX-2291').fill('');

  await axeBoth(page, TOKENS!.keeper, '/receive?mode=box', () => expectStepper(page, ['باز کردن جعبه', 'بررسی محتویات', 'تأیید دریافت']), 'keeper-receive-box');
  await axeBoth(page, TOKENS!.keeper, '/receive?mode=invoice', async () => {
    await expect(page.getByRole('heading', { name: 'ورود کالا' })).toBeVisible({ timeout: 20_000 });
  }, 'keeper-receive-invoice');
});

test('admin and viewer: stock page passes axe; viewer cannot open stepped flows', async ({ page }) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await axeBoth(page, TOKENS!.admin, '/stock', async () => {
    await expect(page.getByRole('heading', { name: /انبارگردانی/ }).first()).toBeVisible({ timeout: 20_000 });
  }, 'admin-stock');
  await signIn(page, TOKENS!.viewer, false);
  await page.goto('/out?tab=use');
  await expect(page.getByRole('list', { name: 'مراحل' })).toHaveCount(0);
});
