import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedSessions, type RoleKey } from './support/sessions';
import { ensureBranch, makePackages } from './support/fixtures';
import { labelToPng } from './support/frames';
import { axe, shot, signIn } from './support/helpers';

/**
 * PR-3a (C1/C2): reprint labels from the package card (single), the batch page (all / row range / selection),
 * the stock list (multi-select) and the waybill (covered in qr-layers); preview, copies, system log;
 * label settings (A4 columns/rows/margins, fields, font, QR size with the A4 warning); render + decode.
 */
let TOKENS: Record<RoleKey, string> | null = null;
test.describe.configure({ mode: 'serial' });

const tag = Date.now().toString().slice(-6);
const drugName = `داروی چاپ مجدد ${tag}`;
let central = '';
let batchId = '';
let dir = '';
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

const login = async (page: Page, token: string) => {
  await signIn(page, token, false);
  await page.evaluate(l => localStorage.setItem('vet_loc', l), central);
};

/** Renders a PNG screenshot through the app's own photo scanner (real wasm/jsQR decoder under CSP). */
async function decodeWithApp(page: Page, png: Buffer, name: string, rotateDeg = 0) {
  const file = join(dir, `${name}.png`);
  await labelToPng(page, png, rotateDeg ? { rotateDeg, scale: 0.95 } : {}, file);
  await page.goto('/scan');
  await page.getByRole('button', { name: 'اسکن با دوربین' }).first().click();
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page).toHaveURL(/\/scan\?code=/, { timeout: 30_000 });
  return new URL(page.url()).searchParams.get('code') ?? '';
}

test.beforeAll(async () => {
  TOKENS = await seedSessions();
  if (!TOKENS) return;
  ({ central } = await ensureBranch());
  const made = await makePackages(central, 5, drugName);
  pkgs = made.packages;
  batchId = (await db<{ batchId: string }>('SELECT "batchId" FROM "Packages" WHERE id = $1', [pkgs[0].id]))[0].batchId;
  dir = mkdtempSync(join(tmpdir(), 'vet-reprint-'));
});

// keep the shared database clean for the specs that run after this file
test.afterAll(async () => {
  if (!process.env.DATABASE_URL) return;
  await db(`UPDATE "Settings" SET "labelColumns" = 4, "labelRows" = 8, "labelMarginMm" = 6, "labelFontPx" = 10, "labelQrMm" = 0, "labelShowItem" = true, "labelShowBatch" = true, "labelShowExpiry" = true, "labelShowManual" = true WHERE key = 'general'`);
  await new Promise(r => setTimeout(r, 5300));
});

