import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import pg from 'pg';
import QRCode from 'qrcode';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedSessions } from './support/sessions';
import { ensureBranch, makePackages, packageStatus } from './support/fixtures';
import { labelToPng, labelToVideo, type FrameSpec } from './support/frames';
import { axe, shot } from './support/helpers';

// A8 — QR scanning on the production build behind the real CSP (e2e/support/csp-proxy.mjs):
// real app-rendered labels (50×30, 70×40, A4, waybill), degraded images/videos, every decoder layer,
// the «اسکن از روی عکس» fallback, the diagnostics page, and the full flow scan → package card → ثبت مصرف.
test.skip(!process.env.DATABASE_URL, 'needs DATABASE_URL of the server under test');
test.describe.configure({ mode: 'serial' });

let tokens: Record<string, string>;
let central = '';
let branch = '';
let branchName = '';
let dir = '';

test.beforeAll(async () => {
  tokens = (await seedSessions())!;
  ({ central, branch } = await ensureBranch());
  const rows = await sql<{ name: string }>('SELECT name FROM "Locations" WHERE id = $1', [branch]);
  branchName = rows[0]?.name ?? '';
  dir = mkdtempSync(join(tmpdir(), 'vet-qr-'));
});

async function sql<T>(text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}

const base = () => test.info().project.use.baseURL!;
function launch(video?: string): Promise<Browser> {
  return chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      ...(video ? [`--use-file-for-fake-video-capture=${video}`] : []),
      '--no-sandbox',
    ],
  });
}
type Rec = { outside: string[]; violations: string[]; wasm: string[]; console: string[] };
function watch(page: Page, origin: string): Rec {
  const rec: Rec = { outside: [], violations: [], wasm: [], console: [] };
  page.on('request', r => {
    const u = r.url();
    if (/^(data|blob):/.test(u)) return;
    if (!u.startsWith(origin)) rec.outside.push(u);
    if (u.endsWith('.wasm')) rec.wasm.push(u);
  });
  page.on('console', m => {
    const t = m.text();
    rec.console.push(t);
    if (/Content Security Policy|Refused to/i.test(t)) rec.violations.push(t);
  });
  return rec;
}

// ---------------------------------------------------------------------------------------------------------------------
// Real app label renders, captured once from the running app (desktop width so A4 columns keep their printed size).
// ---------------------------------------------------------------------------------------------------------------------
type Captured = {
  itemName: string;
  pkg: { id: string; qr: string; serialNo: number };
  roll50: Buffer;
  roll70: Buffer;
  a4: Buffer;
  waybillQr: Buffer;
  waybillItem: string;
  waybillPkg: { id: string; qr: string };
};
let capturedPromise: Promise<Captured> | null = null;
const getCaptured = () => (capturedPromise ??= capture().catch(e => { capturedPromise = null; throw e; }));

