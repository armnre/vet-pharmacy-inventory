import { expect, test, type Page } from '@playwright/test';
import { seedSessions, type RoleKey } from '../e2e/support/sessions';

/**
 * Visual regression (U7/U8): the main screens of every role, mobile and desktop, light and dark.
 * Runs with playwright.visual.config.ts against a production build behind the CSP proxy (see the config).
 * The screenshots are deterministic: seeded demo data, bundled Vazirmatn font, animations disabled.
 */
let TOKENS: Record<RoleKey, string> | null = null;
test.beforeAll(async () => { TOKENS = await seedSessions(); });

type Screen = { role: RoleKey; url: string; name: string; ready: RegExp };
const SCREENS: Screen[] = [
  { role: 'admin', url: '/', name: 'admin-home', ready: /کار امروز/ },
  { role: 'admin', url: '/more', name: 'admin-more', ready: /بیشتر|حساب/ },
  { role: 'admin', url: '/more/settings', name: 'admin-settings', ready: /تنظیمات سیستم/ },
  { role: 'keeper', url: '/', name: 'keeper-home', ready: /کار امروز/ },
  { role: 'keeper', url: '/send', name: 'keeper-send', ready: /ارسال جعبه/ },
  { role: 'keeper', url: '/goods-in', name: 'keeper-goods-in', ready: /ورود کالا/ },
  { role: 'branch', url: '/', name: 'branch-home', ready: /کار امروز/ },
  { role: 'branch', url: '/use', name: 'branch-use', ready: /ثبت مصرف/ },
  { role: 'branch', url: '/requests', name: 'branch-requests', ready: /درخواست دارو/ },
  { role: 'branch', url: '/attendance', name: 'branch-attendance', ready: /حضور/ },
  { role: 'branch', url: '/receive?mode=box', name: 'branch-receive-box', ready: /دریافت جعبه/ },
  { role: 'viewer', url: '/', name: 'viewer-home', ready: /کار امروز/ },
  { role: 'viewer', url: '/stock', name: 'viewer-stock', ready: /انبارگردانی/ },
];

async function open(page: Page, token: string, dark: boolean, url: string, ready: RegExp) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.evaluate(([t, d]) => {
    localStorage.setItem('vet_token', t);
    localStorage.setItem('vet_theme', d ? '1' : '');
    localStorage.setItem('vet_att_consent_v1', '1');
  }, [token, dark ? '1' : ''] as const);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: ready }).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
}

for (const dark of [false, true]) {
  for (const s of SCREENS) {
    test(`visual ${s.name} ${dark ? 'dark' : 'light'}`, async ({ page }) => {
      test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
      await open(page, TOKENS![s.role], dark, s.url, s.ready);
      await expect(page).toHaveScreenshot(`${s.name}-${dark ? 'dark' : 'light'}.png`, { fullPage: true });
    });
  }
}
