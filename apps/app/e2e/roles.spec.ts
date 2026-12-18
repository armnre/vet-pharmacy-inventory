import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * Round 2: home page and menu per role, forbidden actions hidden, axe in light/dark at mobile and desktop width.
 * Needs E2E_TOKENS = JSON {admin, keeper, branch, viewer, dynamic} of valid session tokens (see docs/AUDIT.md);
 * "dynamic" is a custom role on base "branch" with canConsume = false, canRequest = true.
 */
const TOKENS = process.env.E2E_TOKENS ? (JSON.parse(process.env.E2E_TOKENS) as Record<string, string>) : null;
const SHOTS = process.env.E2E_SCREENSHOTS_DIR;

type Case = { role: string; tabs: string[]; heading: string[]; hidden: string[]; menu: string[]; noMenu: string[] };
const CASES: Case[] = [
  { role: 'admin', tabs: ['خانه', 'موجودی', 'اسکن', 'گزارش‌ها', 'بیشتر'], heading: ['هشدارهای مهم', 'منتظر اقدام'], hidden: [], menu: ['عملیات انبار', 'خرید و تأمین', 'گزارش‌ها', 'مدیریت سامانه'], noMenu: [] },
  { role: 'keeper', tabs: ['خانه', 'ورود', 'خروج', 'اسکن', 'بیشتر'], heading: ['جعبه‌های در راه برای دریافت'], hidden: [], menu: ['عملیات انبار', 'خرید و تأمین', 'گزارش‌ها'], noMenu: ['مدیریت سامانه'] },
  { role: 'branch', tabs: ['خانه', 'ثبت مصرف', 'درخواست', 'اسکن', 'بیشتر'], heading: ['جعبه‌های در راه برای من', 'آخرین درخواست‌های من'], hidden: [], menu: ['عملیات انبار', 'خرید و تأمین'], noMenu: ['مدیریت سامانه'] },
  { role: 'dynamic', tabs: ['خانه', 'درخواست', 'اسکن', 'بیشتر'], heading: ['آخرین درخواست‌های من'], hidden: ['ثبت مصرف'], menu: ['خرید و تأمین'], noMenu: ['مدیریت سامانه'] },
  { role: 'viewer', tabs: ['خانه', 'موجودی', 'گزارش‌ها', 'بیشتر'], heading: ['خلاصه‌ی موجودی', 'هشدارها'], hidden: ['ثبت مصرف', 'ورود کالا', 'درخواست دارو از انبار'], menu: ['عملیات انبار', 'خرید و تأمین', 'گزارش‌ها'], noMenu: ['مدیریت سامانه'] },
];

async function signIn(page: Page, token: string, dark: boolean) {
  await page.goto('/login');
  await page.evaluate(([t, d]) => { localStorage.setItem('vet_token', t); localStorage.setItem('vet_theme', d ? 'dark' : 'light'); }, [token, dark ? '1' : ''] as const);
}

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

test.describe.configure({ mode: 'serial' });

for (const c of CASES) {
  test(`role ${c.role}: home, bottom bar, «بیشتر» menu, axe`, async ({ page }) => {
    test.skip(!TOKENS?.[c.role], 'E2E_TOKENS not set');
    for (const dark of [false, true]) {
      await signIn(page, TOKENS![c.role], dark);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/');
      for (const h of c.heading) await expect(page.getByRole('heading', { name: h })).toBeVisible({ timeout: 20_000 });
      const bar = page.getByRole('navigation', { name: 'نوار پایین' });
      await expect(bar.getByRole('link')).toHaveText(c.tabs);
      for (const h of c.hidden) await expect(page.getByRole('main').getByRole('link', { name: h, exact: true })).toHaveCount(0);
      expect(await axe(page), `axe home mobile ${dark ? 'dark' : 'light'}`).toEqual([]);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${c.role}-home-mobile-${dark ? 'dark' : 'light'}.png`, fullPage: true });

      await page.goto('/more');
      for (const m of c.menu) await expect(page.getByRole('button', { name: new RegExp(m) })).toBeVisible();
      for (const m of c.noMenu) await expect(page.getByRole('button', { name: new RegExp(m) })).toHaveCount(0);
      expect(await axe(page), `axe more mobile ${dark ? 'dark' : 'light'}`).toEqual([]);
      if (SHOTS && !dark) await page.screenshot({ path: `${SHOTS}/${c.role}-more-mobile.png`, fullPage: true });

      await page.setViewportSize({ width: 1366, height: 900 });
      await page.goto('/');
      await expect(bar).toBeHidden();
      await expect(page.getByRole('complementary', { name: 'منوی اصلی' })).toBeVisible();
      expect(await axe(page), `axe home desktop ${dark ? 'dark' : 'light'}`).toEqual([]);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${c.role}-home-desktop-${dark ? 'dark' : 'light'}.png`, fullPage: true });
    }
  });
}

test('Ctrl+K finds only allowed pages', async ({ page }) => {
  test.skip(!TOKENS?.keeper, 'E2E_TOKENS not set');
  await signIn(page, TOKENS!.keeper, false);
  await page.setViewportSize({ width: 1366, height: 900 });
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
