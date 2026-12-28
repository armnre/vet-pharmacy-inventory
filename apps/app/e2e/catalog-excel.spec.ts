import { expect, test } from '@playwright/test';
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import { seedSessions, type RoleKey } from './support/sessions';
import { axe, shot, signIn } from './support/helpers';

/**
 * Flows redesign: drug catalog Excel (export, sample template, import with preview) on /more/items
 * and the grouped reports gallery on /more/reports. Runs on the production build behind the real CSP.
 */
let TOKENS: Record<RoleKey, string> | null = null;
test.beforeAll(async () => {
  TOKENS = await seedSessions();
});
test.describe.configure({ mode: 'serial' });

const tag = Date.now().toString().slice(-6);
const fa = (v: string | number) => String(v).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
const HEADERS = ['نام دارو', 'شرکت سازنده', 'تامین‌کننده', 'دسته', 'واحد', 'حداقل موجودی', 'منع مصرف (روز)', 'شرایط نگهداری'];
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const book = (rows: (string | number)[][]) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'کاتالوگ');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};

test('catalog Excel: export and sample template are real xlsx downloads; page passes axe light+dark', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  for (const dark of [false, true]) {
    await signIn(page, TOKENS!.admin, dark);
    await page.goto('/more/items');
    const section = page.getByRole('region', { name: 'اکسل کاتالوگ' });
    await expect(section).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'کاتالوگ داروها' })).toBeVisible();
    const exportBtn = section.getByRole('button', { name: /^خروجی اکسل/ });
    await expect(exportBtn).toBeEnabled({ timeout: 20_000 });
    await expect(section.getByRole('button', { name: 'قالب نمونه' })).toBeVisible();
    await expect(section.getByRole('button', { name: 'ورود از اکسل' })).toBeVisible();
    expect(await axe(page), `axe /more/items ${dark ? 'dark' : 'light'}`).toEqual([]);
    await shot(page, info, `catalog-excel-${dark ? 'dark' : 'light'}`);
    if (dark) continue;

    const [exp] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
    expect(exp.suggestedFilename()).toBe('کاتالوگ-داروها.xlsx');
    const expPath = info.outputPath('catalog-export.xlsx');
    await exp.saveAs(expPath);
    const expRows = XLSX.utils.sheet_to_json<string[]>(XLSX.read(readFileSync(expPath), { type: 'buffer' }).Sheets['گزارش'], { header: 1 });
    expect(expRows[0]).toEqual([...HEADERS, 'وضعیت']);
    expect(expRows.length).toBeGreaterThan(1);
    expect(expRows.slice(1).every(r => r[8] === 'فعال' || r[8] === 'غیرفعال')).toBe(true);

    const [tpl] = await Promise.all([page.waitForEvent('download'), section.getByRole('button', { name: 'قالب نمونه' }).click()]);
    expect(tpl.suggestedFilename()).toBe('قالب-کاتالوگ-داروها.xlsx');
    const tplPath = info.outputPath('catalog-template.xlsx');
    await tpl.saveAs(tplPath);
    const tplRows = XLSX.utils.sheet_to_json<string[]>(XLSX.read(readFileSync(tplPath), { type: 'buffer' }).Sheets['گزارش'], { header: 1 });
    expect(tplRows[0]).toEqual(HEADERS);
    expect(tplRows[1]).toEqual(['داروی نمونه', 'شرکت سازنده نمونه', 'تامین‌کننده نمونه', 'دسته نمونه', 'ویال', '5', '14', 'یخچال ۲ تا ۸']);
  }
});