test('C1: single reprint from the package card — preview, copies, package-only toggle, system log', async ({ page }, testInfo) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  const p = pkgs[0];
  const serial = `P-${p.serialNo}`;
  await login(page, TOKENS!.keeper);
  await page.goto(`/scan?code=${encodeURIComponent(p.qr)}`);
  const cardBtn = page.getByRole('button', { name: 'چاپ مجدد برچسب' });
  await expect(cardBtn).toBeVisible({ timeout: 20_000 });
  await cardBtn.click();

  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText(`چاپ مجدد برچسب ${serial}`)).toBeVisible();
  const only = dlg.getByLabel('فقط برچسب بسته‌ها (بدون برچسب QR بچ)');
  await expect(only).toBeChecked();
  await dlg.getByRole('button', { name: 'ساخت پیش‌نمایش برچسب‌ها' }).click();
  const labels = dlg.locator('.label');
  await expect(labels).toHaveCount(1, { timeout: 20_000 });
  await expect(labels.first()).toContainText(serial);
  await expect(labels.first()).toContainText(drugName);
  await expect(labels.first()).toContainText('کد دستی');
  await expect(labels.first()).not.toContainText('QR بچ');
  await shot(page, testInfo, 'C1-package-reprint-single');

  // copies: 3 identical labels
  await dlg.getByRole('button', { name: 'تغییر تنظیمات چاپ' }).click();
  await dlg.getByLabel('تعداد نسخه').selectOption('3');
  await dlg.getByRole('button', { name: 'ساخت پیش‌نمایش برچسب‌ها' }).click();
  await expect(labels).toHaveCount(3, { timeout: 20_000 });
  await expect(dlg.getByText('پیش‌نمایش: ۳ برچسب (۳ نسخه)')).toBeVisible();
  await expect(labels.nth(0)).toContainText(serial);
  await expect(labels.nth(2)).toContainText(serial);
  expect(await axe(page)).toEqual([]);
  await shot(page, testInfo, 'C1-package-reprint-3copies');

  // with the batch QR label included as well: (1 batch + 1 package) × 3 copies = 6 labels
  await dlg.getByRole('button', { name: 'تغییر تنظیمات چاپ' }).click();
  await only.uncheck();
  await dlg.getByRole('button', { name: 'ساخت پیش‌نمایش برچسب‌ها' }).click();
  await expect(labels).toHaveCount(6, { timeout: 20_000 });
  await expect(labels.first()).toContainText('QR بچ');

  // system log: who reprinted what, with the copy count (no secrets)
  const logs = await db<{ summary: string; type: string }>(
    `SELECT summary, type FROM "AuditLog" WHERE "staffName" = $1 AND summary LIKE $2 ORDER BY "createdAt" DESC LIMIT 5`,
    ['انباردار آزمون', 'چاپ مجدد 1 برچسب (3 نسخه) در %'],
  );
  expect(logs.length).toBeGreaterThanOrEqual(1);
  expect(logs[0].type).toBe('admin');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('C1/C2: batch page — scanned from the printed batch label, then reprint all / row range / selection', async ({ page }, testInfo) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  test.setTimeout(180_000);
  const serials = pkgs.map(p => `P-${p.serialNo}`);
  await login(page, TOKENS!.keeper);
  await page.setViewportSize({ width: 1280, height: 900 });

  // The batch QR is signed, so take it from the real printed batch label with the app's own scanner.
  await page.goto('/more/labels');
  const bSearch = page.getByPlaceholder('جستجوی دارو یا بچ');
  await expect(bSearch).toBeVisible({ timeout: 20_000 });
  await bSearch.fill(drugName);
  await page.getByText(drugName).first().click();
  await expect(page.locator('.label').first()).toBeVisible({ timeout: 20_000 });
  const batchLabel = await page.locator('.label').first().screenshot();
  const batchCode = await decodeWithApp(page, batchLabel, 'batch-label');
  expect(batchCode).toBeTruthy();
  expect(batchCode).toContain(`B-${batchId}.`);

  // now on /scan?code=<batch code>: batch card with packages + the reprint section
  await expect(page.getByText('بسته‌های این بچ')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/چاپ مجدد برچسب در/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'چاپ همه' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'چاپ انتخاب‌شده‌ها (۰)' })).toBeDisabled();
  for (const s of serials) await expect(page.getByLabel(`انتخاب بسته ${s}`)).toBeVisible();

  // invalid range is rejected with a clear message
  await page.getByLabel('از ردیف').fill('4');
  await page.getByLabel('تا ردیف').fill('2');
  await page.getByRole('button', { name: 'چاپ بازه' }).click();
  await expect(page.getByText(/بازه را درست وارد کنید/)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // range rows 2..4: 3 packages + the batch label
  await page.getByLabel('از ردیف').fill('2');
  await page.getByLabel('تا ردیف').fill('4');
  await page.getByRole('button', { name: 'چاپ بازه' }).click();
  let dlg = page.getByRole('dialog');
  await expect(dlg.getByText('چاپ بازهٔ ردیف ۲ تا ۴')).toBeVisible();
  await dlg.getByRole('button', { name: 'ساخت پیش‌نمایش برچسب‌ها' }).click();
  await expect(dlg.locator('.label')).toHaveCount(4, { timeout: 20_000 });
  await expect(dlg.locator('.label').first()).toContainText('QR بچ');
  for (const i of [1, 2, 3]) await expect(dlg.locator('.label').nth(i)).toContainText(serials[i]);
  await shot(page, testInfo, 'C1-batch-reprint-range');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // selection: rows 1 and 5
  await page.getByLabel(`انتخاب بسته ${serials[0]}`).check();
  await page.getByLabel(`انتخاب بسته ${serials[4]}`).check();
  await page.getByRole('button', { name: 'چاپ انتخاب‌شده‌ها (۲)' }).click();
  dlg = page.getByRole('dialog');
  await expect(dlg.getByText('چاپ ۲ برچسب انتخاب‌شده')).toBeVisible();
  await dlg.getByRole('button', { name: 'ساخت پیش‌نمایش برچسب‌ها' }).click();
  await expect(dlg.locator('.label')).toHaveCount(3, { timeout: 20_000 });
  await expect(dlg.locator('.label').nth(1)).toContainText(serials[0]);
  await expect(dlg.locator('.label').nth(2)).toContainText(serials[4]);
  await shot(page, testInfo, 'C1-batch-reprint-selected');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // all 5 packages + batch label on one A4 page (default 4 columns × 8 rows = 32 per page)
  await page.getByRole('button', { name: 'چاپ همه' }).click();
  dlg = page.getByRole('dialog');
  await expect(dlg.getByText('چاپ همهٔ ۵ برچسب این بچ')).toBeVisible();
  await dlg.getByRole('button', { name: 'ساخت پیش‌نمایش برچسب‌ها' }).click();
  await expect(dlg.locator('.label')).toHaveCount(6, { timeout: 20_000 });
  await expect(dlg.locator('.label-page')).toHaveCount(1);
  for (const s of serials) await expect(dlg.locator('.label').filter({ hasText: s }).first()).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await shot(page, testInfo, 'C1-batch-reprint-all');
});

