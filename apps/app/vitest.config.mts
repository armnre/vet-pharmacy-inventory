import path from 'node:path';
import { defineConfig } from 'vitest/config';

const r = (p: string) => path.resolve(import.meta.dirname, p);
export default defineConfig({
  resolve: {
    alias: [
      { find: /^zitejs\/start$/, replacement: r('standalone/platform/start.ts') },
      { find: /^zitejs\/db$/, replacement: r('standalone/platform/db/index.ts') },
      { find: /^@tanstack\/react-start$/, replacement: r('tests/support/react-start-shim.ts') },
    ],
  },
  test: { include: ['tests/**/*.test.ts'], fileParallelism: false },
});
