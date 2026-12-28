/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Megaprompt 4, section C sweep — end-user scenarios on the production build behind the real CSP:
 * C3 password reset, C4/C8/C10 waybill snapshots + partial receipt + multiple drafts,
 * C9/C15 request reject-with-reason / approve with edited quantity / cancel / notifications,
 * C11/C14 reports (consumption filters, Jalali range, Excel, requests, receives, goods-only vs system log),
 * C17 operations map (outside-of-geofence list, heat layer, Excel).
 */
import { expect, test, type Page } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { seedSessions, type RoleKey } from './support/sessions';
import { ensureBranch, makePackages, packageStatus } from './support/fixtures';
import { shot } from './support/helpers';

test.skip(!process.env.DATABASE_URL, 'needs DATABASE_URL of the server under test');
test.describe.configure({ mode: 'serial' });

let tokens: Awaited<ReturnType<typeof seedSessions>>;
let central = '', branch = '';
const tag = `sc-${Date.now() % 1_000_000}`;
const fa = (v: string | number) => String(v).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

async function sql<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}

test.beforeAll(async () => {
  ({ central, branch } = await ensureBranch());
  tokens = await seedSessions();
  // the branch test user works at the E2E branch (sessions.ts picks the first branch it finds)
  await sql(`UPDATE "Staff" SET "locationIds" = $1 WHERE phone = $2`, [JSON.stringify([branch]), '09000009002']);
});

async function as(page: Page, role: RoleKey, path: string, loc?: string) {
  await page.goto('/login');
  await page.evaluate(([t, l]) => { localStorage.setItem('vet_token', t); localStorage.setItem('vet_loc', l); }, [tokens![role], loc ?? central] as const);
  await page.goto(path);
}

const scan = async (page: Page, code: string) => {
  const box = page.getByPlaceholder(/سریال یا QR/).first();
  await box.fill(code);
  await box.press('Enter');
};
const confirm = (page: Page) => page.getByRole('alertdialog').getByRole('button', { name: 'تایید' }).click();

/** State shared between the serial tests below. */
const state: {
  p2Serial?: number;
  boxNo?: number;
  waybill?: string;
  resetStaff?: { id: string; name: string };
  noA?: number;
  noB?: number;
  noC?: number;
  itemA?: { itemId: string; itemName: string };
  itemB?: { itemId: string; itemName: string };
} = {};

