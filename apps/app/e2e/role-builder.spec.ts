import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { seedSessions, type RoleKey } from './support/sessions';
import { axe, shot, signIn } from './support/helpers';

/**
 * PR-3c (C12 + C3): the role builder on the production build behind the CSP proxy —
 * system roles are read-only and not deletable, the permission matrix disables permissions outside the
 * base pattern, the role location scope is saved, and "delete" is a soft deactivate that keeps the row.
 */
const CHROMIUM = process.env.CHROMIUM_PATH;
test.use({
  launchOptions: {
    ...(CHROMIUM ? { executablePath: CHROMIUM } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  },
});
test.describe.configure({ mode: 'serial' });

let TOKENS: Record<RoleKey, string> | null = null;
const tag = Date.now().toString().slice(-6);
const roleName = `E2E دامپزشک ${tag}`;

async function db<T>(text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}
type RoleRow = { id: string; permissions: string | null; locationIds: string | null; geoRequired: boolean; active: boolean; deletedAt: string | null };
const roleRow = async () => (await db<RoleRow>(`SELECT id, permissions, "locationIds", "geoRequired", active, "deletedAt" FROM "Roles" WHERE name = $1`, [roleName]))[0];

async function openRoles(page: Page) {
  await signIn(page, TOKENS!.admin, false);
  await page.goto('/more/roles');
  // exact: «نقش‌ها» is also a substring of the two section headings («نقش‌های سفارشی»/«نقش‌های سیستمی»)
  await expect(page.getByRole('heading', { name: 'نقش‌ها', exact: true })).toBeVisible({ timeout: 20_000 });
}

test.beforeAll(async () => {
  TOKENS = await seedSessions();
});

test('role builder: read-only system roles, permission matrix, location scope, soft deactivate', async ({ page }) => {
  test.skip(!TOKENS || !process.env.DATABASE_URL, 'DATABASE_URL not set');
  await openRoles(page);
  await expect(page.getByRole('heading', { name: 'نقش‌های سیستمی' })).toBeVisible();
  await expect(page.getByRole('main').getByText('سیستمی', { exact: true })).toHaveCount(4);
  // system roles expose no edit or deactivate controls
  await expect(page.getByRole('button', { name: /غیرفعال‌سازی نقش (مدیر سیستم|انباردار|کاربر شعبه|ناظر)/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'نقش جدید' })).toBeVisible();
  expect(await axe(page), 'axe roles list').toEqual([]);
  await shot(page, test.info(), 'role-builder-list');

  // new role from the branch pattern
  await page.getByRole('button', { name: 'نقش جدید' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'نقش جدید' })).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: /ارسال جعبه/ })).toBeDisabled();
  await expect(dialog.getByRole('checkbox', { name: /مدیریت داروها/ })).toBeDisabled();
  await expect(dialog.getByRole('checkbox', { name: /ثبت مصرف/ })).toBeEnabled();
  await expect(dialog.getByRole('checkbox', { name: /ثبت مصرف/ })).toBeChecked();
  await dialog.getByPlaceholder('مثلاً دامپزشک').fill(roleName);
  // take one permission away and narrow the role to one location
  await dialog.getByRole('checkbox', { name: /ثبت مصرف/ }).uncheck();
  const scope = dialog.getByRole('group', { name: /محدودهٔ محل‌ها/ });
  const firstLoc = scope.getByRole('checkbox').first();
  await firstLoc.check();
  expect(await axe(page), 'axe role dialog').toEqual([]);
  await shot(page, test.info(), 'role-builder-dialog');
  await dialog.getByRole('button', { name: 'ذخیره' }).click();
  await expect(page.getByText('نقش ذخیره شد')).toBeVisible();
  await expect(dialog).toBeHidden();
  const editBtn = page.getByRole('main').getByRole('button', { name: roleName, exact: true });
  await expect(editBtn).toBeVisible();

  const saved = await roleRow();
  expect(saved).toBeTruthy();
  const perms = JSON.parse(saved.permissions ?? '[]') as string[];
  expect(perms).not.toContain('consume');
  expect(perms).toEqual(expect.arrayContaining(['request', 'box-receive', 'scan', 'stock-view']));
  expect(perms).not.toContain('send');
  expect(JSON.parse(saved.locationIds ?? '[]')).toHaveLength(1);
  expect(saved.geoRequired).toBe(true);
  expect(saved.active).toBe(true);

  // reopen: the saved matrix and scope come back as saved
  await editBtn.click();
  const edit = page.getByRole('dialog');
  await expect(edit.getByRole('heading', { name: `ویرایش نقش «${roleName}»` })).toBeVisible();
  await expect(edit.getByRole('checkbox', { name: /ثبت مصرف/ })).not.toBeChecked();
  await expect(edit.getByRole('checkbox', { name: /دریافت جعبه/ })).toBeChecked();
  await expect(edit.getByRole('group', { name: /محدودهٔ محل‌ها/ }).getByRole('checkbox', { checked: true })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(edit).toBeHidden();

  // "delete" is a soft deactivate: confirm in-app, row stays in the database with deletedAt
  await page.getByRole('button', { name: `غیرفعال‌سازی نقش ${roleName}` }).click();
  const alert = page.getByRole('alertdialog');
  await expect(alert.getByRole('heading', { name: `غیرفعال‌سازی نقش «${roleName}»` })).toBeVisible();
  await alert.getByRole('button', { name: 'غیرفعال‌سازی', exact: true }).click();
  await expect(page.getByText('نقش غیرفعال شد')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: `غیرفعال‌سازی نقش ${roleName}` })).toHaveCount(0);
  await expect(editBtn.locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]').getByText('غیرفعال', { exact: true })).toBeVisible();
  const gone = await roleRow();
  expect(gone).toBeTruthy();
  expect(gone.active).toBe(false);
  expect(gone.deletedAt).not.toBeNull();
  await shot(page, test.info(), 'role-builder-deactivated');
});
