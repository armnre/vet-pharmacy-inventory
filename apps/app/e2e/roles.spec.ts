import { expect, test } from '@playwright/test';
import { seedSessions, type RoleKey } from './support/sessions';
import { axe, isDesktop, shot, signIn } from './support/helpers';

/**
 * Home page and menu per role, forbidden actions hidden, axe in light/dark.
 * Runs in both projects: "mobile" (Pixel 7) and "desktop" (Desktop Chrome).
 * Session tokens are created in the test database itself (support/sessions.ts), so this runs in CI.
 */
let TOKENS: Record<RoleKey, string> | null = null;
test.beforeAll(async () => { TOKENS = await seedSessions(); });

type Case = { role: string; tabs: string[]; heading: string[]; hidden: string[]; menu: string[]; noMenu: string[] };
const CASES: Case[] = [
  { role: 'admin', tabs: ['خانه', 'انبارگردانی', 'اسکن', 'گزارش‌ها', 'بیشتر'], heading: ['هشدارهای مهم', 'منتظر اقدام'], hidden: [], menu: ['عملیات انبار', 'خرید و تأمین', 'گزارش‌ها', 'مدیریت سامانه'], noMenu: [] },
  { role: 'keeper', tabs: ['خانه', 'ورود کالا', 'ارسال', 'اسکن', 'بیشتر'], heading: ['جعبه‌های در راه برای دریافت'], hidden: [], menu: ['عملیات انبار', 'خرید و تأمین', 'گزارش‌ها'], noMenu: ['مدیریت سامانه'] },
  { role: 'branch', tabs: ['خانه', 'ثبت مصرف', 'درخواست', 'اسکن', 'بیشتر'], heading: ['جعبه‌های در راه برای من', 'آخرین درخواست‌های من'], hidden: [], menu: ['عملیات انبار', 'خرید و تأمین'], noMenu: ['مدیریت سامانه'] },
  { role: 'dynamic', tabs: ['خانه', 'درخواست', 'اسکن', 'بیشتر'], heading: ['آخرین درخواست‌های من'], hidden: ['ثبت مصرف'], menu: ['خرید و تأمین'], noMenu: ['مدیریت سامانه'] },
  { role: 'viewer', tabs: ['خانه', 'انبارگردانی', 'گزارش‌ها', 'بیشتر'], heading: ['خلاصه‌ی موجودی', 'هشدارها'], hidden: ['ثبت مصرف', 'ورود کالا', 'درخواست دارو از انبار'], menu: ['عملیات انبار', 'خرید و تأمین', 'گزارش‌ها'], noMenu: ['مدیریت سامانه'] },
];

test.describe.configure({ mode: 'serial' });

for (const c of CASES) {
  test(`role ${c.role}: home, bottom bar, «بیشتر» menu, axe`, async ({ page }) => {
    test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
    const desk = isDesktop(test.info());
    for (const dark of [false, true]) {
      const mode = dark ? 'dark' : 'light';
      await signIn(page, TOKENS![c.role as RoleKey], dark);
      await page.goto('/');
      for (const h of c.heading) await expect(page.getByRole('heading', { name: h })).toBeVisible({ timeout: 20_000 });
      const bar = page.getByRole('navigation', { name: 'نوار پایین' });
      if (desk) {
        await expect(bar).toBeHidden();
        await expect(page.getByRole('complementary', { name: 'منوی اصلی' })).toBeVisible();
      } else {
        await expect(bar.getByRole('link')).toHaveText(c.tabs);
      }
      for (const h of c.hidden) await expect(page.getByRole('main').getByRole('link', { name: h, exact: true })).toHaveCount(0);
      expect(await axe(page), `axe home ${mode}`).toEqual([]);
      await shot(page, test.info(), `${c.role}-home-${mode}`);

      await page.goto('/more');
      for (const m of c.menu) await expect(page.getByRole('main').getByRole('button', { name: new RegExp(m) })).toBeVisible();
      for (const m of c.noMenu) await expect(page.getByRole('main').getByRole('button', { name: new RegExp(m) })).toHaveCount(0);
      expect(await axe(page), `axe more ${mode}`).toEqual([]);
      if (!dark) await shot(page, test.info(), `${c.role}-more`);
    }
  });
}

test('Ctrl+K finds only allowed pages', async ({ page }) => {
  test.skip(!TOKENS || !isDesktop(test.info()), 'desktop project with DATABASE_URL only');
  await signIn(page, TOKENS!.keeper, false);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'کار امروز' })).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Control+k');
  const box = page.getByRole('textbox', { name: 'جستجوی صفحه‌ها' });
  await box.fill('کاربران');
  await expect(page.getByText('صفحه‌ای پیدا نشد.')).toBeVisible();
  await box.fill('موجودی');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/stock/);
});