test('C3: admin resets a password — temp credentials shown once, old session ends, first sign-in forces a new password', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'one run is enough; the flow writes data');
  const name = `کاربر بازنشانی ${tag}`;
  const phone = `0912${String(Date.now()).slice(-7)}`;
  const [staffRow] = await sql<{ id: string }>(
    `INSERT INTO "Staff" (name, phone, role, "locationIds", active, username, "mustChangePassword") VALUES ($1,$2,'keeper',$3,true,$4,false) RETURNING id`,
    [name, phone, JSON.stringify([central]), `reset-${tag}`],
  );
  state.resetStaff = { id: staffRow.id, name };
  const oldToken = randomBytes(24).toString('hex');
  await sql(`INSERT INTO "Sessions" (token, "staffId", "expiresAt") VALUES ($1,$2,$3)`, [sha256(oldToken), staffRow.id, new Date(Date.now() + 3600_000).toISOString()]);

  await as(page, 'admin', '/more/users');
  await expect(page.getByRole('heading', { name: 'کاربران' })).toBeVisible();
  const row = page.getByRole('button', { name, exact: true }).locator('..');
  await row.getByRole('button', { name: 'رمز موقت' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('heading', { name: `رمز موقت ${name}` })).toBeVisible();
  await expect(dlg).toContainText('این رمز دوباره نشان داده نمی‌شود.');
  const [u1, p1] = await dlg.locator('b').allTextContents();
  expect(u1).toBe(`reset-${tag}`);
  expect(p1.length).toBeGreaterThanOrEqual(8);
  await shot(page, info, 'c3-temp-password-once');

  // closing discards it; asking again issues a different password (the old one can never be shown again)
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await row.getByRole('button', { name: 'رمز موقت' }).click();
  await expect(page.getByRole('dialog').locator('b')).toHaveCount(2);
  const [u2, p2] = await page.getByRole('dialog').locator('b').allTextContents();
  expect(u2).toBe(u1);
  expect(p2).not.toBe(p1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // database: old session gone, hash stored (never the plaintext), flag set, audit log has no secret
  const [rec] = await sql<{ username: string; passwordHash: string; mustChangePassword: boolean }>(`SELECT username, "passwordHash", "mustChangePassword" FROM "Staff" WHERE id = $1`, [staffRow.id]);
  expect(rec).toMatchObject({ username: `reset-${tag}`, mustChangePassword: true });
  expect(rec.passwordHash).toBeTruthy();
  expect(rec.passwordHash).not.toContain(p2);
  expect(rec.passwordHash).not.toBe(p2);
  expect(await sql(`SELECT id FROM "Sessions" WHERE "staffId" = $1`, [staffRow.id])).toHaveLength(0);
  const audit = await sql<{ summary: string }>(`SELECT summary FROM "AuditLog" WHERE type = 'admin' AND summary = $1`, [`رمز موقت برای ${name}`]);
  expect(audit).toHaveLength(2);
  expect(await sql(`SELECT id FROM "AuditLog" WHERE summary LIKE '%' || $1 || '%'`, [p2])).toHaveLength(0);

  // first sign-in with the temporary password: a non-dismissable dialog blocks until the password is replaced
  await page.evaluate(() => localStorage.clear());
  await page.goto('/admin');
  await page.locator('#u').fill(u2);
  await page.locator('#p').fill(p2);
  await page.getByRole('button', { name: 'ورود به پنل' }).click();
  await page.waitForURL(u => new URL(u).pathname === '/');
  await expect(page.getByRole('heading', { name: 'رمز موقت را عوض کنید' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'رمز موقت را عوض کنید' })).toBeVisible();
  const cp = page.getByRole('dialog');
  await cp.getByLabel('رمز موقت', { exact: true }).fill(p2);
  await cp.getByLabel('نام کاربری جدید', { exact: true }).fill(`new-${tag}`);
  await cp.getByLabel('رمز جدید (حداقل ۸ کاراکتر)', { exact: true }).fill('NewPass!1405');
  await cp.getByLabel('تکرار رمز جدید', { exact: true }).fill('NewPass!1405');
  await shot(page, info, 'c3-forced-change');
  await cp.getByRole('button', { name: 'ذخیره' }).click();
  await expect(page.getByText('نام کاربری و رمز عبور به‌روزرسانی شد').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'رمز موقت را عوض کنید' })).toHaveCount(0);
  const [after] = await sql<{ username: string; passwordHash: string; mustChangePassword: boolean }>(`SELECT username, "passwordHash", "mustChangePassword" FROM "Staff" WHERE id = $1`, [staffRow.id]);
  expect(after.username).toBe(`new-${tag}`);
  expect(after.mustChangePassword).toBe(false);
  expect(after.passwordHash).not.toBe(rec.passwordHash);

  // the new credentials sign in normally, with no forced dialog
  await page.evaluate(() => localStorage.clear());
  await page.goto('/admin');
  await page.locator('#u').fill(`new-${tag}`);
  await page.locator('#p').fill('NewPass!1405');
  await page.getByRole('button', { name: 'ورود به پنل' }).click();
  await page.waitForURL(u => new URL(u).pathname === '/');
  await expect(page.getByRole('heading', { name: 'کار امروز' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'رمز موقت را عوض کنید' })).toHaveCount(0);

  // a non-admin cannot open the users screen (server-side RBAC, UI gate)
  await as(page, 'keeper', '/more/users', central);
  await expect(page.getByText('به این بخش دسترسی ندارید.')).toBeVisible();

  // tidy: deactivate the throw-away account (soft, never deleted)
  await sql(`UPDATE "Staff" SET active = false WHERE id = $1`, [staffRow.id]);
  console.log(`C3: reset shown twice (different passwords), old session ended, forced change → new username new-${tag}`);
});