async function capture(): Promise<Captured> {
  const browser = await launch();
  try {
    const ctx = await browser.newContext({ baseURL: base(), permissions: ['clipboard-read', 'clipboard-write'], locale: 'fa-IR', viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const stamp = Date.now() % 100000;
    const itemName = `داروی برچسب E2E ${stamp}`;
    const { packages } = await makePackages(central, 4, itemName);
    const pkg = packages[0];
    const openLabels = async (name: string) => {
      await page.goto('/more/labels');
      const search = page.getByPlaceholder('جستجوی دارو یا بچ');
      await expect(search).toBeVisible({ timeout: 20_000 });
      await search.fill(name);
      await page.getByText(name).first().click();
      await expect(page.locator('.label').first()).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('alert')).toHaveCount(0);
    };
    await page.goto('/login');
    await page.evaluate(([t, loc]) => { localStorage.setItem('vet_token', t); localStorage.setItem('vet_loc', loc); }, [tokens.keeper, central] as const);

    await openLabels(itemName);
    await page.getByRole('button', { name: /برچسب ۵۰×۳۰ میلی‌متر/ }).click();
    const labels = page.locator('.label');
    await expect(labels.first()).toHaveAttribute('style', /width: 50mm/);
    const roll50 = await labels.nth(1).screenshot();
    await page.getByRole('button', { name: 'A4 چندتایی' }).click();
    await expect(labels.first()).not.toHaveAttribute('style', /width: 50mm/);
    const a4 = await labels.nth(1).screenshot();

    // 70×40 roll: the settings cache lives 5 s on the server, so wait it out after the DB write.
    await sql(`UPDATE "Settings" SET "labelWidthMm" = 70, "labelHeightMm" = 40 WHERE key = 'general'`);
    await page.waitForTimeout(5300);
    await openLabels(itemName);
    await page.getByRole('button', { name: /برچسب ۷۰×۴۰ میلی‌متر/ }).click();
    await expect(labels.first()).toHaveAttribute('style', /width: 70mm/);
    const roll70 = await labels.nth(1).screenshot();
    await sql(`UPDATE "Settings" SET "labelWidthMm" = 50, "labelHeightMm" = 30 WHERE key = 'general'`);

    // Waybill: send one freshly labelled package to the branch and capture the QR printed on the waybill.
    const waybillItem = `داروی حواله E2E ${stamp}`;
    const sent = await makePackages(central, 1, waybillItem);
    const waybillPkg = sent.packages[0];
    await page.goto('/out?tab=send');
    await page.getByLabel('مقصد').selectOption(branch);
    await page.getByRole('button', { name: 'شروع اسکن بسته‌ها' }).click();
    const scanBox = page.getByPlaceholder(/سریال یا QR/).first();
    await scanBox.fill(waybillPkg.qr);
    await scanBox.press('Enter');
    await expect(page.locator('b[aria-live="polite"]').first()).toContainText('۱');
    await page.getByRole('button', { name: /ادامه: ارسال/ }).click();
    await page.getByRole('button', { name: /ارسال و چاپ حواله/ }).click();
    await expect(page.getByText(/ارسال شد؛ بسته‌ها/).first()).toBeVisible({ timeout: 20_000 });
    const qrBox = page.locator('article .aspect-square').first();
    await expect(qrBox).toBeVisible();
    const waybillQr = await qrBox.screenshot();
    await shot(page, test.info(), 'A8-waybill-render');

    return { itemName, pkg: { id: pkg.id, qr: pkg.qr, serialNo: pkg.serialNo }, roll50, roll70, a4, waybillQr, waybillItem, waybillPkg: { id: waybillPkg.id, qr: waybillPkg.qr } };
  } finally {
    await browser.close();
  }
}

async function standardContext(browser: Browser, origin: string, extra?: { userAgent?: string; blockServiceWorkers?: boolean }) {
  // Playwright's page.route does not see requests served by the service worker, so tests that deliberately
  // block the wasm file must also block the offline worker (otherwise it would serve the cached wasm).
  const ctx = await browser.newContext({ baseURL: base(), origin, permissions: ['camera', 'clipboard-read', 'clipboard-write'], locale: 'fa-IR', viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, userAgent: extra?.userAgent, serviceWorkers: extra?.blockServiceWorkers ? 'block' : 'allow' });
  return ctx;
}

// ---------------------------------------------------------------------------------------------------------------------
// 1) Diagnostics page (A1/A7): self-test of every layer, wasm MIME, report copy, version, update notice, in-app warning.
// ---------------------------------------------------------------------------------------------------------------------
// eslint-disable-next-line no-empty-pattern -- this spec launches its own browser per scenario
test('diagnostics: decoder self-test, wasm MIME, report copy, version and update notice', async ({}, info) => {
  test.skip(info.project.name !== 'mobile', 'launches its own browser once');
  const browser = await launch();
  try {
    const origin = new URL(base()).origin;
    const ctx = await standardContext(browser, origin);
    const page = await ctx.newPage();
    const rec = watch(page, origin);
    await page.goto('/login');
    await page.evaluate(t => localStorage.setItem('vet_token', t), tokens.keeper);
    await page.goto('/more/scan-diagnostics');
    await expect(page.getByRole('heading', { name: 'نسخه', exact: true })).toBeVisible({ timeout: 20_000 });
    const health = (await (await page.request.get('/api/health')).json()) as { status: string; version: string; commit: string; builtAt: string };
    expect(health.status).toBe('ok');
    expect(health.commit).not.toBe('dev');
    await expect(page.getByText(`نسخهٔ ${health.version} · ${health.commit}`)).toBeVisible();
    await expect(page.getByText('ZXing (wasm داخلی)')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('jsQR (جاوااسکریپت خالص)')).toBeVisible();
    await expect(page.getByText(/application\/wasm/).first()).toBeVisible();
    await expect(page.getByText(/HTTP 200/).first()).toBeVisible();
    expect(await page.getByText('آماده و سالم').count()).toBeGreaterThanOrEqual(2);
    await expect(page.getByText('موردی ثبت نشده')).toBeVisible(); // no CSP violations

    await page.getByRole('button', { name: 'کپی گزارش' }).click();
    await expect(page.getByText('گزارش کپی شد')).toBeVisible();
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    const report = JSON.parse(clipboard) as { version: { commit: string }; decoders: { results: { layer: string; ok: boolean }[] }; wasm: { ok: boolean; status: number; contentType: string; url: string }; env: { secure: boolean }; csp: unknown[]; scanLog: unknown[] };
    expect(report.version.commit).toBe(health.commit);
    expect(report.decoders.results.find(r => r.layer === 'zxing')?.ok).toBe(true);
    expect(report.decoders.results.find(r => r.layer === 'jsqr')?.ok).toBe(true);
    expect(report.wasm).toMatchObject({ ok: true, status: 200 });
    expect(report.wasm.contentType.toLowerCase()).toContain('application/wasm');
    expect(report.wasm.url).toContain('/assets/');
    expect(report.env.secure).toBe(true);
    expect(report.csp).toEqual([]);
    expect(Array.isArray(report.scanLog)).toBe(true);
    expect(await axe(page)).toEqual([]);
    await shot(page, info, 'A1-scan-diagnostics');

    // A7 — the update notice appears when a new worker takes control, and never reloads by itself.
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect(page.getByRole('button', { name: 'کپی گزارش' })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 }).toBe(true);
    await page.waitForTimeout(500); // let the app shell mount its controllerchange listener
    await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
    await expect(page.getByText('نسخهٔ جدید آماده است')).toBeVisible();
    await page.getByRole('button', { name: 'بعداً' }).click();
    await expect(page.getByText('نسخهٔ جدید آماده است')).toHaveCount(0);
    expect(rec.outside).toEqual([]);
    expect(rec.violations).toEqual([]);

    // A3 — an in-app browser (Telegram) gets a clear warning while photo/manual fallbacks stay available.
    const tg = await standardContext(browser, origin, { userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120 Mobile Safari/537.36 Telegram-Android/10.9' });
    const tp = await tg.newPage();
    await tp.goto('/login');
    await tp.evaluate(t => localStorage.setItem('vet_token', t), tokens.keeper);
    await tp.goto('/scan');
    await tp.getByRole('button', { name: 'اسکن با دوربین' }).first().click();
    await expect(tp.getByText(/تلگرام، ایتا، بله، اینستاگرام/)).toBeVisible();
    await expect(tp.getByLabel('اسکن از روی عکس')).toBeVisible();
    await expect(tp.getByLabel('ورود دستی سریال و کد کنترلی')).toBeVisible();
    await tp.context().close();
    console.log(`diagnostics: version ${health.version} · ${health.commit} · wasm ${report.wasm.url.replace(origin, '')} HTTP ${report.wasm.status} ${report.wasm.contentType} · outside=${rec.outside.length} · csp=${rec.violations.length}`);
  } finally {
    await browser.close();
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 2) Actual labels scanned from photos: clean + degraded (scale/rotate/blur/noise/low light), link QR, every layer, /q route.
// ---------------------------------------------------------------------------------------------------------------------
// eslint-disable-next-line no-empty-pattern -- this spec launches its own browser per scenario
test('labels from photos: 50×30, 70×40, A4, waybill; degraded; jsQR when wasm is blocked; native layer; link QR', async ({}, info) => {
  test.setTimeout(180_000);
  test.skip(info.project.name !== 'mobile', 'launches its own browser once');
  const cap = await getCaptured();
  const origin = new URL(base()).origin;
  const browser = await launch();
  try {
    const ctx = await standardContext(browser, origin);
    const page = await ctx.newPage();
    const rec = watch(page, origin);
    await page.goto('/login');
    await page.evaluate(([t, loc]) => { localStorage.setItem('vet_token', t); localStorage.setItem('vet_loc', loc); }, [tokens.keeper, central] as const);

    const scanPhoto = async (png: Buffer, spec: FrameSpec, name: string, target: Page = page) => {
      const file = join(dir, `${name}.png`);
      await labelToPng(target, png, spec, file);
      await target.goto('/scan');
      await target.getByRole('button', { name: 'اسکن با دوربین' }).first().click();
      await target.locator('input[type=file]').setInputFiles(file);
      await expect(target).toHaveURL(/\/scan\?code=/, { timeout: 25_000 });
      return new URL(target.url()).searchParams.get('code') ?? '';
    };

    // zxing-wasm (default, bundled): clean 50×30 label
    let code = await scanPhoto(cap.roll50, {}, 'roll50-clean');
    expect(code).toBe(cap.pkg.qr);
    await expect(page.getByText(cap.itemName).first()).toBeVisible({ timeout: 15_000 });
    await shot(page, info, 'A8-package-card');

    // degraded 70×40: farther (scale), rotated, blurred, noisy, dim
    code = await scanPhoto(cap.roll70, { scale: 0.6, rotateDeg: -9, blurPx: 1.1, noise: 10, brightness: 0.8 }, 'roll70-degraded');
    expect(code).toBe(cap.pkg.qr);
    await expect(page.getByText(cap.itemName).first()).toBeVisible({ timeout: 15_000 });

    // degraded A4 label: rotated, noisy, low light
    code = await scanPhoto(cap.a4, { scale: 0.92, rotateDeg: 17, blurPx: 0.8, noise: 18, brightness: 0.65 }, 'a4-degraded');
    expect(code).toBe(cap.pkg.qr);
    await expect(page.getByText(cap.itemName).first()).toBeVisible({ timeout: 15_000 });

    // waybill QR (signed BOX code) → box card on /scan
    code = await scanPhoto(cap.waybillQr, { rotateDeg: -6, scale: 0.8, blurPx: 0.5 }, 'waybill-degraded');
    expect(code).toMatch(/^BOX-/);
    await expect(page.getByText(branchName).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(cap.waybillItem).first()).toBeVisible();

    expect(rec.outside).toEqual([]);
    expect(rec.violations).toEqual([]);

    // wasm deliberately blocked: jsQR (pure JS) must read the same label
    const jsCtx = await standardContext(browser, origin, { blockServiceWorkers: true });
    const jsPage = await jsCtx.newPage();
    const jsRec = watch(jsPage, origin);
    await jsPage.route('**/*.wasm', r => r.abort());
    await jsPage.goto('/login');
    await jsPage.evaluate(t => localStorage.setItem('vet_token', t), tokens.keeper);
    code = await scanPhoto(cap.roll50, { rotateDeg: 12, blurPx: 0.6, noise: 8 }, 'roll50-wasm-blocked', jsPage);
    expect(code).toBe(cap.pkg.qr);
    await expect(jsPage.getByText(cap.itemName).first()).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => jsRec.console.some(t => /\[qr\] zxing/.test(t)), { message: 'zxing failure is reported, not swallowed', timeout: 5000 }).toBe(true);
    // the app tried to fetch its own bundled wasm (the route aborted it) — nothing came from outside
    expect(jsRec.wasm.length).toBeGreaterThan(0);
    expect(jsRec.wasm.every(u => u.startsWith(origin) && u.includes('/assets/'))).toBe(true);
    expect(jsRec.outside).toEqual([]);
    expect(jsRec.violations).toEqual([]);
    await jsCtx.close();

    // native BarcodeDetector layer (simulated: Chrome on Windows has none) with wasm blocked — native still reads
    const selfTestPx = (QRCode.create('PK-ABCDEFGHJKLMNPQR', { errorCorrectionLevel: 'M' }).modules.size + 8) * 6;
    const nCtx = await standardContext(browser, origin, { blockServiceWorkers: true });
    const nPage = await nCtx.newPage();
    await nPage.route('**/*.wasm', r => r.abort());
    await nPage.addInitScript(({ pkg, px }) => {
      class FakeBarcodeDetector {
        static async getSupportedFormats() { return ['qr_code']; }
        async detect(source: { width?: number; height?: number }) {
          if (source?.width === px && source?.height === px) return [{ rawValue: 'PK-ABCDEFGHJKLMNPQR' }];
          return [{ rawValue: pkg }];
        }
      }
      Object.defineProperty(window, 'BarcodeDetector', { value: FakeBarcodeDetector, configurable: true });
    }, { pkg: cap.pkg.qr, px: selfTestPx });
    await nPage.goto('/login');
    await nPage.evaluate(t => localStorage.setItem('vet_token', t), tokens.keeper);
    code = await scanPhoto(cap.roll50, { rotateDeg: 8 }, 'roll50-native', nPage);
    expect(code).toBe(cap.pkg.qr);
    await expect(nPage.getByText(cap.itemName).first()).toBeVisible({ timeout: 15_000 });
    await nCtx.close();

    // forced layer via localStorage → jsQR is the only reader and diagnostics says so
    await page.goto('/login');
    await page.evaluate(() => localStorage.setItem('vet_force_layer', 'jsqr'));
    code = await scanPhoto(cap.roll50, {}, 'roll50-forced-jsqr');
    expect(code).toBe(cap.pkg.qr);
    await page.goto('/more/scan-diagnostics');
    await expect(page.getByText(/لایهٔ تحمیلی برای آزمون:.*jsQR/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/jsQR \(جاوااسکریپت خالص\)/).first()).toBeVisible();
    await expect(page.getByText(/لایهٔ فعال/)).toBeVisible();
    await page.evaluate(() => localStorage.removeItem('vet_force_layer'));

    // A5 — /q/<code>: logged in → scan page; logged out → login with a return path
    await page.goto(`/q/${encodeURIComponent(cap.pkg.qr)}`);
    await expect(page).toHaveURL(new RegExp(`/scan\\?code=${cap.pkg.qr}`), { timeout: 15_000 });
    await expect(page.getByText(cap.itemName).first()).toBeVisible();
    const anon = await standardContext(browser, origin);
    const ap = await anon.newPage();
    await ap.goto(`/q/${encodeURIComponent(cap.pkg.qr)}`);
    await expect(ap).toHaveURL(/\/login/, { timeout: 15_000 });
    expect(await ap.evaluate(() => sessionStorage.getItem('vet_next'))).toBe(`/scan?code=${cap.pkg.qr}`);
    await anon.close();
    console.log(`photo scan: roll50/roll70/A4/waybill ok · wasm-blocked jsQR ok · native ok · forced jsQR ok · /q route ok`);
  } finally {
    await browser.close();
  }
});

// Remove «QR به‌صورت لینک» — even with the legacy column true, labels print the short code; old /q/<code> labels still open.
// eslint-disable-next-line no-empty-pattern -- this spec launches its own browser per scenario
test('labels always carry the short code (legacy qrAsLink ignored); old /q/<code> labels still resolve', async ({}, info) => {
  test.skip(info.project.name !== 'mobile', 'launches its own browser once');
  test.skip(!process.env.PUBLIC_BASE_URL, 'requires the server and test to run with PUBLIC_BASE_URL (e.g. http://127.0.0.1:3000)');
  const cap = await getCaptured();
  const origin = new URL(base()).origin;
  const browser = await launch();
  try {
    const ctx = await standardContext(browser, origin);
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto('/login');
    await page.evaluate(([t, loc]) => { localStorage.setItem('vet_token', t); localStorage.setItem('vet_loc', loc); }, [tokens.keeper, central] as const);
    await sql(`UPDATE "Settings" SET "qrAsLink" = true WHERE key = 'general'`);
    try {
      await page.waitForTimeout(5300);
      await page.goto('/more/labels');
      const search = page.getByPlaceholder('جستجوی دارو یا بچ');
      await expect(search).toBeVisible({ timeout: 20_000 });
      await search.fill(cap.itemName);
      await page.getByText(cap.itemName).first().click();
      await expect(page.locator('.label').first()).toBeVisible({ timeout: 20_000 });
      await page.getByRole('button', { name: /برچسب ۵۰×۳۰ میلی‌متر/ }).click();
      const png = await page.locator('.label').nth(1).screenshot();
      const file = join(dir, 'link-qr.png');
      await labelToPng(page, png, { rotateDeg: -10, blurPx: 0.6, noise: 6 }, file);
      await page.setViewportSize({ width: 412, height: 915 });
      await page.goto('/scan');
      await page.getByRole('button', { name: 'اسکن با دوربین' }).first().click();
      await page.locator('input[type=file]').setInputFiles(file);
      // the wrapped link is accepted end-to-end by the server's QR verification
      await expect(page).toHaveURL(/\/scan\?code=/, { timeout: 25_000 });
      // The printed payload stays the short signed code even though the legacy DB flag was set.
      expect(new URL(page.url()).searchParams.get('code')).toBe(cap.pkg.qr);
      await expect(page.getByText(cap.itemName).first()).toBeVisible({ timeout: 15_000 });
      console.log(`short QR: decoded ${cap.pkg.qr} → ${cap.itemName}`);
    } finally {
      await sql(`UPDATE "Settings" SET "qrAsLink" = false WHERE key = 'general'`);
    }
  } finally {
    await browser.close();
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 3) Camera (simulated via Chromium's fake capture device) with real label videos: zxing, degraded, waybill,
//    the full flow scan → package card → ثبت مصرف, and jsQR when wasm is blocked.
// ---------------------------------------------------------------------------------------------------------------------
type CamOpts = { wasmBlocked?: boolean; forceLayer?: string; token: string; video: string; file: string };
async function cameraScenario(opts: CamOpts, check: (page: Page, rec: Rec, origin: string) => Promise<void>) {
  const origin = new URL(base()).origin;
  const browser = await launch(opts.video);
  try {
    const ctx = await standardContext(browser, origin, { blockServiceWorkers: Boolean(opts.wasmBlocked) });
    const page = await ctx.newPage();
    const rec = watch(page, origin);
    if (opts.wasmBlocked) await page.route('**/*.wasm', r => r.abort());
    await page.goto('/login');
    await page.evaluate(([t, f, loc]) => {
      localStorage.setItem('vet_token', t);
      if (f) localStorage.setItem('vet_force_layer', f);
      localStorage.setItem('vet_loc', loc);
    }, [opts.token, opts.forceLayer ?? '', central] as const);
    await page.goto('/scan');
    await page.getByRole('button', { name: 'اسکن با دوربین' }).first().click();
    await expect(page).toHaveURL(/\/scan\?code=/, { timeout: 35_000 });
    await check(page, rec, origin);
    await ctx.close();
  } finally {
    await browser.close();
  }
}

// eslint-disable-next-line no-empty-pattern -- this spec launches its own browser per scenario
test('camera: real label videos (clean, degraded 70×40/A4, waybill) decode under CSP; scan → card → ثبت مصرف', async ({}, info) => {
  test.setTimeout(240_000);
  test.skip(info.project.name !== 'mobile', 'one run is enough; launches its own browser per video');
  const cap = await getCaptured();
  const scratchBrowser = await launch();
  const scratch = await (await standardContext(scratchBrowser, new URL(base()).origin)).newPage();
  try {
    // a) clean 50×30 label → package card → ثبت مصرف → database says used
    const v1 = join(dir, 'roll50-clean.y4m');
    await labelToVideo(scratch, cap.roll50, {}, v1);
    await cameraScenario({ token: tokens.keeper, video: v1, file: 'roll50-clean' }, async (page, rec, origin) => {
      expect(new URL(page.url()).searchParams.get('code')).toBe(cap.pkg.qr);
      await expect(page.getByText(cap.itemName).first()).toBeVisible({ timeout: 15_000 });
      await shot(page, info, 'A8-camera-package-card');
      await page.getByRole('button', { name: 'ثبت مصرف' }).click();
      await expect(page.getByText(cap.itemName).first()).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('button', { name: 'ادامه', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'ادامه', exact: true }).click();
      await page.getByRole('button', { name: 'درمان', exact: true }).click();
      await page.locator('#used-for').fill('سالن آزمون E2E');
      await page.getByRole('button', { name: 'ادامه', exact: true }).click();
      await page.getByRole('button', { name: 'ادامه بدون فیلم' }).click();
      await page.getByRole('button', { name: /ثبت مصرف/ }).click();
      await expect(page.getByText(/مصرف ۱ بسته ثبت شد/).first()).toBeVisible({ timeout: 20_000 });
      expect(await packageStatus(cap.pkg.id)).toMatchObject({ status: 'used' });
      await shot(page, info, 'A8-usage-registered');
      expect(rec.wasm.some(u => u.includes('/assets/')), 'bundled wasm reader was used from the app itself').toBe(true);
      expect(rec.wasm.every(u => u.startsWith(origin))).toBe(true);
      expect(rec.outside).toEqual([]);
      expect(rec.violations).toEqual([]);
    });

    // b) degraded 70×40 label: farther, rotated, blurred, noisy, dim
    const v2 = join(dir, 'roll70-degraded.y4m');
    await labelToVideo(scratch, cap.roll70, { scale: 0.62, rotateDeg: -11, blurPx: 1.0, noise: 9, brightness: 0.78 }, v2);
    await cameraScenario({ token: tokens.keeper, video: v2, file: 'roll70-degraded' }, async (page, rec) => {
      expect(new URL(page.url()).searchParams.get('code')).toBe(cap.pkg.qr);
      await expect(page.getByText(cap.itemName).first()).toBeVisible({ timeout: 15_000 });
      expect(rec.outside).toEqual([]);
      expect(rec.violations).toEqual([]);
    });

    // c) degraded A4 label: tilted, noisy, low light
    const v3 = join(dir, 'a4-degraded.y4m');
    await labelToVideo(scratch, cap.a4, { scale: 0.95, rotateDeg: 15, blurPx: 0.7, noise: 16, brightness: 0.62 }, v3);
    await cameraScenario({ token: tokens.keeper, video: v3, file: 'a4-degraded' }, async (page, rec) => {
      expect(new URL(page.url()).searchParams.get('code')).toBe(cap.pkg.qr);
      await expect(page.getByText(cap.itemName).first()).toBeVisible({ timeout: 15_000 });
      expect(rec.outside).toEqual([]);
      expect(rec.violations).toEqual([]);
    });

    // d) waybill QR filmed by the camera → box card with the destination branch and the package item
    const v4 = join(dir, 'waybill.y4m');
    await labelToVideo(scratch, cap.waybillQr, { scale: 0.8, rotateDeg: 7 }, v4);
    await cameraScenario({ token: tokens.keeper, video: v4, file: 'waybill' }, async (page, rec) => {
      expect(new URL(page.url()).searchParams.get('code')).toMatch(/^BOX-/);
      await expect(page.getByText(branchName).first()).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(cap.waybillItem).first()).toBeVisible();
      await shot(page, info, 'A8-camera-waybill-box');
      expect(rec.outside).toEqual([]);
      expect(rec.violations).toEqual([]);
    });
    console.log(`camera: roll50 → ${cap.itemName} → ثبت مصرف (used) · roll70 degraded ok · A4 degraded ok · waybill → ${branchName}`);
  } finally {
    await scratch.context().close();
    await scratchBrowser.close();
  }
});

// eslint-disable-next-line no-empty-pattern -- this spec launches its own browser per scenario
test('camera with wasm blocked: jsQR reads the real label; zxing error is reported in the console', async ({}, info) => {
  test.setTimeout(120_000);
  test.skip(info.project.name !== 'mobile', 'one run is enough; launches its own browser');
  const cap = await getCaptured();
  const scratchBrowser = await launch();
  const scratch = await (await standardContext(scratchBrowser, new URL(base()).origin)).newPage();
  try {
    const video = join(dir, 'roll50-jsqr.y4m');
    await labelToVideo(scratch, cap.roll50, { rotateDeg: -14, blurPx: 0.5, noise: 6, brightness: 0.85 }, video);
    await cameraScenario({ token: tokens.keeper, video, file: 'roll50-jsqr', wasmBlocked: true, forceLayer: 'jsqr' }, async (page, rec, origin) => {
      expect(new URL(page.url()).searchParams.get('code')).toBe(cap.pkg.qr);
      await expect(page.getByText(cap.itemName).first()).toBeVisible({ timeout: 15_000 });
      expect(rec.wasm.length).toBeGreaterThan(0);
      expect(rec.wasm.every(u => u.startsWith(origin) && u.includes('/assets/'))).toBe(true);
      await expect.poll(() => rec.console.some(t => /\[qr\] zxing/.test(t)), { message: 'zxing failure is logged, not swallowed', timeout: 5000 }).toBe(true);
      expect(rec.outside).toEqual([]);
      expect(rec.violations).toEqual([]);
      // the in-app decode error message is clear and Persian when a frame cannot be read (no silent failure code path)
      await shot(page, info, 'A8-jsqr-wasm-blocked');
    });
    console.log(`camera wasm-blocked: jsQR decoded ${cap.pkg.qr} → ${cap.itemName}`);
  } finally {
    await scratch.context().close();
    await scratchBrowser.close();
  }
});