test('catalog Excel: import dialog — missing column, row issues, preview, then a new drug is created', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'one run is enough; the flow writes data');
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  const name = `داروی اکسل ${tag}`;
  const maker = `شرکت اکسل ${tag}`;
  const supplier = `تامین اکسل ${tag}`;
  await signIn(page, TOKENS!.admin, false);
  await page.goto('/more/items');
  await page.getByRole('region', { name: 'اکسل کاتالوگ' }).getByRole('button', { name: 'ورود از اکسل' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('heading', { name: 'ورود کاتالوگ از اکسل' })).toBeVisible();

  // a file without the required «نام دارو» column is rejected with a clear message
  await dlg.locator('#cat-xlsx-file').setInputFiles({ name: 'bad.xlsx', mimeType: XLSX_MIME, buffer: book([['شرکت سازنده'], ['شرکت نامعتبر']]) });
  await expect(dlg.getByText(/ستون‌های لازم در فایل نبود: نام دارو/)).toBeVisible({ timeout: 15_000 });
  await expect(dlg.getByRole('button', { name: /^ثبت / })).toHaveCount(0);

  // one valid row (Persian digits for the numbers) + one row with an empty name
  await dlg.locator('#cat-xlsx-file').setInputFiles({
    name: 'catalog.xlsx',
    mimeType: XLSX_MIME,
    buffer: book([HEADERS, [name, maker, supplier, 'آنتی‌بیوتیک', 'ویال', '۷', '۱۴', 'یخچال'], ['ا', '', '', '', '', '', '', '']]),
  });
  await expect(dlg.getByRole('heading', { name: 'پیش‌نمایش (۲ ردیف)' })).toBeVisible({ timeout: 15_000 });
  await expect(dlg.getByText('ردیف‌های دارای مشکل (۱):')).toBeVisible();
  await expect(dlg.getByRole('listitem').filter({ hasText: 'ردیف 3: نام دارو خالی یا کوتاه است' })).toBeVisible();
  await expect(dlg.locator('tbody tr').first()).toContainText(name);
  await expect(dlg.locator('tbody tr').first()).toContainText(supplier);
  const run = dlg.getByRole('button', { name: 'ثبت ۲ ردیف در کاتالوگ' });
  await expect(run).toBeEnabled();
  await run.click();

  await expect(dlg.getByText('نتیجهٔ ورود از اکسل')).toBeVisible({ timeout: 15_000 });
  const result = dlg.locator('div.rounded-2xl').filter({ hasText: 'نتیجهٔ ورود از اکسل' });
  await expect(result).toContainText(`ردیف‌های فایل: ${fa(2)}`);
  await expect(result).toContainText(`داروهای جدید: ${fa(1)}`);
  await expect(result).toContainText(`به‌روزرسانی‌شده: ${fa(0)}`);
  await expect(result).toContainText(`ردیف‌های خطا: ${fa(1)}`);
  await expect(result).toContainText(`شرکت سازندهٔ جدید: ${fa(1)}`);
  await expect(result).toContainText(`تامین‌کنندهٔ جدید: ${fa(1)}`);
  await shot(page, info, 'catalog-import-result');
  await dlg.getByRole('button', { name: 'بستن' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // the imported drug is in the catalog with its numbers and company/supplier names
  await page.getByPlaceholder('جستجو').fill(tag);
  const card = page.getByText(name, { exact: true }).locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]');
  await expect(card).toBeVisible();
  await expect(card).toContainText(`منع مصرف ${fa(14)} روز`);
  await expect(card).toContainText(maker);
  await expect(card).toContainText(`حداقل ${fa(7)}`);
});

test('reports: grouped gallery by role, report view, Excel and axe light+dark', async ({ page }, info) => {
  test.skip(!TOKENS, 'DATABASE_URL (or E2E_TOKENS) not set');
  const groups = ['انبار و موجودی', 'گردش و عملیات', 'جعبه و ارسال', 'خرید', 'مدیریت'];
  for (const dark of [false, true]) {
    await signIn(page, TOKENS!.admin, dark);
    await page.goto('/more/reports');
    await expect(page.getByRole('heading', { name: 'گزارش‌ها' })).toBeVisible({ timeout: 20_000 });
    for (const g of groups) await expect(page.getByRole('region', { name: g })).toBeVisible();
    await expect(page.getByRole('region', { name: 'مدیریت' }).getByRole('button', { name: /لاگ سیستم/ })).toBeVisible();
    expect(await axe(page), `axe reports gallery ${dark ? 'dark' : 'light'}`).toEqual([]);
    await shot(page, info, `reports-gallery-${dark ? 'dark' : 'light'}`);
  }

  // the system log is admin-only: the viewer role does not see the management group;
  // the branch role has no access to reports at all
  await signIn(page, TOKENS!.viewer, false);
  await page.goto('/more/reports');
  await expect(page.getByRole('region', { name: 'گردش و عملیات' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('region', { name: 'مدیریت' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /لاگ سیستم/ })).toHaveCount(0);
  await signIn(page, TOKENS!.branch, false);
  await page.goto('/more/reports');
  await expect(page.getByText('به این بخش دسترسی ندارید.')).toBeVisible({ timeout: 20_000 });

  // admin: open «گردش کالا»; filters start open, kind chips switch the report, Excel is a real file
  await signIn(page, TOKENS!.admin, false);
  await page.goto('/more/reports');
  await page.getByRole('button', { name: 'گردش کالا' }).click();
  await expect(page.getByText('گزارش: گردش کالا')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('combobox', { name: 'محل', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'دارو', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'گردش کالا' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/^[۰-۹]+ ردیف$/).first()).toBeVisible({ timeout: 20_000 });
  const excelBtn = page.getByRole('button', { name: 'اکسل' });
  await expect(excelBtn).toBeEnabled({ timeout: 20_000 });
  expect(await axe(page), 'axe reports view').toEqual([]);
  const [xl] = await Promise.all([page.waitForEvent('download'), excelBtn.click()]);
  expect(xl.suggestedFilename()).toBe('گردش کالا.xlsx');
  const xlPath = info.outputPath('movements.xlsx');
  await xl.saveAs(xlPath);
  expect(readFileSync(xlPath).subarray(0, 2).toString()).toBe('PK');

  // the «فهرست گزارشها» button returns to the grouped gallery
  await page.getByRole('button', { name: 'فهرست گزارش‌ها' }).click();
  await expect(page.getByRole('region', { name: 'انبار و موجودی' })).toBeVisible();
});