test('C4/C8/C10: two open drafts, send without re-scan, waybill shows sender; branch receives 1 of 2 as partial and the other is missing', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'one run is enough; the flow writes data');
  const { itemName, packages } = await makePackages(central, 3);
  const [p1, p2, p3] = packages;

  // there is one open draft per (source, destination), so the second open draft goes to another destination
  const [other] = await sql<{ id: string; name: string }>(
    `SELECT id, name FROM "Locations" WHERE active IS NOT FALSE AND "isCentral" = false AND "parentId" IS NULL AND id <> $1 ORDER BY (kind = 'farm') DESC, name LIMIT 1`,
    [branch],
  );
  expect(other?.id).toBeTruthy();
  await as(page, 'keeper', '/out?tab=send', central);
  // draft 1 stays open with one package
  await page.getByLabel('مقصد').selectOption(other.id);
  await page.getByRole('button', { name: 'شروع اسکن بسته‌ها' }).click();
  await scan(page, p3.qr);
  await expect(page.locator('[aria-live="polite"]').first()).toContainText(fa(1));
  await page.getByRole('button', { name: 'بازگشت به فهرست' }).click();
  await expect(page.getByRole('heading', { name: 'پیش‌نویس‌های باز' })).toBeVisible();
  await expect(page.getByText('۱ بسته').first()).toBeVisible();

  // draft 2: two packages to the E2E branch, sent without any re-scan
  await page.getByLabel('مقصد').selectOption(branch);
  await page.getByRole('button', { name: 'شروع اسکن بسته‌ها' }).click();
  for (const [i, p] of [p1, p2].entries()) {
    await scan(page, p.qr);
    await expect(page.locator('[aria-live="polite"]').first()).toContainText(fa(i + 1));
  }
  await page.getByRole('button', { name: /ادامه: ارسال/ }).click();
  await page.getByRole('button', { name: /ارسال و چاپ حواله/ }).click();
  await expect(page.getByText(/ارسال شد؛ بسته‌ها/).first()).toBeVisible();

  // the printable waybill snapshots the sender name + role; the receiver is still empty
  const article = page.locator('article').first();
  await expect(article.getByRole('heading', { name: 'حواله خروج' })).toBeVisible();
  await expect(article).toContainText('فرستنده: انباردار آزمون (انباردار)');
  await expect(article).toContainText(itemName);
  await expect(article).not.toContainText('دریافت‌کننده');
  const wbText = (await article.textContent()) ?? '';
  const wb = wbText.match(/S-\d{4}-\d+/)?.[0];
  expect(wb).toBeTruthy();
  state.waybill = wb;
  await shot(page, info, 'c4-waybill-sent');

  const [ship] = await sql<{ boxNo: number; status: string; senderName: string; senderRole: string; receiverName: string | null }>(
    `SELECT "boxNo", status, "senderName", "senderRole", "receiverName" FROM "Shipments" WHERE "boxNo" = $1`,
    [Number(wb!.split('-').pop())],
  );
  expect(ship).toMatchObject({ status: 'sent', senderName: 'انباردار آزمون', senderRole: 'انباردار' });
  expect(ship.receiverName ?? null).toBeNull();
  state.boxNo = ship.boxNo;
  for (const p of [p1, p2]) expect(await packageStatus(p.id)).toMatchObject({ status: 'transit', locationId: central });
  expect(await packageStatus(p3.id)).toMatchObject({ status: 'boxed', locationId: central });

  // back on the list: the sent row carries the snapshot, the other draft is still open
  await page.getByRole('button', { name: 'بازگشت' }).click();
  await expect(page.getByRole('heading', { name: 'ارسال‌های اخیر' })).toBeVisible();
  await expect(page.getByText(wb!).first()).toBeVisible();
  await expect(page.getByText('فرستنده: انباردار آزمون (انباردار)').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'پیش‌نویس‌های باز' })).toBeVisible();
  await expect(page.getByText('۱ بسته').first()).toBeVisible();

  // branch: all packs are accepted by default; scanning is only a helper; one item is marked as mismatch → partial receipt
  await as(page, 'branch', '/receive?mode=box', branch);
  await expect(page.getByText(`فرستنده: انباردار آزمون (انباردار)`).first()).toBeVisible();
  await page.getByText(wb!).first().click();
  await expect(page.getByText('۲ بسته سالم')).toBeVisible();
  await expect(page.getByText('فرستنده: انباردار آزمون (انباردار)')).toBeVisible();
  await page.getByRole('button', { name: /اسکن بسته‌ها برای راهنما/ }).click();
  await scan(page, p1.qr);
  await expect(page.getByText(/اسکن‌شده: ۱ از ۲/)).toBeVisible();
  await page.getByRole('button', { name: 'ثبت مغایرت', exact: true }).click();
  await expect(page.getByRole('button', { name: /مغایرت ثبت شد/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('۱ بسته از این قلم «مفقود» ثبت می‌شود.')).toBeVisible();
  await expect(page.locator('div[aria-live="polite"]').filter({ hasText: 'مغایرت' })).toContainText('از ۲ بسته');
  await page.getByRole('button', { name: /ثبت دریافت با ۱ مغایرت/ }).click();
  const alert = page.getByRole('alertdialog');
  await expect(alert.getByRole('heading', { name: 'ثبت دریافت با مغایرت؟' })).toBeVisible();
  await expect(alert).toContainText('۱ بسته «مفقود» ثبت می‌شود و ۱ بسته سالم فعال می‌شود.');
  await confirm(page);
  await expect(page.getByText('دریافت ناقص ثبت شد (۱ مفقود).').first()).toBeVisible();
  await shot(page, info, 'c10-partial-receive');

  expect(await packageStatus(p1.id)).toMatchObject({ status: 'active', locationId: branch });
  expect(await packageStatus(p2.id)).toMatchObject({ status: 'missing', locationId: branch });
  const [recv] = await sql<{ status: string; receiveMode: string; receiverName: string; receiverRole: string }>(
    `SELECT status, "receiveMode", "receiverName", "receiverRole" FROM "Shipments" WHERE "boxNo" = $1`,
    [ship.boxNo],
  );
  expect(recv).toEqual({ status: 'partial', receiveMode: 'mark', receiverName: 'کاربر شعبه آزمون', receiverRole: 'کاربر شعبه/مزرعه' });
  state.p2Serial = p2.serialNo;

  // keeper: the outgoing row and the reprinted waybill now show the receiver snapshot too
  await as(page, 'keeper', '/out?tab=send', central);
  const outRow = page.locator('div').filter({ has: page.getByRole('button', { name: 'چاپ مجدد حواله' }) }).filter({ hasText: wb! }).last();
  await expect(outRow).toContainText('دریافت ناقص');
  await expect(outRow).toContainText('گیرنده: کاربر شعبه آزمون (کاربر شعبه/مزرعه)');
  await expect(outRow).toContainText('فرستنده: انباردار آزمون (انباردار)');
  await outRow.getByRole('button', { name: 'چاپ مجدد حواله' }).click();
  const reArticle = page.locator('article').first();
  await expect(reArticle).toContainText('فرستنده: انباردار آزمون (انباردار)');
  await expect(reArticle).toContainText('دریافت‌کننده: کاربر شعبه آزمون (کاربر شعبه/مزرعه)');
  await expect(reArticle).toContainText('دریافت ناقص');
  await shot(page, info, 'c4-waybill-received');
  await page.getByRole('button', { name: 'بازگشت' }).click();

  // tidy: empty and remove the still-open draft (packages return to stock)
  await page.getByText('۱ بسته').first().click();
  await page.getByRole('button', { name: /^خارج کردن/ }).click();
  await expect(page.getByText('بسته‌ها را یکی‌یکی اسکن کنید.')).toBeVisible();
  await page.getByRole('button', { name: 'حذف پیش‌نویس' }).click();
  await expect(page.getByRole('heading', { name: 'پیش‌نویس‌های باز' })).toHaveCount(0);
  expect(await packageStatus(p3.id)).toMatchObject({ status: 'active', locationId: central });
  console.log(`C4/C8/C10: ${wb} sent (2 pkgs) + 1 draft open; branch accepted one and marked one mismatch → partial, missing P-${p2.serialNo}; snapshots on waybill/outgoing/receive`);
});

