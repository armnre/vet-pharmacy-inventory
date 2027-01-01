import { defineConfig } from '@playwright/test';

// Visual regression for the main screens of each role (U7/U8): mobile 390×844 and desktop 1440×900, light and dark.
// Kept out of the regular E2E suite (testDir 'e2e'); run it from apps/app against a running production build behind CSP:
//   BASE_URL=http://127.0.0.1:3005 DATABASE_URL=postgres://… npx playwright test --config playwright.visual.config.ts
// Baselines live in e2e-visual/__screenshots__ and were generated on Windows + bundled Chromium; on another OS refresh them
// once with --update-snapshots (see docs/ux/CHANGELOG-UX.md).
const localChromium = process.env.CHROMIUM_PATH;

export default defineConfig({
  testDir: 'e2e-visual',
  timeout: 180_000,
  workers: 1,
  retries: 0,
  reporter: [['line']],
  expect: {
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', scale: 'css', maxDiffPixelRatio: 0.02, threshold: 0.2 },
  },
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}-{projectName}{ext}',
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3000',
    locale: 'fa-IR',
    ...(localChromium
      ? { launchOptions: { executablePath: localChromium, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] } }
      : {}),
  },
  projects: [
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
  ],
});
