import { chromium, expect, test } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedSessions } from './support/sessions';
import { ensureBranch, makePackages, writeQrVideo } from './support/fixtures';

// Production build behind the real CSP (e2e/support/csp-proxy.mjs) with a simulated camera that films a printed
// package QR. Proves: the bundled wasm reader loads under CSP, the QR is decoded to the right package, and the
// page makes no request outside its own origin.
test.skip(!process.env.DATABASE_URL, 'needs DATABASE_URL of the server under test');

// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures argument to reach testInfo
test('camera QR is decoded under the production CSP with no outside requests', async ({}, info) => {
  test.skip(info.project.name !== 'mobile', 'launches its own browser once');
  const tokens = (await seedSessions())!;
  const { central } = await ensureBranch();
  const { itemName, packages } = await makePackages(central, 1);
  const video = join(tmpdir(), `qr-${Date.now()}.y4m`);
  await writeQrVideo(packages[0].qr, video);

  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--no-sandbox'],
  });
  const base = info.project.use.baseURL!;
  const ctx = await browser.newContext({ baseURL: base, permissions: ['camera'], locale: 'fa-IR', viewport: { width: 412, height: 915 } });
  const page = await ctx.newPage();
  const origin = new URL(base).origin;
  const outside: string[] = [], violations: string[] = [];
  let wasm = '';
  page.on('request', r => {
    const u = r.url();
    if (/^(data|blob):/.test(u)) return;
    if (!u.startsWith(origin)) outside.push(u);
    if (u.endsWith('.wasm')) wasm = u;
  });
  page.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text()); });

  await page.goto('/login');
  await page.evaluate(t => localStorage.setItem('vet_token', t), tokens.keeper);
  await page.goto('/scan');
  await page.getByRole('button', { name: 'اسکن با دوربین' }).first().click();
  await expect(page.getByText(itemName).first()).toBeVisible({ timeout: 30_000 });

  console.log(`decoded ${packages[0].qr} → "${itemName}" · wasm=${wasm.replace(origin, '')} · outside=${outside.length} · csp=${violations.length}`);
  expect(wasm, 'bundled QR reader wasm was loaded from the app').toContain('/assets/');
  expect(outside, 'requests outside the app origin').toEqual([]);
  expect(violations, 'CSP violations').toEqual([]);
  await browser.close();
});