test('C9/C15: single-drug request — reject with reason notifies the requester, approve with changed qty, requester cancels a pending one', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'one run is enough; the flow writes data');
  const a = await makePackages(central, 0, `داروی اول ${tag}`);
  const b = await makePackages(central, 0, `داروی دوم ${tag}`);
  state.itemA = a;
  state.itemB = b;

  // branch asks for drug A (2 packs): a request is for one drug only, on a single page
  await as(page, 'branch', '/out?tab=requests', branch);
  await expect(page.locator('#main').getByText('درخواست دارو از انبار', { exact: true })).toBeVisible();
  await expect(page.getByText('هر درخواست برای یک دارو است؛ برای داروی دیگر درخواست جداگانه بفرستید.')).toBeVisible();
  await page.getByLabel(/^دارو/).selectOption(a.itemId);
  await page.getByLabel(/^تعداد/).fill('2');
  await page.getByRole('button', { name: /ارسال درخواست/ }).click();
  await expect(page.getByText(/درخواست #.+ ثبت شد/).first()).toBeVisible();
  await expect(page.getByText(`${a.itemName} × ۲ بسته`)).toBeVisible();
  const [reqA] = await sql<{ requestNo: number; status: string; groupId: string | null }>(`SELECT "requestNo", status, "groupId" FROM "Requests" WHERE "itemId" = $1 ORDER BY "requestNo" DESC LIMIT 1`, [a.itemId]);
  expect(reqA.status).toBe('new');
  expect(reqA.groupId ?? null).toBeNull();
  state.noA = reqA.requestNo;

  // keeper: reject needs a reason
  await as(page, 'keeper', '/out?tab=requests', central);
  await page.getByText(`${a.itemName} × ۲ بسته`).click();
  const rejectBtn = page.getByRole('button', { name: 'رد', exact: true });
  await expect(rejectBtn).toBeDisabled();
  await expect(page.getByText('برای رد، علت را در یادداشت بنویسید.')).toBeVisible();
  await page.getByPlaceholder('یادداشت / علت رد').fill('موجودی کافی نیست');
  await expect(rejectBtn).toBeEnabled();
  await rejectBtn.click();
  await expect(page.getByText('ثبت شد').first()).toBeVisible();
  await shot(page, info, 'c15-reject-reason');

  // the rejected card (default filter «باز» hides it) shows the reason in «رد/لغو»
  await page.getByRole('button', { name: 'رد/لغو' }).click();
  await expect(page.getByText(`${a.itemName} × ۲ بسته`)).toBeVisible();
  await expect(page.getByText('ردشده').first()).toBeVisible();
  await page.getByText(`${a.itemName} × ۲ بسته`).click();
  await expect(page.getByText(/رد توسط انباردار آزمون/)).toBeVisible();
  await expect(page.getByText(/رد توسط انباردار آزمون/)).toContainText('موجودی کافی نیست');
  await page.getByRole('button', { name: 'باز', exact: true }).click();

  // branch asks for drug B (1 pack) as a separate single-drug request
  await as(page, 'branch', '/out?tab=requests', branch);
  await page.getByLabel(/^دارو/).selectOption(b.itemId);
  await page.getByLabel(/^تعداد/).fill('1');
  await page.getByRole('button', { name: /ارسال درخواست/ }).click();
  await expect(page.getByText(/درخواست #.+ ثبت شد/).first()).toBeVisible();
  const [reqB] = await sql<{ requestNo: number }>(`SELECT "requestNo" FROM "Requests" WHERE "itemId" = $1 ORDER BY "requestNo" DESC LIMIT 1`, [b.itemId]);
  state.noB = reqB.requestNo;

  // keeper raises it from 1 to 3 and approves (approve only; the box can be opened any time with one click)
  await as(page, 'keeper', '/out?tab=requests', central);
  await page.getByText(`${b.itemName} × ۱ بسته`).click();
  await page.getByLabel('تعداد تاییدی').fill('3');
  await expect(page.getByText(/تایید جزئی|افزایش تعداد/).first()).toBeVisible();
  await page.getByRole('button', { name: /فقط تأیید/ }).click();
  await expect(page.getByText('ثبت شد').first()).toBeVisible();
  await expect(page.getByText(`${b.itemName} × ۳ بسته`).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'آماده‌سازی و بستن جعبه' })).toBeVisible();

  const rows = await sql<{ requestNo: number; status: string; approvedQty: number | null; decisionNote: string | null; decidedBy: string | null }>(
    `SELECT "requestNo", status, "approvedQty", "decisionNote", "decidedBy" FROM "Requests" WHERE "requestNo" = ANY($1) ORDER BY "requestNo"`,
    [[state.noA, state.noB]],
  );
  expect(rows.find(r => r.requestNo === state.noA)).toMatchObject({ status: 'rej', approvedQty: null, decisionNote: 'موجودی کافی نیست', decidedBy: 'انباردار آزمون' });
  expect(rows.find(r => r.requestNo === state.noB)).toMatchObject({ status: 'ok', approvedQty: 3 });

  // branch notifications: the rejection with its reason and the approval
  await as(page, 'branch', '/more/notifications', branch);
  const rejNotif = page.getByText(`درخواست #${state.noA} رد شد`).locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]');
  await expect(rejNotif).toBeVisible();
  await expect(rejNotif).toContainText('درخواست');
  await expect(rejNotif).toContainText('موجودی کافی نیست');
  await expect(page.getByText(`درخواست #${state.noB} تایید شد`)).toBeVisible();
  await shot(page, info, 'c15-notifications');

  // branch sends a new request, then cancels it while it is still pending
  await as(page, 'branch', '/out?tab=requests', branch);
  await page.getByLabel(/^دارو/).selectOption(a.itemId);
  await page.getByLabel(/^تعداد/).fill('1');
  await page.getByRole('button', { name: /ارسال درخواست/ }).click();
  await expect(page.getByText(/درخواست #.+ ثبت شد/).first()).toBeVisible();
  const [pending] = await sql<{ requestNo: number }>(`SELECT "requestNo" FROM "Requests" WHERE "itemId" = $1 AND status = 'new' ORDER BY "requestNo" DESC LIMIT 1`, [a.itemId]);
  state.noC = pending.requestNo;
  await page.getByText(`${a.itemName} × ۱ بسته`).click();
  await page.getByRole('button', { name: 'لغو درخواست' }).click();
  await expect(page.getByText('درخواست لغو شد').first()).toBeVisible();
  await page.getByRole('button', { name: 'رد/لغو' }).click();
  await expect(page.getByText(`${a.itemName} × ۱ بسته`)).toBeVisible();
  await expect(page.getByText('لغو توسط درخواست‌کننده').first()).toBeVisible();
  const [cancelled] = await sql<{ status: string }>(`SELECT status FROM "Requests" WHERE "requestNo" = $1`, [state.noC]);
  expect(cancelled.status).toBe('cancel');

  // the cancellation notification reaches the warehouse (destination of the request)
  await as(page, 'keeper', '/more/notifications', central);
  await expect(page.getByText(`درخواست #${state.noC} لغو شد`)).toBeVisible();

  const notes = await sql<{ title: string; kind: string; severity: string; body: string; locationId: string }>(
    `SELECT title, kind, severity, body, "locationId" FROM "Notifications" WHERE title = ANY($1)`,
    [[`درخواست #${state.noA} رد شد`, `درخواست #${state.noB} تایید شد`, `درخواست #${state.noC} لغو شد`]],
  );
  expect(notes.find(n => n.title === `درخواست #${state.noA} رد شد`)).toMatchObject({ kind: 'request', severity: 'bad', body: 'موجودی کافی نیست', locationId: branch });
  expect(notes.find(n => n.title === `درخواست #${state.noB} تایید شد`)).toMatchObject({ kind: 'request', locationId: branch });
  expect(notes.find(n => n.title === `درخواست #${state.noC} لغو شد`)).toMatchObject({ kind: 'request', locationId: central });
  console.log(`C9/C15: single-drug requests #${state.noA}/#${state.noB}/#${state.noC}; rejected with reason, approved 1→3, pending one cancelled; notifications delivered`);
});

test('C11/C14: reports — consumption filters + Jalali range + Excel, requests, receives with the missing package, goods-only movements, admin-only system log', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'one run is enough; checks the data written by the flows above');
  const at = new Date().toISOString();
  const consumer = `دکتر ${tag}`;
  const reason1 = `درمان ${tag}`;
  const reason2 = `پیشگیری ${tag}`;
  const addUsage = (c: string, r: string) =>
    sql(`INSERT INTO "Usages" ("summary","locationId","staffName","roleTitle","consumer","reason","usedFor","packageCount","packageIds","note","hasVideo","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false,$11)`, [
      `${tag}-${c}`, central, 'انباردار آزمون', 'انباردار', c, r, 'سالن', 1, '[]', '', at,
    ]);
  await addUsage(consumer, reason1);
  await addUsage(consumer, reason2);
  await addUsage(`دکتر دیگر ${tag}`, reason1);

  await as(page, 'keeper', '/more/reports?kind=usage', central);
  await expect(page.getByRole('heading', { name: 'گزارش‌ها' })).toBeVisible();
  await page.getByLabel('مصرف‌کننده').fill(consumer);
  await expect(page.getByText('۲ ردیف')).toBeVisible();
  await expect(page.locator('table')).toContainText(consumer);
  await expect(page.locator('table')).not.toContainText(`دکتر دیگر ${tag}`);
  await page.getByLabel('علت').fill(reason1);
  await expect(page.getByText('۱ ردیف')).toBeVisible();
  await expect(page.locator('table')).toContainText(reason1);
  await expect(page.locator('table')).not.toContainText(reason2);
  // Jalali date range (today is inside the default «از اول ماه تا امروز»)
  await page.getByLabel('فیلتر بازه تاریخ شمسی').check();
  await expect(page.getByText('۱ ردیف')).toBeVisible();
  await shot(page, info, 'c11-usage-report');
  // real Excel download
  const [usageXlsx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'اکسل' }).click()]);
  // Chromium turns the ZWNJ in «ثبت‌های» / «مصرف‌کننده» into «_» in the suggested file name
  expect(usageXlsx.suggestedFilename()).toMatch(/^ثبت.های مصرف \(مصرف.کننده، علت، فیلم\)\.xlsx$/);
  expect(usageXlsx.suggestedFilename()).toMatch(/\.xlsx$/);
  const usagePath = info.outputPath('usage.xlsx');
  await usageXlsx.saveAs(usagePath);
  expect(readFileSync(usagePath).subarray(0, 2).toString()).toBe('PK');

  // requests report
  await page.getByRole('button', { name: 'درخواست‌های دارو' }).click();
  // the first cell is the request number (Persian digits), so match the cell exactly
  const byNo = (no: number) => page.locator('tbody tr').filter({ has: page.locator('td:first-child', { hasText: new RegExp(`^${fa(no)}$`) }) });
  const reqRow = byNo(state.noA!);
  await expect(reqRow).toContainText('موجودی کافی نیست');
  await expect(reqRow).toContainText('ردشده');
  await expect(reqRow).toContainText('انباردار آزمون');
  await expect(reqRow).toContainText(state.itemA!.itemName);
  const cancelRow = byNo(state.noC!);
  await expect(cancelRow).toContainText('لغو توسط درخواست‌کننده');
  const okRow = byNo(state.noB!).filter({ hasText: state.itemB!.itemName });
  await expect(okRow).toContainText('تاییدشده');

  // shipments report: both role snapshots
  await as(page, 'keeper', '/more/reports?kind=shipments', central);
  const shipRow = page.locator('tr').filter({ hasText: `BOX-${state.boxNo}` });
  await expect(shipRow).toContainText('دریافت ناقص');
  await expect(shipRow).toContainText('انباردار آزمون (انباردار)');
  await expect(shipRow).toContainText('کاربر شعبه آزمون (کاربر شعبه/مزرعه)');

  // receives report (admin sees the branch where the box was received): the missing package is listed
  await as(page, 'admin', '/more/reports?kind=receives', central);
  const recRow = page.locator('tr').filter({ hasText: `BOX-${state.boxNo}` });
  await expect(recRow).toContainText('دریافت ناقص');
  await expect(recRow).toContainText('کلی با مغایرت');
  await expect(recRow).toContainText(`P-${state.p2Serial}`);
  await expect(recRow).toContainText('انباردار آزمون (انباردار)');
  await expect(recRow).toContainText('کاربر شعبه آزمون (کاربر شعبه/مزرعه)');
  await shot(page, info, 'c11-receives-report');

  // C14: «گردش کالا» = goods events only; sign-ins and admin changes are not there
  const moveSummary = `مصرف کالایی ${tag}`;
  await sql(`INSERT INTO "AuditLog" (summary, type, "locationId", "staffName", "packageCount", "createdAt") VALUES ($1,'use',$2,'انباردار آزمون',1,$3)`, [moveSummary, central, new Date().toISOString()]);
  await as(page, 'keeper', '/more/reports', central);
  await expect(page.getByRole('button', { name: /^لاگ سیستم/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'گردش کالا' }).click();
  await expect(page.locator('table')).toContainText(`ارسال حواله ${state.waybill}`);
  const moveRow = page.locator('tbody tr').filter({ hasText: moveSummary });
  await expect(moveRow).toContainText('مصرف');
  await expect(page.locator('table')).not.toContainText('ورود با رمز عبور');
  await expect(page.locator('table')).not.toContainText('رمز موقت برای');
  // admin-only system log: sign-ins and admin changes live here, goods events do not
  await as(page, 'admin', '/more/reports?kind=system', central);
  await expect(page.locator('table')).toContainText(`رمز موقت برای ${state.resetStaff!.name}`);
  await expect(page.locator('table')).toContainText('ورود با رمز عبور');
  await expect(page.locator('table')).toContainText('ورود کاربر');
  await expect(page.locator('table')).not.toContainText(`ارسال حواله ${state.waybill}`);
  await expect(page.locator('table')).not.toContainText(moveSummary);
  await shot(page, info, 'c14-system-log');
  console.log('C11/C14: usage filters (2→1 rows), Jalali range, xlsx PK, requests/shipments/receives reports, goods-only vs admin system log');
});

