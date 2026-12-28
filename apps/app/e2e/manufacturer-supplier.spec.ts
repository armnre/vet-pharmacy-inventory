import { expect, test } from '@playwright/test';
import * as XLSX from 'xlsx';
import pg from 'pg';
import { seedSessions, type RoleKey } from './support/sessions';
import { axe, shot, signIn } from './support/helpers';

/**
 * PR-2 (Section B): manufacturer (شرکت سازنده) is an attribute of the drug, supplier (تامین‌کننده) is the
 * seller of the receipt/batch. Covers new item + new company created inside goods receipt (invoice and
 * single), both ids stored in the database, label display, separate stock/report filters, spreadsheet
 * import with separate columns, and RBAC on the new import page.
 */
let TOKENS: Record<RoleKey, string> | null = null;
test.beforeAll(async () => {
  TOKENS = await seedSessions();
});
test.describe.configure({ mode: 'serial' });

const tag = Date.now().toString().slice(-6);
const drugName = `E2E-داروی-${tag}`;
const makerName = `E2E-رویان-${tag}`;
const supName = `E2E-پخش-${tag}`;
const batchNo = `E2EB${tag}`;

let makerId = '';
let supId = '';

async function db<T>(text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}

test('keeper: invoice receipt with a new supplier, a new item and a new company; ids saved; label, stock, reports and import show both parties', async ({ page }, testInfo) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.keeper, false);
  await page.goto('/receive?mode=invoice');
  await expect(page.getByRole('heading', { name: 'ورود کالا' })).toBeVisible({ timeout: 20_000 });

  // Header supplier (seller of this invoice): quick-add without leaving the form.
  await page.getByRole('button', { name: 'تأمین‌کننده', exact: true }).click();
  await page.getByLabel('نام تأمین‌کننده جدید').fill(supName);
  await page.getByRole('button', { name: 'افزودن', exact: true }).click();
  await expect(page.locator('#i-supplier')).not.toHaveValue('');
  await expect(page.locator('#i-supplier option:checked')).toHaveText(supName);
  supId = await page.locator('#i-supplier').inputValue();
  expect(supId).toBeTruthy();
  await page.locator('#i-no').fill(`E2E-INV-${tag}`);

  // Line: «+ داروی جدید» opens the «قلم کالای جدید» dialog; the company is added from inside it.
  const line = page.locator('select[aria-label="دارو"]').first();
  await line.selectOption('new');
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('قلم کالای جدید')).toBeVisible({ timeout: 20_000 });
  await dlg.locator('#ni-name').fill(drugName);
  await dlg.getByRole('button', { name: 'شرکت', exact: true }).click();
  await dlg.getByLabel('نام شرکت سازنده جدید').fill(makerName);
  await dlg.getByRole('button', { name: 'افزودن', exact: true }).click();
  await expect(dlg.locator('#ni-maker')).not.toHaveValue('');
  await expect(dlg.locator('#ni-maker option:checked')).toHaveText(makerName);
  makerId = await dlg.locator('#ni-maker').inputValue();
  await expect(dlg.locator('#ni-supplier option:checked')).toHaveText(supName);
  await dlg.locator('#ni-form').fill('ویال');
  await dlg.locator('#ni-strength').fill('50mg');
  await shot(page, testInfo, 'invoice-new-item-dialog');
  await dlg.getByRole('button', { name: 'تأیید قلم جدید' }).click();
  await expect(dlg).toBeHidden();

  // The line now shows the new item together with its manufacturer.
  await expect(page.getByRole('button', { name: new RegExp(`${drugName}.*${makerName}`) })).toBeVisible();
  await page.getByLabel('شماره بچ').fill(batchNo);
  await page.getByLabel('انقضا').fill('۱۴۰۶/۰۶/۳۱');
  await page.getByLabel('تعداد بسته').fill('2');
  await page.getByLabel('فی واحد (تومان)').fill('1500');
  await shot(page, testInfo, 'invoice-filled');

  await page.getByRole('button', { name: /ثبت فاکتور، ورود اقلام و ساخت QR/ }).click();
  await expect(page.getByRole('heading', { name: /برچسب‌ها/ })).toBeVisible({ timeout: 30_000 });
  const labels = page.locator('.label-sheet');
  await expect(labels.getByText(drugName).first()).toBeVisible();
  await expect(labels.getByText(makerName).first()).toBeVisible();
  await shot(page, testInfo, 'invoice-labels');

  // Database evidence: Items.manufacturerId (drug attribute) and Batches.supplierId (seller of this batch).
  const items = await db<{ id: string; manufacturerId: string | null; maker: string | null; form: string | null; strength: string | null }>(
    `SELECT i."id", i."manufacturerId", m."name" AS maker, i."form", i."strength" FROM "Items" i LEFT JOIN "Manufacturers" m ON m."id" = i."manufacturerId" WHERE i."name" = $1`,
    [drugName],
  );
  expect(items).toHaveLength(1);
  expect(items[0].manufacturerId).toBe(makerId);
  expect(items[0].maker).toBe(makerName);
  expect(items[0].form).toBe('ویال');
  expect(items[0].strength).toBe('50mg');
  const batches = await db<{ id: string; supplierId: string | null; supplier: string | null; sname: string | null }>(
    `SELECT b."id", b."supplierId", b."supplier", s."name" AS sname FROM "Batches" b LEFT JOIN "Suppliers" s ON s."id" = b."supplierId" WHERE b."batchNumber" = $1`,
    [batchNo],
  );
  expect(batches).toHaveLength(1);
  expect(batches[0].supplierId).toBe(supId);
  expect(batches[0].supplier).toBe(supName);
  expect(batches[0].sname).toBe(supName);
  expect(batches[0].supplierId).not.toBe(items[0].manufacturerId);
  const pk = await db<{ n: number }>(`SELECT count(*)::int AS n FROM "Packages" WHERE "batchId" = $1`, [batches[0].id]);
  expect(pk[0].n).toBe(2);

  // Stock: shows both names and filters by company and supplier separately.
  await page.goto('/stock');
  await expect(page.getByPlaceholder('جستجوی دارو، بچ، شرکت یا تامین‌کننده')).toBeVisible({ timeout: 20_000 });
  await page.getByPlaceholder('جستجوی دارو، بچ، شرکت یا تامین‌کننده').fill(drugName);
  await expect(page.getByText(drugName, { exact: true }).first()).toBeVisible();
  await expect(page.getByText(`شرکت سازنده: ${makerName}`).first()).toBeVisible();
  await expect(page.getByText(`تامین‌کننده: ${supName}`).first()).toBeVisible();
  await page.getByPlaceholder('جستجوی دارو، بچ، شرکت یا تامین‌کننده').fill('');

  const makerSel = page.getByLabel('فیلتر شرکت سازنده');
  const supSel = page.getByLabel('فیلتر تامین‌کننده');
  await makerSel.selectOption(makerId);
  await expect(page.getByText(drugName, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await supSel.selectOption(supId);
  await expect(page.getByText(drugName, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await shot(page, testInfo, 'stock-filter-maker-supplier');
  await supSel.selectOption('');
  await expect(page.getByText(drugName, { exact: true }).first()).toBeVisible();
  // Another company excludes the drug, proving the two filters are independent.
  const otherMaker = (await makerSel.locator('option').evaluateAll(os => os.map(o => (o as HTMLOptionElement).value))).find(v => v && v !== makerId);
  if (otherMaker) {
    await makerSel.selectOption(otherMaker);
    await expect(page.getByText(drugName, { exact: true })).toHaveCount(0, { timeout: 20_000 });
    await makerSel.selectOption(makerId);
    await expect(page.getByText(drugName, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  }

  // Reports: purchases per supplier and stock per manufacturer.
  await page.goto('/more/reports?kind=supplierPurchases');
  await expect(page.getByRole('cell', { name: supName, exact: true })).toBeVisible({ timeout: 20_000 });
  await shot(page, testInfo, 'report-supplier-purchases');
  await page.goto('/more/reports?kind=stockByManufacturer');
  await expect(page.getByRole('cell', { name: makerName, exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('شرکت سازنده').selectOption(makerId);
  await expect(page.getByRole('cell', { name: makerName, exact: true })).toBeVisible({ timeout: 20_000 });
  await shot(page, testInfo, 'report-stock-by-manufacturer');

  // Import from file (B5): bulk receipt with separate «شرکت سازنده» and «تامینکننده» columns.
  const impDrug = `E2E-ایمپورت-${tag}`;
  const impMaker = `E2E-ایمپورت-شرکت-${tag}`;
  const impSup = `E2E-ایمپورت-تامین-${tag}`;
  const impBatch = `E2EIB${tag}`;
  await page.goto('/more/import');
  await expect(page.getByRole('heading', { name: 'ورود از فایل' })).toBeVisible({ timeout: 20_000 });
  expect(await axe(page), 'axe /more/import').toEqual([]);
  await shot(page, testInfo, 'import-page');
  await page.getByRole('tab', { name: /ورود دسته‌ای بچ‌ها/ }).click();
  const ws = XLSX.utils.aoa_to_sheet([
    ['نام دارو', 'شرکت سازنده', 'تامین‌کننده', 'دسته', 'واحد', 'شماره بچ', 'تاریخ انقضا', 'تعداد'],
    [impDrug, impMaker, impSup, 'دسته', 'ویال', impBatch, '1406/06/31', 2],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'ورود');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  await page.locator('#imp-file').setInputFiles({ name: 'bulk.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buf });
  await expect(page.getByText('پیش‌نمایش (۱ ردیف)')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('cell', { name: impDrug, exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: impMaker, exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: impSup, exact: true })).toBeVisible();
  await shot(page, testInfo, 'import-preview');
  await page.getByRole('button', { name: /ثبت ۱ ردیف ورود به/ }).click();
  await expect(page.getByText('نتیجهٔ ورود از فایل')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('li', { hasText: 'بسته‌های ساخته‌شده' })).toContainText('۲');
  await shot(page, testInfo, 'import-result');
  const impRows = await db<{ manufacturerId: string; maker: string; batchSupplierId: string; sup: string; n: number }>(
    `SELECT i."manufacturerId", m."name" AS maker, b."supplierId" AS "batchSupplierId", s."name" AS sup,
       (SELECT count(*)::int FROM "Packages" p WHERE p."batchId" = b."id") AS n
     FROM "Items" i
     JOIN "Manufacturers" m ON m."id" = i."manufacturerId"
     JOIN "Batches" b ON b."itemId" = i."id"
     JOIN "Suppliers" s ON s."id" = b."supplierId"
     WHERE i."name" = $1 AND b."batchNumber" = $2`,
    [impDrug, impBatch],
  );
  expect(impRows).toHaveLength(1);
  expect(impRows[0]).toMatchObject({ maker: impMaker, sup: impSup, n: 2 });
});

test('keeper: single receipt with a new item and a new company (dialog) also saves both ids', async ({ page }, testInfo) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  const d2 = `E2E-تک-${tag}`;
  const m2 = `E2E-شرکت-تک-${tag}`;
  const s2 = `E2E-پخش-تک-${tag}`;
  const b2 = `E2ES${tag}`;
  await signIn(page, TOKENS!.keeper, false);
  await page.goto('/receive?mode=single');
  await expect(page.locator('#r-item')).toBeVisible({ timeout: 20_000 });
  await page.locator('#r-item').selectOption('new');
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('قلم کالای جدید')).toBeVisible({ timeout: 20_000 });
  await dlg.locator('#sn-name').fill(d2);
  await dlg.getByRole('button', { name: 'شرکت', exact: true }).click();
  await dlg.getByLabel('نام شرکت سازنده جدید').fill(m2);
  await dlg.getByRole('button', { name: 'افزودن', exact: true }).click();
  await expect(dlg.locator('#sn-maker')).not.toHaveValue('');
  const m2Id = await dlg.locator('#sn-maker').inputValue();
  await dlg.getByRole('button', { name: 'تأیید قلم جدید' }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByRole('button', { name: new RegExp(`${d2}.*${m2}`) })).toBeVisible();

  // Header supplier via quick-add on the single form.
  await page.getByRole('button', { name: 'تأمین‌کننده', exact: true }).click();
  await page.getByLabel('نام تأمین‌کننده جدید').fill(s2);
  await page.getByRole('button', { name: 'افزودن', exact: true }).click();
  await expect(page.locator('#r-supplier')).not.toHaveValue('');
  const s2Id = await page.locator('#r-supplier').inputValue();

  await page.locator('#r-batch').fill(b2);
  await page.locator('#r-count').fill('1');
  await page.getByRole('button', { name: /ثبت ورود و ساخت QR/ }).click();
  await expect(page.getByRole('heading', { name: /برچسب‌ها/ })).toBeVisible({ timeout: 30_000 });
  const labels = page.locator('.label-sheet');
  await expect(labels.getByText(d2).first()).toBeVisible();
  await expect(labels.getByText(m2).first()).toBeVisible();
  await shot(page, testInfo, 'single-labels');

  const rows = await db<{ manufacturerId: string; batchSupplierId: string; supplier: string }>(
    `SELECT i."manufacturerId", b."supplierId" AS "batchSupplierId", b."supplier"
     FROM "Items" i JOIN "Batches" b ON b."itemId" = i."id" WHERE i."name" = $1 AND b."batchNumber" = $2`,
    [d2, b2],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].manufacturerId).toBe(m2Id);
  expect(rows[0].batchSupplierId).toBe(s2Id);
  expect(rows[0].supplier).toBe(s2);
});

test('RBAC: branch user cannot open the import page or the invoice receipt form', async ({ page }) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  await signIn(page, TOKENS!.branch, false);
  await page.goto('/more/import');
  await expect(page.getByText('به این بخش دسترسی ندارید.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'ورود از فایل' })).toHaveCount(0);
  await page.goto('/receive?mode=invoice');
  await expect(page).toHaveURL(/\/goods-in/);
  await expect(page.getByText('به این بخش دسترسی ندارید.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'ورود کالا' })).toHaveCount(0);
  await expect(page.getByText('اقلام فاکتور')).toHaveCount(0);
  await expect(page.locator('#i-supplier')).toHaveCount(0);
});
