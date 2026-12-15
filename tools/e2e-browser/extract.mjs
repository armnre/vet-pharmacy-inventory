#!/usr/bin/env node
/**
 * Extracts the shared libraries of @sparticuz/chromium (it only unpacks them on Amazon Linux)
 * so the bundled Chromium can run on this machine for Playwright E2E. Local tooling only.
 *
 *   node tools/e2e-browser/extract.mjs   → prints LD_LIBRARY_PATH to export
 */
import { inflate } from '@sparticuz/chromium';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const bin = join(dirname(fileURLToPath(import.meta.url)), 'node_modules', '@sparticuz', 'chromium', 'bin');
const dir = await inflate(join(bin, 'al2023.tar.br'));
console.log(dir);