test('C17: operations map — outside-of-geofence list with distance/accuracy, type chips, heat layer, Excel export', async ({ page }, info) => {
  const local = `map-${Date.now() % 1_000_000}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const ins = `INSERT INTO "AuditLog" (summary, type, "locationId", "staffName", "packageCount", "createdAt", lat, lng, accuracy, "distanceFromCenter", "insideFlag", "exceptionReason") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`;
  await sql(ins, [`مصرف داخل ${local} ۱`, 'use', central, 'انباردار آزمون', 1, now, 35.7, 51.4, 10, 20, true, null]);
  await sql(ins, [`مصرف داخل ${local} ۲`, 'use', central, 'انباردار آزمون', 1, now, 35.7, 51.4, 10, 20, true, null]);
  await sql(ins, [`مصرف خارج محدوده ${local}`, 'use', central, 'انباردار آزمون', 1, now, 30.0, 50.0, 12, 850000, false, null]);
  await sql(ins, [`مصرف استثنا ${local}`, 'use', central, 'مدیر آزمون', 1, now, 35.71, 51.41, 12, 500, false, 'تأیید مدیر']);

  await as(page, 'viewer', '/map', central);
  await expect(page.getByRole('heading', { name: 'نقشهٔ عملیات' })).toBeVisible();
  await expect(page.getByLabel('نقشهٔ عملیات')).toBeVisible();
  await expect(page.locator('.leaflet-interactive').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/[۰-۹]+ عملیات/).first()).toBeVisible();
  await expect(page.getByText(/رویدادهای خارج از محدوده \(/).first()).toBeVisible();

  const outsideSec = page.locator('section').filter({ hasText: 'رویدادهای خارج از محدوده' });
  const outCard = outsideSec.locator('div.rounded-2xl').filter({ hasText: `مصرف خارج محدوده ${local}` });
  await expect(outCard).toContainText('۸۵۰۰۰۰ متر از مرکز');
  await expect(outCard).toContainText('دقت ۱۲ متر');
  await expect(outCard).toContainText('انباردار آزمون');
  await expect(outCard).toContainText('انبار مرکزی');
  const exCard = outsideSec.locator('div.rounded-2xl').filter({ hasText: `مصرف استثنا ${local}` });
  await expect(exCard).toContainText('علت: تأیید مدیر');

  // op-type chip filter (aria-pressed) and quick range
  const chip = page.locator('button[aria-pressed]').filter({ hasText: 'مصرف' }).first();
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'امروز', exact: true }).click();
  await expect(outCard).toBeVisible();

  // heat layer on/off (Leaflet heat canvas injected from the npm package, no CDN)
  // the only switch on the map page; its aria-label carries a ZWNJ («هیت‌مپ»)
  const heat = page.getByRole('switch').first();
  await expect(heat).toBeVisible();
  await heat.click();
  await expect(page.locator('.leaflet-heatmap-layer')).toHaveCount(1, { timeout: 15_000 });
  await heat.click();
  await expect(page.locator('.leaflet-heatmap-layer')).toHaveCount(0);
  await shot(page, info, 'c17-map');

  // multi-sheet Excel export
  const [mapXlsx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'خروجی اکسل' }).click()]);
  expect(mapXlsx.suggestedFilename()).toMatch(/^نقشه-عملیات-.*\.xlsx$/);
  const mapPath = info.outputPath('map.xlsx');
  await mapXlsx.saveAs(mapPath);
  expect(readFileSync(mapPath).subarray(0, 2).toString()).toBe('PK');
  console.log(`C17: outside card + exception + heat layer + map.xlsx for ${local}`);
});
