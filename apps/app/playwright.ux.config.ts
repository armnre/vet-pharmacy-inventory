import { defineConfig } from '@playwright/test';

// U0 baseline audit (docs/ux/AUDIT-UX.md): every role × route at 390×844 and 1440×900 plus the tap-count crawl.
// Kept out of the regular E2E suite (testDir 'e2e'); run it from apps/app against a running server:
//   BASE_URL=http://127.0.0.1:3005 DATABASE_URL=postgres://… CHROMIUM_PATH=… npx playwright test --config playwright.ux.config.ts
const localChromium = process.env.CHROMIUM_PATH;

export default defineConfig({
  testDir: 'e2e-ux',
  timeout: 0, // one test walks every role and route
  workers: 1,
  retries: 0,
  reporter: [['line']],
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3000',
    locale: 'fa-IR',
    ...(localChromium
      ? { launchOptions: { executablePath: localChromium, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] } }
      : {}),
  },
  projects: [{ name: 'ux' }],
});
