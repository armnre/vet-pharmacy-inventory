#!/usr/bin/env node
// Runs Lighthouse CI (lighthouserc.cjs) on the main screens. Signs the role users in with the same E2E-style
// sessions the browser tests use (e2e/support/sessions.ts over DATABASE_URL) and hands the tokens to
// scripts/lhci-auth.cjs through LHCI_TOKEN_*. Needs a running server (LHCI_BASE_URL) and Chromium
// (CHROME_PATH or CHROMIUM_PATH). @lhci/cli is not a project dependency: npx fetches the pinned version.
// Usage: DATABASE_URL=postgres://… CHROME_PATH=/path/to/chrome LHCI_BASE_URL=http://127.0.0.1:3005 npm run audit:lighthouse
import { spawnSync } from 'node:child_process';
import { seedSessions } from '../e2e/support/sessions.ts';

const LHCI = '@lhci/cli@0.18.0';
const env = { ...process.env };
const tokens = process.env.DATABASE_URL || process.env.E2E_TOKENS ? await seedSessions() : null;
if (tokens) {
  env.LHCI_TOKEN_ADMIN = tokens.admin;
  env.LHCI_TOKEN_KEEPER = tokens.keeper;
  env.LHCI_TOKEN_BRANCH = tokens.branch;
}
const win = process.platform === 'win32';
const r = spawnSync(win ? 'npx.cmd' : 'npx', ['--yes', LHCI, 'autorun', '--config=lighthouserc.cjs'], { stdio: 'inherit', env, shell: win });
process.exit(r.status ?? 1);
