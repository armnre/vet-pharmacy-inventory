import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { seedSessions, TEST_PHONES } from './support/sessions';
import { ensureBranch, makePackages, packageStatus } from './support/fixtures';

// Full business flows through the UI on the production build (behind the real CSP), checked in the database.
test.skip(!process.env.DATABASE_URL, 'needs DATABASE_URL of the server under test');
test.describe.configure({ mode: 'serial' });

let tokens: Awaited<ReturnType<typeof seedSessions>>;
let central = '', branch = '';

test.beforeAll(async () => {
  ({ central, branch } = await ensureBranch());
  tokens = await seedSessions();
  // the branch test user works at the E2E branch (sessions.ts picks the first branch it finds)
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query(`UPDATE "Staff" SET "locationIds" = $1 WHERE phone = $2`, [JSON.stringify([branch]), TEST_PHONES.branch]);
  await c.end();
});

async function as(page: Page, role: 'keeper' | 'branch', path: string) {
  await page.goto('/login');
  await page.evaluate(([t, l]) => { localStorage.setItem('vet_token', t); localStorage.setItem('vet_loc', l); }, [tokens![role], role === 'keeper' ? central : branch] as const);
  await page.goto(path);
}
const scan = async (page: Page, code: string) => {
  const box = page.getByPlaceholder(/سریال یا QR/).first();
  await box.fill(code);
  await box.press('Enter');
};
const confirm = (page: Page) => page.getByRole('alertdialog').getByRole('button', { name: 'تایید' }).click();

async function sendDraft(page: Page, codes: string[]) {
  for (const [i, c] of codes.entries()) {
    await scan(page, c);
    await expect(page.locator('[aria-live="polite"]').first()).toContainText(new Intl.NumberFormat('fa-IR').format(i + 1));
  }
  await page.getByRole('button', { name: /ادامه: ارسال/ }).click();
  await page.getByRole('button', { name: /ارسال و چاپ حواله/ }).click();
  await expect(page.getByText(/ارسال شد؛ بسته‌ها/).first()).toBeVisible();
}

async function receiveAll(page: Page, waybillFrom: string) {
  await as(page, 'branch', '/receive?mode=box');
  await page.getByText(waybillFrom).first().click();
  await page.getByRole('button', { name: /تأیید دریافت/ }).click();
  await confirm(page);
  await expect(page.getByText('دریافت تأیید شد.').first()).toBeVisible();
}

test('send → receive: keeper sends a waybill, branch confirms, packages move', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'one run is enough; the flow writes data');
  const { packages } = await makePackages(central, 2);
  await as(page, 'keeper', '/out?tab=send');
  await page.getByLabel('مقصد').selectOption(branch);
  await page.getByRole('button', { name: 'شروع اسکن بسته‌ها' }).click();
  await sendDraft(page, packages.map(p => p.qr));
  for (const p of packages) expect(await packageStatus(p.id)).toMatchObject({ status: 'transit' });

  await receiveAll(page, 'انبار مرکزی');
  for (const p of packages) expect(await packageStatus(p.id)).toMatchObject({ status: 'active', locationId: branch });
  console.log(`send→receive: ${packages.length} packages central → branch, now in stock at branch`);
});

test('request → approve (changed qty) → prepare → send → receive', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'one run is enough; the flow writes data');
  const { itemId, itemName, packages } = await makePackages(central, 3);

  // branch asks for 2
  await as(page, 'branch', '/out?tab=requests');
  await page.getByRole('button', { name: 'ادامه' }).click();
  await page.locator('select').filter({ hasText: 'انتخاب دارو' }).first().selectOption(itemId);
  await page.getByLabel('تعداد').first().fill('2');
  await page.getByRole('button', { name: 'ادامه' }).click();
  await page.getByRole('button', { name: /ادامه بدون پیوست/ }).click();
  await page.getByRole('button', { name: 'ارسال درخواست' }).click();
  await expect(page.getByText(/درخواست #.* ثبت شد/).first()).toBeVisible();

  // keeper raises it to 3, approves, prepares a box
  await as(page, 'keeper', '/out?tab=requests');
  await page.getByText(`${itemName} ×`).first().click();
  await page.getByLabel('تعداد تاییدی').fill('3');
  await page.getByRole('button', { name: /تایید با تعداد جدید/ }).click();
  await expect(page.getByRole('button', { name: /آماده‌سازی و بستن جعبه/ })).toBeVisible();
  await page.getByRole('button', { name: /آماده‌سازی و بستن جعبه/ }).click();
  await page.getByText('بر اساس درخواست').first().click();
  await sendDraft(page, packages.map(p => p.qr));

  await receiveAll(page, 'انبار مرکزی');
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  const r = (await c.query(`SELECT status, quantity, "approvedQty" FROM "Requests" WHERE "itemId" = $1`, [itemId])).rows[0];
  await c.end();
  expect(r).toMatchObject({ status: 'done', quantity: 2, approvedQty: 3 });
  for (const p of packages) expect(await packageStatus(p.id)).toMatchObject({ status: 'active', locationId: branch });
  console.log(`request→approve→send→receive: asked 2, approved 3, request=${r.status}, ${packages.length} packages at branch`);
});