test('C1: stock list — multi-select packages and reprint their labels', async ({ page }, testInfo) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  const s1 = `P-${pkgs[1].serialNo}`;
  const s3 = `P-${pkgs[3].serialNo}`;
  await login(page, TOKENS!.keeper);
  await page.goto('/stock');
  const search = page.getByPlaceholder('جستجوی دارو، بچ، شرکت یا تامین‌کننده');
  await expect(search).toBeVisible({ timeout: 20_000 });
  await search.fill(drugName);
  const details = page.locator('details').filter({ hasText: 'نمایش ۵ بسته و انتخاب برای چاپ' });
  await expect(details).toBeVisible({ timeout: 20_000 });
  await details.locator('summary').click();
  await page.getByLabel(`انتخاب بسته ${s1}`).check();
  await page.getByLabel(`انتخاب بسته ${s3}`).check();
  await expect(page.getByText('۲ بسته برای چاپ انتخاب شده')).toBeVisible();
  await shot(page, testInfo, 'C1-stock-multi-select');
  await page.getByRole('button', { name: 'چاپ برچسب انتخاب‌شده‌ها' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('چاپ مجدد ۲ برچسب انتخاب‌شده')).toBeVisible();
  await dlg.getByRole('button', { name: 'ساخت پیش‌نمایش برچسب‌ها' }).click();
  // 2 chosen packages + the batch label (stock reprint leaves «فقط برچسب بسته‌ها» unchecked)
  await expect(dlg.locator('.label')).toHaveCount(3, { timeout: 20_000 });
  await expect(dlg.locator('.label').nth(1)).toContainText(s1);
  await expect(dlg.locator('.label').nth(2)).toContainText(s3);
  await shot(page, testInfo, 'C1-stock-reprint-preview');
});

