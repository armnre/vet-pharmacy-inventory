import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { seedSessions, type RoleKey } from './support/sessions';
import { isDesktop, signIn } from './support/helpers';

/**
 * U4 — tap-count budget for the core tasks (docs/ux/CHANGELOG-UX.md).
 *
 * Every path starts at «خانه» on a fresh load and counts only real taps by the user (links and buttons);
 * page loads, selects and typing are not taps. Targets: ثبت مصرف ≤۳، ثبت حضور ≤۲، دریافت جعبه ≤۴،
 * ارسال جعبه ≤۵، ثبت درخواست ≤۵. Runs in the mobile (bottom bar + «بیشتر») and desktop (sidebar) projects.
 */
let TOKENS: Record<RoleKey, string> | null = null;
test.beforeAll(async () => { TOKENS = await seedSessions(); });
test.describe.configure({ mode: 'serial' });

class Counter {
  taps = 0;
  constructor(private page: Page, private info: TestInfo) {}

  async click(loc: Locator) {
    await loc.waitFor({ state: 'visible', timeout: 20_000 });
    this.taps++;
    await loc.click();
  }

  /** One tap on a primary navigation target: bottom-bar tab (mobile), sidebar page (desktop), or «بیشتر» then the page. */
  async go(opts: { page: string; mobileTab?: string; link?: RegExp }) {
    const name = opts.link ?? new RegExp(`^${opts.page}`);
    if (isDesktop(this.info)) {
      await this.click(this.page.getByRole('complementary', { name: 'منوی اصلی' }).getByRole('link', { name }));
      return;
    }
    if (opts.mobileTab) {
      await this.click(this.page.getByRole('navigation', { name: 'نوار پایین' }).getByRole('link', { name: opts.mobileTab, exact: true }));
      return;
    }
    await this.click(this.page.getByRole('navigation', { name: 'نوار پایین' }).getByRole('link', { name: 'بیشتر', exact: true }));
    await this.click(this.page.getByRole('main').getByRole('link', { name }));
  }
}

async function home(page: Page, token: string) {
  await signIn(page, token, false);
  // A returning user has already accepted the attendance location-privacy consent once (first visit adds 1 tap).
  await page.evaluate(() => localStorage.setItem('vet_att_consent_v1', '1'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'کار امروز' })).toBeVisible({ timeout: 20_000 });
}

test('ثبت مصرف: at most 3 taps from home (branch)', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await home(page, TOKENS!.branch);
  const c = new Counter(page, info);
  await c.go({ page: 'ثبت مصرف', mobileTab: 'ثبت مصرف' });
  await expect(page).toHaveURL(/\/use$/);
  await expect(page.getByRole('heading', { name: 'ثبت مصرف' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'مراحل' })).toBeVisible();
  console.log(`[taps] ${info.project.name} ثبت مصرف = ${c.taps}`);
  expect(c.taps, 'ثبت مصرف ≤ ۳ ضربه').toBeLessThanOrEqual(3);
});

test('ثبت درخواست دارو: at most 5 taps from home (branch)', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await home(page, TOKENS!.branch);
  const c = new Counter(page, info);
  await c.go({ page: 'درخواست', mobileTab: 'درخواست', link: /^درخواست/ });
  await expect(page).toHaveURL(/\/requests$/);
  await expect(page.getByText('هر درخواست برای یک دارو است؛ برای داروی دیگر درخواست جداگانه بفرستید.')).toBeVisible();
  await expect(page.getByRole('combobox', { name: /^دارو/ })).toBeVisible();
  console.log(`[taps] ${info.project.name} ثبت درخواست = ${c.taps}`);
  expect(c.taps, 'ثبت درخواست ≤ ۵ ضربه').toBeLessThanOrEqual(5);
});

for (const role of ['branch', 'keeper'] as const) {
  test(`ثبت حضور: at most 2 taps from home (${role})`, async ({ page }, info) => {
    test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
    await home(page, TOKENS![role]);
    const c = new Counter(page, info);
    // The home page of a tracked user has «ثبت حضور» as its first big action.
    await c.click(page.getByRole('main').getByRole('link', { name: 'ثبت حضور', exact: true }));
    await expect(page).toHaveURL(/\/attendance\?scan=/);
    await expect(page.getByRole('heading', { name: 'حضور', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /ثبت (حضور|خروج)/ })).toBeVisible();
    console.log(`[taps] ${info.project.name} ثبت حضور (${role}) = ${c.taps}`);
    expect(c.taps, 'ثبت حضور ≤ ۲ ضربه').toBeLessThanOrEqual(2);
  });
}

test('ارسال جعبه: at most 5 taps from home (keeper)', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await home(page, TOKENS!.keeper);
  const c = new Counter(page, info);
  await c.go({ page: 'ارسال جعبه', mobileTab: 'ارسال', link: /^ارسال جعبه/ });
  await expect(page).toHaveURL(/\/send$/);
  await expect(page.getByRole('heading', { name: 'ارسال جعبه' })).toBeVisible();
  await expect(page.getByLabel('مقصد')).toBeVisible();
  console.log(`[taps] ${info.project.name} ارسال جعبه = ${c.taps}`);
  expect(c.taps, 'ارسال جعبه ≤ ۵ ضربه').toBeLessThanOrEqual(5);
});

test('دریافت جعبه: at most 4 taps from home (branch)', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await home(page, TOKENS!.branch);
  const c = new Counter(page, info);
  await c.go({ page: 'دریافت جعبه' });
  await expect(page).toHaveURL(/\/receive\?mode=box/);
  const stepper = page.getByRole('list', { name: 'مراحل' });
  await expect(stepper).toBeVisible();
  await expect(stepper.getByText('باز کردن جعبه').first()).toBeVisible();
  console.log(`[taps] ${info.project.name} دریافت جعبه = ${c.taps}`);
  expect(c.taps, 'دریافت جعبه ≤ ۴ ضربه').toBeLessThanOrEqual(4);
});