test('C2: label settings — A4 rows/margin/columns, font, QR size warning, field toggles; the rendered label decodes', async ({ page }, testInfo) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  test.setTimeout(180_000);
  await login(page, TOKENS!.admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/more/settings');
  await expect(page.getByText('برچسب QR').first()).toBeVisible({ timeout: 20_000 });

  const hint = page.locator('[role="alert"], [role="status"]').filter({ hasText: 'اندازهٔ QR در این تنظیمات' });
  await expect(hint).toHaveAttribute('role', 'status');
  await expect(hint).toContainText('۴ ستون، ۸ ردیف و حاشیهٔ ۶ میلی‌متر');

  // QR larger than the A4 cell → clamped with an explicit A4 warning
  const qr = page.getByLabel('اندازهٔ QR (میلی‌متر)', { exact: true });
  await qr.fill('40');
  await expect(hint).toHaveAttribute('role', 'alert');
  await expect(hint).toContainText('جا نمی‌شود');
  // QR too small to scan → «ممکن است خوانده نشود» warning
  await qr.fill('6');
  await expect(hint).toContainText('ممکن است خوانده نشود');
  // shrink the A4 cells with many rows → the A4 QR falls below the scannable minimum
  await qr.fill('0');
  await page.getByLabel('تعداد ردیف در چاپ A4', { exact: true }).fill('20');
  await page.getByLabel('تعداد ستون در چاپ A4', { exact: true }).fill('6');
  await expect(hint).toHaveAttribute('role', 'alert');
  await expect(hint).toContainText('ممکن است خوانده نشود');

  // a valid custom layout: 4×6 with 8 mm margins, 11 px font, 22 mm QR, manual code and expiry hidden
  await page.getByLabel('تعداد ستون در چاپ A4', { exact: true }).fill('4');
  await page.getByLabel('تعداد ردیف در چاپ A4', { exact: true }).fill('6');
  await page.getByLabel('حاشیهٔ صفحهٔ A4 (میلی‌متر)', { exact: true }).fill('8');
  await page.getByLabel('اندازهٔ قلم برچسب (پیکسل)', { exact: true }).fill('11');
  await qr.fill('22');
  await expect(hint).toHaveAttribute('role', 'status');
  await page.getByRole('switch', { name: 'نمایش کد دستی روی برچسب' }).click();
  await page.getByRole('switch', { name: 'نمایش تاریخ انقضا روی برچسب' }).click();
  await shot(page, testInfo, 'C2-settings-label');
  await page.getByRole('button', { name: /ذخیرهٔ تنظیمات/ }).click();
  await expect(page.getByText('تنظیمات ذخیره شد')).toBeVisible({ timeout: 20_000 });

  // the saved layout shows up in the real label sheet
  await page.goto('/more/labels');
  const search = page.getByPlaceholder('جستجوی دارو یا بچ');
  await expect(search).toBeVisible({ timeout: 20_000 });
  await search.fill(drugName);
  await page.getByText(drugName).first().click();
  const sheet = page.locator('.label-sheet');
  await expect(sheet.locator('.label').first()).toBeVisible({ timeout: 20_000 });
  const pageEl = sheet.locator('.label-page').first();
  // (297 − 2×8 − 5×3) / 6 = 44.33 mm per row
  await expect(pageEl).toHaveAttribute('style', /grid-auto-rows:\s*44\.3mm/);
  await expect(pageEl).toHaveAttribute('style', /repeat\(4, minmax\(0px, 1fr\)\)/);
  const label = sheet.locator('.label').nth(1);
  await expect(label).toHaveAttribute('style', /font-size:\s*11px/);
  await expect(label).toHaveAttribute('style', /height:\s*44\.3mm/);
  await expect(label.locator('div.aspect-square')).toHaveAttribute('style', /width:\s*22mm/);
  await expect(label).toContainText(`P-${pkgs[0].serialNo}`);
  await expect(label).toContainText(drugName);
  await expect(label).not.toContainText('کد دستی');
  await expect(label).not.toContainText('انقضا');
  await shot(page, testInfo, 'C2-labels-custom-settings');

  // render + decode: the printed label is read back by the app's own scanner (slightly rotated)
  const png = await label.screenshot();
  const decoded = await decodeWithApp(page, png, 'reprint-label-custom', 4);
  expect(decoded).toBe(pkgs[0].qr);
  await expect(page.getByText(drugName).first()).toBeVisible({ timeout: 20_000 });
  await shot(page, testInfo, 'C2-label-decoded-package-card');
});
